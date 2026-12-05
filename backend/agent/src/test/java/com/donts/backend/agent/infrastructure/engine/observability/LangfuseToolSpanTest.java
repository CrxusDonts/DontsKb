package com.donts.backend.agent.infrastructure.engine.observability;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import io.agentscope.core.event.ToolResultEndEvent;
import io.agentscope.core.message.ToolResultState;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.middleware.ActingInput;
import io.agentscope.core.tool.ToolSuspendException;
import io.opentelemetry.api.common.AttributeKey;
import io.opentelemetry.api.trace.StatusCode;
import io.opentelemetry.sdk.OpenTelemetrySdk;
import io.opentelemetry.sdk.testing.exporter.InMemorySpanExporter;
import io.opentelemetry.sdk.trace.SdkTracerProvider;
import io.opentelemetry.sdk.trace.data.SpanData;
import io.opentelemetry.sdk.trace.export.SimpleSpanProcessor;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import reactor.core.publisher.Flux;

/** Task 7 TDD：验证挂起审批工具 Span 标记为 DEFAULT + awaiting_approval 且记录真实耗时。 */
class LangfuseToolSpanTest {
  private static final AttributeKey<String> OBS_LEVEL =
      AttributeKey.stringKey("langfuse.observation.level");
  private static final AttributeKey<String> OBS_STATUS_MSG =
      AttributeKey.stringKey("langfuse.observation.status_message");
  private static final AttributeKey<Long> ACTUAL_DURATION_MS =
      AttributeKey.longKey("dontskb.tool.actual_duration_ms");

  @Test
  void suspendedToolMarksSpanDefaultAwaitingApprovalAndRecordsActualDuration() {
    InMemorySpanExporter exporter = InMemorySpanExporter.create();
    SdkTracerProvider provider =
        SdkTracerProvider.builder().addSpanProcessor(SimpleSpanProcessor.create(exporter)).build();
    OpenTelemetrySdk sdk = OpenTelemetrySdk.builder().setTracerProvider(provider).build();
    try {
      AgentTracer tracer = AgentTracer.forTesting(sdk, "local");
      LangfuseAgentMiddleware middleware = tracer.middleware("DontsKb");

      // 1. 路径一：AgentScope 捕获 ToolSuspendException 后下发 ToolResultEndEvent(RUNNING)。
      ToolUseBlock writeCall =
          ToolUseBlock.builder()
              .id("call-write-1")
              .name("write_doc")
              .input(Map.of("title", "新文章"))
              .build();
      middleware
          .onActing(
              null,
              null,
              new ActingInput(List.of(writeCall)),
              ignored ->
                  Flux.just(
                      new ToolResultEndEvent(
                          "reply-1", "call-write-1", "write_doc", ToolResultState.RUNNING)))
          .collectList()
          .block();

      // 2. 路径二：直接抛出 ToolSuspendException 进入错误回调。
      ToolUseBlock captureCall =
          ToolUseBlock.builder()
              .id("call-cap-2")
              .name("create_capture")
              .input(Map.of("text", "重要笔记"))
              .build();
      assertThatThrownBy(
              () ->
                  middleware
                      .onActing(
                          null,
                          null,
                          new ActingInput(List.of(captureCall)),
                          ignored -> Flux.error(new ToolSuspendException("awaiting_approval")))
                      .collectList()
                      .block())
          .isInstanceOf(ToolSuspendException.class);

      List<SpanData> spans = exporter.getFinishedSpanItems();
      assertThat(spans).hasSize(2);
      for (SpanData span : spans) {
        assertThat(span.getAttributes().get(OBS_LEVEL)).isEqualTo(AgentTracer.LEVEL_DEFAULT);
        assertThat(span.getAttributes().get(OBS_STATUS_MSG)).isEqualTo("awaiting_approval");
        assertThat(span.getStatus().getStatusCode()).isEqualTo(StatusCode.OK);
        assertThat(span.getAttributes().get(ACTUAL_DURATION_MS))
            .isNotNull()
            .isGreaterThanOrEqualTo(0L);
      }
    } finally {
      provider.close();
    }
  }
}
