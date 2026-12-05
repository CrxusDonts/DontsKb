package com.donts.backend.agent.infrastructure.engine.observability;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.conversation.dto.CompactionSummaryRequest;
import com.donts.backend.agent.application.memory.dto.MemoryReviewSource;
import com.donts.backend.agent.application.memory.dto.PreferenceCandidate;
import com.donts.backend.agent.application.memory.dto.PreferenceSuggestion;
import com.donts.backend.agent.application.model.ModelProfiles;
import com.donts.backend.agent.application.model.dto.ModelCatalogHead;
import com.donts.backend.agent.application.model.dto.ModelConfiguration;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.model.dto.ModelProfileView;
import com.donts.backend.agent.application.model.dto.ModelSelection;
import com.donts.backend.agent.application.model.dto.ModelView;
import com.donts.backend.agent.application.model.port.ModelCredentials;
import com.donts.backend.agent.application.model.port.ModelProfileStore;
import com.donts.backend.agent.application.model.port.TaskModelSelectionStore;
import com.donts.backend.agent.infrastructure.engine.capture.AgentCaptureAiEnricher;
import com.donts.backend.agent.infrastructure.engine.context.AgentConversationCompactionSummarizer;
import com.donts.backend.agent.infrastructure.engine.memory.AgentPreferenceAnalyzer;
import com.donts.backend.agent.infrastructure.engine.model.AgentModelFactory;
import com.donts.backend.agent.infrastructure.engine.publishing.AgentPublishingMetadataSuggestions;
import com.donts.backend.agent.infrastructure.execution.task.AgentModelGate;
import com.donts.backend.blog.api.PublishingMetadataSuggestions;
import com.donts.backend.capture.api.CaptureAiEnricher;
import com.donts.backend.common.json.JsonUtils;
import com.sun.net.httpserver.HttpServer;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.model.ChatUsage;
import io.agentscope.core.model.GenerateOptions;
import io.agentscope.core.model.Model;
import io.agentscope.core.model.ToolSchema;
import io.opentelemetry.api.common.AttributeKey;
import io.opentelemetry.sdk.OpenTelemetrySdk;
import io.opentelemetry.sdk.testing.exporter.InMemorySpanExporter;
import io.opentelemetry.sdk.trace.SdkTracerProvider;
import io.opentelemetry.sdk.trace.data.SpanData;
import io.opentelemetry.sdk.trace.export.SimpleSpanProcessor;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import reactor.core.publisher.Flux;
import reactor.core.scheduler.Schedulers;

class BackgroundModelTracingTest {

  @Test
  void tracesConversationCompactionSummarizerWithSessionAndGeneration() {
    InMemorySpanExporter exporter = InMemorySpanExporter.create();
    SdkTracerProvider provider =
        SdkTracerProvider.builder().addSpanProcessor(SimpleSpanProcessor.create(exporter)).build();
    OpenTelemetrySdk sdk = OpenTelemetrySdk.builder().setTracerProvider(provider).build();
    try {
      AgentTracer tracer = AgentTracer.forTesting(sdk, "local");
      AgentModelFactory factory = mock(AgentModelFactory.class);
      Model fakeModel = stubModel("gpt-5.4-mini", "## 会话交接摘要\n已归档前序对话");
      when(factory.create(eq("owner-1"), eq("ver-1"), any())).thenReturn(fakeModel);

      AgentConversationCompactionSummarizer summarizer =
          new AgentConversationCompactionSummarizer(
              factory, new AgentModelGate(), Schedulers.boundedElastic(), tracer);
      CompactionSummaryRequest request =
          new CompactionSummaryRequest(
              "owner-1",
              "ver-1",
              ModelExecutionOptions.defaults(),
              "用户：讨论 Langfuse 接入\n助手：建议走 OTLP",
              "保留架构选型",
              "conv-compact-1");

      String summary = summarizer.summarize(request).join();
      assertThat(summary).contains("会话交接摘要");

      List<SpanData> spans = exporter.getFinishedSpanItems();
      SpanData root = findByName(spans, "dontskb.conversation.compaction");
      SpanData gen = findByName(spans, "chat gpt-5.4-mini");
      assertThat(root.getAttributes().get(AttributeKey.stringKey("langfuse.session.id")))
          .isEqualTo("conv-compact-1");
      assertThat(root.getAttributes().get(AttributeKey.stringKey("langfuse.user.id")))
          .isEqualTo("owner-1");
      assertThat(gen.getParentSpanId()).isEqualTo(root.getSpanId());
      assertThat(gen.getAttributes().get(AttributeKey.stringKey("langfuse.observation.input")))
          .contains("讨论 Langfuse 接入", "保留架构选型");
    } finally {
      provider.close();
    }
  }

