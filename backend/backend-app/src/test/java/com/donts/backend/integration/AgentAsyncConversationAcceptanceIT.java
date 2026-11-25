package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.conversation.AsyncConversationTurns;
import com.donts.backend.agent.application.conversation.dto.ConversationSnapshot;
import com.donts.backend.agent.application.conversation.dto.ConversationTurn;
import com.donts.backend.agent.application.conversation.dto.ConversationTurnBinding;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.conversation.port.ConversationTurnModel;
import com.donts.backend.agent.application.conversation.port.ConversationTurnQueue;
import com.donts.backend.agent.application.model.ModelProfiles;
import com.donts.backend.agent.application.model.ModelProviders;
import com.donts.backend.agent.application.model.TaskModelSelections;
import com.donts.backend.agent.application.model.dto.ModelProfileCommand;
import com.donts.backend.agent.application.model.dto.ModelSelection;
import com.donts.backend.agent.application.model.dto.ModelSelectionCommand;
import com.donts.backend.agent.infrastructure.execution.conversation.ConversationTurnWorker;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.IdentityApi;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
    properties = {
      "backend.agent.worker-enabled=false",
      "backend.asset.enabled=false",
      "backend.agent.enabled=true",
      "backend.agent.model-settings.master-keys.v1=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="
    })
class AgentAsyncConversationAcceptanceIT {
  @Autowired IdentityApi identity;
  @Autowired ModelProfiles profiles;
  @Autowired TaskModelSelections selections;
  @Autowired ModelProviders providers;
  @Autowired ConversationStore conversations;
  @Autowired ConversationTurnQueue queue;
  @Autowired AsyncConversationTurns async;
  @Autowired JdbcTemplate jdbc;
  @MockitoBean ConversationTurnModel model;
  @LocalServerPort int port;
  final HttpClient http = HttpClient.newHttpClient();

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

  static String required(String name) {
    String value = System.getenv(name);
    if (value == null || value.isBlank()) throw new IllegalStateException("Missing " + name);
    return value;
  }

