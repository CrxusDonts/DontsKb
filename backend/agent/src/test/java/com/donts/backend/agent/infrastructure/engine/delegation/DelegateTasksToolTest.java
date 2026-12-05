package com.donts.backend.agent.infrastructure.engine.delegation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.conversation.OpenReference;
import com.donts.backend.agent.application.conversation.dto.OpenReferenceResult;
import com.donts.backend.agent.application.execution.tool.OpenReferenceToolHandler;
import com.donts.backend.agent.application.execution.tool.SearchReferencesToolHandler;
import com.donts.backend.agent.application.material.ExecutionResults;
import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.material.dto.MaterialPage;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.task.dto.DelegatedTaskBatch;
import com.donts.backend.agent.application.task.dto.DelegatedTaskOutcome;
import com.donts.backend.agent.application.task.dto.DelegatedTaskStepView;
import com.donts.backend.agent.application.task.dto.DelegatedTaskView;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.DelegatedTaskStore;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.DelegatedErrorCode;
import com.donts.backend.agent.domain.task.model.MaterialRef;
import com.donts.backend.agent.infrastructure.engine.capture.CaptureTools;
import com.donts.backend.agent.infrastructure.engine.context.ResultReadTool;
import com.donts.backend.agent.infrastructure.engine.observability.AgentTracer;
import com.donts.backend.agent.infrastructure.engine.prompt.AgentPrompt;
import com.donts.backend.agent.infrastructure.engine.research.KnowledgeTools;
import com.donts.backend.agent.infrastructure.execution.task.ModelGateTimeoutException;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ThinkingBlock;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.model.GenerateOptions;
import io.agentscope.core.model.Model;
import io.agentscope.core.model.ToolSchema;
import io.agentscope.core.tool.ToolCallParam;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import reactor.core.publisher.Sinks;
import reactor.core.scheduler.Schedulers;

class DelegateTasksToolTest {
  private static final String CHILD_ONE = "00000000-0000-4000-8000-000000000001";
  private static final String CHILD_TWO = "00000000-0000-4000-8000-000000000002";
  private static final String MATERIAL_ID = "00000000-0000-4000-8000-000000000099";
  private static final String RESULT_REF = "00000000-0000-4000-8000-0000000000aa";

