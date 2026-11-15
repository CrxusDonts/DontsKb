package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.TaskKind;
import com.donts.backend.agent.infrastructure.engine.TaskExecutionMiddleware;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.ReActAgent;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.message.*;
import io.agentscope.core.model.*;
import io.agentscope.core.tool.*;
import java.time.Duration;
import java.util.*;
import org.junit.jupiter.api.Test;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Schedulers;

class ToolExecutionTraceTest {
  @Test
  void keepsEachModelResponseAsItsOwnTimelineItem() {
    List<String> trace = new ArrayList<>();
    TaskStore tasks =
        mock(
            TaskStore.class,
            invocation -> {
              if (invocation.getMethod().getName().equals("toolExecution")) {
                trace.add(JsonUtils.toJson(invocation.getArgument(1)));
              }
              return RETURNS_DEFAULTS.answer(invocation);
            });
    when(tasks.remaining(any()))
        .thenReturn(
            new com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining(
                600_000, 128));
    var lease =
        ExecutionLease.builder()
            .ownerId("owner")
            .taskId("task")
            .runId("run")
            .kind(TaskKind.AGENT)
            .policy(
                com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot.builder()
                    .ownerId("owner")
                    .taskId("task")
                    .budgetEpoch(1)
                    .limits(com.donts.backend.agent.domain.task.model.ExecutionLimits.defaults())
                    .modelId("model")
                    .modelVersion("v1")
                    .initialOptions(
                        com.donts.backend.agent.application.model.dto.ModelExecutionOptions
                            .defaults())
                    .build())
            .build();
    var middleware =
        new TaskExecutionMiddleware(
            tasks,
            lease,
            () -> true,
            Schedulers.immediate(),
            org.mockito.Mockito.mock(
                com.donts.backend.agent.application.memory.port.PersonalMemoryStore.class));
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
  @org.junit.jupiter.params.provider.EnumSource(
      value = ToolResultState.class,
      names = {"SUCCESS", "ERROR"})
  void realFrameworkCallPersistsInputAndCorrectionOutputInsteadOfOnlyToolName(
      ToolResultState resultState) {
    List<String> trace = new ArrayList<>();
    TaskStore tasks =
        mock(
            TaskStore.class,
            invocation -> {
              if (invocation.getMethod().getName().equals("toolExecution")) {
                String json = JsonUtils.toJson(invocation.getArgument(1));
                if (json.contains("\"kind\":\"tool\"")) {
                  trace.add(json);
                }
              }
              return RETURNS_DEFAULTS.answer(invocation);
            });
    when(tasks.remaining(any()))
        .thenReturn(
            new com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining(
                600_000, 128));
    var lease =
        ExecutionLease.builder()
            .ownerId("owner")
            .taskId("task")
            .runId("run")
            .goalRevision(1)
            .kind(TaskKind.AGENT)
            .policy(
                com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot.builder()
                    .ownerId("owner")
                    .taskId("task")
                    .budgetEpoch(1)
                    .limits(com.donts.backend.agent.domain.task.model.ExecutionLimits.defaults())
                    .modelId("model")
                    .modelVersion("v1")
                    .initialOptions(
                        com.donts.backend.agent.application.model.dto.ModelExecutionOptions
                            .defaults())
                    .build())
            .build();
    var call =
        ToolUseBlock.builder()
            .id("call-1")
            .name("search_knowledge")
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
                .name("search_knowledge")
                .description("read")
                .readOnly(true)
                .inputSchema(Map.of("type", "object", "properties", Map.of()))) {
          public Mono<ToolResultBlock> callAsync(ToolCallParam input) {
            return Mono.just(
                ToolResultBlock.text(
                        "{\"status\":\"needs_correction\",\"diagnostics\":[{\"path\":\"query\",\"message\":\"更换关键词\"}]}")
                    .withState(resultState));
          }
        });
    var middleware =
        new TaskExecutionMiddleware(
            tasks,
            lease,
            () -> true,
            Schedulers.immediate(),
            org.mockito.Mockito.mock(
                com.donts.backend.agent.application.memory.port.PersonalMemoryStore.class));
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
    assertThat(trace.getLast()).contains("needs_correction", "更换关键词", "durationMillis");
    assertThat(
            ((Map<?, ?>) JsonUtils.fromJson(trace.getLast(), Map.class).get("item")).get("status"))
        .isEqualTo("needs_correction");
  }
}
