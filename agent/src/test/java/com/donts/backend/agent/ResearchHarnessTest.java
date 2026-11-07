package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.HistoryWindow;
import com.donts.backend.agent.infrastructure.engine.HarnessFactory;
import com.donts.backend.agent.infrastructure.engine.TaskExecutionMiddleware;
import com.donts.backend.agent.infrastructure.engine.research.PlanFilesystem;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.event.AgentResultEvent;
import io.agentscope.core.message.*;
import io.agentscope.core.model.*;
import io.agentscope.core.state.InMemoryAgentStateStore;
import io.agentscope.core.tool.Toolkit;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import reactor.core.publisher.Flux;
import reactor.core.scheduler.Schedulers;

class ResearchHarnessTest {
  @Test
  void nativePlanAndTrustedSkillsExecuteWithoutShellOrHostFilesystem() {
    var tasks = mock(TaskStore.class);
    var lease =
        new ExecutionLease(
            "run",
            "task",
            "conversation",
            "owner",
            "digest",
            1,
            "研究",
            1,
            "model",
            "v1",
            HistoryWindow.freeze(List.of()),
            "research",
            "");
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
            int step = count.incrementAndGet();
            if (step > 1)
              assertThat(messages.toString()).doesNotContain("Error:", "[ERROR]", "denied");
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
            new TaskExecutionMiddleware(tasks, lease, () -> true, Schedulers.immediate()))) {
      var ctx = RuntimeContext.builder().userId("owner").sessionId("run").build();
      var events =
          harness.streamEvents("研究", ctx).collectList().block(java.time.Duration.ofSeconds(10));
      assertThat(events).anyMatch(e -> e instanceof AgentResultEvent);
      for (var event : events)
        if (event instanceof io.agentscope.core.event.ToolResultTextDeltaEvent tool)
          assertThat(tool.getDelta())
              .doesNotContain("Error", "not allowed", "denied", "Permission");
    }
    verify(tasks).plan(lease, "- 核对知识材料");
    verify(tasks).reserveTool(lease, "plan_enter");
    verify(tasks).reserveTool(lease, "plan_write");
  }
}