  @Test
  void tracesMemoryPreferenceAnalyzerWithSessionAndNestedGeneration() {
    InMemorySpanExporter exporter = InMemorySpanExporter.create();
    SdkTracerProvider provider =
        SdkTracerProvider.builder().addSpanProcessor(SimpleSpanProcessor.create(exporter)).build();
    OpenTelemetrySdk sdk = OpenTelemetrySdk.builder().setTracerProvider(provider).build();
    try {
      AgentTracer tracer = AgentTracer.forTesting(sdk, "local");
      TaskModelSelectionStore selections = mock(TaskModelSelectionStore.class);
      ModelProfiles profiles = mock(ModelProfiles.class);
      AgentModelFactory factory = mock(AgentModelFactory.class);
      MemoryReviewSource source =
          new MemoryReviewSource(
              "owner-2", "conv-mem-2", "task-mem-2", "msg-mem-2", Instant.EPOCH, "以后周报先写风险。");
      ModelSelection sel = new ModelSelection("personal", "prof-1", "v1", 1L, 1);
      when(selections.usedSelection("owner-2", "conv-mem-2", "task-mem-2", "msg-mem-2"))
          .thenReturn(Optional.of(sel));
      when(profiles.resolveForDispatch("owner-2", sel))
          .thenReturn(new ModelView("prof-1", "Gemini", "v1", true, "gemini"));
      when(profiles.optionsForDispatch("owner-2", sel))
          .thenReturn(new ModelExecutionOptions(null, 4096, 60));
      String targetId = "3fdb3b21-cab1-4913-8dcc-3b2211cb27fa";
      PreferenceCandidate existing = new PreferenceCandidate(targetId, 4, "周报", "周报", "以后周报先写进展。");
      String replyJson =
          "{\"suggestions\":[{\"action\":\"CORRECT\",\"memoryId\":\""
              + targetId
              + "\",\"revision\":4,\"evidence\":{\"topic\":\"周报\",\"scope\":\"周报\","
              + "\"assertion\":\"周报先写风险\",\"quote\":\"以后周报先写风险。\"}}]}";
      when(factory.create(eq("owner-2"), eq("v1"), any()))
          .thenReturn(stubModel("gemini-2.5-flash", replyJson));

      AgentPreferenceAnalyzer analyzer =
          new AgentPreferenceAnalyzer(selections, profiles, factory, new AgentModelGate(), tracer);
      List<PreferenceSuggestion> result =
          analyzer.analyze(source, "以后周报先写风险。", List.of(existing), List.of());
      assertThat(result).hasSize(1);

      List<SpanData> spans = exporter.getFinishedSpanItems();
      SpanData root = findByName(spans, "dontskb.memory.preference_review");
      SpanData gen = findByName(spans, "chat gemini-2.5-flash");
      assertThat(root.getAttributes().get(AttributeKey.stringKey("langfuse.session.id")))
          .isEqualTo("conv-mem-2");
      assertThat(root.getAttributes().get(AttributeKey.stringKey("langfuse.user.id")))
          .isEqualTo("owner-2");
      assertThat(gen.getParentSpanId()).isEqualTo(root.getSpanId());
      assertThat(gen.getAttributes().get(AttributeKey.stringKey("gen_ai.provider.name")))
          .isEqualTo("google");
    } finally {
      provider.close();
    }
  }

