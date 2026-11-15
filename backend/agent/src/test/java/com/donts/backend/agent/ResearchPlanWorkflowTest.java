package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;

import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.HistoryWindow;
import com.donts.backend.agent.domain.task.model.TaskKind;
import com.donts.backend.agent.infrastructure.engine.HarnessFactory;
import com.donts.backend.agent.infrastructure.engine.TaskExecutionMiddleware;
import com.donts.backend.agent.infrastructure.engine.research.PlanFilesystem;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.event.AgentResultEvent;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.model.GenerateOptions;
import io.agentscope.core.model.Model;
import io.agentscope.core.model.ToolSchema;
import io.agentscope.core.state.InMemoryAgentStateStore;
import io.agentscope.core.tool.Toolkit;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import reactor.core.publisher.Flux;
import reactor.core.scheduler.Schedulers;

class ResearchPlanWorkflowTest {
  @Test
  void researchPlanPromptsAndResultsNeverAskForUnavailableExit() {
    var tasks = mock(TaskStore.class);
    org.mockito.Mockito.when(tasks.remaining(any()))
        .thenReturn(
            new com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining(
                600_000, 128));
    var lease =
        ExecutionLease.builder()
            .runId("run")
            .taskId("task")
            .conversationId("conversation")
            .ownerId("owner")
            .sessionDigest("digest")
            .fencing(1)
            .goal("研究")
            .goalRevision(1)
            .modelId("model")
            .modelVersion("v1")
            .history(HistoryWindow.freeze(List.of()))
            .kind(TaskKind.RESEARCH)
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
            .previousOutput("")
            .build();
    var count = new AtomicInteger();
    Model model =
        new Model() {
          public String getModelName() {
            return "contract";
          }

          public Flux<ChatResponse> stream(
              List<Msg> messages, List<ToolSchema> tools, GenerateOptions options) {
            assertThat(tools)
                .extracting(ToolSchema::getName)
                .containsExactlyInAnyOrder("plan_enter", "plan_write", "load_skill_through_path");
            assertThat(tools)
                .allSatisfy(
                    tool ->
                        assertThat(tool.getDescription())
                            .doesNotContain("plan_exit", "BUILD mode"));
            int step = count.incrementAndGet();
            if (step > 1)
              assertThat(messages.toString())
                  .doesNotContain(
                      "Error:",
                      "[ERROR]",
                      "denied",
                      "call plan_exit",
                      "(or plan_exit)",
                      "BUILD mode");
            var block =
                step == 1
                    ? ToolUseBlock.builder().id("enter").name("plan_enter").input(Map.of()).build()
                    : step == 2
                        ? ToolUseBlock.builder()
                            .id("plan")
                            .name("plan_write")
                            .input(Map.of("content", "- 核对知识材料"))
                            .content("{\"content\":\"- 核对知识材料\"}")
                            .build()
                        : TextBlock.builder().text("研究回答").build();
            return Flux.just(
                ChatResponse.builder()
                    .content(List.of(block))
                    .finishReason(step < 3 ? "tool_calls" : "stop")
                    .build());
          }
        };
    try (var harness =
        HarnessFactory.research(
            model,
            new InMemoryAgentStateStore(),
            new Toolkit(),
            new PlanFilesystem(tasks, lease),
            new TaskExecutionMiddleware(
                tasks,
                lease,
                () -> true,
                Schedulers.immediate(),
                org.mockito.Mockito.mock(
                    com.donts.backend.agent.application.memory.port.PersonalMemoryStore.class)))) {
      var ctx = RuntimeContext.builder().userId("owner").sessionId("run").build();
      var events =
          harness.streamEvents("研究", ctx).collectList().block(java.time.Duration.ofSeconds(10));
      assertThat(events).anyMatch(e -> e instanceof AgentResultEvent);
      assertThat(harness.isPlanModeActive("owner", "run")).isTrue();
      assertThat(harness.getToolkit().getToolNames())
          .doesNotContain("plan_exit", "write_file", "execute", "prepare_document_edit");
      for (var event : events)
        if (event instanceof io.agentscope.core.event.ToolResultTextDeltaEvent tool)
          assertThat(tool.getDelta())
              .doesNotContain("Error", "not allowed", "denied", "Permission");
    }
    verify(tasks).plan(lease, "- 核对知识材料");
    verify(tasks)
        .reserveTool(
            eq(lease), eq("plan_enter"), anyString(), anyString(), anyBoolean(), anyBoolean());
    verify(tasks)
        .reserveTool(
            eq(lease), eq("plan_write"), anyString(), anyString(), anyBoolean(), anyBoolean());
  }
}