  @Test
  void durableAcceptedMessagesReplayAndProcessInOrderWithLeaseRecovery() throws Exception {
    String owner =
        identity
            .initialize(
                "async-" + UUID.randomUUID().toString().substring(0, 12),
                "isolated-async-password-2026")
            .id();
    PersonalModelFixture.select(providers, profiles, owner);
    var original = profiles.list(owner, null, 10).items().getFirst();
    var other =
        profiles.create(
            owner,
            ModelProfileCommand.builder()
                .operationId(UUID.randomUUID().toString())
                .baseRevision(0L)
                .name("other model")
                .providerId(original.providerId())
                .modelName("other")
                .enabled(true)
                .build());
    long catalogRevision = profiles.list(owner, null, 10).revision();
    String token = cn.dev33.satoken.stp.StpUtil.getStpLogic().createLoginSession(owner);
    String conversation =
        conversations.createConversation(owner, UUID.randomUUID().toString()).id();
    String firstOp = UUID.randomUUID().toString();
    String secondOp = UUID.randomUUID().toString();
    List<ConversationSnapshot> seen = new CopyOnWriteArrayList<>();
    List<ConversationTurnBinding> bindings = new CopyOnWriteArrayList<>();
    when(model.respondBound(any(), anyString(), any(), anyList(), any()))
        .thenAnswer(
            invocation -> {
              ConversationSnapshot snapshot = invocation.getArgument(2);
              seen.add(snapshot);
              bindings.add(invocation.getArgument(4));
              String text = invocation.getArgument(1);
              if (text.equals("trigger-error"))
                throw new IllegalStateException("private provider details");
              var decision =
                  ConversationTurn.Decision.builder()
                      .action(ConversationTurn.Action.ANSWER)
                      .text("answer " + text)
                      .build();
              return new ConversationTurn(decision, null, 1);
            });
    var first = post(token, conversation, firstOp, "same");
    var second = post(token, conversation, secondOp, "same");
    assertThat(first.statusCode()).isEqualTo(202);
    assertThat(second.statusCode()).isEqualTo(202);
    assertThat(first.headers().firstValue("Preference-Applied")).contains("respond-async");
    assertThat(first.body()).contains("queued", firstOp);
    assertThat(post(token, conversation, firstOp, "same").statusCode()).isEqualTo(202);
    assertThat(post(token, conversation, firstOp, "different").statusCode()).isEqualTo(409);
    verifyNoInteractions(model);
    var replacement =
        new ModelSelection(
            "personal",
            other.id(),
            other.configurationVersionId(),
            other.revision(),
            catalogRevision);
    selections.change(
        owner,
        conversation,
        new ModelSelectionCommand(UUID.randomUUID().toString(), 1L, replacement));
    assertThat(conversations.snapshot(owner, conversation).messages())
        .extracting(m -> m.operationId())
        .containsExactly(firstOp, secondOp);
    var lease1 = queue.claim().orElseThrow();
    assertThat(lease1.operationId()).isEqualTo(firstOp);
    assertThat(queue.claim()).isEmpty();
    jdbc.update(
        "UPDATE agent_conversation_turn_queue SET lease_until=now()-interval '1 second' WHERE id=?",
        lease1.id());
    var recovered = queue.claim().orElseThrow();
    assertThat(recovered.id()).isEqualTo(lease1.id());
    assertThat(recovered.leaseToken()).isNotEqualTo(lease1.leaseToken());
    async.process(lease1);
    assertThat(conversations.snapshot(owner, conversation).messages()).hasSize(2);
    async.process(recovered);
    var next = queue.claim().orElseThrow();
    assertThat(next.operationId()).isEqualTo(secondOp);
    async.process(next);
    var snapshot = conversations.snapshot(owner, conversation);
    assertThat(snapshot.messages()).hasSize(4);
    assertThat(
            snapshot.messages().stream()
                .filter(m -> firstOp.equals(m.operationId()))
                .findFirst()
                .orElseThrow()
                .turnStatus())
        .isEqualTo("completed");
    assertThat(bindings)
        .hasSize(3)
        .allSatisfy(
            binding ->
                assertThat(binding.selection().expectedModelVersion())
                    .isEqualTo(original.configurationVersionId()));
    assertThat(seen.get(1).messages()).isEmpty();
    assertThat(
            seen.get(2).messages().stream()
                .map(m -> m.operationId())
                .filter(java.util.Objects::nonNull))
        .containsExactly(firstOp);
    assertThat(conversations.events(owner, conversation, 0))
        .anySatisfy(event -> assertThat(JsonUtils.toJson(event)).contains(firstOp));
    String failedOp = UUID.randomUUID().toString();
    assertThat(post(token, conversation, failedOp, "trigger-error").statusCode()).isEqualTo(202);
    async.process(queue.claim().orElseThrow());
    var failed = conversations.snapshot(owner, conversation).messages();
    assertThat(
            failed.stream()
                .filter(m -> failedOp.equals(m.operationId()))
                .findFirst()
                .orElseThrow()
                .turnStatus())
        .isEqualTo("failed");
    assertThat(failed.getLast().content())
        .contains("处理失败")
        .doesNotContain("private provider details");
    String currentOperation = UUID.randomUUID().toString();
    assertThat(post(token, conversation, currentOperation, "current").statusCode()).isEqualTo(202);
    for (int index = 0; index < 21; index++) {
      assertThat(
              post(token, conversation, UUID.randomUUID().toString(), "future-" + index)
                  .statusCode())
          .isEqualTo(202);
    }
    var currentJob = queue.claim().orElseThrow();
    assertThat(currentJob.operationId()).isEqualTo(currentOperation);
    async.process(currentJob);
    var history = seen.getLast().messages();
    assertThat(history)
        .extracting(m -> m.content())
        .contains("answer same")
        .noneMatch(text -> text.equals("current") || text.startsWith("future-"));
    var worker = new ConversationTurnWorker(queue, async);
    worker.start();
    try {
      long deadline = System.nanoTime() + Duration.ofSeconds(30).toNanos();
      while (queue.hasPending(owner, conversation) && System.nanoTime() < deadline) {
        Thread.sleep(25);
      }
      assertThat(queue.hasPending(owner, conversation)).isFalse();
    } finally {
      worker.stop();
    }
    assertThat(
            conversations.snapshot(owner, conversation).messages().stream()
                .filter(message -> message.operationId() != null)
                .filter(message -> message.content().startsWith("future-"))
                .toList())
        .hasSize(21)
        .allSatisfy(message -> assertThat(message.turnStatus()).isEqualTo("completed"));

    String revokedOwner =
        identity
            .initialize(
                "revoked-" + UUID.randomUUID().toString().substring(0, 10),
                "isolated-revoked-password-2026")
            .id();
    PersonalModelFixture.select(providers, profiles, revokedOwner);
    String revokedToken =
        cn.dev33.satoken.stp.StpUtil.getStpLogic().createLoginSession(revokedOwner);
    String revokedConversation =
        conversations.createConversation(revokedOwner, UUID.randomUUID().toString()).id();
    String revokedOperation = UUID.randomUUID().toString();
    assertThat(
            post(revokedToken, revokedConversation, revokedOperation, "secret request")
                .statusCode())
        .isEqualTo(202);
    var revokedJob = queue.claim().orElseThrow();
    int callsBeforeRevocation = seen.size();
    cn.dev33.satoken.stp.StpUtil.getStpLogic().logoutByTokenValue(revokedToken);
    async.process(revokedJob);
    assertThat(seen).hasSize(callsBeforeRevocation);
    assertThat(
            conversations.snapshot(revokedOwner, revokedConversation).messages().stream()
                .filter(message -> revokedOperation.equals(message.operationId()))
                .findFirst()
                .orElseThrow()
                .turnStatus())
        .isEqualTo("failed");
  }

  private HttpResponse<String> post(
      String token, String conversation, String operation, String text) throws Exception {
    String body = JsonUtils.toJson(Map.of("operationId", operation, "content", text));
    HttpRequest req =
        HttpRequest.newBuilder(
                URI.create(
                    "http://127.0.0.1:"
                        + port
                        + "/api/v1/agent/conversations/"
                        + conversation
                        + "/messages"))
            .timeout(Duration.ofSeconds(5))
            .header("Authorization", "Bearer " + token)
            .header("Content-Type", "application/json")
            .header("Prefer", "respond-async")
            .POST(HttpRequest.BodyPublishers.ofString(body))
            .build();
    return http.send(req, HttpResponse.BodyHandlers.ofString());
  }
}