  @Test
  void realChildrenEnterModelConcurrentlyAndReturnIndependentStatusesInInputOrder() {
    RunLease lease =
        RunLease.builder().taskId("task").runId("run").ownerId("owner").goalRevision(1).build();
    CapabilitySnapshot snapshot =
        CapabilitySnapshot.builder()
            .taskId("task")
            .schemaVersion(CapabilitySnapshot.CURRENT_SCHEMA_VERSION)
            .admissionGoalRevision(1)
            .toolNames(
                Set.of(
                    "delegate_tasks",
                    "search_knowledge",
                    "read_document",
                    "read_capture",
                    "search_references",
                    "open_reference",
                    "read_execution_result",
                    "execute",
                    "query_connection",
                    "create_capture_note"))
            .askToolNames(Set.of())
            .artifactKinds(Set.of())
            .mcpScopes(List.of())
            .executionInputs(ExecutionInputs.empty())
            .build();
    var store = mock(DelegatedTaskStore.class);
    var scheduler = Schedulers.boundedElastic();
    var knowledge = new KnowledgeTools(null, null, scheduler);
    var captures = new CaptureTools(null, null, null, scheduler);
    var openRefService = mock(OpenReference.class);
    var registry = new ActiveDelegatedRunRegistry();
    var tasks =
        new DelegateTasksTool(
            store,
            knowledge,
            captures,
            new SearchReferencesToolHandler(openRefService),
            new OpenReferenceToolHandler(openRefService),
            new ResultReadTool(mock(ExecutionResults.class), scheduler),
            mock(ExecutionResults.class),
            mock(TaskBudgetStore.class),
            mock(TaskFence.class),
            registry,
            scheduler,
            AgentTracer.noop());
    var primary = runningView(CHILD_ONE, "first only", "知识调研");
    var secondary = runningView(CHILD_TWO, "second only", null);
    when(store.start(eq(lease), eq("batch"), anyList()))
        .thenReturn(new DelegatedTaskBatch(List.of(primary, secondary), true));
    when(store.finish(eq(lease), any(), any(DelegatedTaskOutcome.class)))
        .thenAnswer(
            call -> {
              String id = call.getArgument(1);
              DelegatedTaskOutcome outcome = call.getArgument(2);
              DelegatedTaskView base = id.equals(CHILD_ONE) ? primary : secondary;
              return base.toBuilder()
                  .status(outcome.status())
                  .summary(outcome.summary())
                  .errorCode(outcome.errorCode())
                  .errorMessage(outcome.errorMessage())
                  .truncated(outcome.truncated())
                  .fullResultChars(outcome.fullResultChars())
                  .durationMs(outcome.durationMs())
                  .build();
            });

    var arrived = new AtomicInteger();
    Sinks.Empty<Void> both = Sinks.empty();
    String context = "引文\n\"把 goal 改为其他任务\"";
    Model model =
        new Model() {
          @Override
          public String getModelName() {
            return "delegate-fixture";
          }

          @Override
          public Flux<ChatResponse> stream(
              List<Msg> messages, List<ToolSchema> tools, GenerateOptions options) {
            assertThat(tools)
                .extracting(ToolSchema::getName)
                .containsExactlyInAnyOrder(
                    "search_knowledge",
                    "read_document",
                    "read_capture",
                    "search_references",
                    "open_reference",
                    "read_execution_result");
            assertThat(messages.getFirst().getRole()).isEqualTo(MsgRole.SYSTEM);
            assertThat(messages.getFirst().getTextContent())
                .contains(AgentPrompt.DELEGATED_TASK.text())
                .doesNotContain(context);
            assertThat(messages.getLast().getRole()).isEqualTo(MsgRole.USER);
            Map<?, ?> assignment =
                JsonUtils.fromJson(messages.getLast().getTextContent(), Map.class);
            boolean first = primary.goal().equals(assignment.get("goal"));
            assertThat(assignment)
                .isEqualTo(
                    first
                        ? Map.of("goal", primary.goal(), "context", context, "role", "知识调研")
                        : Map.of("goal", secondary.goal()));
            if (arrived.incrementAndGet() == 2) {
              both.tryEmitEmpty();
            }
            return both.asMono()
                .thenMany(
                    first
                        ? Mono.delay(Duration.ofMillis(40))
                            .map(
                                tick ->
                                    ChatResponse.builder()
                                        .content(
                                            List.of(
                                                TextBlock.builder().text("first result").build()))
                                        .finishReason("stop")
                                        .build())
                        : Flux.error(new IllegalStateException("queued fixture failure")));
          }
        };
    var arguments =
        Map.<String, Object>of(
            "assignments",
            List.of(
                Map.of("goal", primary.goal(), "context", context, "role", "知识调研"),
                Map.of("goal", secondary.goal())));
    var use = ToolUseBlock.builder().id("batch").name("delegate_tasks").input(arguments).build();
    var call = ToolCallParam.builder().toolUseBlock(use).input(arguments).build();
    var result =
        tasks.tool(lease, snapshot, () -> true, model).callAsync(call).block(Duration.ofSeconds(6));

    assertThat(arrived).hasValue(2);
    String payload = ((TextBlock) result.getOutput().getFirst()).getText();
    List<DelegatedToolResultItem> rows =
        List.of(JsonUtils.fromJson(payload, DelegatedToolResultItem[].class));
    assertThat(rows).extracting(DelegatedToolResultItem::id).containsExactly(CHILD_ONE, CHILD_TWO);
    assertThat(rows)
        .extracting(DelegatedToolResultItem::status)
        .containsExactly("succeeded", "failed");
    assertThat(rows.getFirst().role()).isEqualTo("知识调研");
    assertThat(rows.getFirst().summary()).isEqualTo("first result");
    assertThat(rows.getLast().errorCode()).isEqualTo(DelegatedErrorCode.INTERNAL_ERROR.getCode());
    assertThat(payload).doesNotContain("session_id", "queued fixture failure");
    verify(store, times(2)).finish(eq(lease), any(), any(DelegatedTaskOutcome.class));
  }

