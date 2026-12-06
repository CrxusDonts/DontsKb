package com.donts.backend.agent.infrastructure.engine.memory;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.memory.dto.*;
import com.donts.backend.agent.application.memory.port.PreferenceAnalysisException;
import com.donts.backend.agent.application.model.ModelProfiles;
import com.donts.backend.agent.application.model.ModelVersions;
import com.donts.backend.agent.application.model.dto.*;
import com.donts.backend.agent.application.model.port.TaskModelSelectionStore;
import com.donts.backend.agent.infrastructure.engine.model.AgentModelFactory;
import com.donts.backend.agent.infrastructure.engine.observability.AgentTracer;
import com.donts.backend.agent.infrastructure.execution.task.AgentModelGate;
import com.donts.backend.common.json.JsonUtils;
import com.sun.net.httpserver.HttpServer;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.model.Model;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicBoolean;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;
import reactor.core.publisher.Flux;

class AgentPreferenceAnalyzerTest {
  private static final String OWNER = "private-owner";
  private static final String CONVERSATION = "private-conversation";
  private static final String MESSAGE = "把我的周报偏好改为先写风险。";
  private static final MemoryReviewSource SOURCE =
      new MemoryReviewSource(
          OWNER,
          CONVERSATION,
          "task-id",
          "message-id",
          Instant.EPOCH,
          MESSAGE + " 用户没有同意把这一段交给分析。");
  private static final String TARGET = "3fdb3b21-cab1-4913-8dcc-3b2211cb27fa";
  private static final PreferenceCandidate EXISTING =
      new PreferenceCandidate(TARGET, 4, "周报", "周报", "以后周报先写进展。");
  private static final String CORRECTION =
      """
      {"suggestions":[{"action":"CORRECT","memoryId":"%s","revision":4,"evidence":{"topic":"周报","scope":"周报","assertion":"先写风险","quote":"把我的周报偏好改为先写风险。"}}]}
      """
          .formatted(TARGET);
  private final TaskModelSelectionStore selections = mock(TaskModelSelectionStore.class);
  private final ModelProfiles profiles = mock(ModelProfiles.class);
  private final AgentModelFactory factory = mock(AgentModelFactory.class);
  private final Model model = mock(Model.class);
  private final AgentModelGate gate = new AgentModelGate();
  private final AgentPreferenceAnalyzer analyzer =
      new AgentPreferenceAnalyzer(selections, profiles, factory, gate, AgentTracer.noop());

  private void bindModel() {
    ModelSelection selection = new ModelSelection("personal", "profile", "v1", 1L, 1);
    when(selections.usedSelection(OWNER, CONVERSATION, SOURCE.taskId(), SOURCE.messageId()))
        .thenReturn(Optional.of(selection));
    when(profiles.resolveForDispatch(OWNER, selection))
        .thenReturn(new ModelView("profile", "model", "v1", true, "responses"));
    when(profiles.optionsForDispatch(OWNER, selection))
        .thenReturn(new ModelExecutionOptions(null, 8000, 180));
    when(factory.create(eq(OWNER), eq("v1"), any())).thenReturn(model);
  }

  private static ChatResponse reply(String text, String finish) {
    return new ChatResponse(
        "response", List.of(TextBlock.builder().text(text).build()), null, Map.of(), finish);
  }

  @Test
  void usesOnlyAuthorizedConversationModelAndProjectsExactlyTheRequiredData() {
    bindModel();
    ArgumentCaptor<List<Msg>> messages = ArgumentCaptor.captor();
    when(model.stream(messages.capture(), eq(List.of()), isNull()))
        .thenReturn(
            Flux.just(
                reply(CORRECTION.substring(0, 40), null),
                reply(CORRECTION.substring(40), "completed")));
    List<PreferenceSuggestion> result =
        analyzer.analyze(SOURCE, MESSAGE, List.of(EXISTING), List.of());
    assertThat(result)
        .singleElement()
        .satisfies(
            suggestion -> {
              assertThat(suggestion.action()).isEqualTo(PreferenceSuggestion.Action.CORRECT);
              assertThat(suggestion.memoryId()).isEqualTo(TARGET);
              assertThat(suggestion.revision()).isEqualTo(4);
              assertThat(suggestion.evidence().assertion()).isEqualTo("先写风险");
            });
    assertThat(messages.getValue())
        .extracting(Msg::getRole)
        .containsExactly(MsgRole.SYSTEM, MsgRole.USER);
    assertThat(messages.getValue().getFirst().getTextContent()).contains("preference_analysis_v2");
    assertThat(messages.getValue().getLast().getTextContent())
        .contains(MESSAGE, EXISTING.content(), TARGET)
        .doesNotContain(OWNER, CONVERSATION, "profile", "用户没有同意");
    verify(factory).create(OWNER, "v1", new ModelExecutionOptions(null, 2048, 45));
  }

