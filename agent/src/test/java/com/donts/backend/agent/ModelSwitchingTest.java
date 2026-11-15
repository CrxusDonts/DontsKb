package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.model.TaskModelSelections;
import com.donts.backend.agent.application.model.dto.*;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.infrastructure.engine.model.AgentModelFactory;
import io.agentscope.core.message.Msg;
import io.agentscope.core.model.*;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import reactor.core.publisher.Flux;

class ModelSwitchingTest {
  @Test
  void consecutiveRequestsUseTheBindingChosenAtEachDispatch() throws Exception {
    var selections = mock(TaskModelSelections.class);
    var factory = mock(AgentModelFactory.class);
    var lease =
        ExecutionLease.builder()
            .ownerId("owner")
            .policy(
                com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot.builder()
                    .budgetEpoch(1)
                    .initialOptions(
                        com.donts.backend.agent.application.model.dto.ModelExecutionOptions
                            .defaults())
                    .limits(com.donts.backend.agent.domain.task.model.ExecutionLimits.defaults())
                    .build())
            .build();
    var a =
        currentBinding()
            .model(new ModelView("a", "A", "va", true, "responses"))
            .dispatchAllowed(true)
            .build();
    var b =
        currentBinding()
            .model(new ModelView("b", "B", "vb", true, "responses"))
            .dispatchAllowed(true)
            .build();
    when(selections.beginRequest(eq(lease), anyString(), eq(false))).thenReturn(a, b);
    var modelA = mock(Model.class);
    var modelB = mock(Model.class);
    when(factory.createBound(a)).thenReturn(modelA);
    when(factory.createBound(b)).thenReturn(modelB);
    when(modelA.stream(anyList(), anyList(), any())).thenReturn(Flux.empty());
    when(modelB.stream(anyList(), anyList(), any())).thenReturn(Flux.empty());
    var wrapper =
        new com.donts.backend.agent.infrastructure.engine.model.SelectedTaskModel(
            selections, factory, lease);
    wrapper.setModelGate(
        new com.donts.backend.agent.infrastructure.execution.task.AgentModelGate());
    List<Msg> history =
        List.of(
            Msg.builder()
                .role(io.agentscope.core.message.MsgRole.USER)
                .textContent("hello")
                .build());
    wrapper.stream(history, List.of(), GenerateOptions.builder().build()).collectList().block();
    wrapper.stream(history, List.of(), GenerateOptions.builder().build()).collectList().block();
    verify(modelA).stream(eq(history), anyList(), any());
    verify(modelB).stream(eq(history), anyList(), any());
    assertThat(a.model().version()).isEqualTo("va");
  }

  @Test
  void stripsProviderPrivateReasoningAndPreviousResponseId() {
    var selections = mock(TaskModelSelections.class);
    var factory = mock(AgentModelFactory.class);
    var lease =
        ExecutionLease.builder()
            .ownerId("owner")
            .policy(
                com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot.builder()
                    .budgetEpoch(1)
                    .initialOptions(
                        com.donts.backend.agent.application.model.dto.ModelExecutionOptions
                            .defaults())
                    .limits(com.donts.backend.agent.domain.task.model.ExecutionLimits.defaults())
                    .build())
            .build();
    var binding =
        currentBinding()
            .model(new ModelView("b", "B", "vb", true, "responses"))
            .dispatchAllowed(true)
            .build();
    when(selections.beginRequest(eq(lease), anyString(), eq(false))).thenReturn(binding);
    var target = mock(Model.class);
    when(factory.createBound(binding)).thenReturn(target);
    when(target.stream(anyList(), anyList(), any())).thenReturn(Flux.empty());
    var wrapper =
        new com.donts.backend.agent.infrastructure.engine.model.SelectedTaskModel(
            selections, factory, lease);
    wrapper.setModelGate(
        new com.donts.backend.agent.infrastructure.execution.task.AgentModelGate());
    var thinking =
        io.agentscope.core.message.ThinkingBlock.builder()
            .thinking("private")
            .metadata(java.util.Map.of("openai.reasoning.encrypted_content", "secret"))
            .build();
    var text = io.agentscope.core.message.TextBlock.builder().text("visible").build();
    var message =
        Msg.builder()
            .role(io.agentscope.core.message.MsgRole.ASSISTANT)
            .content(thinking, text)
            .build();
    var options =
        GenerateOptions.builder().additionalBodyParam("previous_response_id", "old").build();
    wrapper.stream(List.of(message), List.of(), options).collectList().block();
    var messagesCaptor = org.mockito.ArgumentCaptor.forClass(List.class);
    var optionsCaptor = org.mockito.ArgumentCaptor.forClass(GenerateOptions.class);
    verify(target).stream(messagesCaptor.capture(), anyList(), optionsCaptor.capture());
    var sent = (Msg) messagesCaptor.getValue().get(0);
    assertThat(sent.hasContentBlocks(io.agentscope.core.message.ThinkingBlock.class)).isFalse();
    assertThat(sent.getTextContent()).contains("visible");
    assertThat(optionsCaptor.getValue().getAdditionalBodyParams())
        .doesNotContainKey("previous_response_id");
  }

