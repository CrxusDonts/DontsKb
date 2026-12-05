package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.approval.dto.OperationReceipt;
import com.donts.backend.agent.application.approval.dto.ProposalResolution;
import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining;
import com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.infrastructure.engine.TaskExecutionMiddleware;
import com.donts.backend.agent.infrastructure.engine.checkpoint.ApprovalRequiredException;
import com.donts.backend.agent.infrastructure.engine.checkpoint.ApprovalResumption;
import com.donts.backend.agent.infrastructure.engine.contentedit.DocumentTool;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import io.agentscope.core.ReActAgent;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.event.AgentResultEvent;
import io.agentscope.core.event.ConfirmResult;
import io.agentscope.core.event.RequireUserConfirmEvent;
import io.agentscope.core.message.*;
import io.agentscope.core.model.*;
import io.agentscope.core.state.AgentState;
import io.agentscope.core.state.AgentStateStore;
import io.agentscope.core.state.InMemoryAgentStateStore;
import io.agentscope.core.tool.*;
import io.agentscope.core.util.MessageUtils;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Function;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.junit.jupiter.params.provider.ValueSource;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Schedulers;

class ApprovalResumptionAuditTest {
  private final RunLease lease =
      RunLease.builder()
          .ownerId("owner")
          .taskId("task")
          .conversationId("conv")
          .runId("budget-run")
          .fencing(1)
          .goalRevision(1)
          .build();
  private final ExecutionPolicySnapshot policy =
      ExecutionPolicySnapshot.builder()
          .ownerId("owner")
          .taskId("task")
          .budgetEpoch(1)
          .limits(com.donts.backend.agent.domain.task.model.ExecutionLimits.defaults())
          .modelId("m")
          .modelVersion("v")
          .initialOptions(
              com.donts.backend.agent.application.model.dto.ModelExecutionOptions.defaults())
          .build();
  private final RuntimeContext context =
      RuntimeContext.builder().userId("owner").sessionId("budget-run").build();
  private final ApprovalStore approvals = mock(ApprovalStore.class);
  private final ApprovalResumption resumption = new ApprovalResumption(approvals);
  private final List<Msg> fallback = List.of(new UserMessage("user", "继续原任务"));

  private List<Msg> resumeInput(RunLease runLease, AgentStateStore state, List<Msg> fallbackMsgs) {
    return resumption.input(runLease, state, fallbackMsgs, Map.of());
  }

