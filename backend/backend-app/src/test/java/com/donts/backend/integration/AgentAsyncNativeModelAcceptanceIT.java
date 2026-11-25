package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.conversation.AsyncConversationTurns;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.conversation.port.ConversationTurnQueue;
import com.donts.backend.agent.application.model.ModelProfiles;
import com.donts.backend.agent.application.model.ModelProviders;
import com.donts.backend.agent.application.model.TaskModelSelections;
import com.donts.backend.agent.application.model.dto.*;
import com.donts.backend.agent.infrastructure.execution.conversation.ConversationTurnWorker;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.IdentityApi;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
    properties = {
      "backend.agent.worker-enabled=false",
      "backend.asset.enabled=false",
      "backend.agent.enabled=true",
      "backend.agent.allow-loopback-http=true",
      "backend.agent.model-settings.master-keys.v1=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="
    })
class AgentAsyncNativeModelAcceptanceIT {
  @Autowired IdentityApi identity;
  @Autowired ModelProfiles profiles;
  @Autowired ModelProviders providers;
  @Autowired TaskModelSelections selections;
  @Autowired ConversationStore conversations;
  @Autowired ConversationTurnQueue queue;
  @Autowired AsyncConversationTurns async;
  @LocalServerPort int port;

  @DynamicPropertySource
  static void isolated(DynamicPropertyRegistry registry) {
    String url = required("TEST_DATABASE_URL");
    if (!url.matches("jdbc:postgresql://127[.]0[.]0[.]1:[0-9]+/agent_test_[a-f0-9]+")) {
      throw new IllegalStateException("Explicit isolated TEST_DATABASE_URL required");
    }
    registry.add("spring.datasource.url", () -> url);
    registry.add("spring.datasource.username", () -> required("TEST_DATABASE_USER"));
    registry.add("spring.datasource.password", () -> required("TEST_DATABASE_PASSWORD"));
    registry.add("spring.data.redis.host", () -> "127.0.0.1");
    registry.add("spring.data.redis.port", () -> required("TEST_REDIS_PORT"));
    registry.add("spring.data.redis.password", () -> "");
  }

  private static String required(String name) {
    String value = System.getenv(name);
    if (value == null || value.isBlank()) throw new IllegalStateException("Missing " + name);
    return value;
  }

  @Test
  void acceptedBeforeRealSdkFinishesAndPinnedModelSurvivesSelectionChange() throws Exception {
    var entered = new CountDownLatch(1);
    var release = new CountDownLatch(1);
    var path = new AtomicReference<String>();
    var upstream = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    upstream.createContext(
        "/",
        exchange -> {
          path.set(exchange.getRequestURI().getPath());
          entered.countDown();
          try {
            if (!release.await(15, TimeUnit.SECONDS))
              throw new IllegalStateException("upstream blocked");
            byte[] bytes =
                ("data:"
                        + " {\"candidates\":[{\"content\":{\"role\":\"model\",\"parts\":[{\"functionCall\":{\"name\":\"respond_to_conversation\",\"args\":{\"action\":\"ANSWER\",\"text\":\"合成回答\"}}}]},\"finishReason\":\"STOP\"}]}\n\n")
                    .getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "text/event-stream");
            exchange.sendResponseHeaders(200, bytes.length);
            exchange.getResponseBody().write(bytes);
          } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
          } finally {
            exchange.close();
          }
        });
    upstream.start();
    ConversationTurnWorker worker = new ConversationTurnWorker(queue, async);
    try {
      String owner =
          identity
              .initialize(
                  "native-" + UUID.randomUUID().toString().substring(0, 12),
                  "isolated-native-password-2026")
              .id();
      var provider =
          providers.create(
              SandboxDatabase.liveSession(owner),
              ModelProviderCommand.builder()
                  .operationId(UUID.randomUUID().toString())
                  .baseRevision(0L)
                  .name("Synthetic Gemini")
                  .apiStyle("gemini")
                  .baseUrl("http://127.0.0.1:" + upstream.getAddress().getPort())
                  .apiKey("synthetic-only-key")
                  .useProxy(false)
                  .build());
      var b =
          profiles.create(
              owner,
              ModelProfileCommand.builder()
                  .operationId(UUID.randomUUID().toString())
                  .baseRevision(0L)
                  .name("B")
                  .providerId(provider.id())
                  .modelName("model-b")
                  .enabled(true)
                  .build());
      var a =
          profiles.create(
              owner,
              ModelProfileCommand.builder()
                  .operationId(UUID.randomUUID().toString())
                  .baseRevision(0L)
                  .name("A")
                  .providerId(provider.id())
                  .modelName("model-a")
                  .enabled(true)
                  .build());
      long catalog = profiles.list(owner, null, 10).revision();
      ModelSelection bSelection =
          new ModelSelection("personal", b.id(), b.configurationVersionId(), b.revision(), catalog);
      profiles.selectDefault(
          owner, new ModelDefaultCommand(UUID.randomUUID().toString(), catalog, bSelection));
      String token = cn.dev33.satoken.stp.StpUtil.getStpLogic().createLoginSession(owner);
      String conversation =
          conversations.createConversation(owner, UUID.randomUUID().toString()).id();
      String operation = UUID.randomUUID().toString();
      String json = JsonUtils.toJson(Map.of("operationId", operation, "content", "你好"));
      HttpRequest request =
          HttpRequest.newBuilder(
                  URI.create(
                      "http://127.0.0.1:"
                          + port
                          + "/api/v1/agent/conversations/"
                          + conversation
                          + "/messages"))
              .header("Authorization", "Bearer " + token)
              .header("Content-Type", "application/json")
              .header("Prefer", "respond-async")
              .timeout(Duration.ofSeconds(5))
              .POST(HttpRequest.BodyPublishers.ofString(json))
              .build();
      var accepted = HttpClient.newHttpClient().send(request, HttpResponse.BodyHandlers.ofString());
      assertThat(accepted.statusCode()).isEqualTo(202);
      assertThat(entered.getCount()).isEqualTo(1);
      ModelSelection aSelection =
          new ModelSelection(
              "personal",
              a.id(),
              a.configurationVersionId(),
              a.revision(),
              profiles.list(owner, null, 10).revision());
      selections.change(
          owner,
          conversation,
          new ModelSelectionCommand(UUID.randomUUID().toString(), 1L, aSelection));
      worker.start();
      assertThat(entered.await(10, TimeUnit.SECONDS)).isTrue();
      assertThat(path.get()).contains("model-b:streamGenerateContent");
      assertThat(conversations.snapshot(owner, conversation).messages().getFirst().turnStatus())
          .isEqualTo("queued");
      release.countDown();
      long deadline = System.nanoTime() + Duration.ofSeconds(20).toNanos();
      while (queue.hasPending(owner, conversation) && System.nanoTime() < deadline)
        Thread.sleep(25);
      assertThat(queue.hasPending(owner, conversation)).isFalse();
      var snapshot = conversations.snapshot(owner, conversation);
      assertThat(snapshot.messages().getFirst().turnStatus()).isEqualTo("completed");
      assertThat(snapshot.messages().getLast().content()).isEqualTo("合成回答");
    } finally {
      release.countDown();
      worker.stop();
      upstream.stop(0);
    }
  }
}