  @Test
  void provenSameSourceKeepsPrivateReasoningAndResponseId() {
    var selections = mock(TaskModelSelections.class);
    var factory = mock(AgentModelFactory.class);
    var lease =
        ExecutionLease.builder()
            .ownerId("owner")
            .policy(
                com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot.builder()
                    .budgetEpoch(1)
                    .initialOptions(
                        com.donts.backend.agent.application.model.dto.ModelExecutionOptions
                            .defaults())
                    .limits(com.donts.backend.agent.domain.task.model.ExecutionLimits.defaults())
                    .build())
            .build();
    var binding =
        currentBinding()
            .model(new ModelView("a", "A", "va", true, "responses"))
            .dispatchAllowed(true)
            .build();
    when(selections.beginRequest(eq(lease), anyString(), eq(false))).thenReturn(binding);
    when(selections.allowsPrivateContext(eq(lease), eq(binding), anyString(), any()))
        .thenReturn(true);
    var target = mock(Model.class);
    when(factory.createBound(binding)).thenReturn(target);
    when(target.stream(anyList(), anyList(), any())).thenReturn(Flux.empty());
    var wrapper =
        new com.donts.backend.agent.infrastructure.engine.model.SelectedTaskModel(
            selections, factory, lease);
    wrapper.setModelGate(
        new com.donts.backend.agent.infrastructure.execution.task.AgentModelGate());
    var thinking =
        io.agentscope.core.message.ThinkingBlock.builder()
            .thinking("native")
            .metadata(java.util.Map.of("openai.reasoning.encrypted_content", "opaque"))
            .build();
    var message =
        Msg.builder().role(io.agentscope.core.message.MsgRole.ASSISTANT).content(thinking).build();
    var options =
        GenerateOptions.builder()
            .additionalBodyParam("previous_response_id", "same-source")
            .build();
    wrapper.stream(List.of(message), List.of(), options).collectList().block();
    var messagesCaptor = org.mockito.ArgumentCaptor.forClass(List.class);
    var optionsCaptor = org.mockito.ArgumentCaptor.forClass(GenerateOptions.class);
    verify(target).stream(messagesCaptor.capture(), anyList(), optionsCaptor.capture());
    assertThat(
            ((Msg) messagesCaptor.getValue().get(0))
                .hasContentBlocks(io.agentscope.core.message.ThinkingBlock.class))
        .isTrue();
    assertThat(optionsCaptor.getValue().getAdditionalBodyParams())
        .containsEntry("previous_response_id", "same-source");
  }

  @Test
  void nestedToolResultImageCannotBypassVisionAdmission() {
    var selections = mock(TaskModelSelections.class);
    var factory = mock(AgentModelFactory.class);
    var lease =
        ExecutionLease.builder()
            .ownerId("owner")
            .policy(
                com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot.builder()
                    .budgetEpoch(1)
                    .initialOptions(
                        com.donts.backend.agent.application.model.dto.ModelExecutionOptions
                            .defaults())
                    .limits(com.donts.backend.agent.domain.task.model.ExecutionLimits.defaults())
                    .build())
            .build();
    var binding =
        currentBinding()
            .model(new ModelView("b", "B", "vb", true, "responses"))
            .dispatchAllowed(true)
            .build();
    when(selections.beginRequest(eq(lease), anyString(), eq(false))).thenReturn(binding);
    when(selections.beginRequest(eq(lease), anyString(), eq(true)))
        .thenThrow(
            new com.donts.backend.common.error.BusinessException(
                com.donts.backend.common.error.ErrorCode.AGENT_MODEL_UNAVAILABLE));
    var target = mock(Model.class);
    when(factory.createBound(binding)).thenReturn(target);
    when(target.stream(anyList(), anyList(), any())).thenReturn(Flux.empty());
    var model =
        new com.donts.backend.agent.infrastructure.engine.model.SelectedTaskModel(
            selections, factory, lease);
    model.setModelGate(new com.donts.backend.agent.infrastructure.execution.task.AgentModelGate());
    var image =
        new io.agentscope.core.message.ImageBlock(
            new io.agentscope.core.message.URLSource("https://example.test/figure.png"));
    var result =
        io.agentscope.core.message.ToolResultBlock.builder()
            .id("call")
            .name("read")
            .output(image)
            .build();
    var message =
        Msg.builder().role(io.agentscope.core.message.MsgRole.TOOL).content(result).build();
    assertThatThrownBy(
            () ->
                model.stream(List.of(message), List.of(), GenerateOptions.builder().build())
                    .collectList()
                    .block())
        .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
    verify(factory, never()).createBound(any());
  }