  @Test
  void acceptsSaveActionAndPacksLargeActiveMemoryListsWithinBudget() {
    bindModel();
    List<PreferenceCandidate> many = new ArrayList<>();
    for (int i = 0; i < 300; i++) {
      many.add(
          new PreferenceCandidate(
              "00000000-0000-0000-0000-%012d".formatted(i),
              1,
              "主题" + i,
              "博客",
              "规则正文-" + i + "-" + "详".repeat(450)));
    }
    String saveReply =
        """
        {"suggestions":[{"action":"SAVE","memoryId":null,"revision":null,"evidence":{"topic":"写作风格","scope":null,"assertion":"写技术文章时避免使用套话。"}}]}
        """;
    ArgumentCaptor<List<Msg>> messages = ArgumentCaptor.captor();
    when(model.stream(messages.capture(), eq(List.of()), isNull()))
        .thenReturn(Flux.just(reply(saveReply, "completed")));

    List<PreferenceSuggestion> result = analyzer.analyze(SOURCE, MESSAGE, many, List.of());
    assertThat(result)
        .singleElement()
        .satisfies(
            suggestion -> {
              assertThat(suggestion.action()).isEqualTo(PreferenceSuggestion.Action.SAVE);
              assertThat(suggestion.memoryId()).isNull();
              assertThat(suggestion.revision()).isNull();
              assertThat(suggestion.evidence().assertion()).isEqualTo("写技术文章时避免使用套话。");
            });
    String payload = messages.getValue().getLast().getTextContent();
    assertThat(payload.length()).isLessThanOrEqualTo(120_000);
    assertThat(payload).contains("规则正文-0-");
  }

  @Test
  void missingOrChangedConversationSelectionNeverFallsBackToADifferentModel() {
    assertThatThrownBy(() -> analyzer.analyze(SOURCE, MESSAGE, List.of(), List.of()))
        .isInstanceOfSatisfying(
            PreferenceAnalysisException.class,
            failure ->
                assertThat(failure.reason())
                    .isEqualTo(PreferenceAnalysisException.Reason.MODEL_UNAVAILABLE));
    verifyNoInteractions(profiles, factory, model);
  }

  @Test
  void confirmsOnlyAnExistingPendingKeyWithoutAssigningItAnActiveRevision() {
    bindModel();
    String key = "a".repeat(64);
    String newQuote = "我喜欢月报先写风险。";
    var source =
        new MemoryReviewSource(
            OWNER, CONVERSATION, SOURCE.taskId(), SOURCE.messageId(), SOURCE.createdAt(), newQuote);
    var pending = new PendingPreferenceCandidate(key, "月报", "月报", "月报开头列风险");
    String result =
        """
      {"suggestions":[{"action":"CONFIRM","memoryId":"%s","evidence":{"topic":"月报","scope":"月报","assertion":"先写风险","quote":"我喜欢月报先写风险。"}}]}
      """
            .formatted(key);
    when(model.stream(anyList(), eq(List.of()), isNull()))
        .thenReturn(
            Flux.just(reply(result, "completed")),
            Flux.just(reply(result.replace(key, "b".repeat(64)), "completed")),
            Flux.just(
                reply(result.replace("\"evidence\"", "\"revision\":1,\"evidence\""), "completed")));
    assertThat(analyzer.analyze(source, newQuote, List.of(), List.of(pending)))
        .singleElement()
        .satisfies(
            suggestion -> {
              assertThat(suggestion.action()).isEqualTo(PreferenceSuggestion.Action.CONFIRM);
              assertThat(suggestion.memoryId()).isEqualTo(key);
              assertThat(suggestion.revision()).isNull();
            });
    for (int i = 0; i < 2; i++) {
      assertThatThrownBy(() -> analyzer.analyze(source, newQuote, List.of(), List.of(pending)))
          .isInstanceOf(PreferenceAnalysisException.class)
          .hasNoCause();
    }
  }

