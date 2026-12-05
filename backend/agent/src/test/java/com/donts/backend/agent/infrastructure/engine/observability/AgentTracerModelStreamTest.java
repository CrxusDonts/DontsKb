package com.donts.backend.agent.infrastructure.engine.observability;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ThinkingBlock;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.model.ChatUsage;
import io.agentscope.core.model.GenerateOptions;
import io.agentscope.core.model.Model;
import io.agentscope.core.model.ToolSchema;
import io.opentelemetry.api.common.AttributeKey;
import io.opentelemetry.api.trace.Span;
import io.opentelemetry.api.trace.StatusCode;
import io.opentelemetry.context.Scope;
import io.opentelemetry.sdk.OpenTelemetrySdk;
import io.opentelemetry.sdk.testing.exporter.InMemorySpanExporter;
import io.opentelemetry.sdk.trace.SdkTracerProvider;
import io.opentelemetry.sdk.trace.data.SpanData;
import io.opentelemetry.sdk.trace.export.SimpleSpanProcessor;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;
import reactor.core.publisher.Flux;

class AgentTracerModelStreamTest {

  @Test
  void tracesGenerationWithRealModelNameTtftFullOutputAndExclusiveUsage() {
    InMemorySpanExporter exporter = InMemorySpanExporter.create();
    SdkTracerProvider provider =
        SdkTracerProvider.builder().addSpanProcessor(SimpleSpanProcessor.create(exporter)).build();
    OpenTelemetrySdk sdk = OpenTelemetrySdk.builder().setTracerProvider(provider).build();
    try {
      AgentTracer tracer = AgentTracer.forTesting(sdk, "local");
      TraceRequest rootRequest =
          TraceRequest.builder()
              .spanName("dontskb.agent.run")
              .traceName("agent.task")
              .observationType("agent")
              .sessionId("conv-1")
              .userId("owner-1")
              .input("帮我总结知识库")
              .metadata(Map.of("task_id", "task-1"))
              .build();
      Span root = tracer.startSpan(rootRequest);
      try (Scope ignored = root.makeCurrent()) {
        ModelCallTraceContext ctx =
            ModelCallTraceContext.builder()
                .modelName("gemini-2.5-pro")
                .apiStyle("gemini")
                .requestId("req-1")
                .responseModelSupplier(() -> "gemini-2.5-pro-001")
                .usageSupplier(() -> new LangfuseUsageDetails.TokenBreakdown(1000, 300, 700, 100))
                .metadata(Map.of("delegated", false))
                .build();
        List<Msg> messages =
            List.of(
                Msg.builder().role(MsgRole.SYSTEM).textContent("完整系统提示词").build(),
                Msg.builder().role(MsgRole.USER).textContent("帮我总结知识库").build());
        List<ToolSchema> tools =
            List.of(ToolSchema.builder().name("search_knowledge").description("检索").build());
        GenerateOptions options =
            GenerateOptions.builder().maxTokens(4096).temperature(0.3).build();

        ChatResponse chunk1 =
            ChatResponse.builder()
                .id("resp-1")
                .content(List.of(ThinkingBlock.builder().thinking("先检索").build()))
                .build();
        ChatResponse chunk2 =
            ChatResponse.builder()
                .id("resp-1")
                .content(
                    List.of(
                        TextBlock.builder().text("结果如下").build(),
                        ToolUseBlock.builder()
                            .id("call-1")
                            .name("search_knowledge")
                            .input(Map.of("query", "总结"))
                            .build()))
                .usage(ChatUsage.builder().inputTokens(1000).outputTokens(300).build())
                .finishReason("STOP")
                .build();

        List<ChatResponse> received =
            tracer
                .traceModelStream(ctx, messages, tools, options, Flux.just(chunk1, chunk2))
                .collectList()
                .block();
        assertThat(received).hasSize(2);
        tracer.finishSpan(root, "结果如下", "DEFAULT", null);
      } finally {
        root.end();
      }

      assertThat(exporter.getFinishedSpanItems()).hasSize(2);
      SpanData generation = exporter.getFinishedSpanItems().get(0);
      SpanData rootData = exporter.getFinishedSpanItems().get(1);

      assertThat(generation.getParentSpanId()).isEqualTo(rootData.getSpanId());
      assertThat(generation.getTraceId()).isEqualTo(rootData.getTraceId());
      assertThat(generation.getName()).isEqualTo("chat gemini-2.5-pro");
      assertThat(
              generation.getAttributes().get(AttributeKey.stringKey("langfuse.observation.type")))
          .isEqualTo("generation");
      assertThat(
              generation
                  .getAttributes()
                  .get(AttributeKey.stringKey("langfuse.observation.model.name")))
          .isEqualTo("gemini-2.5-pro");
      assertThat(generation.getAttributes().get(AttributeKey.stringKey("gen_ai.provider.name")))
          .isEqualTo("google");
      assertThat(generation.getAttributes().get(AttributeKey.stringKey("gen_ai.response.model")))
          .isEqualTo("gemini-2.5-pro-001");
      assertThat(
              generation
                  .getAttributes()
                  .get(AttributeKey.stringKey("langfuse.observation.completion_start_time")))
          .isNotBlank();
      assertThat(
              generation.getAttributes().get(AttributeKey.stringKey("langfuse.observation.input")))
          .contains("完整系统提示词", "search_knowledge");
      assertThat(
              generation.getAttributes().get(AttributeKey.stringKey("langfuse.observation.output")))
          .contains("先检索", "结果如下", "search_knowledge");

      @SuppressWarnings("unchecked")
      Map<String, Number> usage =
          JsonUtils.fromJson(
              generation
                  .getAttributes()
                  .get(AttributeKey.stringKey("langfuse.observation.usage_details")),
              Map.class);
      assertThat(usage.get("input").intValue()).isEqualTo(300);
      assertThat(usage.get("input_cache_read").intValue()).isEqualTo(700);
      assertThat(usage.get("output").intValue()).isEqualTo(200);
      assertThat(usage.get("output_reasoning").intValue()).isEqualTo(100);
      assertThat(usage.get("total").intValue()).isEqualTo(1300);

      assertThat(rootData.getAttributes().get(AttributeKey.stringKey("langfuse.session.id")))
          .isEqualTo("conv-1");
      assertThat(rootData.getAttributes().get(AttributeKey.stringKey("langfuse.user.id")))
          .isEqualTo("owner-1");
      assertThat(rootData.getAttributes().get(AttributeKey.stringKey("langfuse.environment")))
          .isEqualTo("local");
    } finally {
      provider.close();
    }
  }