  @Test
  void dataBlockUsedAsImageRequiresVisionCapability() {
    var selections = mock(TaskModelSelections.class);
    var factory = mock(AgentModelFactory.class);
    var lease =
        ExecutionLease.builder()
            .ownerId("owner")
            .policy(
                com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot.builder()
                    .budgetEpoch(1)
                    .initialOptions(
                        com.donts.backend.agent.application.model.dto.ModelExecutionOptions
                            .defaults())
                    .limits(com.donts.backend.agent.domain.task.model.ExecutionLimits.defaults())
                    .build())
            .build();
    var binding =
        currentBinding()
            .model(new ModelView("b", "B", "vb", true, "responses"))
            .dispatchAllowed(true)
            .build();
    when(selections.beginRequest(eq(lease), anyString(), eq(false))).thenReturn(binding);
    when(selections.beginRequest(eq(lease), anyString(), eq(true)))
        .thenThrow(
            new com.donts.backend.common.error.BusinessException(
                com.donts.backend.common.error.ErrorCode.AGENT_MODEL_UNAVAILABLE));
    var target = mock(Model.class);
    when(factory.createBound(binding)).thenReturn(target);
    when(target.stream(anyList(), anyList(), any())).thenReturn(Flux.empty());
    var model =
        new com.donts.backend.agent.infrastructure.engine.model.SelectedTaskModel(
            selections, factory, lease);
    model.setModelGate(new com.donts.backend.agent.infrastructure.execution.task.AgentModelGate());
    var data =
        io.agentscope.core.message.DataBlock.builder()
            .source(new io.agentscope.core.message.URLSource("https://example.test/figure.png"))
            .build();
    var message = Msg.builder().role(io.agentscope.core.message.MsgRole.USER).content(data).build();
    assertThatThrownBy(
            () ->
                model.stream(List.of(message), List.of(), GenerateOptions.builder().build())
                    .collectList()
                    .block())
        .isInstanceOf(com.donts.backend.common.error.BusinessException.class);
  }

  @Test
  void summaryRemainsInStateButIsNotSentWithoutReplayableEncryption() {
    var selections = mock(TaskModelSelections.class);
    var factory = mock(AgentModelFactory.class);
    var lease =
        ExecutionLease.builder()
            .ownerId("owner")
            .policy(
                com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot.builder()
                    .budgetEpoch(1)
                    .initialOptions(
                        com.donts.backend.agent.application.model.dto.ModelExecutionOptions
                            .defaults())
                    .limits(com.donts.backend.agent.domain.task.model.ExecutionLimits.defaults())
                    .build())
            .build();
    var a =
        currentBinding()
            .model(new ModelView("a", "A", "va", true, "responses"))
            .contextSource("source-a")
            .dispatchAllowed(true)
            .build();
    when(selections.beginRequest(eq(lease), anyString(), eq(false))).thenReturn(a, a);
    var target = mock(Model.class);
    when(factory.createBound(a)).thenReturn(target);
    var thinking =
        io.agentscope.core.message.ThinkingBlock.builder().thinking("summary-only").build();
    when(target.stream(anyList(), anyList(), any()))
        .thenReturn(
            Flux.just(ChatResponse.builder().content(List.of(thinking)).build()), Flux.empty());
    var model =
        new com.donts.backend.agent.infrastructure.engine.model.SelectedTaskModel(
            selections, factory, lease);
    model.setModelGate(new com.donts.backend.agent.infrastructure.execution.task.AgentModelGate());
    var first =
        model.stream(
                List.of(
                    Msg.builder()
                        .role(io.agentscope.core.message.MsgRole.USER)
                        .textContent("hello")
                        .build()),
                List.of(),
                GenerateOptions.builder().build())
            .collectList()
            .block();
    var returned = first.getFirst().getContent().getFirst();
    var text = io.agentscope.core.message.TextBlock.builder().text("visible answer").build();
    var tool =
        io.agentscope.core.message.ToolUseBlock.builder()
            .id("call")
            .name("read")
            .input(java.util.Map.of())
            .build();
    var message =
        Msg.builder()
            .role(io.agentscope.core.message.MsgRole.ASSISTANT)
            .content(returned, text, tool)
            .build();
    model.stream(List.of(message), List.of(), GenerateOptions.builder().build())
        .collectList()
        .block();
    var captor = org.mockito.ArgumentCaptor.forClass(List.class);
    verify(target, times(2)).stream(captor.capture(), anyList(), any());
    var outgoing = (Msg) captor.getAllValues().getLast().getFirst();
    assertThat(message.getContent()).contains(returned, text, tool);
    assertThat(outgoing.getContent()).containsExactly(text, tool);
    assertThat(outgoing.hasContentBlocks(io.agentscope.core.message.ThinkingBlock.class)).isFalse();
    verify(selections, never()).rememberPrivateContext(eq(lease), eq(a), eq("reasoning"), any());
  }

