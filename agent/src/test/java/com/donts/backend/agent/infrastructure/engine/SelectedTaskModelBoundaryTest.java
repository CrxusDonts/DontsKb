package com.donts.backend.agent.infrastructure.engine;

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
import io.agentscope.core.model.Model;
import java.util.List;
import org.junit.jupiter.api.Test;
import reactor.core.publisher.Flux;

class SelectedTaskModelBoundaryTest {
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
}