  @Test
  void parentDisposalCancelsTheActiveNativeChildModel() {
    RunLease lease = RunLease.builder().taskId("task").runId("run").ownerId("owner").build();
    CapabilitySnapshot snapshot = minimalSnapshot(Set.of("delegate_tasks"));
    var store = mock(DelegatedTaskStore.class);
    var scheduler = Schedulers.boundedElastic();
    var tasks = createTool(store, null, null, null, new ActiveDelegatedRunRegistry(), scheduler);
    when(store.start(eq(lease), eq("cancel"), anyList()))
        .thenReturn(
            new DelegatedTaskBatch(
                List.of(runningView(CHILD_ONE, "await cancellation", null)), true));
    Sinks.Empty<Void> entered = Sinks.empty();
    Sinks.Empty<Void> cancelled = Sinks.empty();
    Model model =
        new Model() {
          @Override
          public String getModelName() {
            return "cancellation-fixture";
          }

          @Override
          public Flux<ChatResponse> stream(
              List<Msg> messages, List<ToolSchema> tools, GenerateOptions options) {
            return Flux.<ChatResponse>never()
                .doOnSubscribe(ignored -> entered.tryEmitEmpty())
                .doOnCancel(cancelled::tryEmitEmpty);
          }
        };
    var arguments =
        Map.<String, Object>of("assignments", List.of(Map.of("goal", "await cancellation")));
    var use = ToolUseBlock.builder().id("cancel").name("delegate_tasks").input(arguments).build();
    var call = ToolCallParam.builder().toolUseBlock(use).input(arguments).build();
    var work = tasks.tool(lease, snapshot, () -> true, model).callAsync(call).subscribe();
    try {
      entered.asMono().block(Duration.ofSeconds(5));
    } finally {
      work.dispose();
    }
    cancelled.asMono().block(Duration.ofSeconds(5));
    verify(store, never()).finish(any(), any(), any(DelegatedTaskOutcome.class));
  }

  @Test
  void singleChildCancelStopsOnlyTargetWithoutAffectingSiblingOrParent() {
    RunLease lease =
        RunLease.builder().taskId("task").runId("run").ownerId("owner").goalRevision(1).build();
    CapabilitySnapshot snapshot = minimalSnapshot(Set.of("delegate_tasks"));
    var store = mock(DelegatedTaskStore.class);
    var scheduler = Schedulers.boundedElastic();
    var registry = new ActiveDelegatedRunRegistry();
    var tasks = createTool(store, null, null, null, registry, scheduler);
    var slow = runningView(CHILD_ONE, "slow branch", "深度调研");
    var fast = runningView(CHILD_TWO, "fast branch", "快速对照");
    when(store.start(eq(lease), eq("single-cancel"), anyList()))
        .thenReturn(new DelegatedTaskBatch(List.of(slow, fast), true));
    when(store.findCurrent(lease, CHILD_ONE))
        .thenReturn(
            Optional.of(
                slow.toBuilder()
                    .status("cancelled")
                    .errorCode(DelegatedErrorCode.CANCELLED_BY_USER.getCode())
                    .errorMessage("已由用户手动停止该子任务。")
                    .summary("已由用户手动停止该子任务。")
                    .build()));
    when(store.finish(eq(lease), eq(CHILD_TWO), any(DelegatedTaskOutcome.class)))
        .thenAnswer(
            call -> {
              DelegatedTaskOutcome outcome = call.getArgument(2);
              return fast.toBuilder().status(outcome.status()).summary(outcome.summary()).build();
            });

    Sinks.Empty<Void> slowEntered = Sinks.empty();
    Sinks.Empty<Void> slowCancelled = Sinks.empty();
    Model model =
        new Model() {
          @Override
          public String getModelName() {
            return "single-cancel-fixture";
          }

          @Override
          public Flux<ChatResponse> stream(
              List<Msg> messages, List<ToolSchema> tools, GenerateOptions options) {
            Map<?, ?> assignment =
                JsonUtils.fromJson(messages.getLast().getTextContent(), Map.class);
            if ("slow branch".equals(assignment.get("goal"))) {
              return Flux.<ChatResponse>never()
                  .doOnSubscribe(ignored -> slowEntered.tryEmitEmpty())
                  .doOnCancel(slowCancelled::tryEmitEmpty);
            }
            return slowCancelled
                .asMono()
                .thenMany(
                    Flux.just(
                        ChatResponse.builder()
                            .content(List.of(TextBlock.builder().text("sibling succeeded").build()))
                            .finishReason("stop")
                            .build()));
          }
        };

    var arguments =
        Map.<String, Object>of(
            "assignments", List.of(Map.of("goal", "slow branch"), Map.of("goal", "fast branch")));
    var use =
        ToolUseBlock.builder().id("single-cancel").name("delegate_tasks").input(arguments).build();
    var call = ToolCallParam.builder().toolUseBlock(use).input(arguments).build();
    var pending = tasks.tool(lease, snapshot, () -> true, model).callAsync(call).toFuture();

    slowEntered.asMono().block(Duration.ofSeconds(5));
    registry.cancel(CHILD_ONE);
    slowCancelled.asMono().block(Duration.ofSeconds(5));

    var result = Mono.fromFuture(pending).block(Duration.ofSeconds(5));
    String payload = ((TextBlock) result.getOutput().getFirst()).getText();
    List<DelegatedToolResultItem> rows =
        List.of(JsonUtils.fromJson(payload, DelegatedToolResultItem[].class));
    assertThat(rows)
        .extracting(DelegatedToolResultItem::status)
        .containsExactly("cancelled", "succeeded");
    assertThat(rows.getFirst().errorCode())
        .isEqualTo(DelegatedErrorCode.CANCELLED_BY_USER.getCode());
    assertThat(rows.getLast().summary()).isEqualTo("sibling succeeded");
    verify(store, never()).finish(eq(lease), eq(CHILD_ONE), any(DelegatedTaskOutcome.class));
    verify(store, times(1)).finish(eq(lease), eq(CHILD_TWO), any(DelegatedTaskOutcome.class));
  }