  @Test
  void rejectsOversizedInputBeforeDispatch() {
    assertThatThrownBy(() -> analyzer.analyze(SOURCE, "写".repeat(8193), List.of(), List.of()))
        .isInstanceOf(PreferenceAnalysisException.class);
    verifyNoInteractions(selections, profiles, factory, model);
  }

  @Test
  void cleanEmptyArrayIsASuccess() {
    bindModel();
    when(model.stream(anyList(), eq(List.of()), isNull()))
        .thenReturn(Flux.just(reply("{\"suggestions\":[]}", "completed")));
    assertThat(analyzer.analyze(SOURCE, MESSAGE, List.of(EXISTING), List.of())).isEmpty();
  }

  @ParameterizedTest
  @ValueSource(
      strings = {
        "missingFinish",
        "truncated",
        "foreignTarget",
        "staleRevision",
        "secretInAssertion",
        "duplicateTarget",
        "outOfScopeAction",
        "invalidEnvelope",
        "tooMany",
        "partialThenError",
        "tool"
      })
  void invalidOrUnfinishedResponseFailsWithoutExposingModelOrUserText(String scenario) {
    bindModel();
    Flux<ChatResponse> response =
        switch (scenario) {
          case "missingFinish" -> Flux.just(reply(CORRECTION, null));
          case "truncated" -> Flux.just(reply(CORRECTION, "incomplete"));
          case "foreignTarget" ->
              Flux.just(reply(CORRECTION.replace(TARGET, "some-other-memory"), "completed"));
          case "staleRevision" -> Flux.just(reply(CORRECTION.replace(":4", ":3"), "completed"));
          case "secretInAssertion" ->
              Flux.just(reply(CORRECTION.replace("先写风险", "api_key=sk-secret-value"), "completed"));
          case "duplicateTarget" ->
              Flux.just(
                  reply(
                      CORRECTION.replace(
                          "}]}", "}," + CORRECTION.substring(CORRECTION.indexOf("[") + 1).strip()),
                      "completed"));
          case "outOfScopeAction" ->
              Flux.just(reply(CORRECTION.replace("CORRECT", "RUN"), "completed"));
          case "invalidEnvelope" -> Flux.just(reply("{}", "completed"));
          case "tooMany" ->
              Flux.just(reply("{\"suggestions\":[" + "null,".repeat(6) + "null]}", "completed"));
          case "partialThenError" ->
              Flux.concat(
                  Flux.just(reply(CORRECTION, null)),
                  Flux.error(new IllegalStateException(MESSAGE)));
          default ->
              Flux.just(
                  new ChatResponse(
                      "response",
                      List.of(
                          ToolUseBlock.builder()
                              .id("call")
                              .name("memory_correct")
                              .input(Map.of())
                              .build()),
                      null,
                      Map.of(),
                      "completed"));
        };
    when(model.stream(anyList(), eq(List.of()), isNull())).thenReturn(response);
    assertThatThrownBy(() -> analyzer.analyze(SOURCE, MESSAGE, List.of(EXISTING), List.of()))
        .isInstanceOfSatisfying(
            PreferenceAnalysisException.class,
            failure ->
                assertThat(failure.reason())
                    .isEqualTo(PreferenceAnalysisException.Reason.MODEL_FAILED))
        .hasMessageNotContaining(MESSAGE)
        .hasNoCause();
  }

