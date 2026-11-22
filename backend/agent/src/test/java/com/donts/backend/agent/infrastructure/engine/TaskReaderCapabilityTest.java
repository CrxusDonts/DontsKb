package com.donts.backend.agent.infrastructure.engine;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.TaskKind;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.middleware.ActingInput;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import reactor.core.publisher.Flux;
import reactor.core.scheduler.Schedulers;

class TaskReaderCapabilityTest {
  @Test
  void readerRequiresExplicitFrozenCapabilityBeforeDispatchOrCharge() {
    var tasks = mock(TaskStore.class);
    when(tasks.remaining(any()))
        .thenReturn(
            new com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining(
                600_000, 128));
    var lease =
        ExecutionLease.builder()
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
            tasks, lease, () -> true, Schedulers.immediate(), mock(PersonalMemoryStore.class));
    var input =
        new ActingInput(
            List.of(
                ToolUseBlock.builder()
                    .id("call")
                    .name("read_execution_result")
                    .input(Map.of())
                    .build()));
    var dispatch = new AtomicInteger();
    Runnable attempt =
        () ->
            middleware
                .onActing(
                    null,
                    io.agentscope.core.agent.RuntimeContext.empty(),
                    input,
                    ignored -> {
                      dispatch.incrementAndGet();
                      return Flux.empty();
                    })
                .blockLast();
    assertThatThrownBy(attempt::run)
        .isInstanceOf(IllegalStateException.class)
        .hasMessage("Tool ACL denied");
    verifyNoInteractions(tasks);
    middleware.allowResultReader(true);
    assertThatCode(attempt::run).doesNotThrowAnyException();
    assertThat(dispatch).hasValue(1);
    verify(tasks)
        .reserveTool(
            eq(lease),
            eq("read_execution_result"),
            anyString(),
            anyString(),
            anyBoolean(),
            anyBoolean());
  }

  @Test
  void actingNotifiesSkillActivationBeforeDispatchWhenLoadingSkill() {
    var tasks = mock(TaskStore.class);
    var lease =
        ExecutionLease.builder()
            .ownerId("owner")
            .taskId("task")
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
            tasks, lease, () -> true, Schedulers.immediate(), mock(PersonalMemoryStore.class));
    List<String> order = new ArrayList<>();
    middleware.onSkillAccessed(skill -> order.add("activated:" + skill));
    var input =
        new ActingInput(
            List.of(
                ToolUseBlock.builder()
                    .id("call-skill")
                    .name("load_skill_through_path")
                    .input(
                        Map.of(
                            "skillId",
                            "diagram-design_dontskb-agent-skills-v1",
                            "path",
                            "SKILL.md"))
                    .build()));
    middleware
        .onActing(
            null,
            io.agentscope.core.agent.RuntimeContext.empty(),
            input,
            ignored -> {
              order.add("dispatch");
              return Flux.empty();
            })
        .blockLast();
    assertThat(order).containsExactly("activated:diagram-design", "dispatch");
  }
}
