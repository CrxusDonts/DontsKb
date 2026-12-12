package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.execution.dto.ExecutionErrorCode;
import com.donts.backend.agent.application.execution.dto.ExecutionItemDetail;
import com.donts.backend.agent.application.execution.dto.ExecutionItemStatus;
import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining;
import com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.domain.task.model.ExecutionLimits;
import com.donts.backend.agent.infrastructure.engine.NativeToolFailure;
import com.donts.backend.agent.infrastructure.engine.TaskExecutionMiddleware;
import com.donts.backend.agent.infrastructure.engine.trace.ToolExecutionTrace;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.ReActAgent;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.message.*;
import io.agentscope.core.middleware.ActingInput;
import io.agentscope.core.model.*;
import io.agentscope.core.tool.*;
import java.time.Duration;
import java.util.*;
import org.junit.jupiter.api.Test;
import reactor.core.Disposable;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Schedulers;

class ToolExecutionTraceTest {
  private static ExecutionPolicySnapshot defaultPolicy() {
    return ExecutionPolicySnapshot.builder()
        .ownerId("owner")
        .taskId("task")
        .budgetEpoch(1)
        .limits(ExecutionLimits.defaults())
        .modelId("model")
        .modelVersion("v1")
        .initialOptions(ModelExecutionOptions.defaults())
        .build();
  }

  @Test
  void keepsEachModelResponseAsItsOwnTimelineItem() {
    List<String> trace = new ArrayList<>();
    TaskBudgetStore budgets = mock(TaskBudgetStore.class);
    ExecutionHistoryStore history =
        mock(
            ExecutionHistoryStore.class,
            invocation -> {
              if (invocation.getMethod().getName().equals("toolExecution")) {
                trace.add(JsonUtils.toJson(invocation.getArgument(1)));
              }
              return RETURNS_DEFAULTS.answer(invocation);
            });
    when(budgets.remaining(any())).thenReturn(new ExecutionBudgetRemaining(600_000, 128));
    var lease = RunLease.builder().ownerId("owner").taskId("task").runId("run").build();
    var middleware =
        new TaskExecutionMiddleware(
            budgets,
            history,
            lease,
            defaultPolicy(),
            CurrentEngineFixtures.snapshot(lease, false, false),
            () -> true,
            Schedulers.immediate(),
            mock(PersonalMemoryStore.class),
            Set.of(),
            null);
    middleware
        .onReasoning(
            null,
            null,
            null,
            ignored ->
                Flux.just(
                    new io.agentscope.core.event.TextBlockDeltaEvent("reply1", "block1", "先检查资料。"),
                    new io.agentscope.core.event.TextBlockDeltaEvent("reply1", "block1", "再准备文章。")))
        .blockLast(Duration.ofSeconds(2));
    assertThat(trace)
        .singleElement()
        .asString()
        .contains("message", "先检查资料。再准备文章。", "final_candidate");
  }

