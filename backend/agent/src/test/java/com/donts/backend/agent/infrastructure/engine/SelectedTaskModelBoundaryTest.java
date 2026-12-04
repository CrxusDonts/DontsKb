package com.donts.backend.agent.infrastructure.engine;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.model.TaskModelSelections;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.model.dto.ModelRequestBinding;
import com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.infrastructure.engine.model.AgentModelFactory;
import com.donts.backend.agent.infrastructure.engine.model.SelectedTaskModel;
import com.donts.backend.agent.infrastructure.execution.task.AgentModelGate;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.model.Model;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Hooks;
import reactor.core.publisher.Mono;

class SelectedTaskModelBoundaryTest {
  @Test
  void toolSignatureCanOnlyReturnToItsOriginalModelVersionAfterRestore() {
    var lease = RunLease.builder().build();
    var selections = mock(TaskModelSelections.class);
    var factory = mock(AgentModelFactory.class);
    var original =
        ModelRequestBinding.builder()
            .requestId("r1")
            .contextSource("first")
            .dispatchAllowed(true)
            .options(new ModelExecutionOptions(null, 256, 30))
            .remaining(new ExecutionBudgetRemaining(600000, 100))
            .build();
    var switched =
        ModelRequestBinding.builder()
            .requestId("r2")
            .contextSource("second")
            .dispatchAllowed(true)
            .options(original.options())
            .remaining(original.remaining())
            .build();
    when(selections.beginRequest(eq(lease), anyString(), anyBoolean()))
        .thenReturn(original, original, switched);
    var raw = mock(Model.class);
    when(factory.createBound(any(), any())).thenReturn(raw);
    String field = ToolUseBlock.METADATA_THOUGHT_SIGNATURE;
    var incoming =
        ToolUseBlock.builder()
            .id("tool-id")
            .name("lookup")
            .metadata(Map.of(field, new byte[] {42}))
            .build();
    var restored =
        ToolUseBlock.builder().id("tool-id").name("lookup").metadata(Map.of(field, "Kg==")).build();
    var history = Msg.builder().role(MsgRole.ASSISTANT).content(restored).build();
    var observed = new java.util.ArrayList<ToolUseBlock>();
    when(raw.stream(anyList(), any(), any()))
        .thenAnswer(
            invocation -> {
              List<Msg> msgs = invocation.getArgument(0);
              if (msgs.isEmpty()) {
                return Flux.just(new ChatResponse(null, List.of(incoming), null, null, null));
              }
              observed.add((ToolUseBlock) msgs.getFirst().getContent().getFirst());
              return Flux.empty();
            });
    var model = new SelectedTaskModel(selections, factory, lease);
    model.setModelGate(new AgentModelGate());
    model.stream(List.of(), List.of(), null).blockLast();
    var identity = Map.of("geminiThoughtSignature", "Kg==");
    verify(selections).rememberPrivateContext(lease, original, "reasoning", identity);
    when(selections.allowsPrivateContext(lease, original, "reasoning", identity)).thenReturn(true);
    model.stream(List.of(history), List.of(), null).blockLast();
    model.stream(List.of(history), List.of(), null).blockLast();
    assertThat(observed.getFirst().getMetadata()).containsEntry(field, "Kg==");
    assertThat(observed.getLast().getId()).isEqualTo(restored.getId());
    assertThat(observed.getLast().getMetadata()).doesNotContainKey(field);
  }

  @Test
  void geminiKeepsReservationForCumulativeUsageAndIncompleteStreams() {
    var lease = RunLease.builder().build();
    var selections = mock(TaskModelSelections.class);
    var factory = mock(AgentModelFactory.class);
    var binding =
        ModelRequestBinding.builder()
            .requestId("gemini-usage")
            .contextSource("source")
            .dispatchAllowed(true)
            .options(new ModelExecutionOptions(null, 256, 30))
            .remaining(new ExecutionBudgetRemaining(600000, 100))
            .build();
    when(selections.beginRequest(eq(lease), anyString(), anyBoolean())).thenReturn(binding);
    var raw = mock(io.agentscope.extensions.model.gemini.GeminiChatModel.class);
    when(factory.createBound(eq(binding), any())).thenReturn(raw);
    var firstUsage =
        io.agentscope.core.model.ChatUsage.builder()
            .inputTokens(100)
            .outputTokens(10)
            .cachedTokens(0)
            .reasoningTokens(4)
            .build();
    var finalUsage =
        io.agentscope.core.model.ChatUsage.builder()
            .inputTokens(100)
            .outputTokens(25)
            .cachedTokens(0)
            .reasoningTokens(9)
            .build();
    var first = new ChatResponse("response", List.of(), firstUsage, null, null);
    var completed = new ChatResponse("response", List.of(), finalUsage, null, "STOP");
    var truncated = new ChatResponse("response", List.of(), finalUsage, null, "MAX_TOKENS");
    when(raw.stream(anyList(), any(), any()))
        .thenReturn(
            Flux.just(
                first, completed, new ChatResponse("response", List.of(), finalUsage, null, null)),
            Flux.just(first, truncated),
            Flux.concat(
                Flux.just(first), Flux.error(new IllegalStateException("upstream failed"))));
    var model = new SelectedTaskModel(selections, factory, lease);
    model.setModelGate(new AgentModelGate());
    assertThat(model.stream(List.of(), List.of(), null).collectList().block()).hasSize(3);
    assertThrows(
        IllegalStateException.class,
        () -> model.stream(List.of(), List.of(), null).collectList().block());
    var failure =
        assertThrows(
            IllegalStateException.class,
            () -> model.stream(List.of(), List.of(), null).collectList().block());
    assertThat(failure).hasMessageContaining("upstream failed");
    verify(selections, never()).settle(any(), anyString(), any());
  }