  @Test
  void actualBudgetFailurePersistsUndispatchedPendingAndResumesReadExactlyOnce() {
    var store = new InMemoryAgentStateStore();
    var executions = new AtomicInteger();
    var tasks = mock(TaskBudgetStore.class);
    when(tasks.remaining(lease)).thenReturn(new ExecutionBudgetRemaining(600000, 128));
    doThrow(new BusinessException(ErrorCode.AGENT_BUDGET_EXHAUSTED))
        .doNothing()
        .when(tasks)
        .reserveTool(
            eq(lease),
            eq("search_knowledge"),
            anyString(),
            anyString(),
            anyBoolean(),
            anyBoolean());
    var call = call("search_knowledge", ToolCallState.PENDING);
    var model =
        model(
            messages ->
                messages.stream().anyMatch(msg -> msg.hasContentBlocks(ToolResultBlock.class))
                    ? answer()
                    : toolResponse(call));
    var toolkit = new Toolkit();
    toolkit.registerTool(
        new ToolBase(
            ToolBase.builder()
                .name(call.getName())
                .description("deterministic read")
                .readOnly(true)
                .inputSchema(Map.of("type", "object", "properties", Map.of()))) {
          @Override
          public Mono<ToolResultBlock> callAsync(ToolCallParam param) {
            executions.incrementAndGet();
            return Mono.just(ToolResultBlock.text("authoritative read result"));
          }
        });
    var middleware =
        new TaskExecutionMiddleware(
            tasks,
            mock(ExecutionHistoryStore.class),
            lease,
            policy,
            CurrentEngineFixtures.snapshot(lease, false, false),
            () -> true,
            Schedulers.immediate(),
            mock(PersonalMemoryStore.class),
            java.util.Set.of(),
            null);
    try (var agent =
        ReActAgent.builder()
            .name("DontsKb")
            .model(model)
            .toolkit(toolkit)
            .stateStore(store)
            .middleware(middleware)
            .build()) {
      assertThatThrownBy(() -> agent.streamEvents("test", context).blockLast(Duration.ofSeconds(5)))
          .isInstanceOf(BusinessException.class)
          .extracting(error -> ((BusinessException) error).getCode())
          .isEqualTo(ErrorCode.AGENT_BUDGET_EXHAUSTED);
      assertThat(executions).hasValue(0);
      var saved = store.get("owner", "budget-run", "agent_state", AgentState.class).orElseThrow();
      assertThat(MessageUtils.extractPendingToolCalls(saved.getContext(), "DontsKb"))
          .singleElement()
          .extracting(ToolUseBlock::getState)
          .isEqualTo(ToolCallState.PENDING);
      var input = resumeInput(lease, store, fallback);
      assertThat(input).isEmpty();
      var events = agent.streamEvents(input, context).collectList().block(Duration.ofSeconds(5));
      assertThat(events).anyMatch(AgentResultEvent.class::isInstance);
      assertThat(executions).hasValue(1);
      verify(tasks, times(2))
          .reserveTool(
              eq(lease),
              eq("search_knowledge"),
              eq("call-audit"),
              argThat(hash -> hash != null && hash.matches("[0-9a-f]{64}")),
              eq(false),
              eq(false));
      var resumed = store.get("owner", "budget-run", "agent_state", AgentState.class).orElseThrow();
      assertThat(
              resumed.getContext().stream()
                  .flatMap(msg -> msg.getContentBlocks(ToolResultBlock.class).stream()))
          .singleElement()
          .satisfies(
              result -> {
                assertThat(result.getId()).isEqualTo("call-audit");
                assertThat(result.getState()).isEqualTo(ToolResultState.SUCCESS);
                assertThat(result.getOutput().toString()).contains("authoritative read result");
              });
    }
  }

  @Test
  void pendingWriteReentersNativePermissionGateWithoutManufacturedApproval() {
    var store = saved(call(DocumentTool.REQUEST.getCode(), ToolCallState.PENDING));
    var toolkit = new Toolkit();
    var executions = new AtomicInteger();
    toolkit.registerTool(
        new ToolBase(
            ToolBase.builder()
                .name(DocumentTool.REQUEST.getCode())
                .description("approval required")
                .externalTool(true)
                .inputSchema(Map.of("type", "object", "properties", Map.of()))) {
          @Override
          public Mono<io.agentscope.core.permission.PermissionDecision> checkPermissions(
              Map<String, Object> input,
              io.agentscope.core.permission.PermissionContextState state) {
            return Mono.just(
                io.agentscope.core.permission.PermissionDecision.ask("product approval"));
          }

          @Override
          public Mono<ToolResultBlock> callAsync(ToolCallParam param) {
            executions.incrementAndGet();
            return Mono.just(ToolResultBlock.text("must never execute"));
          }
        });
    try (var agent =
        ReActAgent.builder()
            .name("DontsKb")
            .model(model(messages -> answer()))
            .toolkit(toolkit)
            .stateStore(store)
            .build()) {
      var input = resumeInput(lease, store, fallback);
      assertThat(input).isEmpty();
      var events = agent.streamEvents(input, context).collectList().block(Duration.ofSeconds(5));
      assertThat(events).anyMatch(RequireUserConfirmEvent.class::isInstance);
      assertThat(executions).hasValue(0);
      var restored =
          store.get("owner", "budget-run", "agent_state", AgentState.class).orElseThrow();
      assertThat(MessageUtils.extractPendingToolCalls(restored.getContext(), "DontsKb"))
          .singleElement()
          .extracting(ToolUseBlock::getState)
          .isEqualTo(ToolCallState.ASKING);
    }
  }

