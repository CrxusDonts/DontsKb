package com.donts.backend.agent.infrastructure.engine;

import static com.donts.backend.agent.infrastructure.engine.AgentModelFactoryTest.*;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.execution.dto.IncompleteModelOutputException;
import com.donts.backend.agent.infrastructure.engine.model.*;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.message.*;
import io.agentscope.core.model.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.boot.context.properties.bind.*;
import reactor.core.scheduler.Schedulers;

class ResponsesNativeStreamingTest {
  @ParameterizedTest
  @CsvSource({
    "completed,completed",
    "eof,MISSING_TERMINAL",
    "broken_socket,TRANSPORT_INTERRUPTED",
    "max_output_tokens,MAX_TOKENS",
    "content_filter,CONTENT_FILTERED",
    "late_tool,PROVIDER_INCOMPLETE",
    "duplicate_terminal,PROVIDER_INCOMPLETE"
  })
  void officialSseMustConfirmCompletionAfterTwoCompleteToolCalls(String ending, String expected)
      throws Exception {
    var server = server();
    String fragments = toolEvents(0) + toolEvents(1);
    String tail =
        switch (ending) {
          case "late_tool" -> terminal("completed", List.of()) + toolEvents(2);
          case "duplicate_terminal" ->
              terminal("completed", List.of()) + terminal("completed", List.of());
          case "completed" -> terminal("completed", List.of());
          case "eof", "broken_socket" -> "";
          default ->
              event(
                  "response.incomplete",
                  Map.of(
                      "response",
                      Map.of(
                          "id",
                          "resp_1",
                          "object",
                          "response",
                          "created_at",
                          1,
                          "model",
                          "synthetic-model",
                          "status",
                          "incomplete",
                          "output",
                          List.of(),
                          "incomplete_details",
                          Map.of("reason", ending))));
        };
    byte[] bytes = (fragments + tail).getBytes(StandardCharsets.UTF_8);
    server.createContext(
        "/",
        exchange -> {
          exchange.getRequestBody().readAllBytes();
          exchange.getResponseHeaders().add("Content-Type", "text/event-stream");
          int advertisedLength = "broken_socket".equals(ending) ? bytes.length + 128 : bytes.length;
          exchange.sendResponseHeaders(200, advertisedLength);
          try {
            exchange.getResponseBody().write(bytes);
            exchange.getResponseBody().flush();
          } finally {
            exchange.close();
          }
        });
    server.start();
    try {
      var raw = ModelTestFactory.create(ModelTestFactory.factory(base(server)));
      var selected = SelectedTaskModelBoundaryTest.selected(raw);
      var result = selected.stream(messages(), List.of(), null).collectList();
      if ("completed".equals(expected)) {
        assertThat(result.block(java.time.Duration.ofSeconds(5)).getLast().getFinishReason())
            .isEqualTo("completed");
      } else {
        assertThatThrownBy(() -> result.block(java.time.Duration.ofSeconds(5)))
            .isInstanceOfSatisfying(
                IncompleteModelOutputException.class,
                failure -> assertThat(failure.getReason().name()).isEqualTo(expected));
      }
    } finally {
      server.stop(0);
    }
  }

  private static String toolEvents(int index) {
    return event(
            "response.output_item.added",
            Map.of(
                "output_index",
                index,
                "item",
                Map.of(
                    "id",
                    "item_" + index,
                    "type",
                    "function_call",
                    "call_id",
                    "call_" + index,
                    "name",
                    "write_file",
                    "arguments",
                    "")))
        + event(
            "response.function_call_arguments.delta",
            Map.of(
                "output_index",
                index,
                "item_id",
                "item_" + index,
                "delta",
                "{\"path\":\"synthetic.html\"}"));
  }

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
    var configuration =
        com.donts.backend.agent.application.model.dto.ModelConfiguration.builder()
            .apiStyle("responses")
            .id("fixture-version")
            .ownerId("owner")
            .revision(1)
            .baseUrl(base(server))
            .modelName("local")
            .enabled(true)
            .reasoningSummary(true)
            .credential("fixture-cipher")
            .build();
    try {
      var factory = ModelTestFactory.factory(configuration, "local-synthetic");
      var subscription =
          ModelTestFactory.create(factory).stream(messages(), List.of(), null)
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
        assertThat(request.get().get("reasoning")).isEqualTo(Map.of("summary", "auto"));
        assertThat(summary.await(2, TimeUnit.SECONDS)).isTrue();
        assertThat(tool.await(2, TimeUnit.SECONDS)).isTrue();
        assertThat(done.getCount()).isEqualTo(1);
        release.countDown();
        assertThat(done.await(3, TimeUnit.SECONDS)).isTrue();
        assertThat(failure.get()).isNull();
        assertThat(responses.getLast().getFinishReason()).isEqualTo("completed");
      } finally {
        release.countDown();
        subscription.dispose();
      }
    } finally {

      server.stop(0);
    }
  }
}