  @Test
  void geminiRejectsEndOfStreamWithoutStopEvenWhenArgumentsAreComplete() {
    var raw = mock(io.agentscope.extensions.model.gemini.GeminiChatModel.class);
    var tool =
        ToolUseBlock.builder()
            .id("write-1")
            .name("write_file")
            .content("{\"path\":\"artifact.html\"}")
            .build();
    when(raw.stream(anyList(), any(), any()))
        .thenReturn(
            Flux.just(new ChatResponse(null, List.of(tool), null, null, null)), Flux.empty());

    var model = selected(raw);
    assertThrows(
        IllegalStateException.class,
        () -> model.stream(List.of(), List.of(), null).collectList().block());
    assertThrows(
        IllegalStateException.class,
        () -> model.stream(List.of(), List.of(), null).collectList().block());
  }

  @Test
  void responsesRejectsIncompleteStatusEvenWithParseableToolOutput() {
    var raw = mock(io.agentscope.extensions.model.openaiofficial.OpenAIResponsesChatModel.class);
    var tool =
        ToolUseBlock.builder()
            .id("write-1")
            .name("write_file")
            .content("{\"path\":\"artifact.html\"}")
            .build();
    var metadata = Map.<String, Object>of("openai.response.incomplete_reason", "max_output_tokens");
    when(raw.stream(anyList(), any(), any()))
        .thenReturn(
            Flux.just(
                new ChatResponse(null, List.of(tool), null, null, null),
                new ChatResponse(null, List.of(), null, metadata, "incomplete")));

    var model = selected(raw);
    var failure =
        assertThrows(
            com.donts.backend.agent.application.execution.dto.IncompleteModelOutputException.class,
            () -> model.stream(List.of(), List.of(), null).collectList().block());
    assertThat(failure.getReason().name()).isEqualTo("MAX_TOKENS");
    assertThat(failure.isToolOutput()).isTrue();
  }

  static SelectedTaskModel selected(Model raw) {
    var selections = mock(TaskModelSelections.class);
    var factory = mock(AgentModelFactory.class);
    var binding =
        ModelRequestBinding.builder()
            .requestId("terminal-test")
            .dispatchAllowed(true)
            .options(new ModelExecutionOptions(null, 256, 30))
            .remaining(new ExecutionBudgetRemaining(600000, 100))
            .build();
    when(selections.beginRequest(any(), anyString(), anyBoolean())).thenReturn(binding);
    when(factory.createBound(eq(binding), any())).thenReturn(raw);
    var model = new SelectedTaskModel(selections, factory, RunLease.builder().build());
    model.setModelGate(new AgentModelGate());
    return model;
  }

  @Test
  void cancellationWrappedAsTransportIoRemainsAnExecutionStop() {
    var raw = mock(Model.class);
    var cancelled = new java.util.concurrent.CancellationException();
    var wrapper = new java.io.IOException("cancelled", cancelled);
    when(raw.stream(anyList(), any(), any())).thenReturn(Flux.error(wrapper));
    var failure =
        assertThrows(
            RuntimeException.class,
            () -> selected(raw).stream(List.of(), List.of(), null).blockLast());
    assertThat(failure).hasRootCause(cancelled);
  }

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
    when(factory.createBound(eq(binding), any())).thenReturn(raw);
    var model = new SelectedTaskModel(selections, factory, RunLease.builder().build());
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
    when(factory.createBound(eq(binding), any())).thenReturn(raw);
    var model = new SelectedTaskModel(selections, factory, RunLease.builder().build());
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
      when(factory.createBound(eq(binding), any())).thenReturn(raw);
      var model = new SelectedTaskModel(selections, factory, RunLease.builder().build());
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
    when(factory.createBound(eq(binding), any())).thenReturn(raw);

    var model =
        new SelectedTaskModel(selections, factory, RunLease.builder().taskId("task-1").build());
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