  @Test
  void tracesPublishingMetadataSuggestionsWithOwnerAndNestedGeneration() {
    InMemorySpanExporter exporter = InMemorySpanExporter.create();
    SdkTracerProvider provider =
        SdkTracerProvider.builder().addSpanProcessor(SimpleSpanProcessor.create(exporter)).build();
    OpenTelemetrySdk sdk = OpenTelemetrySdk.builder().setTracerProvider(provider).build();
    try {
      AgentTracer tracer = AgentTracer.forTesting(sdk, "local");
      ModelProfiles profiles = mock(ModelProfiles.class);
      AgentModelFactory factory = mock(AgentModelFactory.class);
      ModelProfileView profile =
          ModelProfileView.builder()
              .configurationVersionId("ver-pub")
              .modelName("gpt-5.4")
              .options(ModelExecutionOptions.defaults())
              .build();
      when(profiles.defaultProfile("alice")).thenReturn(Optional.of(profile));
      when(factory.create(eq("alice"), eq("ver-pub"), any()))
          .thenReturn(
              stubModel(
                  "gpt-5.4",
                  "{\"title\":\"观测指南\",\"summary\":\"介绍 Langfuse\",\"slug\":\"langfuse-guide\","
                      + "\"tags\":[\"Agent\"]}"));

      AgentPublishingMetadataSuggestions adapter =
          new AgentPublishingMetadataSuggestions(profiles, factory, new AgentModelGate(), tracer);
      PublishingMetadataSuggestions.Suggestion suggestion =
          adapter.suggest("alice", new PublishingMetadataSuggestions.Article("草稿", "正文内容"));
      assertThat(suggestion.slug()).isEqualTo("langfuse-guide");

      List<SpanData> spans = exporter.getFinishedSpanItems();
      SpanData root = findByName(spans, "dontskb.publishing.metadata_suggest");
      SpanData gen = findByName(spans, "chat gpt-5.4");
      assertThat(root.getAttributes().get(AttributeKey.stringKey("langfuse.user.id")))
          .isEqualTo("alice");
      assertThat(gen.getParentSpanId()).isEqualTo(root.getSpanId());
    } finally {
      provider.close();
    }
  }