  @Test
  void realHarnessUsesSelectedBindingWithoutDoubleReservation() {
    var selections = mock(TaskModelSelections.class);
    var factory = mock(AgentModelFactory.class);
    var tasks = mock(com.donts.backend.agent.application.task.port.TaskExecutionContext.class);
    var memory = mock(com.donts.backend.agent.application.memory.port.PersonalMemoryStore.class);
    when(memory.context("owner")).thenReturn("");
    var lease =
        ExecutionLease.builder()
            .ownerId("owner")
            .policy(
                com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot.builder()
                    .budgetEpoch(1)
                    .initialOptions(
                        com.donts.backend.agent.application.model.dto.ModelExecutionOptions
                            .defaults())
                    .limits(com.donts.backend.agent.domain.task.model.ExecutionLimits.defaults())
                    .build())
            .runId("run")
            .build();
    var binding =
        currentBinding()
            .model(new ModelView("b", "B", "vb", true, "responses"))
            .dispatchAllowed(true)
            .build();
    when(selections.beginRequest(eq(lease), anyString(), eq(false))).thenReturn(binding);
    var target = mock(Model.class);
    when(factory.createBound(binding)).thenReturn(target);
    when(target.stream(anyList(), anyList(), any()))
        .thenReturn(
            Flux.just(
                ChatResponse.builder()
                    .content(
                        List.of(
                            io.agentscope.core.message.TextBlock.builder().text("done").build()))
                    .finishReason("stop")
                    .build()));
    var model =
        new com.donts.backend.agent.infrastructure.engine.model.SelectedTaskModel(
            selections, factory, lease);
    model.setModelGate(new com.donts.backend.agent.infrastructure.execution.task.AgentModelGate());
    var middleware =
        new com.donts.backend.agent.infrastructure.engine.TaskExecutionMiddleware(
            tasks, lease, () -> true, reactor.core.scheduler.Schedulers.immediate(), memory);
    try (var harness =
        com.donts.backend.agent.infrastructure.engine.HarnessFactory.create(
            model, new io.agentscope.core.state.InMemoryAgentStateStore(), middleware)) {
      harness
          .streamEvents(
              "test",
              io.agentscope.core.agent.RuntimeContext.builder()
                  .userId("owner")
                  .sessionId("run")
                  .build())
          .collectList()
          .block(java.time.Duration.ofSeconds(5));
    }
    verify(selections).beginRequest(eq(lease), anyString(), eq(false));
    verify(tasks, never()).reserveModel(any(), anyString(), anyInt());
  }

