package com.donts.backend.agent.infrastructure.engine.observability;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import io.agentscope.core.event.AgentEvent;
import io.agentscope.core.event.ToolResultEndEvent;
import io.agentscope.core.event.ToolResultTextDeltaEvent;
import io.agentscope.core.message.ToolResultState;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.middleware.ActingInput;
import io.opentelemetry.api.common.AttributeKey;
import io.opentelemetry.api.trace.Span;
import io.opentelemetry.context.Context;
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

class LangfuseAgentMiddlewareTest {

  @Test
  void runsOutermostAndEmitsIndependentToolSpansWithDelegationParentLookup() {
    InMemorySpanExporter exporter = InMemorySpanExporter.create();
    SdkTracerProvider provider =
        SdkTracerProvider.builder().addSpanProcessor(SimpleSpanProcessor.create(exporter)).build();
    OpenTelemetrySdk sdk = OpenTelemetrySdk.builder().setTracerProvider(provider).build();
    try {
      AgentTracer tracer = AgentTracer.forTesting(sdk, "local");
      LangfuseAgentMiddleware middleware = tracer.middleware("DontsKb");
      assertThat(middleware.order()).isEqualTo(20_000);

      Span root =
          tracer.startSpan(
              TraceRequest.builder()
                  .spanName("dontskb.agent.run")
                  .observationType("agent")
                  .build());
      AtomicReference<String> childParentSpanId = new AtomicReference<>();
      try (Scope ignored = root.makeCurrent()) {
        ToolUseBlock search =
            ToolUseBlock.builder()
                .id("call-search")
                .name("search_knowledge")
                .input(Map.of("query", "Java 25"))
                .build();
        ToolUseBlock delegate =
            ToolUseBlock.builder()
                .id("call-delegate")
                .name("delegate_tasks")
                .input(Map.of("assignments", List.of("a")))
                .build();

        List<AgentEvent> events =
            middleware
                .onActing(
                    null,
                    null,
                    new ActingInput(List.of(search, delegate)),
                    actingInput ->
                        Flux.deferContextual(
                            ctxView -> {
                              Context delegateParent =
                                  tracer.resolveDelegatedToolParent(ctxView, "call-delegate");
                              Span sub =
                                  tracer.startSpan(
                                      TraceRequest.builder()
                                          .spanName("dontskb.subagent.researcher")
                                          .observationType("agent")
                                          .build(),
                                      delegateParent);
                              childParentSpanId.set(
                                  Span.fromContext(delegateParent).getSpanContext().getSpanId());
                              sub.end();
                              return Flux.just(
                                  new ToolResultTextDeltaEvent(
                                      "reply-1", "call-search", "search_knowledge", "命中 3 篇"),
                                  new ToolResultEndEvent(
                                      "reply-1",
                                      "call-search",
                                      "search_knowledge",
                                      ToolResultState.SUCCESS),
                                  new ToolResultTextDeltaEvent(
                                      "reply-1", "call-delegate", "delegate_tasks", "汇总完成"),
                                  new ToolResultEndEvent(
                                      "reply-1",
                                      "call-delegate",
                                      "delegate_tasks",
                                      ToolResultState.ERROR));
                            }))
                .collectList()
                .block();
        assertThat(events).hasSize(4);
      } finally {
        root.end();
      }

      List<SpanData> spans = exporter.getFinishedSpanItems();
      SpanData searchSpan = findByName(spans, "execute_tool search_knowledge");
      SpanData delegateSpan = findByName(spans, "execute_tool delegate_tasks");
      SpanData subagentSpan = findByName(spans, "dontskb.subagent.researcher");

      assertThat(
              searchSpan.getAttributes().get(AttributeKey.stringKey("langfuse.observation.type")))
          .isEqualTo("tool");
      assertThat(
              searchSpan.getAttributes().get(AttributeKey.stringKey("langfuse.observation.input")))
          .contains("Java 25");
      assertThat(
              searchSpan.getAttributes().get(AttributeKey.stringKey("langfuse.observation.output")))
          .isEqualTo("命中 3 篇");
      assertThat(
              delegateSpan
                  .getAttributes()
                  .get(AttributeKey.stringKey("langfuse.observation.level")))
          .isEqualTo("ERROR");
      assertThat(childParentSpanId.get()).isEqualTo(delegateSpan.getSpanId());
      assertThat(subagentSpan.getParentSpanId()).isEqualTo(delegateSpan.getSpanId());
    } finally {
      provider.close();
    }
  }