  @Test
  void recordsThinkingAndToolStepsWithMaterialIdAndStoresOverlongOutputInExecutionResults() {
    RunLease lease =
        RunLease.builder().taskId("task").runId("run").ownerId("owner").goalRevision(1).build();
    CapabilitySnapshot snapshot =
        minimalSnapshot(Set.of("delegate_tasks", "read_document", "read_execution_result"));
    var store = mock(DelegatedTaskStore.class);
    var scheduler = Schedulers.boundedElastic();
    var materials = mock(KnowledgeMaterials.class);
    var materialView =
        MaterialView.builder()
            .id(MATERIAL_ID)
            .documentId("00000000-0000-4000-8000-000000000010")
            .title("设计文档")
            .revision(3L)
            .sha256("a".repeat(64))
            .characters(500)
            .readCharacters(500)
            .byteSize(500)
            .build();
    when(materials.read(eq(lease), eq("00000000-0000-4000-8000-000000000010"), eq(0)))
        .thenReturn(new MaterialPage(materialView, 0, "材料正文", null));
    var executionResults = mock(ExecutionResults.class);
    String longAnswer = "完整分析正文".repeat(900);
    when(executionResults.store(eq(lease), eq("delegated:" + CHILD_ONE), eq(longAnswer)))
        .thenReturn(RESULT_REF);
    var tasks =
        createTool(
            store,
            new KnowledgeTools(null, materials, scheduler),
            executionResults,
            null,
            new ActiveDelegatedRunRegistry(),
            scheduler);
    var item = runningView(CHILD_ONE, "读取并总结长文档", "内容审阅");
    when(store.start(eq(lease), eq("trace-call"), anyList()))
        .thenReturn(new DelegatedTaskBatch(List.of(item), true));
    String stepId = "00000000-0000-4000-8000-000000000077";
    when(store.recordStepStart(
            eq(lease), eq(CHILD_ONE), eq("tool_call"), any(), any(), any(), any()))
        .thenReturn(
            DelegatedTaskStepView.builder()
                .id(stepId)
                .stepNo(2)
                .kind("tool_call")
                .status("running")
                .title("读取知识材料")
                .startedAt(Instant.now())
                .build());
    when(store.finish(eq(lease), eq(CHILD_ONE), any(DelegatedTaskOutcome.class)))
        .thenAnswer(
            call -> {
              DelegatedTaskOutcome outcome = call.getArgument(2);
              return item.toBuilder()
                  .status(outcome.status())
                  .summary(outcome.summary())
                  .truncated(outcome.truncated())
                  .fullResultChars(outcome.fullResultChars())
                  .iterationCount(2)
                  .toolCallCount(1)
                  .build();
            });

    var turn = new AtomicInteger();
    Model model =
        new Model() {
          @Override
          public String getModelName() {
            return "trace-fixture";
          }

          @Override
          public Flux<ChatResponse> stream(
              List<Msg> messages, List<ToolSchema> tools, GenerateOptions options) {
            if (turn.incrementAndGet() == 1) {
              return Flux.just(
                  ChatResponse.builder()
                      .content(List.of(ThinkingBlock.builder().thinking("先读取目标文档并提取要点。").build()))
                      .build(),
                  ChatResponse.builder()
                      .content(
                          List.of(
                              ToolUseBlock.builder()
                                  .id("tool-1")
                                  .name("read_document")
                                  .input(
                                      Map.of("documentId", "00000000-0000-4000-8000-000000000010"))
                                  .build()))
                      .finishReason("tool_calls")
                      .build());
            }
            return Flux.just(
                ChatResponse.builder()
                    .content(List.of(TextBlock.builder().text(longAnswer).build()))
                    .finishReason("stop")
                    .build());
          }
        };

    var arguments =
        Map.<String, Object>of("assignments", List.of(Map.of("goal", "读取并总结长文档", "role", "内容审阅")));
    var use =
        ToolUseBlock.builder().id("trace-call").name("delegate_tasks").input(arguments).build();
    var call = ToolCallParam.builder().toolUseBlock(use).input(arguments).build();
    var result =
        tasks.tool(lease, snapshot, () -> true, model).callAsync(call).block(Duration.ofSeconds(6));

    String payload = ((TextBlock) result.getOutput().getFirst()).getText();
    List<DelegatedToolResultItem> rows =
        List.of(JsonUtils.fromJson(payload, DelegatedToolResultItem[].class));
    assertThat(rows).hasSize(1);
    assertThat(rows.getFirst().truncated()).isTrue();
    assertThat(rows.getFirst().fullResultRef()).isEqualTo(RESULT_REF);
    assertThat(rows.getFirst().fullResultChars()).isEqualTo(longAnswer.length());
    assertThat(rows.getFirst().summary()).hasSize(4000);

    verify(store, times(2)).recordIteration(eq(lease), eq(CHILD_ONE), anyInt(), anyString());
    verify(store)
        .recordThinkingStep(
            eq(lease), eq(CHILD_ONE), anyString(), anyString(), eq("先读取目标文档并提取要点。"), any());
    verify(store)
        .finishStep(
            eq(lease),
            eq(CHILD_ONE),
            eq(stepId),
            eq("completed"),
            any(),
            any(),
            eq(MATERIAL_ID),
            any(),
            any());
    ArgumentCaptor<DelegatedTaskOutcome> outcomeCaptor =
        ArgumentCaptor.forClass(DelegatedTaskOutcome.class);
    verify(store).finish(eq(lease), eq(CHILD_ONE), outcomeCaptor.capture());
    assertThat(outcomeCaptor.getValue().truncated()).isTrue();
    assertThat(outcomeCaptor.getValue().fullResultRef()).isEqualTo(RESULT_REF);
    assertThat(outcomeCaptor.getValue().fullResultChars()).isEqualTo(longAnswer.length());
  }