  @Test
  @SuppressWarnings("unchecked")
  void actualModelBoundaryFoldsOnlyWhenReaderIsInFrozenToolList() throws Exception {
    var store = new ExecutionResultReadTest.MemoryResultStore();
    var assets =
        (org.springframework.beans.factory.ObjectProvider<
                com.donts.backend.asset.api.AssetMaintenanceApi>)
            mock(org.springframework.beans.factory.ObjectProvider.class);
    var results =
        new com.donts.backend.agent.application.material.ExecutionResults(
            store,
            assets,
            java.time.Clock.fixed(
                java.time.Instant.parse("2026-11-15T00:00:00Z"), java.time.ZoneOffset.UTC));
    var projection =
        new com.donts.backend.agent.infrastructure.engine.context.ToolResultProjection(results);
    var selections = mock(TaskModelSelections.class);
    var factory = mock(AgentModelFactory.class);
    var lease =
        ExecutionLease.builder()
            .ownerId("owner")
            .policy(
                com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot.builder()
                    .budgetEpoch(1)
                    .initialOptions(
                        com.donts.backend.agent.application.model.dto.ModelExecutionOptions
                            .defaults())
                    .limits(com.donts.backend.agent.domain.task.model.ExecutionLimits.defaults())
                    .build())
            .taskId("task")
            .goalRevision(1)
            .build();
    var binding =
        currentBinding()
            .model(new ModelView("b", "B", "vb", true, "responses"))
            .dispatchAllowed(true)
            .build();
    when(selections.beginRequest(eq(lease), anyString(), eq(false))).thenReturn(binding);
    var target = mock(Model.class);
    when(factory.createBound(binding)).thenReturn(target);
    when(target.stream(anyList(), anyList(), any())).thenReturn(Flux.empty());
    var model =
        new com.donts.backend.agent.infrastructure.engine.model.SelectedTaskModel(
            selections, factory, lease, projection, true);
    model.setModelGate(new com.donts.backend.agent.infrastructure.execution.task.AgentModelGate());
    String original = "content-".repeat(1200);
    List<Msg> history = new java.util.ArrayList<>();
    for (int i = 0; i < 5; i++) {
      String id = "call-" + i;
      var call =
          io.agentscope.core.message.ToolUseBlock.builder()
              .id(id)
              .name("search_knowledge")
              .input(Map.of())
              .build();
      var result =
          io.agentscope.core.message.ToolResultBlock.builder()
              .id(id)
              .name("search_knowledge")
              .state(io.agentscope.core.message.ToolResultState.SUCCESS)
              .output(io.agentscope.core.message.TextBlock.builder().text(original).build())
              .build();
      history.add(
          Msg.builder().role(io.agentscope.core.message.MsgRole.ASSISTANT).content(call).build());
      history.add(
          Msg.builder().role(io.agentscope.core.message.MsgRole.TOOL).content(result).build());
    }
    var reader = ToolSchema.builder().name("read_execution_result").description("read").build();
    model.stream(history, List.of(reader), GenerateOptions.builder().build()).collectList().block();
    var captor = org.mockito.ArgumentCaptor.forClass(List.class);
    verify(target).stream(captor.capture(), anyList(), any());
    var projected = (List<Msg>) captor.getValue();
    var first =
        projected
            .get(1)
            .getContentBlocks(io.agentscope.core.message.ToolResultBlock.class)
            .getFirst();
    String summary =
        ((io.agentscope.core.message.TextBlock) first.getOutput().getFirst()).getText();
    Map<?, ?> parsed = com.donts.backend.common.json.JsonUtils.fromJson(summary, Map.class);
    assertThat(results.read(lease, String.valueOf(parsed.get("resultRef")), 0, 16384).content())
        .isEqualTo(original);
    reset(target);
    when(target.stream(anyList(), anyList(), any())).thenReturn(Flux.empty());
    model.stream(history, List.of(), GenerateOptions.builder().build()).collectList().block();
    verify(target).stream(eq(history), anyList(), any());
  }

  @Test
  void knownWindowRejectsOversizedProtectedTextBeforeProviderDispatch() {
    var selections = mock(TaskModelSelections.class);
    var factory = mock(AgentModelFactory.class);
    var lease =
        ExecutionLease.builder()
            .ownerId("owner")
            .policy(
                com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot.builder()
                    .budgetEpoch(1)
                    .initialOptions(
                        com.donts.backend.agent.application.model.dto.ModelExecutionOptions
                            .defaults())
                    .limits(com.donts.backend.agent.domain.task.model.ExecutionLimits.defaults())
                    .build())
            .build();
    var binding =
        currentBinding()
            .model(new ModelView("a", "A", "va", true, "responses"))
            .dispatchAllowed(true)
            .build();
    when(selections.beginRequest(eq(lease), anyString(), eq(false))).thenReturn(binding);
    var provider = mock(Model.class);
    when(provider.getContextWindowSize()).thenReturn(100);
    when(factory.createBound(binding)).thenReturn(provider);
    var model =
        new com.donts.backend.agent.infrastructure.engine.model.SelectedTaskModel(
            selections, factory, lease);
    model.setModelGate(new com.donts.backend.agent.infrastructure.execution.task.AgentModelGate());
    var msg =
        Msg.builder()
            .role(io.agentscope.core.message.MsgRole.USER)
            .content(
                io.agentscope.core.message.TextBlock.builder().text("context ".repeat(200)).build())
            .build();
    assertThatThrownBy(
            () ->
                model.stream(List.of(msg), List.of(), GenerateOptions.builder().build())
                    .collectList()
                    .block())
        .isInstanceOf(com.donts.backend.common.error.BusinessException.class)
        .hasMessageContaining("范围");
    verify(provider, never()).stream(any(), any(), any());
  }