  @Test
  void closesAllOpenToolSpansWhenBatchErrorsOrCancels() {
    InMemorySpanExporter exporter = InMemorySpanExporter.create();
    SdkTracerProvider provider =
        SdkTracerProvider.builder().addSpanProcessor(SimpleSpanProcessor.create(exporter)).build();
    OpenTelemetrySdk sdk = OpenTelemetrySdk.builder().setTracerProvider(provider).build();
    try {
      AgentTracer tracer = AgentTracer.forTesting(sdk, null);
      LangfuseAgentMiddleware middleware = tracer.middleware("DontsKb");
      ToolUseBlock call1 =
          ToolUseBlock.builder().id("c1").name("read_document").input(Map.of("id", "1")).build();
      ToolUseBlock call2 =
          ToolUseBlock.builder().id("c2").name("read_document").input(Map.of("id", "2")).build();

      assertThatThrownBy(
              () ->
                  middleware
                      .onActing(
                          null,
                          null,
                          new ActingInput(List.of(call1, call2)),
                          ignored -> Flux.error(new IllegalStateException("Tool ACL denied")))
                      .collectList()
                      .block())
          .isInstanceOf(IllegalStateException.class);

      assertThat(exporter.getFinishedSpanItems()).hasSize(2);
      assertThat(exporter.getFinishedSpanItems())
          .allSatisfy(
              span ->
                  assertThat(
                          span.getAttributes()
                              .get(AttributeKey.stringKey("langfuse.observation.level")))
                      .isEqualTo("ERROR"));

      // 取消路径亦须全部收口。
      middleware
          .onActing(null, null, new ActingInput(List.of(call1)), ignored -> Flux.never())
          .subscribe()
          .dispose();
      assertThat(exporter.getFinishedSpanItems()).hasSize(3);
      assertThat(
              exporter
                  .getFinishedSpanItems()
                  .get(2)
                  .getAttributes()
                  .get(AttributeKey.stringKey("langfuse.observation.level")))
          .isEqualTo("WARNING");

      // 下游同步抛错时亦须全部收口，不泄露未关闭 Span。
      assertThatThrownBy(
              () ->
                  middleware
                      .onActing(
                          null,
                          null,
                          new ActingInput(List.of(call1)),
                          ignored -> {
                            throw new IllegalStateException("Sync failure");
                          })
                      .collectList()
                      .block())
          .isInstanceOf(IllegalStateException.class);
      assertThat(exporter.getFinishedSpanItems()).hasSize(4);
      assertThat(
              exporter
                  .getFinishedSpanItems()
                  .get(3)
                  .getAttributes()
                  .get(AttributeKey.stringKey("langfuse.observation.level")))
          .isEqualTo("ERROR");

      // 同批次出现重复 toolCallId 时两个 Span 均须收口，不发生句柄覆盖泄漏。
      ToolUseBlock dup1 =
          ToolUseBlock.builder().id("dup-1").name("tool_a").input(Map.of("k", "1")).build();
      ToolUseBlock dup2 =
          ToolUseBlock.builder().id("dup-1").name("tool_b").input(Map.of("k", "2")).build();
      middleware
          .onActing(
              null,
              null,
              new ActingInput(List.of(dup1, dup2)),
              ignored ->
                  Flux.just(
                      new ToolResultEndEvent(
                          "msg-dup", "dup-1", "tool_a", ToolResultState.SUCCESS)))
          .collectList()
          .block();
      assertThat(exporter.getFinishedSpanItems()).hasSize(6);
    } finally {
      provider.close();
    }
  }

  private static SpanData findByName(List<SpanData> spans, String name) {
    return spans.stream().filter(item -> name.equals(item.getName())).findFirst().orElseThrow();
  }
}
