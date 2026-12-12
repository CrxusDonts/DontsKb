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
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.infrastructure.engine.TaskExecutionMiddleware;
import com.donts.backend.agent.infrastructure.engine.checkpoint.ApprovalRequiredException;
import com.donts.backend.agent.infrastructure.engine.checkpoint.ApprovalResumption;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import io.agentscope.core.ReActAgent;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.event.AgentResultEvent;
import io.agentscope.core.event.RequireExternalExecutionEvent;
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
    return resumption.input(runLease, state, fallbackMsgs);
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
            eq(AgentToolNames.SEARCH),
            anyString(),
            anyString(),
            anyBoolean(),
            anyBoolean());
    var call = call(AgentToolNames.SEARCH, ToolCallState.PENDING);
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
              eq(AgentToolNames.SEARCH),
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

  @ParameterizedTest
  @EnumSource(
      value = ToolCallState.class,
      names = {"ALLOWED", "FINISHED"})
  void uncertainDispatchStateCannotBecomeExternalReceiptOrBlindReplay(ToolCallState state) {
    when(approvals.resolutions(lease))
        .thenReturn(List.of(resolution("call-audit", 1, "applied", receipt())));
    assertThatThrownBy(
            () -> resumeInput(lease, saved(call(AgentToolNames.WRITE_DOC, state)), fallback))
        .isInstanceOf(BusinessException.class);
  }

  @ParameterizedTest
  @ValueSource(strings = {"pending", "executing"})
  void submittedUnresolvedAuthorityStaysPaused(String status) {
    when(approvals.resolutions(lease))
        .thenReturn(List.of(resolution("call-audit", 1, status, null)));
    assertThatThrownBy(
            () ->
                resumeInput(
                    lease,
                    saved(call(AgentToolNames.WRITE_DOC, ToolCallState.SUBMITTED)),
                    fallback))
        .isInstanceOf(ApprovalRequiredException.class);
  }

  @Test
  void wrongGoalOrCallIdCannotSupplyAuthority() {
    when(approvals.resolutions(lease))
        .thenReturn(
            List.of(
                resolution("call-audit", 0, "applied", receipt()),
                resolution("another-call", 1, "applied", receipt())));
    assertThatThrownBy(
            () ->
                resumeInput(
                    lease,
                    saved(call(AgentToolNames.WRITE_DOC, ToolCallState.SUBMITTED)),
                    fallback))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void submittedAcceptedAuthoritySuppliesOnlyMatchedReceipt() {
    when(approvals.resolutions(lease))
        .thenReturn(List.of(resolution("call-audit", 1, "applied", receipt())));
    var input =
        resumeInput(
            lease, saved(call(AgentToolNames.WRITE_DOC, ToolCallState.SUBMITTED)), fallback);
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
                        assertThat(result.getName()).isEqualTo(AgentToolNames.WRITE_DOC);
                        assertThat(result.getOutput().toString()).contains("operation-audit");
                      });
            });
  }

  @Test
  void toolSuspendExceptionPausesInOneHopAndResumesWithMatchedReceiptOnly() {
    var store = new InMemoryAgentStateStore();
    var toolkit = new Toolkit();
    var calls = new AtomicInteger();
    toolkit.registerTool(
        new ToolBase(
            ToolBase.builder()
                .name(AgentToolNames.WRITE_DOC)
                .description("controlled write via ToolSuspendException")
                .inputSchema(Map.of("type", "object", "properties", Map.of()))) {
          @Override
          public Mono<ToolResultBlock> callAsync(ToolCallParam param) {
            calls.incrementAndGet();
            return Mono.error(new ToolSuspendException("awaiting_approval"));
          }
        });
    var call = call(AgentToolNames.WRITE_DOC, ToolCallState.PENDING);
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
      assertThat(initial).anyMatch(RequireExternalExecutionEvent.class::isInstance);
      assertThat(calls).hasValue(1);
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
          .noneMatch(RequireExternalExecutionEvent.class::isInstance);
      assertThat(calls).hasValue(1);
    }
  }

  @Test
  void submittedWithoutReceiptCannotResume() {
    when(approvals.resolutions(lease))
        .thenReturn(List.of(resolution("call-audit", 1, "unknown", null)));
    assertThatThrownBy(
            () ->
                resumeInput(
                    lease,
                    saved(call(AgentToolNames.WRITE_DOC, ToolCallState.SUBMITTED)),
                    fallback))
        .isInstanceOf(BusinessException.class);
  }

  @Test
  void missingCheckpointUsesOriginalInput() {
    assertThat(resumeInput(lease, new InMemoryAgentStateStore(), fallback)).isSameAs(fallback);
  }

  @Test
  void approvalCreatedByAResumesWithBInOneHopWithoutReplayingTheWrite() {
    var state = new InMemoryAgentStateStore();
    var selections = mock(com.donts.backend.agent.application.model.TaskModelSelections.class);
    var factory = mock(com.donts.backend.agent.infrastructure.engine.model.AgentModelFactory.class);
    var a =
        com.donts.backend.agent.application.model.dto.ModelRequestBinding.builder()
            .model(
                new com.donts.backend.agent.application.model.dto.ModelView(
                    "a", "A", "va", true, "responses"))
            .options(com.donts.backend.agent.application.model.dto.ModelExecutionOptions.defaults())
            .remaining(new ExecutionBudgetRemaining(600000, 128))
            .dispatchAllowed(true)
            .build();
    var b =
        com.donts.backend.agent.application.model.dto.ModelRequestBinding.builder()
            .model(
                new com.donts.backend.agent.application.model.dto.ModelView(
                    "b", "B", "vb", true, "responses"))
            .options(com.donts.backend.agent.application.model.dto.ModelExecutionOptions.defaults())
            .remaining(new ExecutionBudgetRemaining(600000, 128))
            .dispatchAllowed(true)
            .build();
    when(selections.beginRequest(eq(lease), anyString(), eq(false))).thenReturn(a, b);
    var write = call(AgentToolNames.WRITE_DOC, ToolCallState.PENDING);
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
                .inputSchema(Map.of("type", "object", "properties", Map.of()))) {
          @Override
          public Mono<ToolResultBlock> callAsync(ToolCallParam param) {
            writes.incrementAndGet();
            return Mono.error(new ToolSuspendException("awaiting_approval"));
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
      assertThat(initial).anyMatch(RequireExternalExecutionEvent.class::isInstance);
      assertThat(writes).hasValue(1);
      when(approvals.resolutions(lease))
          .thenReturn(List.of(resolution("call-audit", 1, "applied", receipt())));
      var officialReceipt = resumeInput(lease, state, fallback);
      var resumed =
          agent.streamEvents(officialReceipt, context).collectList().block(Duration.ofSeconds(5));
      assertThat(resumed).anyMatch(AgentResultEvent.class::isInstance);
      assertThat(aCalls).hasValue(1);
      assertThat(bCalls).hasValue(1);
      assertThat(writes).hasValue(1);
    }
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
    return ProposalResolution.builder()
        .proposalId("p-" + callId)
        .callId(callId)
        .goalRevision(revision)
        .status(status)
        .receipt(receipt)
        .build();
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
}
