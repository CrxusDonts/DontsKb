package com.donts.backend.agent.infrastructure.engine;

import static com.donts.backend.agent.infrastructure.engine.AgentModelFactoryTest.*;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.model.ModelSettings;
import com.donts.backend.agent.infrastructure.engine.model.*;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.*;
import io.agentscope.core.model.*;
import io.agentscope.core.model.transport.OkHttpTransport;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;
import org.springframework.boot.context.properties.bind.*;
import org.springframework.boot.context.properties.source.MapConfigurationPropertySource;
import reactor.core.scheduler.Schedulers;

class ResponsesNativeStreamingTest {
  @Test
  void configuredSummaryAndToolFragmentsReachSubscriberBeforeUpstreamCanFinish() throws Exception {
    var request = new AtomicReference<Map<?, ?>>();
    var flushed = new CountDownLatch(1);
    var release = new CountDownLatch(1);
    var summary = new CountDownLatch(1);
    var tool = new CountDownLatch(1);
    var done = new CountDownLatch(1);
    var failure = new AtomicReference<Throwable>();
    var responses = new CopyOnWriteArrayList<ChatResponse>();
    var server = server();
    server.createContext(
        "/",
        exchange -> {
          request.set(
              JsonUtils.fromJson(
                  new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8),
                  Map.class));
          exchange.getResponseHeaders().add("Content-Type", "text/event-stream");
          exchange.sendResponseHeaders(200, 0);
          try (var out = exchange.getResponseBody()) {
            String first =
                event(
                        "response.reasoning_summary_text.delta",
                        Map.of(
                            "delta",
                            "摘要片段",
                            "item_id",
                            "rs",
                            "output_index",
                            0,
                            "summary_index",
                            0))
                    + event(
                        "response.output_item.added",
                        Map.of(
                            "output_index",
                            1,
                            "item",
                            Map.of(
                                "id",
                                "fc",
                                "type",
                                "function_call",
                                "call_id",
                                "call",
                                "name",
                                "diagram",
                                "arguments",
                                "")))
                    + event(
                        "response.function_call_arguments.delta",
                        Map.of("output_index", 1, "item_id", "fc", "delta", "{\"source\":"));
            out.write(first.getBytes(StandardCharsets.UTF_8));
            out.flush();
            flushed.countDown();
            if (!release.await(8, TimeUnit.SECONDS)) return;
            String last =
                event(
                        "response.function_call_arguments.delta",
                        Map.of("output_index", 1, "item_id", "fc", "delta", "\"graph TD; A-->B\"}"))
                    + terminal("completed", List.of());
            out.write(last.getBytes(StandardCharsets.UTF_8));
            out.flush();
          } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
          } finally {
            exchange.close();
          }
        });
    server.start();
    var bound =
        new Binder(
            new MapConfigurationPropertySource(
                Map.of(
                    "backend.agent.enabled",
                    "true",
                    "backend.agent.allow-loopback-http",
                    "true",
                    "backend.agent.base-url",
                    base(server),
                    "backend.agent.api-key",
                    "local-synthetic",
                    "backend.agent.model-name",
                    "local",
                    "backend.agent.reasoning-summary",
                    "true")));
    var properties = bound.bind("backend.agent", Bindable.of(AgentModelProperties.class)).get();
    var transport = (OkHttpTransport) new AgentEngineConfiguration().agentModelTransport();
    var settings = mock(ModelSettings.class);
    try (var factory = new AgentModelFactory(properties, transport, settings)) {
      var subscription =
          factory.create().stream(messages(), List.of(), null)
              .subscribeOn(Schedulers.boundedElastic())
              .subscribe(
                  response -> {
                    responses.add(response);
                    for (var block : response.getContent()) {
                      if (block instanceof ThinkingBlock thinking
                          && "摘要片段".equals(thinking.getThinking())) summary.countDown();
                      if (block instanceof ToolUseBlock call
                          && "{\"source\":".equals(call.getContent())) tool.countDown();
                    }
                  },
                  error -> {
                    failure.set(error);
                    done.countDown();
                  },
                  done::countDown);
      try {
        assertThat(flushed.await(3, TimeUnit.SECONDS)).isTrue();
        assertThat(request.get().get("reasoning"))
            .isEqualTo(Map.of("summary", "auto", "effort", "low"));
        assertThat(summary.await(2, TimeUnit.SECONDS)).isTrue();
        assertThat(tool.await(2, TimeUnit.SECONDS)).isTrue();
        assertThat(done.getCount()).isEqualTo(1);
        release.countDown();
        assertThat(done.await(3, TimeUnit.SECONDS)).isTrue();
        assertThat(failure.get()).isNull();
        assertThat(responses.getLast().getFinishReason()).isEqualTo("tool_calls");
      } finally {
        release.countDown();
        subscription.dispose();
      }
    } finally {
      transport.close();
      server.stop(0);
    }
  }
}