  @Test
  void realMixedAskingAndAllowedBatchWaitsBeforeAllDispatchThenResumesTogether() {
    var store = new InMemoryAgentStateStore();
    var toolkit = new Toolkit();
    var reads = new AtomicInteger();
    var writes = new AtomicInteger();
    var read =
        ToolUseBlock.builder()
            .id("read-audit")
            .name("search_knowledge")
            .input(Map.of())
            .content("{}")
            .build();
    var write = call(DocumentTool.REQUEST.getCode(), ToolCallState.PENDING);
    toolkit.registerTool(
        new ToolBase(
            ToolBase.builder()
                .name(read.getName())
                .description("deterministic read")
                .readOnly(true)
                .inputSchema(Map.of("type", "object", "properties", Map.of()))) {
          @Override
          public Mono<ToolResultBlock> callAsync(ToolCallParam param) {
            reads.incrementAndGet();
            return Mono.just(ToolResultBlock.text("read once after confirmation"));
          }
        });
    toolkit.registerTool(
        new ToolBase(
            ToolBase.builder()
                .name(write.getName())
                .description("controlled write")
                .inputSchema(Map.of("type", "object", "properties", Map.of()))) {
          @Override
          public Mono<io.agentscope.core.permission.PermissionDecision> checkPermissions(
              Map<String, Object> input,
              io.agentscope.core.permission.PermissionContextState state) {
            return Mono.just(
                io.agentscope.core.permission.PermissionDecision.ask("product approval"));
          }

          @Override
          public Mono<ToolResultBlock> callAsync(ToolCallParam param) {
            writes.incrementAndGet();
            return Mono.just(ToolResultBlock.text("controlled execution"));
          }
        });
    Model model =
        model(
            messages ->
                messages.stream().anyMatch(msg -> msg.hasContentBlocks(ToolResultBlock.class))
                    ? answer()
                    : ChatResponse.builder()
                        .content(List.of(read, write))
                        .finishReason("tool_calls")
                        .build());
    try (var agent =
        ReActAgent.builder()
            .name("DontsKb")
            .model(model)
            .toolkit(toolkit)
            .stateStore(store)
            .build()) {
      var initial = agent.streamEvents("test", context).collectList().block(Duration.ofSeconds(5));
      assertThat(initial).anyMatch(RequireUserConfirmEvent.class::isInstance);
      assertThat(reads).hasValue(0);
      assertThat(writes).hasValue(0);
      var saved = store.get("owner", "budget-run", "agent_state", AgentState.class).orElseThrow();
      assertThat(MessageUtils.extractPendingToolCalls(saved.getContext(), "DontsKb"))
          .extracting(ToolUseBlock::getState)
          .containsExactly(ToolCallState.ALLOWED, ToolCallState.ASKING);
      when(approvals.resolutions(lease))
          .thenReturn(List.of(resolution("call-audit", 1, "applied", receipt())));
      var input = resumeInput(lease, store, fallback);
      var resumed = agent.streamEvents(input, context).collectList().block(Duration.ofSeconds(5));
      assertThat(resumed).anyMatch(AgentResultEvent.class::isInstance);
      assertThat(reads).hasValue(1);
      assertThat(writes).hasValue(1);
    }
  }

  @ParameterizedTest
  @EnumSource(
      value = ToolCallState.class,
      names = {"ALLOWED", "FINISHED"})
  void uncertainDispatchStateCannotBecomeExternalReceiptOrBlindReplay(ToolCallState state) {
    when(approvals.resolutions(lease))
        .thenReturn(List.of(resolution("call-audit", 1, "applied", receipt())));
    assertThatThrownBy(
            () -> resumeInput(lease, saved(call(DocumentTool.REQUEST.getCode(), state)), fallback))
        .isInstanceOf(BusinessException.class);
  }