  @org.junit.jupiter.params.ParameterizedTest
  @org.junit.jupiter.params.provider.CsvSource({
    "SUCCESS,,completed,",
    "ERROR,,failed,tool_returned_error",
    "ERROR,ERROR,failed,not_found",
    "ERROR,NEEDS_CORRECTION,needs_correction,invalid_argument"
  })
  void frameworkPersistsDeclaredErrorsWithoutInferringStatusFromContent(
      ToolResultState resultState, NativeToolFailure declared, String status, String code) {
    List<String> trace = new ArrayList<>();
    TaskBudgetStore budgets = mock(TaskBudgetStore.class);
    ExecutionHistoryStore history =
        mock(
            ExecutionHistoryStore.class,
            invocation -> {
              if (invocation.getMethod().getName().equals("toolExecution")) {
                String json = JsonUtils.toJson(invocation.getArgument(1));
                if (json.contains("\"kind\":\"tool\"")) {
                  trace.add(json);
                }
              }
              return RETURNS_DEFAULTS.answer(invocation);
            });
    when(budgets.remaining(any())).thenReturn(new ExecutionBudgetRemaining(600_000, 128));
    var lease =
        RunLease.builder().ownerId("owner").taskId("task").runId("run").goalRevision(1).build();
    var call =
        ToolUseBlock.builder()
            .id("call-1")
            .name("search")
            .input(Map.of("query", "MySQL", "apiKey", "synthetic-secret"))
            .content("{}")
            .build();
    Model model =
        new Model() {
          public String getModelName() {
            return "deterministic";
          }

          public Flux<ChatResponse> stream(
              List<Msg> messages, List<ToolSchema> tools, GenerateOptions options) {
            boolean read =
                messages.stream().anyMatch(m -> m.hasContentBlocks(ToolResultBlock.class));
            return Flux.just(
                ChatResponse.builder()
                    .content(
                        read ? List.of(TextBlock.builder().text("done").build()) : List.of(call))
                    .finishReason(read ? "stop" : "tool_calls")
                    .build());
          }
        };
    var toolkit = new Toolkit();
    toolkit.registerTool(
        new ToolBase(
            ToolBase.builder()
                .name("search")
                .description("read")
                .readOnly(true)
                .inputSchema(Map.of("type", "object", "properties", Map.of()))) {
          public Mono<ToolResultBlock> callAsync(ToolCallParam input) {
            if (declared != null) {
              return Mono.just(declared.result("call-1", "search", code, "更换关键词"));
            }
            return Mono.just(
                ToolResultBlock.text(
                        "{\"status\":\"needs_correction\",\"diagnostics\":[{\"path\":\"query\",\"message\":\"更换关键词\"}]}")
                    .withState(resultState));
          }
        });
    var middleware =
        new TaskExecutionMiddleware(
            budgets,
            history,
            lease,
            defaultPolicy(),
            CurrentEngineFixtures.snapshot(lease, false, false),
            () -> true,
            Schedulers.immediate(),
            mock(PersonalMemoryStore.class),
            Set.of(),
            null);
    try (var agent =
        ReActAgent.builder()
            .name("agent")
            .model(model)
            .toolkit(toolkit)
            .middleware(middleware)
            .build()) {
      agent
          .streamEvents(
              "find", RuntimeContext.builder().userId("owner").sessionId("trace-test").build())
          .blockLast(Duration.ofSeconds(5));
    }
    assertThat(trace).hasSize(2);
    assertThat(trace.getFirst())
        .contains("MySQL", "call-1", "running")
        .doesNotContain("synthetic-secret");
    assertThat(trace.getLast())
        .contains("更换关键词", "durationMillis")
        .doesNotContain("dontskb.errorCode");
    Map<?, ?> item = (Map<?, ?>) JsonUtils.fromJson(trace.getLast(), Map.class).get("item");
    assertThat(item.get("status")).isEqualTo(status);
    assertThat(item.get("errorCode")).isEqualTo(code);
    assertThat(item.get("preview")).isEqualTo("MySQL");
    assertThat(item.get("outputPreview")).isEqualTo("更换关键词");
  }

  @Test
  void writeFileTraceUsesCleanPathPreviewWhilePreservingFullDetailJson() {
    List<ExecutionItemDetail> details = new ArrayList<>();
    ExecutionHistoryStore history =
        mock(
            ExecutionHistoryStore.class,
            invocation -> {
              if (invocation.getMethod().getName().equals("toolExecution")) {
                details.add(invocation.getArgument(1));
              }
              return RETURNS_DEFAULTS.answer(invocation);
            });
    RunLease lease =
        RunLease.builder().ownerId("owner").taskId("task").runId("run").goalRevision(1).build();
    String script = "# -*- coding: utf-8 -*-\n" + "print('architecture diagram')\n".repeat(120);
    ToolUseBlock tool =
        ToolUseBlock.builder()
            .id("call-write-1")
            .name("write_file")
            .input(Map.of("path", "/home/user/workspace/draw_arch.py", "content", script))
            .content("{}")
            .build();
    ToolExecutionTrace trace = new ToolExecutionTrace(history, lease, List.of(tool));
    trace.finishDirect(
        "call-write-1",
        "{\"status\":\"needs_correction\",\"code\":\"syntax_error\",\"message\":\"第 3 行语法错误\"}",
        "TOOL_RETURNED_ERROR");

    assertThat(details).hasSize(2);
    ExecutionItemDetail finished = details.getLast();
    assertThat(finished.item().preview()).isEqualTo("draw_arch.py");
    assertThat(finished.item().outputPreview()).isEqualTo("第 3 行语法错误");
    assertThat(finished.input())
        .contains("/home/user/workspace/draw_arch.py", "# -*- coding: utf-8 -*-");
    assertThat(finished.output()).contains("syntax_error", "第 3 行语法错误");
  }

