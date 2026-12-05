package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining;
import com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.domain.task.model.ExecutionLimits;
import com.donts.backend.agent.infrastructure.engine.TaskExecutionMiddleware;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.event.AgentEvent;
import io.agentscope.core.middleware.ModelCallInput;
import java.util.List;
import java.util.Set;
import java.util.concurrent.CancellationException;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import reactor.core.publisher.Flux;
import reactor.core.scheduler.Schedulers;

class TaskModelCallTest {
  @Test
  void nativeHookRefreshesMemoryWithoutChangingOriginalInputOrModel() {
    var budgets = mock(TaskBudgetStore.class);
    var memories = mock(PersonalMemoryStore.class);
    var lease = currentLease();
    when(memories.recall(lease, null)).thenReturn("偏好简洁", "");
    when(budgets.remaining(lease)).thenReturn(new ExecutionBudgetRemaining(600000, 128));
    var middleware =
        new TaskExecutionMiddleware(
            budgets,
            mock(ExecutionHistoryStore.class),
            lease,
            currentPolicy(),
            null,
            () -> true,
            Schedulers.immediate(),
            memories,
            Set.of(),
            null);
    var messages =
        List.of(io.agentscope.core.message.Msg.builder().textContent("question").build());
    var model = mock(io.agentscope.core.model.Model.class);
    var input = new ModelCallInput(messages, List.of(), null, model);
    var requests = new java.util.ArrayList<ModelCallInput>();
    var stream =
        middleware.onModelCall(
            null,
            RuntimeContext.builder().build(),
            input,
            next -> {
              requests.add(next);
              return Flux.empty();
            });
    stream.blockLast();
    stream.blockLast();
    assertThat(requests.getFirst().messages().getFirst().getTextContent()).contains("偏好简洁");
    assertThat(requests.getLast().messages()).isSameAs(messages);
    assertThat(requests).allSatisfy(request -> assertThat(request.model()).isSameAs(model));
    assertThat(input.messages()).hasSize(1);
    verify(budgets, times(2)).reserveModel(eq(lease), anyString(), eq(16384));
  }

  @Test
  void nativeHookReservesOncePerSubscriptionBeforeInvokingProvider() {
    var budgets = mock(TaskBudgetStore.class);
    var lease = currentLease();
    when(budgets.remaining(lease)).thenReturn(new ExecutionBudgetRemaining(600000, 128));
    var reservations = new AtomicInteger();
    doAnswer(ignored -> reservations.incrementAndGet())
        .when(budgets)
        .reserveModel(eq(lease), anyString(), eq(16384));
    var middleware =
        new TaskExecutionMiddleware(
            budgets,
            mock(ExecutionHistoryStore.class),
            lease,
            currentPolicy(),
            null,
            () -> true,
            Schedulers.immediate(),
            mock(PersonalMemoryStore.class),
            Set.of(),
            null);
    var input = new ModelCallInput(List.of(), List.of(), null, null);
    var dispatches = new AtomicInteger();
    var stream =
        middleware.onModelCall(
            null,
            RuntimeContext.builder().build(),
            input,
            next -> {
              assertThat(next.messages()).isSameAs(input.messages());
              assertThat(next.model()).isSameAs(input.model());
              assertThat(reservations).hasValue(dispatches.get() + 1);
              dispatches.incrementAndGet();
              return Flux.<AgentEvent>empty();
            });
    assertThat(reservations).hasValue(0);
    stream.blockLast();
    stream.blockLast();
    assertThat(dispatches).hasValue(2);
    verify(budgets, times(2)).reserveModel(eq(lease), anyString(), eq(16384));
  }

  @Test
  void revokedExecutionNeverReservesOrInvokesProvider() {
    var budgets = mock(TaskBudgetStore.class);
    var lease = currentLease();
    var middleware =
        new TaskExecutionMiddleware(
            budgets,
            mock(ExecutionHistoryStore.class),
            lease,
            currentPolicy(),
            null,
            () -> false,
            Schedulers.immediate(),
            mock(PersonalMemoryStore.class),
            Set.of(),
            null);
    var dispatches = new AtomicInteger();
    var input = new ModelCallInput(List.of(), List.of(), null, null);
    assertThatThrownBy(
            () ->
                middleware
                    .onModelCall(
                        null,
                        RuntimeContext.builder().build(),
                        input,
                        next -> {
                          dispatches.incrementAndGet();
                          return Flux.empty();
                        })
                    .blockLast())
        .isInstanceOf(CancellationException.class);
    verifyNoInteractions(budgets);
    assertThat(dispatches).hasValue(0);
  }

  @Test
  void exhaustedBudgetNeverInvokesProvider() {
    var budgets = mock(TaskBudgetStore.class);
    var lease = currentLease();
    when(budgets.remaining(lease)).thenReturn(new ExecutionBudgetRemaining(600000, 128));
    var failure = new IllegalStateException("budget exhausted");
    doThrow(failure).when(budgets).reserveModel(eq(lease), anyString(), eq(16384));
    var middleware =
        new TaskExecutionMiddleware(
            budgets,
            mock(ExecutionHistoryStore.class),
            lease,
            currentPolicy(),
            null,
            () -> true,
            Schedulers.immediate(),
            mock(PersonalMemoryStore.class),
            Set.of(),
            null);
    var dispatches = new AtomicInteger();
    var input = new ModelCallInput(List.of(), List.of(), null, null);
    assertThatThrownBy(
            () ->
                middleware
                    .onModelCall(
                        null,
                        RuntimeContext.builder().build(),
                        input,
                        next -> {
                          dispatches.incrementAndGet();
                          return Flux.empty();
                        })
                    .blockLast())
        .isSameAs(failure);
    assertThat(dispatches).hasValue(0);
  }

  @Test
  void missingPolicyCannotDispatchModelOrReserveLegacyBudget() {
    var budgets = mock(TaskBudgetStore.class);
    var lease = currentLease();
    var middleware =
        new TaskExecutionMiddleware(
            budgets,
            mock(ExecutionHistoryStore.class),
            lease,
            null,
            null,
            () -> true,
            Schedulers.immediate(),
            mock(PersonalMemoryStore.class),
            Set.of(),
            null);
    var dispatches = new AtomicInteger();
    assertThatThrownBy(
            () ->
                middleware
                    .onModelCall(
                        null,
                        RuntimeContext.builder().build(),
                        new ModelCallInput(List.of(), List.of(), null, null),
                        next -> {
                          dispatches.incrementAndGet();
                          return Flux.empty();
                        })
                    .blockLast())
        .isInstanceOf(IllegalStateException.class);
    assertThat(dispatches).hasValue(0);
    verifyNoInteractions(budgets);
  }

  private RunLease currentLease() {
    return RunLease.builder().taskId("task").ownerId("owner").build();
  }

  private ExecutionPolicySnapshot currentPolicy() {
    return ExecutionPolicySnapshot.builder()
        .ownerId("owner")
        .taskId("task")
        .budgetEpoch(1)
        .limits(ExecutionLimits.defaults())
        .modelId("m")
        .modelVersion("v")
        .initialOptions(ModelExecutionOptions.defaults())
        .build();
  }
}
