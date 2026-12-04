package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.IdentityApi;
import java.net.URI;
import java.net.http.*;
import java.util.*;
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
      "backend.agent.model-settings.master-keys.v1=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="
    })
class AgentModelHttpAcceptanceIT {
  @Autowired IdentityApi identity;
  @Autowired TaskStore tasks;
  @Autowired ConversationStore conversations;
  @Autowired com.donts.backend.agent.application.model.TaskModelSelections selections;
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
    if (value == null || value.isBlank()) {
      throw new IllegalStateException("Missing " + name);
    }
    return value;
  }

  @Test
  void missingPersonalModelKeepsCatalogUnsetAndRejectsTaskAdmission() throws Exception {
    String owner =
        identity
            .initialize(
                "unset-" + UUID.randomUUID().toString().substring(0, 12),
                "isolated-unset-password-2026")
            .id();
    String token = cn.dev33.satoken.stp.StpUtil.getStpLogic().createLoginSession(owner);
    var catalog = request("GET", "/api/v1/agent/model-profiles", token, null);
    Map<?, ?> data = (Map<?, ?>) JsonUtils.fromJson(catalog.body(), Map.class).get("data");
    assertThat(data.containsKey("defaultSource")).isTrue();
    assertThat(data.get("defaultSource")).isNull();
    assertThat(data.containsKey("deployment")).isFalse();
    assertThat((List<?>) data.get("items")).isEmpty();
    String conversation =
        conversations
            .createConversation(
                new com.donts.backend.identity.api.ExecutionIdentity.SessionReference(
                    owner,
                    com.donts.backend.agent.domain.task.service.ContentDigests.sha256(token)),
                UUID.randomUUID().toString(),
                null,
                null)
            .id();
    var refused =
        request(
            "POST",
            "/api/v1/agent/conversations/" + conversation + "/messages",
            token,
            JsonUtils.toJson(
                Map.of("operationId", UUID.randomUUID().toString(), "content", "没有模型不能执行")));
    assertThat(refused.statusCode()).isEqualTo(503);
    assertThat(JsonUtils.fromJson(refused.body(), Map.class).get("code"))
        .isEqualTo("agent_model_unavailable");
    assertThat(conversations.snapshot(owner, conversation).tasks()).isEmpty();
  }

  @Test
  void bearerCatalogAndConversationSelectionEnforceOwnershipAndReplay() throws Exception {
    String owner =
        identity
            .initialize(
                "http-" + UUID.randomUUID().toString().substring(0, 12),
                "isolated-http-password-2026")
            .id();
    String token = cn.dev33.satoken.stp.StpUtil.getStpLogic().createLoginSession(owner);
    String other =
        identity
            .initialize(
                "other-" + UUID.randomUUID().toString().substring(0, 12),
                "isolated-other-password-2026")
            .id();
    String otherToken = cn.dev33.satoken.stp.StpUtil.getStpLogic().createLoginSession(other);
    var providerCommand =
        Map.of(
            "operationId",
            UUID.randomUUID().toString(),
            "baseRevision",
            0,
            "name",
            "Provider",
            "apiStyle",
            "responses",
            "baseUrl",
            "https://provider.example/v1",
            "apiKey",
            "synthetic-private-key",
            "useProxy",
            false);
    var providerResponse =
        request("POST", "/api/v1/agent/model-providers", token, JsonUtils.toJson(providerCommand));
    assertThat(providerResponse.statusCode()).isEqualTo(200);
    assertThat(providerResponse.body()).doesNotContain("synthetic-private-key");
    Map<?, ?> provider =
        (Map<?, ?>)
            ((Map<?, ?>) JsonUtils.fromJson(providerResponse.body(), Map.class)).get("data");
    var providerList = request("GET", "/api/v1/agent/model-providers", token, null);
    assertThat(providerList.statusCode()).isEqualTo(200);
    assertThat(providerList.body())
        .contains("revision", "hasApiKey")
        .doesNotContain("synthetic-private-key");
    assertThat(
            request(
                    "PUT",
                    "/api/v1/agent/model-providers/" + provider.get("id"),
                    otherToken,
                    JsonUtils.toJson(
                        Map.of(
                            "operationId",
                            UUID.randomUUID().toString(),
                            "baseRevision",
                            1,
                            "name",
                            "Other",
                            "apiStyle",
                            "responses",
                            "baseUrl",
                            "https://provider.example/v1",
                            "useProxy",
                            false)))
                .statusCode())
        .isEqualTo(404);
    String operation = UUID.randomUUID().toString();
    var create =
        Map.of(
            "operationId",
            operation,
            "baseRevision",
            0,
            "name",
            "A",
            "providerId",
            provider.get("id"),
            "modelName",
            "model-a",
            "enabled",
            true);
    var created = request("POST", "/api/v1/agent/model-profiles", token, JsonUtils.toJson(create));
    Map<?, ?> createEnvelope = JsonUtils.fromJson(created.body(), Map.class);
    assertThat(created.statusCode())
        .as("code=%s desc=%s", createEnvelope.get("code"), createEnvelope.get("desc"))
        .isEqualTo(200);
    assertThat(created.body()).doesNotContain("synthetic-private-key");
    Map<?, ?> profile =
        (Map<?, ?>) ((Map<?, ?>) JsonUtils.fromJson(created.body(), Map.class)).get("data");
    var replay = request("POST", "/api/v1/agent/model-profiles", token, JsonUtils.toJson(create));
    assertThat(replay.body()).isEqualTo(created.body());
    var catalog = request("GET", "/api/v1/agent/model-profiles", token, null);
    assertThat(catalog.statusCode()).isEqualTo(200);
    assertThat(catalog.headers().firstValue("Cache-Control")).contains("no-store");
    Map<?, ?> page =
        (Map<?, ?>) ((Map<?, ?>) JsonUtils.fromJson(catalog.body(), Map.class)).get("data");
    String conversation =
        conversations
            .createConversation(
                new com.donts.backend.identity.api.ExecutionIdentity.SessionReference(
                    owner,
                    com.donts.backend.agent.domain.task.service.ContentDigests.sha256(token)),
                UUID.randomUUID().toString(),
                null,
                null)
            .id();
    var selection =
        Map.of(
            "source",
            "personal",
            "profileId",
            profile.get("id"),
            "expectedModelVersion",
            profile.get("configurationVersionId"),
            "expectedRevision",
            profile.get("revision"),
            "catalogRevision",
            page.get("revision"));
    var change =
        Map.of(
            "operationId",
            UUID.randomUUID().toString(),
            "baseSelectionRevision",
            0,
            "selection",
            selection);
    String endpoint = "/api/v1/agent/conversations/" + conversation + "/model";
    var selected = request("PUT", endpoint, token, JsonUtils.toJson(change));
    assertThat(selected.statusCode()).isEqualTo(200);
    assertThat(request("PUT", endpoint, token, JsonUtils.toJson(change)).body())
        .isEqualTo(selected.body());
    var stale = new HashMap<>(change);
    stale.put("operationId", UUID.randomUUID().toString());
    assertThat(request("PUT", endpoint, token, JsonUtils.toJson(stale)).statusCode())
        .isEqualTo(409);
    assertThat(request("GET", endpoint, otherToken, null).statusCode()).isEqualTo(404);
    assertThat(request("GET", endpoint, null, null).statusCode()).isEqualTo(401);
    var taskBody =
        Map.of(
            "operationId",
            UUID.randomUUID().toString(),
            "content",
            "HTTP projection",
            "action",
            "new_task");
    var enqueued =
        request(
            "POST",
            "/api/v1/agent/conversations/" + conversation + "/messages",
            token,
            JsonUtils.toJson(taskBody));
    assertThat(enqueued.statusCode()).isEqualTo(200);
    var lease = tasks.claim().orElseThrow();
    String requestId = UUID.randomUUID().toString();
    selections.beginRequest(lease, requestId);
    var snapshot =
        request("GET", "/api/v1/agent/conversations/" + conversation + "/snapshot", token, null);
    assertThat(snapshot.statusCode()).isEqualTo(200);
    assertThat(snapshot.body())
        .contains("inFlightModelRequest", requestId, String.valueOf(profile.get("id")))
        .doesNotContain("synthetic-private-key", "provider.example");
    selections.endRequest(lease, requestId);
    var finished =
        request("GET", "/api/v1/agent/conversations/" + conversation + "/snapshot", token, null);
    assertThat(finished.body()).doesNotContain("inFlightModelRequest");
    tasks.cancel(owner, lease.taskId());
    var createB = new HashMap<>(create);
    createB.put("operationId", UUID.randomUUID().toString());
    createB.put("name", "B");
    createB.put("modelName", "model-b");
    var createdB =
        request("POST", "/api/v1/agent/model-profiles", token, JsonUtils.toJson(createB));
    assertThat(createdB.statusCode()).isEqualTo(200);
    Map<?, ?> b =
        (Map<?, ?>) ((Map<?, ?>) JsonUtils.fromJson(createdB.body(), Map.class)).get("data");
    Map<String, Object> updateB = new HashMap<>(createB);
    updateB.put("operationId", UUID.randomUUID().toString());
    updateB.put("baseRevision", b.get("revision"));
    updateB.put("name", "B updated");
    String profileB = "/api/v1/agent/model-profiles/" + b.get("id");
    var updatedB = request("PUT", profileB, token, JsonUtils.toJson(updateB));
    assertThat(updatedB.statusCode()).isEqualTo(200);
    assertThat(updatedB.body()).doesNotContain("synthetic-b-key");
    b = (Map<?, ?>) ((Map<?, ?>) JsonUtils.fromJson(updatedB.body(), Map.class)).get("data");
    var freshCatalog = request("GET", "/api/v1/agent/model-profiles", token, null);
    Map<?, ?> freshPage =
        (Map<?, ?>) ((Map<?, ?>) JsonUtils.fromJson(freshCatalog.body(), Map.class)).get("data");
    var bSelection =
        Map.of(
            "source",
            "personal",
            "profileId",
            b.get("id"),
            "expectedModelVersion",
            b.get("configurationVersionId"),
            "expectedRevision",
            b.get("revision"),
            "catalogRevision",
            freshPage.get("revision"));
    var defaultCommand =
        Map.of(
            "operationId",
            UUID.randomUUID().toString(),
            "catalogRevision",
            freshPage.get("revision"),
            "selection",
            bSelection);
    assertThat(
            request(
                    "PUT",
                    "/api/v1/agent/model-profiles/default",
                    token,
                    JsonUtils.toJson(defaultCommand))
                .statusCode())
        .isEqualTo(200);
    var afterDefault = request("GET", "/api/v1/agent/model-profiles", token, null);
    Map<?, ?> afterPage =
        (Map<?, ?>) ((Map<?, ?>) JsonUtils.fromJson(afterDefault.body(), Map.class)).get("data");
    Map<String, Object> replacement = new HashMap<>(selection);
    replacement.put("catalogRevision", afterPage.get("revision"));
    var archive =
        Map.of(
            "operationId",
            UUID.randomUUID().toString(),
            "baseRevision",
            b.get("revision"),
            "catalogRevision",
            afterPage.get("revision"),
            "replacement",
            replacement);
    assertThat(
            request("POST", profileB + "/archive", token, JsonUtils.toJson(archive)).statusCode())
        .isEqualTo(200);
    assertThat(request("GET", endpoint, token, null).body())
        .contains(String.valueOf(profile.get("id")));
    assertThat(request("PUT", profileB, otherToken, JsonUtils.toJson(updateB)).statusCode())
        .isEqualTo(404);
    var finalCatalog = request("GET", "/api/v1/agent/model-profiles", token, null);
    Map<?, ?> finalPage =
        (Map<?, ?>) ((Map<?, ?>) JsonUtils.fromJson(finalCatalog.body(), Map.class)).get("data");
    Map<String, Object> initialChoice = new HashMap<>(selection);
    initialChoice.put("catalogRevision", finalPage.get("revision"));
    String createConversationOp = UUID.randomUUID().toString();
    var createConversation =
        Map.of("operationId", createConversationOp, "initialModelSelection", initialChoice);
    var newConversation =
        request("POST", "/api/v1/agent/conversations", token, JsonUtils.toJson(createConversation));
    assertThat(newConversation.statusCode()).isEqualTo(201);
    assertThat(
            request(
                    "POST",
                    "/api/v1/agent/conversations",
                    token,
                    JsonUtils.toJson(createConversation))
                .body())
        .isEqualTo(newConversation.body());
    var different = new HashMap<>(initialChoice);
    different.put("profileId", b.get("id"));
    assertThat(
            request(
                    "POST",
                    "/api/v1/agent/conversations",
                    token,
                    JsonUtils.toJson(
                        Map.of(
                            "operationId",
                            createConversationOp,
                            "initialModelSelection",
                            different)))
                .statusCode())
        .isEqualTo(409);
    Map<?, ?> newView =
        (Map<?, ?>) ((Map<?, ?>) JsonUtils.fromJson(newConversation.body(), Map.class)).get("data");
    String newId = String.valueOf(newView.get("id"));
    var repeatChoice =
        Map.of(
            "operationId",
            UUID.randomUUID().toString(),
            "baseSelectionRevision",
            1,
            "selection",
            initialChoice);
    assertThat(
            request(
                    "PUT",
                    "/api/v1/agent/conversations/" + newId + "/model",
                    token,
                    JsonUtils.toJson(repeatChoice))
                .statusCode())
        .isEqualTo(200);
    var staleTask =
        Map.of(
            "operationId",
            UUID.randomUUID().toString(),
            "content",
            "stale selection",
            "action",
            "new_task",
            "expectedSelectionRevision",
            1);
    assertThat(
            request(
                    "POST",
                    "/api/v1/agent/conversations/" + newId + "/messages",
                    token,
                    JsonUtils.toJson(staleTask))
                .statusCode())
        .isEqualTo(409);
    var currentTask = new HashMap<>(staleTask);
    currentTask.put("expectedSelectionRevision", 2);
    var acceptedTask =
        request(
            "POST",
            "/api/v1/agent/conversations/" + newId + "/messages",
            token,
            JsonUtils.toJson(currentTask));
    assertThat(acceptedTask.statusCode()).isEqualTo(200);
    Map<?, ?> acceptedData =
        (Map<?, ?>) ((Map<?, ?>) JsonUtils.fromJson(acceptedTask.body(), Map.class)).get("data");
    Map<?, ?> acceptedTaskView = (Map<?, ?>) acceptedData.get("task");
    tasks.cancel(owner, String.valueOf(acceptedTaskView.get("id")));
  }

  @Test
  void conversationTitleIsTrimmedUnicodeAndVisibleOnlyToTheOwner() throws Exception {
    var owner =
        identity
            .initialize(
                "rename-" + UUID.randomUUID().toString().substring(0, 12),
                "isolated-http-password-2026")
            .id();
    var other =
        identity
            .initialize(
                "rename-" + UUID.randomUUID().toString().substring(0, 12),
                "isolated-http-password-2026")
            .id();
    var login = cn.dev33.satoken.stp.StpUtil.getStpLogic();
    String token = login.createLoginSession(owner);
    String otherToken = login.createLoginSession(other);
    String conversation =
        conversations
            .createConversation(
                new com.donts.backend.identity.api.ExecutionIdentity.SessionReference(
                    owner,
                    com.donts.backend.agent.domain.task.service.ContentDigests.sha256(token)),
                UUID.randomUUID().toString(),
                null,
                null)
            .id();
    String path = "/api/v1/agent/conversations/" + conversation;
    for (String malformed :
        List.of(
            "{}",
            "{\"title\":null}",
            "{\"title\":\"  \"}",
            JsonUtils.toJson(Map.of("title", "\u00a0\u202f\u3000\ufeff")),
            JsonUtils.toJson(Map.of("title", "名".repeat(81))))) {
      var refused = request("PUT", path + "/title", token, malformed);
      assertThat(refused.statusCode()).isEqualTo(400);
      assertThat(JsonUtils.fromJson(refused.body(), Map.class).get("code"))
          .isEqualTo("invalid_input");
    }

    String title = "📝".repeat(80);
    String body = JsonUtils.toJson(Map.of("title", "\u00a0\u3000" + title + "\ufeff\u202f"));
    assertThat(request("PUT", path + "/title", otherToken, body).statusCode()).isEqualTo(404);
    var renamed = request("PUT", path + "/title", token, body);
    assertThat(renamed.statusCode()).isEqualTo(200);
    Map<?, ?> envelope = JsonUtils.fromJson(renamed.body(), Map.class);
    assertThat(envelope.get("code")).isEqualTo("success");
    assertThat(((Map<?, ?>) envelope.get("data")).get("title")).isEqualTo(title);

    var snapshot = request("GET", path + "/snapshot", token, null);
    assertThat(snapshot.statusCode()).isEqualTo(200);
    Map<?, ?> data = (Map<?, ?>) JsonUtils.fromJson(snapshot.body(), Map.class).get("data");
    assertThat(((Map<?, ?>) data.get("conversation")).get("title")).isEqualTo(title);
    var list = request("GET", "/api/v1/agent/conversations", token, null);
    assertThat(list.statusCode()).isEqualTo(200);
    List<?> entries = (List<?>) JsonUtils.fromJson(list.body(), Map.class).get("data");
    assertThat(entries)
        .singleElement()
        .satisfies(row -> assertThat(((Map<?, ?>) row).get("title")).isEqualTo(title));
  }

  private HttpResponse<String> request(String method, String path, String token, String body)
      throws Exception {
    var builder = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path));
    if (token != null) {
      builder.header("Authorization", "Bearer " + token);
    }
    if (body != null) {
      builder.header("Content-Type", "application/json");
    }
    return http.send(
        builder
            .method(
                method,
                body == null
                    ? HttpRequest.BodyPublishers.noBody()
                    : HttpRequest.BodyPublishers.ofString(body))
            .build(),
        HttpResponse.BodyHandlers.ofString());
  }
}