  @Test
  void actingCancellationMarksUnfinishedCallsInterruptedWithUnconfirmedError() {
    List<ExecutionItemDetail> details = new ArrayList<>();
    TaskBudgetStore budgets = mock(TaskBudgetStore.class);
    ExecutionHistoryStore history =
        mock(
            ExecutionHistoryStore.class,
            invocation -> {
              if (invocation.getMethod().getName().equals("toolExecution")) {
                details.add(invocation.getArgument(1));
              }
              return RETURNS_DEFAULTS.answer(invocation);
            });
    when(budgets.remaining(any())).thenReturn(new ExecutionBudgetRemaining(600_000, 128));
    var lease =
        RunLease.builder().ownerId("owner").taskId("task").runId("run").goalRevision(1).build();
    var middleware =
        new TaskExecutionMiddleware(
            budgets,
            history,
            lease,
            defaultPolicy(),
            CurrentEngineFixtures.snapshot(lease, false, false),
            () -> true,
            Schedulers.immediate(),
            mock(PersonalMemoryStore.class),
            Set.of(),
            null);
    ToolUseBlock tool =
        ToolUseBlock.builder()
            .id("call-cancel-1")
            .name("search")
            .input(Map.of("query", "cancel-test"))
            .content("{}")
            .build();
    RuntimeContext ctx = RuntimeContext.builder().userId("owner").sessionId("run").build();
    Disposable sub =
        middleware
            .onActing(null, ctx, new ActingInput(List.of(tool)), ignored -> Flux.never())
            .subscribe();
    sub.dispose();

    assertThat(details).hasSize(2);
    assertThat(details.getFirst().item().status()).isEqualTo(ExecutionItemStatus.RUNNING.getCode());
    assertThat(details.getLast().item().status())
        .isEqualTo(ExecutionItemStatus.INTERRUPTED.getCode());
    assertThat(details.getLast().item().errorCode())
        .isEqualTo(ExecutionErrorCode.TOOL_EXECUTION_UNCONFIRMED.getCode());
  }

  @Test
  void traceCancelledPreservesFinishedCallsAndIgnoresLeaseOrSessionLoss() {
    List<ExecutionItemDetail> details = new ArrayList<>();
    ExecutionHistoryStore history = mock(ExecutionHistoryStore.class);
    doAnswer(
            inv -> {
              ExecutionItemDetail detail = inv.getArgument(1);
              details.add(detail);
              if (ExecutionItemStatus.INTERRUPTED.getCode().equals(detail.item().status())) {
                throw new BusinessException(ErrorCode.AGENT_LEASE_LOST);
              }
              return null;
            })
        .when(history)
        .toolExecution(any(), any());
    var lease =
        RunLease.builder().ownerId("owner").taskId("task").runId("run").goalRevision(1).build();
    ToolUseBlock doneCall =
        ToolUseBlock.builder()
            .id("call-done")
            .name("search")
            .input(Map.of("query", "ok"))
            .content("{}")
            .build();
    ToolUseBlock openCall =
        ToolUseBlock.builder()
            .id("call-open")
            .name("read_doc")
            .input(Map.of("documentId", "doc-1"))
            .content("{}")
            .build();

    ToolExecutionTrace trace = new ToolExecutionTrace(history, lease, List.of(doneCall, openCall));
    trace.accept(
        new io.agentscope.core.event.ToolResultEndEvent(
            "reply-1", "call-done", "search", ToolResultState.SUCCESS));

    assertThatCode(trace::cancelled).doesNotThrowAnyException();
    assertThat(details)
        .extracting(d -> d.item().callId() + ":" + d.item().status())
        .containsExactly(
            "call-done:running",
            "call-open:running",
            "call-done:completed",
            "call-open:interrupted");

    // Subsequent cancel does not re-persist already finalized calls
    details.clear();
    assertThatCode(trace::cancelled).doesNotThrowAnyException();
    assertThat(details).isEmpty();
  }
}
