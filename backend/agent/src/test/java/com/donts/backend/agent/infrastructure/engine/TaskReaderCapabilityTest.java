package com.donts.backend.agent.infrastructure.engine;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining;
import com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.domain.task.model.ExecutionLimits;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.middleware.ActingInput;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import reactor.core.publisher.Flux;
import reactor.core.scheduler.Schedulers;

class TaskReaderCapabilityTest {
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

  private static CapabilitySnapshot snapshotWith(Set<String> tools) {
    return CapabilitySnapshot.builder()
        .schemaVersion(CapabilitySnapshot.CURRENT_SCHEMA_VERSION)
        .taskId("task")
        .admissionGoalRevision(1)
        .toolNames(tools)
        .askToolNames(Set.of())
        .artifactKinds(Set.of())
        .mcpScopes(List.of())
        .skills(List.of())
        .sandboxEnabled(false)
        .executionInputs(ExecutionInputs.empty())
        .build();
  }

  @Test
  void readerRequiresExplicitFrozenCapabilityBeforeDispatchOrCharge() {
    var budgets = mock(TaskBudgetStore.class);
    var history = mock(ExecutionHistoryStore.class);
    when(budgets.remaining(any())).thenReturn(new ExecutionBudgetRemaining(600_000, 128));
    var lease = RunLease.builder().ownerId("owner").taskId("task").build();
    var policy = defaultPolicy();
    var deniedMiddleware =
        new TaskExecutionMiddleware(
            budgets,
            history,
            lease,
            policy,
            snapshotWith(Set.of("search_knowledge")),
            () -> true,
            Schedulers.immediate(),
            mock(PersonalMemoryStore.class),
            Set.of(),
            null);
    var input =
        new ActingInput(
            List.of(
                ToolUseBlock.builder()
                    .id("call")
                    .name("read_execution_result")
                    .input(Map.of())
                    .build()));
    var dispatch = new AtomicInteger();
    assertThatThrownBy(
            () ->
                deniedMiddleware
                    .onActing(
                        null,
                        io.agentscope.core.agent.RuntimeContext.empty(),
                        input,
                        ignored -> {
                          dispatch.incrementAndGet();
                          return Flux.empty();
                        })
                    .blockLast())
        .isInstanceOf(IllegalStateException.class)
        .hasMessage("Tool ACL denied");
    verifyNoInteractions(budgets);
    var allowedMiddleware =
        new TaskExecutionMiddleware(
            budgets,
            history,
            lease,
            policy,
            snapshotWith(Set.of("search_knowledge", "read_execution_result")),
            () -> true,
            Schedulers.immediate(),
            mock(PersonalMemoryStore.class),
            Set.of(),
            null);
    assertThatCode(
            () ->
                allowedMiddleware
                    .onActing(
                        null,
                        io.agentscope.core.agent.RuntimeContext.empty(),
                        input,
                        ignored -> {
                          dispatch.incrementAndGet();
                          return Flux.empty();
                        })
                    .blockLast())
        .doesNotThrowAnyException();
    assertThat(dispatch).hasValue(1);
    verify(budgets)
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
    var budgets = mock(TaskBudgetStore.class);
    var lease = RunLease.builder().ownerId("owner").taskId("task").build();
    var middleware =
        new TaskExecutionMiddleware(
            budgets,
            mock(ExecutionHistoryStore.class),
            lease,
            defaultPolicy(),
            snapshotWith(Set.of("load_skill_through_path")),
            () -> true,
            Schedulers.immediate(),
            mock(PersonalMemoryStore.class),
            Set.of(),
            null);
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
