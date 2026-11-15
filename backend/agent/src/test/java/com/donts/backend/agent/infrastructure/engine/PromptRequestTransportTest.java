package com.donts.backend.agent.infrastructure.engine;

import static com.donts.backend.agent.infrastructure.engine.AgentModelFactoryTest.*;
import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.infrastructure.engine.prompt.AgentPrompt;
import com.donts.backend.common.json.JsonUtils;
import com.sun.net.httpserver.HttpServer;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.message.*;
import io.agentscope.core.middleware.ModelCallInput;
import io.agentscope.core.model.*;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.CopyOnWriteArrayList;
import org.junit.jupiter.api.Test;

class PromptRequestTransportTest {
  @Test
  void officialResponsesKeepsHistoryAndToolPairsBeforeEphemeralSystemCorrection() throws Exception {
    List<Map<?, ?>> requests = new CopyOnWriteArrayList<>();
    HttpServer server = server();
    server.createContext(
        "/",
        exchange -> {
          String body =
              new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
          requests.add(JsonUtils.fromJson(body, Map.class));
          byte[] response = terminal("completed", List.of()).getBytes(StandardCharsets.UTF_8);
          exchange.getResponseHeaders().add("Content-Type", "text/event-stream");
          exchange.sendResponseHeaders(200, response.length);
          exchange.getResponseBody().write(response);
          exchange.close();
        });
    server.start();
    try {
      Model model = ModelTestFactory.create(ModelTestFactory.factory(base(server)));
      Msg rules =
          Msg.builder()
              .role(MsgRole.SYSTEM)
              .textContent(AgentPrompt.PERSONAL_AGENT_V2.text())
              .build();
      Msg goal = Msg.builder().role(MsgRole.USER).textContent("修改刚才那篇").build();
      ToolUseBlock call =
          ToolUseBlock.builder()
              .id("read-1")
              .name("read_document_blocks")
              .input(Map.of("documentId", "doc"))
              .build();
      Msg use = Msg.builder().role(MsgRole.ASSISTANT).content(List.of(call)).build();
      ToolResultBlock result =
          ToolResultBlock.text("{\"revision\":2}").withIdAndName("read-1", "read_document_blocks");
      Msg returned = Msg.builder().role(MsgRole.TOOL).content(List.of(result)).build();
      Msg premature = Msg.builder().role(MsgRole.ASSISTANT).textContent("候选准备好了").build();
      List<Msg> stored = List.of(rules, goal, use, returned, premature);
      ModelCallInput input =
          new ModelCallInput(stored, List.of(), GenerateOptions.builder().build(), model);
      RuntimeContext context = RuntimeContext.builder().userId("owner").sessionId("run").build();
      SettlementFeedback.Signal signal = new SettlementFeedback.Signal();
      context.put(SettlementFeedback.Signal.class, signal);
      SettlementFeedback feedback = new SettlementFeedback();
      ResponseLanguage language = new ResponseLanguage();
      signal.request();
      for (int i = 0; i < 2; i++) {
        language
            .onModelCall(
                null,
                context,
                input,
                localized ->
                    feedback.onModelCall(
                        null,
                        context,
                        localized,
                        revised ->
                            model.stream(revised.messages(), revised.tools(), revised.options())
                                .thenMany(reactor.core.publisher.Flux.empty())))
            .blockLast(Duration.ofSeconds(10));
      }
      assertThat(requests).hasSize(2);
      List<?> corrected = (List<?>) requests.getFirst().get("input");
      List<?> plain = (List<?>) requests.getLast().get("input");
      assertThat(corrected.subList(0, plain.size())).isEqualTo(plain);
      Map<?, ?> last = (Map<?, ?>) corrected.getLast();
      assertThat(last.get("role")).isEqualTo("system");
      assertThat(JsonUtils.toJson(last)).contains(AgentPrompt.SETTLEMENT_FEEDBACK.text());
      assertThat(JsonUtils.toJson(plain)).doesNotContain("服务端核对");
      assertThat(((Map<?, ?>) plain.getLast()).get("role")).isEqualTo("system");
      assertThat(JsonUtils.toJson(plain.getLast())).contains("简体中文", "过程说明");
      Map<?, ?> mappedCall = (Map<?, ?>) plain.get(2);
      Map<?, ?> mappedResult = (Map<?, ?>) plain.get(3);
      assertThat(mappedCall.get("type")).isEqualTo("function_call");
      assertThat(mappedResult.get("type")).isEqualTo("function_call_output");
      assertThat(mappedCall.get("call_id")).isEqualTo(mappedResult.get("call_id"));
      assertThat(stored).containsExactly(rules, goal, use, returned, premature);
    } finally {
      server.stop(0);
    }
  }
}
