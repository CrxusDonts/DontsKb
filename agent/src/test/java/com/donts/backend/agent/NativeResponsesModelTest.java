package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.infrastructure.engine.model.*;
import io.agentscope.core.message.*;
import io.agentscope.core.model.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;
import reactor.core.publisher.*;
import reactor.core.scheduler.Schedulers;

class NativeResponsesModelTest {
  private Model delegate(Flux<ChatResponse> responses, AtomicReference<GenerateOptions> options) {
    return new Model() {
      public String getModelName() {
        return "local";
      }

      public int getContextWindowSize() {
        return 100000;
      }

      public boolean supportsNativeStructuredOutput() {
        return true;
      }

      public boolean supportsNativeStructuredOutputWithTools() {
        return true;
      }

      public Flux<ChatResponse> stream(
          List<Msg> messages, List<ToolSchema> tools, GenerateOptions input) {
        options.set(input);
        return responses;
      }
    };
  }

  @Test
  void allowsNativeSummaryWithoutAllowingStatefulOrHostedOptions() {
    var forwarded = new AtomicReference<GenerateOptions>();
    var nativeModel =
        delegate(
            Flux.just(ChatResponse.builder().content(List.of()).finishReason("completed").build()),
            forwarded);
    var model = new StatelessResponsesModel(nativeModel);
    var summary =
        GenerateOptions.builder().additionalBodyParam("reasoning.summary", "auto").build();
    assertThatCode(() -> model.stream(List.of(), List.of(), summary).blockLast())
        .doesNotThrowAnyException();
    assertThat(forwarded.get().getAdditionalBodyParams())
        .containsEntry("store", false)
        .containsEntry("reasoning.summary", "auto");
    List<Map<String, Object>> unsafeOptions =
        List.of(
            Map.of("store", true),
            Map.of("previous_response_id", "r"),
            Map.of("tools", List.of()),
            Map.of("reasoning.summary", "invalid"));
    for (var params : unsafeOptions) {
      var unsafe = GenerateOptions.builder().additionalBodyParams(params).build();
      assertThatThrownBy(() -> model.stream(List.of(), List.of(), unsafe).blockLast())
          .isInstanceOf(IllegalStateException.class);
    }
  }

  @Test
  void passesNativeToolArgumentFragmentsBeforeTerminalAndPreservesMetadata() {
    var source = Sinks.many().unicast().<ChatResponse>onBackpressureBuffer();
    var received = new ArrayList<ChatResponse>();
    var error = new AtomicReference<Throwable>();
    var model = new StatelessResponsesModel(delegate(source.asFlux(), new AtomicReference<>()));
    var subscription =
        model.stream(List.of(), List.of(), null).subscribe(received::add, error::set);
    try {
      var part =
          ToolUseBlock.builder()
              .id("call")
              .name("tool")
              .content("{\"source\":")
              .input(Map.of())
              .build();
      source.tryEmitNext(ChatResponse.builder().content(List.of(part)).build());
      assertThat(received).flatExtracting(ChatResponse::getContent).contains(part);
      var finalPart =
          ToolUseBlock.builder()
              .id("call")
              .name("tool")
              .content("\"diagram\"}")
              .input(Map.of())
              .build();
      source.tryEmitNext(ChatResponse.builder().content(List.of(finalPart)).build());
      source.tryEmitNext(
          ChatResponse.builder()
              .content(List.of())
              .metadata(Map.of("openai.response.id", "r"))
              .finishReason("completed")
              .build());
      assertThat(error.get()).isNull();
      assertThat(received.getLast().getMetadata()).containsEntry("openai.response.id", "r");
      assertThat(received.getLast().getFinishReason()).isEqualTo("tool_calls");
      assertThat(
              received.stream()
                  .flatMap(r -> r.getContent().stream())
                  .filter(ToolUseBlock.class::isInstance))
          .hasSize(2);
    } finally {
      subscription.dispose();
    }
  }

  @Test
  void malformedFinalArgumentsFailBeforeACompletedResponseCanBeConsumed() {
    var part =
        ToolUseBlock.builder().id("call").name("tool").content("{broken").input(Map.of()).build();
    var terminal = ChatResponse.builder().content(List.of()).finishReason("completed").build();
    var model =
        new StatelessResponsesModel(
            delegate(
                Flux.just(ChatResponse.builder().content(List.of(part)).build(), terminal),
                new AtomicReference<>()));
    assertThatThrownBy(() -> model.stream(List.of(), List.of(), null).collectList().block())
        .isInstanceOf(IllegalStateException.class);
  }

  @Test
  void doesNotTurnFinalRawReasoningMetadataIntoAnApparentLiveDelta() {
    var block =
        ThinkingBlock.builder()
            .metadata(
                Map.of(
                    "openai.reasoning.text",
                    "accumulated",
                    "openai.reasoning.encrypted_content",
                    "opaque"))
            .build();
    var response = ChatResponse.builder().content(List.of(block)).finishReason("completed").build();
    var model = new StatelessResponsesModel(delegate(Flux.just(response), new AtomicReference<>()));
    var actual = model.stream(List.of(), List.of(), null).blockLast();
    assertThat(actual.getContent()).containsExactly(block);
    assertThat(((ThinkingBlock) actual.getContent().getFirst()).getThinking()).isNullOrEmpty();
  }

  @Test
  void modelDecoratorsPreserveNativeCapabilities() {
    var base = delegate(Flux.empty(), new AtomicReference<>());
    var scheduler = Schedulers.newBoundedElastic(1, 10, "capability-test");
    try {
      for (var model :
          List.of(
              new StatelessResponsesModel(base),
              new MeteredModel(base, () -> {}, () -> true, scheduler))) {
        assertThat(model.getContextWindowSize()).isEqualTo(100000);
        assertThat(model.supportsNativeStructuredOutput()).isTrue();
        assertThat(model.supportsNativeStructuredOutputWithTools()).isTrue();
      }
    } finally {
      scheduler.dispose();
    }
  }

  @Test
  void perSubscriptionProviderExposesOfficialCapabilitiesWithoutOpeningANetworkScope() {
    var configured = GenerateOptions.builder().modelName("local").build();
    var provider =
        new ResponsesProvider(
            configured,
            () -> {
              throw new AssertionError("no HTTP for capabilities");
            },
            ignored -> {});
    assertThat(provider.supportsNativeStructuredOutput()).isTrue();
    assertThat(provider.supportsNativeStructuredOutputWithTools()).isTrue();
  }

  @Test
  void rejectsNonObjectAndNullFinalArgumentsInsteadOfExecutingEmptyDefaults() {
    for (String json : List.of("null", "[]", "{\"a\":1}garbage", "{\"a\":1}{\"b\":2}")) {
      var part =
          ToolUseBlock.builder().id("call").name("tool").content(json).input(Map.of()).build();
      var terminal = ChatResponse.builder().content(List.of()).finishReason("completed").build();
      var model =
          new StatelessResponsesModel(
              delegate(
                  Flux.just(ChatResponse.builder().content(List.of(part)).build(), terminal),
                  new AtomicReference<>()));
      assertThatThrownBy(() -> model.stream(List.of(), List.of(), null).collectList().block())
          .as(json)
          .isInstanceOf(IllegalStateException.class);
    }
  }
}