  @Test
  void multimodalCapacityIsNotClaimedFromTextEstimate() {
    var selections = mock(TaskModelSelections.class);
    var factory = mock(AgentModelFactory.class);
    var lease =
        ExecutionLease.builder()
            .ownerId("owner")
            .policy(
                com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot.builder()
                    .budgetEpoch(1)
                    .initialOptions(
                        com.donts.backend.agent.application.model.dto.ModelExecutionOptions
                            .defaults())
                    .limits(com.donts.backend.agent.domain.task.model.ExecutionLimits.defaults())
                    .build())
            .build();
    var binding =
        currentBinding()
            .model(new ModelView("a", "A", "va", true, "responses"))
            .dispatchAllowed(true)
            .build();
    when(selections.beginRequest(eq(lease), anyString(), eq(true))).thenReturn(binding);
    var provider = mock(Model.class);
    when(provider.getContextWindowSize()).thenReturn(100);
    when(provider.stream(any(), any(), any())).thenReturn(Flux.empty());
    when(factory.createBound(binding)).thenReturn(provider);
    var model =
        new com.donts.backend.agent.infrastructure.engine.model.SelectedTaskModel(
            selections, factory, lease);
    model.setModelGate(new com.donts.backend.agent.infrastructure.execution.task.AgentModelGate());
    var msg =
        Msg.builder()
            .role(io.agentscope.core.message.MsgRole.USER)
            .content(
                io.agentscope.core.message.TextBlock.builder().text("context ".repeat(200)).build(),
                new io.agentscope.core.message.ImageBlock(
                    new io.agentscope.core.message.URLSource("https://example.test/a.png")))
            .build();
    assertThatCode(
            () ->
                model.stream(List.of(msg), List.of(), GenerateOptions.builder().build())
                    .collectList()
                    .block())
        .doesNotThrowAnyException();
    verify(provider).stream(any(), any(), any());
  }

  @Test
  void selectedOfficialModelUsageRemainsUnknownButTrustedModelStillSettles() {
    var selections = mock(TaskModelSelections.class);
    var factory = mock(AgentModelFactory.class);
    var lease =
        ExecutionLease.builder()
            .ownerId("owner")
            .policy(
                mock(com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot.class))
            .build();
    var binding =
        currentBinding()
            .requestId("request")
            .model(new ModelView("a", "A", "va", true, "responses"))
            .dispatchAllowed(true)
            .build();
    when(selections.beginRequest(eq(lease), anyString(), eq(false))).thenReturn(binding);
    var official =
        mock(io.agentscope.extensions.model.openaiofficial.OpenAIResponsesChatModel.class);
    var trusted = mock(Model.class);
    var usage = ChatUsage.builder().inputTokens(31).outputTokens(17).cachedTokens(5).build();
    var response = ChatResponse.builder().content(List.of()).usage(usage).build();
    when(official.stream(anyList(), anyList(), any())).thenReturn(Flux.just(response));
    when(trusted.stream(anyList(), anyList(), any())).thenReturn(Flux.just(response));
    when(factory.createBound(binding)).thenReturn(official, trusted);
    var wrapper =
        new com.donts.backend.agent.infrastructure.engine.model.SelectedTaskModel(
            selections, factory, lease);
    wrapper.setModelGate(
        new com.donts.backend.agent.infrastructure.execution.task.AgentModelGate());
    wrapper.stream(List.of(), List.of(), GenerateOptions.builder().build()).collectList().block();
    verify(selections, never()).settle(any(), anyString(), any());
    wrapper.stream(List.of(), List.of(), GenerateOptions.builder().build()).collectList().block();
    verify(selections).settle(lease, "request", usage);
  }

  private static ModelRequestBinding.ModelRequestBindingBuilder currentBinding() {
    return ModelRequestBinding.builder()
        .options(
            new com.donts.backend.agent.application.model.dto.ModelExecutionOptions(
                null, 16384, 180))
        .remaining(
            new com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining(600000, 100));
  }
}
