package com.donts.backend.agent.infrastructure.engine.observability;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import io.agentscope.core.event.ToolResultEndEvent;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolResultState;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.middleware.ActingInput;
import io.agentscope.core.tool.AgentTool;
import io.agentscope.core.tool.ToolBase;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.ToolSuspendException;
import io.opentelemetry.api.common.AttributeKey;
import io.opentelemetry.api.trace.Span;
import io.opentelemetry.api.trace.StatusCode;
import io.opentelemetry.context.Context;
import io.opentelemetry.sdk.OpenTelemetrySdk;
import io.opentelemetry.sdk.testing.exporter.InMemorySpanExporter;
import io.opentelemetry.sdk.trace.SdkTracerProvider;
import io.opentelemetry.sdk.trace.data.SpanData;
import io.opentelemetry.sdk.trace.export.SimpleSpanProcessor;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Schedulers;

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
              .name("capture")
              .input(Map.of("action", "create", "rawText", "重要笔记"))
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

  @Test
  void parallelMeasuredToolsRecordIndependentActualDurationWithoutPollutingParentSpan() {
    InMemorySpanExporter exporter = InMemorySpanExporter.create();
    SdkTracerProvider provider =
        SdkTracerProvider.builder().addSpanProcessor(SimpleSpanProcessor.create(exporter)).build();
    OpenTelemetrySdk sdk = OpenTelemetrySdk.builder().setTracerProvider(provider).build();
    try {
      AgentTracer tracer = AgentTracer.forTesting(sdk, "local");
      LangfuseAgentMiddleware middleware = tracer.middleware("DontsKb");

      ToolBase.Builder fastDef =
          ToolBase.builder()
              .name("read_doc")
              .description("fast")
              .inputSchema(Map.of())
              .readOnly(true)
              .concurrencySafe(true);
      AgentTool fastTool =
          MeasuredAgentTools.wrap(
              new ToolBase(fastDef) {
                @Override
                public Mono<ToolResultBlock> callAsync(ToolCallParam param) {
                  return Mono.fromCallable(
                          () ->
                              ToolResultBlock.text("ok")
                                  .withIdAndName(param.getToolUseBlock().getId(), "read_doc"))
                      .subscribeOn(Schedulers.boundedElastic());
                }
              });

      ToolBase.Builder slowDef =
          ToolBase.builder()
              .name("web_search")
              .description("slow")
              .inputSchema(Map.of())
              .readOnly(true)
              .concurrencySafe(true);
      AgentTool slowTool =
          MeasuredAgentTools.wrap(
              new ToolBase(slowDef) {
                @Override
                public Mono<ToolResultBlock> callAsync(ToolCallParam param) {
                  return Mono.fromCallable(
                          () -> {
                            Thread.sleep(60L);
                            return ToolResultBlock.text("ok")
                                .withIdAndName(param.getToolUseBlock().getId(), "web_search");
                          })
                      .subscribeOn(Schedulers.boundedElastic());
                }
              });

      assertThat(fastTool).isInstanceOf(ToolBase.class);
      ToolBase wrappedFast = (ToolBase) fastTool;
      assertThat(wrappedFast.isReadOnly()).isTrue();
      assertThat(wrappedFast.isConcurrencySafe()).isTrue();

      ToolUseBlock fastCall =
          ToolUseBlock.builder().id("call-fast").name("read_doc").input(Map.of()).build();
      ToolUseBlock slowCall =
          ToolUseBlock.builder().id("call-slow").name("web_search").input(Map.of()).build();

      Span parentSpan = tracer.otelTracer().spanBuilder("agent-parent").startSpan();
      Context parentCtx = parentSpan.storeInContext(Context.root());
      try {
        Flux<io.agentscope.core.event.AgentEvent> batch =
            middleware.onActing(
                null,
                null,
                new ActingInput(List.of(fastCall, slowCall)),
                ignored ->
                    Flux.deferContextual(
                        ctxView -> {
                          // 模拟未命中 callId 的上报，绝不可回退污染父 Agent Span。
                          AgentTracer.recordToolActualDuration(ctxView, "unmatched-call", 999L);
                          ToolCallParam fastParam =
                              ToolCallParam.builder()
                                  .toolUseBlock(fastCall)
                                  .input(Map.of())
                                  .build();
                          ToolCallParam slowParam =
                              ToolCallParam.builder()
                                  .toolUseBlock(slowCall)
                                  .input(Map.of())
                                  .build();
                          return Flux.merge(
                              fastTool
                                  .callAsync(fastParam)
                                  .map(
                                      r ->
                                          new ToolResultEndEvent(
                                              "reply-1",
                                              "call-fast",
                                              "read_doc",
                                              ToolResultState.SUCCESS)),
                              slowTool
                                  .callAsync(slowParam)
                                  .map(
                                      r ->
                                          new ToolResultEndEvent(
                                              "reply-1",
                                              "call-slow",
                                              "web_search",
                                              ToolResultState.SUCCESS)));
                        }));
        tracer.withOtelContext(batch, parentCtx).collectList().block();
      } finally {
        parentSpan.end();
      }

      List<SpanData> spans = exporter.getFinishedSpanItems();
      SpanData parentData =
          spans.stream().filter(s -> "agent-parent".equals(s.getName())).findFirst().orElseThrow();
      SpanData fastData =
          spans.stream()
              .filter(s -> "execute_tool read_doc".equals(s.getName()))
              .findFirst()
              .orElseThrow();
      SpanData slowData =
          spans.stream()
              .filter(s -> "execute_tool web_search".equals(s.getName()))
              .findFirst()
              .orElseThrow();

      assertThat(parentData.getAttributes().get(ACTUAL_DURATION_MS)).isNull();
      Long fastMs = fastData.getAttributes().get(ACTUAL_DURATION_MS);
      Long slowMs = slowData.getAttributes().get(ACTUAL_DURATION_MS);
      assertThat(fastMs).isNotNull().isGreaterThanOrEqualTo(0L);
      assertThat(slowMs).isNotNull().isGreaterThanOrEqualTo(40L);
      assertThat(fastMs).isLessThan(slowMs);
    } finally {
      provider.close();
    }
  }
}