  @ParameterizedTest
  @ValueSource(strings = {"pending", "executing", "unknown"})
  void askingUnresolvedAuthorityStaysPaused(String status) {
    when(approvals.resolutions(lease))
        .thenReturn(List.of(resolution("call-audit", 1, status, null)));
    assertThatThrownBy(
            () ->
                resumeInput(
                    lease,
                    saved(call(DocumentTool.REQUEST.getCode(), ToolCallState.ASKING)),
                    fallback))
        .isInstanceOf(ApprovalRequiredException.class);
  }

  @ParameterizedTest
  @EnumSource(
      value = ToolCallState.class,
      names = {"ASKING", "SUBMITTED"})
  void wrongGoalOrCallIdCannotSupplyAuthority(ToolCallState state) {
    when(approvals.resolutions(lease))
        .thenReturn(
            List.of(
                resolution("call-audit", 0, "applied", receipt()),
                resolution("another-call", 1, "applied", receipt())));
    assertThatThrownBy(
            () -> resumeInput(lease, saved(call(DocumentTool.REQUEST.getCode(), state)), fallback))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void askingAcceptedAuthoritySuppliesConfirmationWithoutPermanentRules() {
    when(approvals.resolutions(lease))
        .thenReturn(List.of(resolution("call-audit", 1, "applied", receipt())));
    var input =
        resumeInput(
            lease, saved(call(DocumentTool.REQUEST.getCode(), ToolCallState.ASKING)), fallback);
    @SuppressWarnings("unchecked")
    var confirmations =
        (List<ConfirmResult>) input.getFirst().getMetadata().get(Msg.METADATA_CONFIRM_RESULTS);
    assertThat(confirmations)
        .singleElement()
        .satisfies(
            result -> {
              assertThat(result.isConfirmed()).isTrue();
              assertThat(result.getToolCall().getId()).isEqualTo("call-audit");
              assertThat(result.getRules()).isNullOrEmpty();
            });
  }

  @Test
  void legacyAskingResumePreservesOriginalCandidateVersionAndDigest() {
    Map<String, Object> frozen =
        Map.of("candidateId", "old-candidate", "candidateVersion", 2, "digest", "old-digest");
    ToolUseBlock asking =
        ToolUseBlock.builder()
            .id("call-audit")
            .name(DocumentTool.REQUEST.getCode())
            .input(frozen)
            .content(com.donts.backend.common.json.JsonUtils.toJson(frozen))
            .state(ToolCallState.ASKING)
            .build();
    when(approvals.resolutions(lease))
        .thenReturn(List.of(resolution("call-audit", 1, "applied", receipt())));
    var input = resumeInput(lease, saved(asking), fallback);
    @SuppressWarnings("unchecked")
    var confirmations =
        (List<ConfirmResult>) input.getFirst().getMetadata().get(Msg.METADATA_CONFIRM_RESULTS);
    assertThat(confirmations)
        .singleElement()
        .satisfies(
            result -> {
              assertThat(result.isConfirmed()).isTrue();
              assertThat(result.getToolCall().getInput()).isEqualTo(frozen);
              assertThat(result.getToolCall().getInput()).doesNotContainKey("candidateRef");
            });
  }

  @Test
  void submittedAcceptedAuthoritySuppliesOnlyMatchedReceipt() {
    when(approvals.resolutions(lease))
        .thenReturn(List.of(resolution("call-audit", 1, "applied", receipt())));
    var input =
        resumeInput(
            lease, saved(call(DocumentTool.REQUEST.getCode(), ToolCallState.SUBMITTED)), fallback);
    assertThat(input)
        .singleElement()
        .satisfies(
            msg -> {
              assertThat(msg.getRole()).isEqualTo(MsgRole.TOOL);
              assertThat(msg.getContentBlocks(ToolResultBlock.class))
                  .singleElement()
                  .satisfies(
                      result -> {
                        assertThat(result.getId()).isEqualTo("call-audit");
                        assertThat(result.getName()).isEqualTo(DocumentTool.REQUEST.getCode());
                        assertThat(result.getOutput().toString()).contains("operation-audit");
                      });
            });
  }

  @Test
  void
      actualSchemaOnlySuspensionLeavesAllowedAndNativeExternalMarkerThenAcceptsMatchedReceiptOnly() {
    var store = new InMemoryAgentStateStore();
    var toolkit = new Toolkit();
    toolkit.registerSchema(
        ToolSchema.builder()
            .name(DocumentTool.REQUEST.getCode())
            .description("controlled product external operation")
            .parameters(Map.of("type", "object", "properties", Map.of()))
            .build());
    var call = call(DocumentTool.REQUEST.getCode(), ToolCallState.PENDING);
    var model =
        model(
            messages ->
                messages.stream().anyMatch(msg -> msg.hasContentBlocks(ToolResultBlock.class))
                    ? answer()
                    : toolResponse(call));
    try (var agent =
        ReActAgent.builder()
            .name("DontsKb")
            .model(model)
            .toolkit(toolkit)
            .stateStore(store)
            .build()) {
      var initial = agent.streamEvents("test", context).collectList().block(Duration.ofSeconds(5));
      assertThat(initial)
          .anyMatch(io.agentscope.core.event.RequireExternalExecutionEvent.class::isInstance);
      var state = store.get("owner", "budget-run", "agent_state", AgentState.class).orElseThrow();
      assertThat(MessageUtils.extractPendingToolCalls(state.getContext(), "DontsKb"))
          .singleElement()
          .extracting(ToolUseBlock::getState)
          .isEqualTo(ToolCallState.ALLOWED);
      var last = MessageUtils.lastAssistantMessage(state.getContext());
      assertThat(last.getMetadata().get(Msg.METADATA_EXTERNAL_EXECUTION_REQUEST_REPLY_ID))
          .isInstanceOf(String.class)
          .asString()
          .isNotBlank();
      when(approvals.resolutions(lease))
          .thenReturn(List.of(resolution("call-audit", 1, "unknown", null)));
      assertThatThrownBy(() -> resumeInput(lease, store, fallback))
          .isInstanceOf(BusinessException.class);
      when(approvals.resolutions(lease))
          .thenReturn(List.of(resolution("call-audit", 1, "applied", receipt())));
      var input = resumeInput(lease, store, fallback);
      assertThat(input)
          .singleElement()
          .satisfies(
              msg ->
                  assertThat(msg.getContentBlocks(ToolResultBlock.class))
                      .singleElement()
                      .extracting(ToolResultBlock::getId)
                      .isEqualTo("call-audit"));
      var resumed = agent.streamEvents(input, context).collectList().block(Duration.ofSeconds(5));
      assertThat(resumed)
          .anyMatch(AgentResultEvent.class::isInstance)
          .noneMatch(io.agentscope.core.event.RequireExternalExecutionEvent.class::isInstance);
    }
  }

  @Test
  void askingCannotCauseSubmittedExternalWriteToBeDispatchedAgain() {
    var asking = call(DocumentTool.REQUEST.getCode(), ToolCallState.ASKING);
    var submitted =
        ToolUseBlock.builder()
            .id("external-already-submitted")
            .name("create_capture_note")
            .input(Map.of())
            .state(ToolCallState.SUBMITTED)
            .build();
    var state =
        AgentState.builder()
            .userId("owner")
            .sessionId("budget-run")
            .context(List.of(new AssistantMessage("DontsKb", asking, submitted)))
            .build();
    var store = new InMemoryAgentStateStore();
    store.save("owner", "budget-run", "agent_state", state);
    when(approvals.resolutions(lease))
        .thenReturn(
            List.of(
                resolution("call-audit", 1, "applied", receipt()),
                resolution("external-already-submitted", 1, "applied", receipt())));
    assertThatThrownBy(() -> resumeInput(lease, store, fallback))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void askingCannotReplayAllowedWriteAlreadyMarkedForExternalExecution() {
    var asking = call(DocumentTool.REQUEST.getCode(), ToolCallState.ASKING);
    var external =
        ToolUseBlock.builder()
            .id("external-already-submitted")
            .name("create_capture_note")
            .input(Map.of())
            .state(ToolCallState.ALLOWED)
            .build();
    var assistant =
        Msg.builder()
            .role(MsgRole.ASSISTANT)
            .name("DontsKb")
            .content(List.of(asking, external))
            .metadata(
                Map.of(Msg.METADATA_EXTERNAL_EXECUTION_REQUEST_REPLY_ID, "external-reply-audit"))
            .build();
    var state =
        AgentState.builder()
            .userId("owner")
            .sessionId("budget-run")
            .context(List.of(assistant))
            .build();
    var store = new InMemoryAgentStateStore();
    store.save("owner", "budget-run", "agent_state", state);
    when(approvals.resolutions(lease))
        .thenReturn(
            List.of(
                resolution("call-audit", 1, "applied", receipt()),
                resolution("external-already-submitted", 1, "applied", receipt())));
    assertThatThrownBy(() -> resumeInput(lease, store, fallback))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void submittedWithoutReceiptCannotResume() {
    when(approvals.resolutions(lease))
        .thenReturn(List.of(resolution("call-audit", 1, "unknown", null)));
    assertThatThrownBy(
            () ->
                resumeInput(
                    lease,
                    saved(call(DocumentTool.REQUEST.getCode(), ToolCallState.SUBMITTED)),
                    fallback))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void missingCheckpointUsesOriginalInput() {
    assertThat(resumeInput(lease, new InMemoryAgentStateStore(), fallback)).isSameAs(fallback);
  }

  private InMemoryAgentStateStore saved(ToolUseBlock call) {
    var store = new InMemoryAgentStateStore();
    var state =
        AgentState.builder()
            .userId("owner")
            .sessionId("budget-run")
            .context(List.of(new AssistantMessage("DontsKb", call)))
            .build();
    store.save("owner", "budget-run", "agent_state", state);
    return store;
  }

  private ToolUseBlock call(String name, ToolCallState state) {
    return ToolUseBlock.builder()
        .id("call-audit")
        .name(name)
        .input(Map.of())
        .content("{}")
        .state(state)
        .build();
  }

  private ProposalResolution resolution(
      String callId, long revision, String status, OperationReceipt receipt) {
    return new ProposalResolution(callId, revision, status, receipt);
  }

  private OperationReceipt receipt() {
    return OperationReceipt.builder()
        .action("create")
        .targetId("document-audit")
        .operationId("operation-audit")
        .revision(1)
        .resultHash("hash-audit")
        .changedBlockIds(List.of())
        .build();
  }

  private static Model model(Function<List<Msg>, ChatResponse> response) {
    return new Model() {
      public String getModelName() {
        return "deterministic-no-network";
      }

      public Flux<ChatResponse> stream(
          List<Msg> messages, List<ToolSchema> tools, GenerateOptions options) {
        return Flux.just(response.apply(messages));
      }
    };
  }

  private static ChatResponse toolResponse(ToolUseBlock call) {
    return ChatResponse.builder().content(List.of(call)).finishReason("tool_calls").build();
  }

  private static ChatResponse answer() {
    return ChatResponse.builder()
        .content(List.of(TextBlock.builder().text("done").build()))
        .finishReason("stop")
        .build();
  }

  @Test
  void approvalCreatedByAResumesWithBWithoutReplayingTheWrite() {
    var state = new InMemoryAgentStateStore();
    var selections = mock(com.donts.backend.agent.application.model.TaskModelSelections.class);
    var factory = mock(com.donts.backend.agent.infrastructure.engine.model.AgentModelFactory.class);
    var a =
        com.donts.backend.agent.application.model.dto.ModelRequestBinding.builder()
            .model(
                new com.donts.backend.agent.application.model.dto.ModelView(
                    "a", "A", "va", true, "responses"))
            .options(com.donts.backend.agent.application.model.dto.ModelExecutionOptions.defaults())
            .remaining(
                new com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining(
                    600000, 128))
            .dispatchAllowed(true)
            .build();
    var b =
        com.donts.backend.agent.application.model.dto.ModelRequestBinding.builder()
            .model(
                new com.donts.backend.agent.application.model.dto.ModelView(
                    "b", "B", "vb", true, "responses"))
            .options(com.donts.backend.agent.application.model.dto.ModelExecutionOptions.defaults())
            .remaining(
                new com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining(
                    600000, 128))
            .dispatchAllowed(true)
            .build();
    when(selections.beginRequest(eq(lease), anyString(), eq(false))).thenReturn(a, b);
    var write = call(DocumentTool.REQUEST.getCode(), ToolCallState.PENDING);
    var aCalls = new AtomicInteger();
    var bCalls = new AtomicInteger();
    var writes = new AtomicInteger();
    when(factory.createBound(eq(a), any()))
        .thenReturn(
            model(
                messages -> {
                  aCalls.incrementAndGet();
                  return toolResponse(write);
                }));
    when(factory.createBound(eq(b), any()))
        .thenReturn(
            model(
                messages -> {
                  bCalls.incrementAndGet();
                  assertThat(
                          messages.stream()
                              .flatMap(msg -> msg.getContentBlocks(ToolResultBlock.class).stream())
                              .map(result -> result.getOutput().toString()))
                      .anySatisfy(
                          result ->
                              assertThat(result)
                                  .contains("document-audit", "operation-audit", "hash-audit"));
                  return answer();
                }));
    var selected =
        new com.donts.backend.agent.infrastructure.engine.model.SelectedTaskModel(
            selections, factory, lease);
    selected.setModelGate(
        new com.donts.backend.agent.infrastructure.execution.task.AgentModelGate());
    var toolkit = new Toolkit();
    toolkit.registerTool(
        new ToolBase(
            ToolBase.builder()
                .name(write.getName())
                .description("controlled write")
                .externalTool(true)
                .inputSchema(Map.of("type", "object", "properties", Map.of()))) {
          @Override
          public Mono<io.agentscope.core.permission.PermissionDecision> checkPermissions(
              Map<String, Object> input,
              io.agentscope.core.permission.PermissionContextState permission) {
            return Mono.just(
                io.agentscope.core.permission.PermissionDecision.ask("product approval"));
          }

          @Override
          public Mono<ToolResultBlock> callAsync(ToolCallParam param) {
            writes.incrementAndGet();
            return Mono.just(ToolResultBlock.text("controlled execution"));
          }
        });
    try (var agent =
        ReActAgent.builder()
            .name("DontsKb")
            .model(selected)
            .toolkit(toolkit)
            .stateStore(state)
            .build()) {
      var initial = agent.streamEvents("test", context).collectList().block(Duration.ofSeconds(5));
      assertThat(initial).anyMatch(RequireUserConfirmEvent.class::isInstance);
      assertThat(writes).hasValue(0);
      when(approvals.resolutions(lease))
          .thenReturn(List.of(resolution("call-audit", 1, "applied", receipt())));
      var input = resumeInput(lease, state, fallback);
      var pendingExternal =
          agent.streamEvents(input, context).collectList().block(Duration.ofSeconds(5));
      assertThat(pendingExternal)
          .anyMatch(io.agentscope.core.event.RequireExternalExecutionEvent.class::isInstance);
      assertThat(writes).hasValue(0);
      var officialReceipt = resumeInput(lease, state, fallback);
      var resumed =
          agent.streamEvents(officialReceipt, context).collectList().block(Duration.ofSeconds(5));
      assertThat(resumed).anyMatch(AgentResultEvent.class::isInstance);
      assertThat(aCalls).hasValue(1);
      assertThat(bCalls).hasValue(1);
      assertThat(writes).hasValue(0);
    }
  }
}