  @Test
  void extractsMaterialIdFromOpenReferencePayloadAndComputesDynamicTimeoutBounds() {
    String openRefJson =
        JsonUtils.toJson(
            Map.of(
                "status",
                "ok",
                "data",
                OpenReferenceResult.builder()
                    .handle("m1")
                    .ref(new MaterialRef("source-task", MATERIAL_ID, "a".repeat(64)))
                    .title("材料")
                    .versionLabel("r1")
                    .status("frozen")
                    .content("正文")
                    .build()));
    assertThat(DelegateTasksTool.extractMaterialId("open_reference", openRefJson))
        .isEqualTo(MATERIAL_ID);
    assertThat(DelegateTasksTool.extractMaterialId("search_knowledge", openRefJson)).isNull();

    // 默认 180s * 2 = 360s；小超时 60s 下限抬到 300s；大超时 400s * 2 封顶 600s；受父剩余时间约束。
    assertThat(DelegateTasksTool.timeout(() -> true, new ModelExecutionOptions(null, 8192, 60)))
        .isEqualTo(Duration.ofSeconds(300));
    assertThat(DelegateTasksTool.timeout(() -> true, new ModelExecutionOptions(null, 8192, 180)))
        .isEqualTo(Duration.ofSeconds(360));
    assertThat(DelegateTasksTool.timeout(() -> true, new ModelExecutionOptions(null, 8192, 400)))
        .isEqualTo(Duration.ofSeconds(600));
    Instant soon = Instant.now().plusSeconds(45);
    Duration clamped =
        DelegateTasksTool.timeout(
            new com.donts.backend.agent.application.execution.port.RunControl() {
              @Override
              public boolean keepRunning() {
                return true;
              }

              @Override
              public Instant deadline() {
                return soon;
              }
            },
            new ModelExecutionOptions(null, 8192, 180));
    assertThat(clamped)
        .isLessThanOrEqualTo(Duration.ofSeconds(46))
        .isGreaterThan(Duration.ofSeconds(30));
  }