  @Test
  void recordsCredentialSafeErrorAndCancelAndWrapsModelPreservingMetadata() {
    InMemorySpanExporter exporter = InMemorySpanExporter.create();
    SdkTracerProvider provider =
        SdkTracerProvider.builder().addSpanProcessor(SimpleSpanProcessor.create(exporter)).build();
    OpenTelemetrySdk sdk = OpenTelemetrySdk.builder().setTracerProvider(provider).build();
    try {
      AgentTracer tracer = AgentTracer.forTesting(sdk, null);
      Model delegate =
          new Model() {
            @Override
            public Flux<ChatResponse> stream(
                List<Msg> messages, List<ToolSchema> tools, GenerateOptions options) {
              return Flux.error(
                  new IllegalStateException(
                      "upstream 401 Bearer secret-token-123 AIzaSyFakeKeyValue99999999999"));
            }

            @Override
            public String getModelName() {
              return "gpt-5.4";
            }

            @Override
            public int getContextWindowSize() {
              return 256_000;
            }

            @Override
            public boolean supportsNativeStructuredOutput() {
              return true;
            }

            @Override
            public boolean supportsNativeStructuredOutputWithTools() {
              return true;
            }

            @Override
            public boolean supportsToolChoiceSpecific() {
              return true;
            }
          };
      Model wrapped =
          tracer.wrapModel(
              delegate,
              ModelCallTraceContext.builder().modelName("gpt-5.4").apiStyle("responses").build());
      assertThat(wrapped.getModelName()).isEqualTo("gpt-5.4");
      assertThat(wrapped.getContextWindowSize()).isEqualTo(256_000);
      assertThat(wrapped.supportsNativeStructuredOutput()).isTrue();
      assertThat(wrapped.supportsNativeStructuredOutputWithTools()).isTrue();
      assertThat(wrapped.supportsToolChoiceSpecific()).isTrue();

      assertThatThrownBy(() -> wrapped.stream(List.of(), List.of(), null).collectList().block())
          .isInstanceOf(IllegalStateException.class);

      SpanData failed = exporter.getFinishedSpanItems().getFirst();
      assertThat(failed.getStatus().getStatusCode()).isEqualTo(StatusCode.ERROR);
      String statusMessage =
          failed.getAttributes().get(AttributeKey.stringKey("langfuse.observation.status_message"));
      assertThat(statusMessage).contains("upstream 401");
      assertThat(statusMessage).doesNotContain("secret-token-123");
      assertThat(statusMessage).doesNotContain("AIzaSyFakeKeyValue99999999999");

      // Cancel 路径确保 Span 结束并标为 WARNING。
      AtomicReference<Flux<ChatResponse>> streamRef =
          new AtomicReference<>(
              tracer.traceModelStream(
                  ModelCallTraceContext.builder()
                      .modelName("gpt-5.4")
                      .apiStyle("responses")
                      .build(),
                  List.of(),
                  List.of(),
                  null,
                  Flux.never()));
      streamRef.get().subscribe().dispose();
      assertThat(exporter.getFinishedSpanItems()).hasSize(2);
      SpanData cancelled = exporter.getFinishedSpanItems().get(1);
      assertThat(
              cancelled.getAttributes().get(AttributeKey.stringKey("langfuse.observation.level")))
          .isEqualTo("WARNING");

      // 观测回调自身抛错时，业务流必须正常完成且 Span 仍须收口。
      List<ChatResponse> safeChunks =
          tracer
              .traceModelStream(
                  ModelCallTraceContext.builder()
                      .modelName("gpt-5.4")
                      .apiStyle("responses")
                      .responseModelSupplier(
                          () -> {
                            throw new IllegalStateException("observer bug");
                          })
                      .usageSupplier(
                          () -> {
                            throw new IllegalStateException("usage bug");
                          })
                      .build(),
                  List.of(),
                  List.of(),
                  null,
                  Flux.just(
                      new ChatResponse(
                          "ok-1",
                          List.of(TextBlock.builder().text("业务正常回复").build()),
                          null,
                          null,
                          "completed")))
              .collectList()
              .block();
      assertThat(safeChunks).hasSize(1);
      assertThat(exporter.getFinishedSpanItems()).hasSize(3);
    } finally {
      provider.close();
    }
  }
}
