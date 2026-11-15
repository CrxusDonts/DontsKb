package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.infrastructure.engine.TaskExecutionMiddleware;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.event.AgentEvent;
import io.agentscope.core.middleware.ModelCallInput;
import java.util.List;
import java.util.concurrent.CancellationException;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import reactor.core.publisher.Flux;
import reactor.core.scheduler.Schedulers;

class TaskModelCallTest {
  @Test
  void nativeHookRefreshesMemoryWithoutChangingOriginalInputOrModel() {
    var tasks = mock(TaskStore.class);
    var memories = mock(com.donts.backend.agent.application.memory.port.PersonalMemoryStore.class);
    when(memories.context("owner")).thenReturn("偏好简洁", "");
    var lease = currentLease();
    when(tasks.remaining(lease))
        .thenReturn(
            new com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining(600000, 128));
    var middleware =
        new TaskExecutionMiddleware(tasks, lease, () -> true, Schedulers.immediate(), memories);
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
    verify(tasks, times(2)).reserveModel(eq(lease), anyString(), eq(16384));
  }

  @Test
  void nativeHookReservesOncePerSubscriptionBeforeInvokingProvider() {
    var tasks = mock(TaskStore.class);
    var lease = currentLease();
    when(tasks.remaining(lease))
        .thenReturn(
            new com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining(600000, 128));
    var reservations = new AtomicInteger();
    doAnswer(ignored -> reservations.incrementAndGet())
        .when(tasks)
        .reserveModel(eq(lease), anyString(), eq(16384));
    var middleware =
        new TaskExecutionMiddleware(
            tasks,
            lease,
            () -> true,
            Schedulers.immediate(),
            org.mockito.Mockito.mock(
                com.donts.backend.agent.application.memory.port.PersonalMemoryStore.class));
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
    verify(tasks, times(2)).reserveModel(eq(lease), anyString(), eq(16384));
  }

  @Test
  void revokedExecutionNeverReservesOrInvokesProvider() {
    var tasks = mock(TaskStore.class);
    var lease = ExecutionLease.builder().taskId("task").ownerId("owner").build();
    var middleware =
        new TaskExecutionMiddleware(
            tasks,
            lease,
            () -> false,
            Schedulers.immediate(),
            org.mockito.Mockito.mock(
                com.donts.backend.agent.application.memory.port.PersonalMemoryStore.class));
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
    verifyNoInteractions(tasks);
    assertThat(dispatches).hasValue(0);
  }

  @Test
  void exhaustedBudgetNeverInvokesProvider() {
    var tasks = mock(TaskStore.class);
    var lease = currentLease();
    when(tasks.remaining(lease))
        .thenReturn(
            new com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining(600000, 128));
    var failure = new IllegalStateException("budget exhausted");
    doThrow(failure).when(tasks).reserveModel(eq(lease), anyString(), eq(16384));
    var middleware =
        new TaskExecutionMiddleware(
            tasks,
            lease,
            () -> true,
            Schedulers.immediate(),
            org.mockito.Mockito.mock(
                com.donts.backend.agent.application.memory.port.PersonalMemoryStore.class));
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
    var tasks = mock(TaskStore.class);
    var lease = ExecutionLease.builder().taskId("task").ownerId("owner").build();
    var middleware =
        new TaskExecutionMiddleware(
            tasks,
            lease,
            () -> true,
            Schedulers.immediate(),
            mock(com.donts.backend.agent.application.memory.port.PersonalMemoryStore.class));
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
    verifyNoInteractions(tasks);
  }

  private ExecutionLease currentLease() {
    var policy =
        com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot.builder()
            .ownerId("owner")
            .taskId("task")
            .budgetEpoch(1)
            .limits(com.donts.backend.agent.domain.task.model.ExecutionLimits.defaults())
            .modelId("m")
            .modelVersion("v")
            .initialOptions(
                com.donts.backend.agent.application.model.dto.ModelExecutionOptions.defaults())
            .build();
    return ExecutionLease.builder().taskId("task").ownerId("owner").policy(policy).build();
  }
}