  @Test
  void tracesCaptureAiEnricherWithCaptureSessionAndGeneration() throws Exception {
    InMemorySpanExporter exporter = InMemorySpanExporter.create();
    SdkTracerProvider provider =
        SdkTracerProvider.builder().addSpanProcessor(SimpleSpanProcessor.create(exporter)).build();
    OpenTelemetrySdk sdk = OpenTelemetrySdk.builder().setTracerProvider(provider).build();
    HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    String jsonReply =
        "{\"title\":\"Langfuse 笔记\",\"summary\":\"记录 OpenTelemetry 接入方案\",\"tags\":[\"观测\"]}";
    String sseBody =
        "event: response.output_text.delta\ndata: "
            + JsonUtils.toJson(
                Map.of(
                    "type",
                    "response.output_text.delta",
                    "sequence_number",
                    1,
                    "delta",
                    jsonReply,
                    "item_id",
                    "msg_1",
                    "output_index",
                    0,
                    "content_index",
                    0))
            + "\n\n"
            + "event: response.completed\ndata: "
            + JsonUtils.toJson(
                Map.of(
                    "type",
                    "response.completed",
                    "sequence_number",
                    2,
                    "response",
                    Map.of(
                        "id",
                        "resp_cap",
                        "object",
                        "response",
                        "created_at",
                        1,
                        "status",
                        "completed",
                        "model",
                        "gpt-5.4-nano",
                        "output",
                        List.of())))
            + "\n\n";
    server.createContext(
        "/v1/responses",
        exchange -> {
          exchange.getRequestBody().readAllBytes();
          byte[] bytes = sseBody.getBytes(StandardCharsets.UTF_8);
          exchange.getResponseHeaders().add("Content-Type", "text/event-stream");
          exchange.sendResponseHeaders(200, bytes.length);
          exchange.getResponseBody().write(bytes);
          exchange.close();
        });
    server.start();
    try {
      AgentTracer tracer = AgentTracer.forTesting(sdk, "local");
      String baseUrl = "http://127.0.0.1:" + server.getAddress().getPort() + "/v1";
      ModelProfileStore store = mock(ModelProfileStore.class);
      ModelCredentials creds = mock(ModelCredentials.class);
      when(store.head("owner-cap")).thenReturn(new ModelCatalogHead("personal", "prof-cap"));
      when(store.find("owner-cap", "prof-cap"))
          .thenReturn(
              Optional.of(
                  ModelProfileView.builder()
                      .id("prof-cap")
                      .revision(1L)
                      .configurationVersionId("ver-cap")
                      .name("默认模型")
                      .modelName("gpt-5.4-nano")
                      .enabled(true)
                      .archived(false)
                      .reasoningSummary(false)
                      .options(ModelExecutionOptions.defaults())
                      .supportedEfforts(Set.of())
                      .supportsVision(false)
                      .build()));
      when(store.configuration("owner-cap", "ver-cap"))
          .thenReturn(
              Optional.of(
                  ModelConfiguration.builder()
                      .apiStyle("responses")
                      .id("ver-cap")
                      .ownerId("owner-cap")
                      .revision(1L)
                      .baseUrl(baseUrl)
                      .modelName("gpt-5.4-nano")
                      .enabled(true)
                      .credential("cipher")
                      .credentialBinding("ver-cap")
                      .reasoningSummary(false)
                      .build()));
      when(creds.decrypt("owner-cap", "ver-cap", "cipher")).thenReturn("sk-test-capture-key");

      @SuppressWarnings("unchecked")
      ObjectProvider<com.donts.backend.agent.application.serviceconfig.port.ToolServiceConnections>
          emptyTools = mock(ObjectProvider.class);
      @SuppressWarnings("unchecked")
      ObjectProvider<com.donts.backend.agent.application.tavily.port.TavilyGateway> emptyTavily =
          mock(ObjectProvider.class);

      AgentCaptureAiEnricher enricher =
          new AgentCaptureAiEnricher(store, creds, emptyTools, emptyTavily, tracer);
      CaptureAiEnricher.EnrichmentRequest request =
          CaptureAiEnricher.EnrichmentRequest.builder()
              .ownerId("owner-cap")
              .captureId("cap-100")
              .kind("note")
              .rawText("记录一下 Langfuse Cloud 的接入路径")
              .images(List.of())
              .build();
      CaptureAiEnricher.EnrichmentResult result = enricher.enrich(request);
      assertThat(result.outcome()).isEqualTo(CaptureAiEnricher.EnrichmentOutcome.READY);

      List<SpanData> spans = exporter.getFinishedSpanItems();
      SpanData root = findByName(spans, "dontskb.capture.enrich");
      SpanData gen = findByName(spans, "chat gpt-5.4-nano");
      assertThat(root.getAttributes().get(AttributeKey.stringKey("langfuse.session.id")))
          .isEqualTo("cap-100");
      assertThat(root.getAttributes().get(AttributeKey.stringKey("langfuse.user.id")))
          .isEqualTo("owner-cap");
      assertThat(gen.getParentSpanId()).isEqualTo(root.getSpanId());
      assertThat(gen.getAttributes().get(AttributeKey.stringKey("langfuse.observation.output")))
          .contains("Langfuse 笔记");
    } finally {
      server.stop(0);
      provider.close();
    }
  }

  private static Model stubModel(String modelName, String text) {
    return new Model() {
      @Override
      public Flux<ChatResponse> stream(
          List<Msg> messages, List<ToolSchema> tools, GenerateOptions options) {
        return Flux.just(
            new ChatResponse(
                "resp-1",
                List.of(TextBlock.builder().text(text).build()),
                ChatUsage.builder().inputTokens(50).outputTokens(20).build(),
                Map.of(),
                "STOP"));
      }

      @Override
      public String getModelName() {
        return modelName;
      }
    };
  }

  private static SpanData findByName(List<SpanData> spans, String name) {
    return spans.stream().filter(item -> name.equals(item.getName())).findFirst().orElseThrow();
  }
}