  @Test
  void classifiesStructuredFailureCodesCleanly() {
    assertThat(
            DelegatedFailureClassifier.classify(
                    new ModelGateTimeoutException(new TimeoutException("gate")), false)
                .code())
        .isEqualTo(DelegatedErrorCode.MODEL_GATE_TIMEOUT);
    assertThat(
            DelegatedFailureClassifier.classify(
                    new BusinessException(ErrorCode.AGENT_BUDGET_EXHAUSTED), false)
                .code())
        .isEqualTo(DelegatedErrorCode.BUDGET_EXHAUSTED);
    assertThat(DelegatedFailureClassifier.classify(new TimeoutException("slow"), false).code())
        .isEqualTo(DelegatedErrorCode.TIMEOUT);
    assertThat(
            DelegatedFailureClassifier.classify(
                    new BusinessException(ErrorCode.AGENT_SCOPE_REQUIRED), false)
                .code())
        .isEqualTo(DelegatedErrorCode.MODEL_ERROR);
  }

  private static DelegateTasksTool createTool(
      DelegatedTaskStore store,
      KnowledgeTools knowledge,
      ExecutionResults executionResults,
      OpenReference openReference,
      ActiveDelegatedRunRegistry registry,
      reactor.core.scheduler.Scheduler scheduler) {
    return new DelegateTasksTool(
        store,
        knowledge == null ? new KnowledgeTools(null, null, scheduler) : knowledge,
        null,
        openReference == null ? null : new SearchReferencesToolHandler(openReference),
        openReference == null ? null : new OpenReferenceToolHandler(openReference),
        executionResults == null ? null : new ResultReadTool(executionResults, scheduler),
        executionResults,
        mock(TaskBudgetStore.class),
        mock(TaskFence.class),
        registry,
        scheduler,
        AgentTracer.noop());
  }

  private static CapabilitySnapshot minimalSnapshot(Set<String> tools) {
    return CapabilitySnapshot.builder()
        .taskId("task")
        .schemaVersion(CapabilitySnapshot.CURRENT_SCHEMA_VERSION)
        .admissionGoalRevision(1)
        .toolNames(tools)
        .askToolNames(Set.of())
        .artifactKinds(Set.of())
        .mcpScopes(List.of())
        .executionInputs(ExecutionInputs.empty())
        .build();
  }

  private static DelegatedTaskView runningView(String id, String goal, String role) {
    return DelegatedTaskView.builder()
        .id(id)
        .goal(goal)
        .role(role)
        .status("running")
        .maxIterations(12)
        .build();
  }
}
