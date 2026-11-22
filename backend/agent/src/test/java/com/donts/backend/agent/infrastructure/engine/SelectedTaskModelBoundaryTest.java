package com.donts.backend.agent.infrastructure.engine;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.model.TaskModelSelections;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.model.dto.ModelRequestBinding;
import com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.infrastructure.engine.model.AgentModelFactory;
import com.donts.backend.agent.infrastructure.engine.model.SelectedTaskModel;
import com.donts.backend.agent.infrastructure.execution.task.AgentModelGate;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.model.Model;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Hooks;
import reactor.core.publisher.Mono;

class SelectedTaskModelBoundaryTest {
  @Test
  void firstResponseUsesTheBoundTotalDeadlineInsteadOfTheIdleWindow() {
    var selections = mock(TaskModelSelections.class);
    var factory = mock(AgentModelFactory.class);
    var options = mock(ModelExecutionOptions.class);
    when(options.requestDeadline(anyLong())).thenReturn(Duration.ofSeconds(2));
    when(options.idleDeadline(anyLong())).thenReturn(Duration.ofMillis(50));
    when(options.maxOutputTokens()).thenReturn(16384);
    var binding =
        ModelRequestBinding.builder()
            .requestId("delayed-first-response")
            .dispatchAllowed(true)
            .options(options)
            .remaining(new ExecutionBudgetRemaining(600000, 100))
            .build();
    when(selections.beginRequest(any(), anyString(), anyBoolean())).thenReturn(binding);
    var expected = new ChatResponse("response", List.of(), null, null, null);
    var raw = mock(Model.class);
    when(raw.stream(anyList(), any(), any()))
        .thenReturn(Mono.delay(Duration.ofMillis(200)).map(ignored -> expected).flux());
    when(factory.createBound(binding)).thenReturn(raw);
    var model = new SelectedTaskModel(selections, factory, ExecutionLease.builder().build());
    model.setModelGate(new AgentModelGate());
    assertThat(model.stream(List.of(), List.of(), null).collectList().block(Duration.ofSeconds(3)))
        .containsExactly(expected);
  }

  @Test
  void missingSharedGateCannotDispatchOrReserve() {
    var selections = mock(TaskModelSelections.class);
    var factory = mock(AgentModelFactory.class);
    var binding =
        ModelRequestBinding.builder()
            .requestId("request")
            .dispatchAllowed(true)
            .options(new ModelExecutionOptions(null, 16384, 180))
            .remaining(new ExecutionBudgetRemaining(600000, 100))
            .build();
    when(selections.beginRequest(any(), anyString(), anyBoolean())).thenReturn(binding);
    var raw = mock(Model.class);
    when(raw.stream(anyList(), any(), any())).thenReturn(Flux.empty());
    when(factory.createBound(binding)).thenReturn(raw);
    var model = new SelectedTaskModel(selections, factory, ExecutionLease.builder().build());
    assertThrows(
        IllegalStateException.class, () -> model.stream(List.of(), List.of(), null).blockLast());
    verifyNoInteractions(selections, factory);
  }

  @Test
  void incompleteRequestBindingCannotFallBackToAnUnboundedStream() {
    for (boolean missingOptions : List.of(true, false)) {
      var selections = mock(TaskModelSelections.class);
      var factory = mock(AgentModelFactory.class);
      var binding =
          ModelRequestBinding.builder()
              .requestId("request")
              .dispatchAllowed(true)
              .options(missingOptions ? null : new ModelExecutionOptions(null, 16384, 180))
              .remaining(missingOptions ? new ExecutionBudgetRemaining(600000, 100) : null)
              .build();
      when(selections.beginRequest(any(), anyString(), anyBoolean())).thenReturn(binding);
      var raw = mock(Model.class);
      when(raw.stream(anyList(), any(), any())).thenReturn(Flux.empty());
      when(factory.createBound(binding)).thenReturn(raw);
      var model = new SelectedTaskModel(selections, factory, ExecutionLease.builder().build());
      model.setModelGate(new AgentModelGate());
      assertThrows(
          IllegalStateException.class, () -> model.stream(List.of(), List.of(), null).blockLast());
      verifyNoInteractions(factory);
      verify(selections).endRequest(any(), eq("request"));
    }
  }

  @ParameterizedTest
  @EnumSource(
      value = ErrorCode.class,
      names = {"AGENT_LEASE_LOST", "UNAUTHENTICATED"})
  void endRequestLeaseOrSessionLossDuringFinallyDoesNotDropErrors(ErrorCode errorCode) {
    var selections = mock(TaskModelSelections.class);
    var factory = mock(AgentModelFactory.class);
    var binding =
        ModelRequestBinding.builder()
            .requestId("req-lease-loss")
            .dispatchAllowed(true)
            .options(new ModelExecutionOptions(null, 16384, 180))
            .remaining(new ExecutionBudgetRemaining(600000, 100))
            .build();
    when(selections.beginRequest(any(), anyString(), anyBoolean())).thenReturn(binding);
    doThrow(new BusinessException(errorCode))
        .when(selections)
        .endRequest(any(), eq("req-lease-loss"));

    var expected = new ChatResponse("chunk", List.of(), null, null, null);
    var raw = mock(Model.class);
    when(raw.stream(anyList(), any(), any()))
        .thenReturn(Flux.just(expected).concatWith(Flux.never()));
    when(factory.createBound(binding)).thenReturn(raw);

    var model =
        new SelectedTaskModel(
            selections, factory, ExecutionLease.builder().taskId("task-1").build());
    model.setModelGate(new AgentModelGate());

    List<Throwable> dropped = new CopyOnWriteArrayList<>();
    Hooks.onErrorDropped(dropped::add);
    try {
      List<ChatResponse> responses =
          model.stream(List.of(), List.of(), null)
              .take(1)
              .collectList()
              .block(Duration.ofSeconds(2));
      assertThat(responses).containsExactly(expected);
    } finally {
      Hooks.resetOnErrorDropped();
    }
    assertThat(dropped).isEmpty();
    verify(selections).endRequest(any(), eq("req-lease-loss"));
  }
}