  @ParameterizedTest
  @ValueSource(strings = {"gemini", "responses"})
  void sendsOneBoundedToolFreeHttpRequestEvenWhenTheEndpointReturns503(String style)
      throws Exception {
    bindModel();
    ModelSelection selected = new ModelSelection("personal", "profile", "v1", 1L, 1);
    when(profiles.resolveForDispatch(OWNER, selected))
        .thenReturn(new ModelView("profile", "model", "v1", true, style));
    when(profiles.optionsForDispatch(OWNER, selected))
        .thenReturn(new ModelExecutionOptions(null, 320, 30));
    var received = new java.util.concurrent.CopyOnWriteArrayList<Map<?, ?>>();
    HttpServer http = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    http.createContext(
        "/",
        exchange -> {
          received.add(JsonUtils.fromJson(exchange.getRequestBody(), Map.class));
          exchange.getResponseHeaders().add("Content-Type", "application/json");
          byte[] unavailable =
              "{\"error\":{\"message\":\"unavailable\",\"code\":503}}"
                  .getBytes(StandardCharsets.UTF_8);
          exchange.sendResponseHeaders(503, unavailable.length);
          exchange.getResponseBody().write(unavailable);
          exchange.close();
        });
    http.start();
    try {
      ModelConfiguration pinned =
          ModelConfiguration.builder()
              .ownerId(OWNER)
              .id("v1")
              .enabled(true)
              .baseUrl("http://127.0.0.1:" + http.getAddress().getPort())
              .modelName("synthetic")
              .apiStyle(style)
              .build();
      ModelVersions versions = mock(ModelVersions.class);
      when(versions.pinned(OWNER, "v1")).thenReturn(Optional.of(pinned));
      when(versions.key(pinned)).thenReturn("test-key");
      var real =
          new AgentPreferenceAnalyzer(
              selections,
              profiles,
              new AgentModelFactory(versions, owner -> java.util.Optional.empty()),
              gate,
              AgentTracer.noop());
      assertThatThrownBy(() -> real.analyze(SOURCE, MESSAGE, List.of(EXISTING), List.of()))
          .isInstanceOfSatisfying(
              PreferenceAnalysisException.class,
              failure ->
                  assertThat(failure.reason())
                      .isEqualTo(PreferenceAnalysisException.Reason.MODEL_FAILED))
          .hasNoCause();
      assertThat(received)
          .singleElement()
          .satisfies(
              body -> {
                Object cap =
                    "gemini".equals(style)
                        ? ((Map<?, ?>) body.get("generationConfig")).get("maxOutputTokens")
                        : body.get("max_output_tokens");
                assertThat(cap).isEqualTo(320);
                assertThat(body.get("tools")).isIn(null, List.of());
                String wire = JsonUtils.toJson(body);
                assertThat(wire)
                    .contains(MESSAGE, "preference_analysis_v2")
                    .doesNotContain(OWNER, CONVERSATION, "test-key");
              });
    } finally {
      http.stop(0);
    }
  }

  @Test
  void callerCancellationCancelsTheStreamAndReleasesTheSharedSlot() throws Exception {
    bindModel();
    var subscribed = new java.util.concurrent.CountDownLatch(1);
    var cancelled = new AtomicBoolean(false);
    when(model.stream(anyList(), eq(List.of()), isNull()))
        .thenReturn(
            Flux.<ChatResponse>never()
                .doOnSubscribe(subscription -> subscribed.countDown())
                .doOnCancel(() -> cancelled.set(true)));
    Thread worker =
        Thread.startVirtualThread(
            () -> {
              try {
                analyzer.analyze(SOURCE, MESSAGE, List.of(), List.of());
              } catch (PreferenceAnalysisException expected) {
                assertThat(expected.reason())
                    .isEqualTo(PreferenceAnalysisException.Reason.MODEL_FAILED);
              }
            });
    assertThat(subscribed.await(3, java.util.concurrent.TimeUnit.SECONDS)).isTrue();
    worker.interrupt();
    worker.join(3000);
    assertThat(worker.isAlive()).isFalse();
    assertThat(cancelled).isTrue();
    var allSlots = new ArrayList<AgentModelGate.Permit>();
    try {
      for (int i = 0; i < 4; i++) {
        allSlots.add(gate.acquire().block(Duration.ofSeconds(1)));
      }
      assertThat(allSlots).hasSize(4).doesNotContainNull();
    } finally {
      allSlots.forEach(AgentModelGate.Permit::close);
    }
  }
}
