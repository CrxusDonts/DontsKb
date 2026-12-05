package com.donts.backend.agent.infrastructure.engine.observability;

import static org.assertj.core.api.Assertions.assertThat;

import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.model.ChatUsage;
import io.opentelemetry.api.common.AttributeKey;
import io.opentelemetry.api.trace.Span;
import io.opentelemetry.sdk.OpenTelemetrySdk;
import io.opentelemetry.sdk.testing.exporter.InMemorySpanExporter;
import io.opentelemetry.sdk.trace.SdkTracerProvider;
import io.opentelemetry.sdk.trace.data.SpanData;
import io.opentelemetry.sdk.trace.export.SimpleSpanProcessor;
import java.util.Map;
import org.junit.jupiter.api.Test;

class LangfuseUsageDetailsTest {

  @Test
  void computesMutuallyExclusiveBucketsForGeminiBreakdownWithoutDoubleCounting() {
    LangfuseUsageDetails details =
        LangfuseUsageDetails.fromBreakdown(
            new LangfuseUsageDetails.TokenBreakdown(1000, 300, 800, 120));

    SpanData span = applyAndCapture(details);
    String raw =
        span.getAttributes().get(AttributeKey.stringKey("langfuse.observation.usage_details"));
    @SuppressWarnings("unchecked")
    Map<String, Number> usage = JsonUtils.fromJson(raw, Map.class);

    assertThat(usage.get("input").intValue()).isEqualTo(200);
    assertThat(usage.get("input_cache_read").intValue()).isEqualTo(800);
    assertThat(usage.get("output").intValue()).isEqualTo(180);
    assertThat(usage.get("output_reasoning").intValue()).isEqualTo(120);
    assertThat(usage.get("total").intValue()).isEqualTo(1300);
    assertThat(span.getAttributes().get(AttributeKey.longKey("gen_ai.usage.input_tokens")))
        .isEqualTo(1000L);
    assertThat(span.getAttributes().get(AttributeKey.longKey("gen_ai.usage.output_tokens")))
        .isEqualTo(300L);
  }

  @Test
  void computesMutuallyExclusiveBucketsFromAgentScopeChatUsageAndClampsOverflow() {
    ChatUsage responsesUsage =
        ChatUsage.builder()
            .inputTokens(500)
            .cachedTokens(350)
            .outputTokens(200)
            .reasoningTokens(50)
            .build();
    SpanData normal = applyAndCapture(LangfuseUsageDetails.fromChatUsage(responsesUsage));
    @SuppressWarnings("unchecked")
    Map<String, Number> parsed =
        JsonUtils.fromJson(
            normal
                .getAttributes()
                .get(AttributeKey.stringKey("langfuse.observation.usage_details")),
            Map.class);
    assertThat(parsed.get("input").intValue()).isEqualTo(150);
    assertThat(parsed.get("input_cache_read").intValue()).isEqualTo(350);
    assertThat(parsed.get("output").intValue()).isEqualTo(150);
    assertThat(parsed.get("output_reasoning").intValue()).isEqualTo(50);
    assertThat(parsed.get("total").intValue()).isEqualTo(700);

    // 边界：子项大于总量时钳制为 0，且 0 细项不写入多余键。
    LangfuseUsageDetails clamped =
        LangfuseUsageDetails.fromBreakdown(
            new LangfuseUsageDetails.TokenBreakdown(100, 50, 150, 0));
    SpanData clampedSpan = applyAndCapture(clamped);
    @SuppressWarnings("unchecked")
    Map<String, Number> clampedMap =
        JsonUtils.fromJson(
            clampedSpan
                .getAttributes()
                .get(AttributeKey.stringKey("langfuse.observation.usage_details")),
            Map.class);
    assertThat(clampedMap.get("input").intValue()).isEqualTo(0);
    assertThat(clampedMap.get("input_cache_read").intValue()).isEqualTo(100);
    assertThat(clampedMap).doesNotContainKey("output_reasoning");
  }

  private static SpanData applyAndCapture(LangfuseUsageDetails details) {
    InMemorySpanExporter exporter = InMemorySpanExporter.create();
    SdkTracerProvider provider =
        SdkTracerProvider.builder().addSpanProcessor(SimpleSpanProcessor.create(exporter)).build();
    OpenTelemetrySdk sdk = OpenTelemetrySdk.builder().setTracerProvider(provider).build();
    try {
      Span span = sdk.getTracer("test").spanBuilder("gen").startSpan();
      details.applyTo(span);
      span.end();
      return exporter.getFinishedSpanItems().getFirst();
    } finally {
      provider.close();
    }
  }
}
