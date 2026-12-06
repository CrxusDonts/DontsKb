package com.donts.backend.integration;

import static com.donts.backend.agent.application.serviceconfig.dto.ToolServiceProvider.*;
import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.model.ModelProfiles;
import com.donts.backend.agent.application.serviceconfig.ToolServiceSettings;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.*;
import java.net.URI;
import java.net.http.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.*;

@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
    properties = {
      "backend.agent.worker-enabled=false",
      "backend.asset.enabled=false",
      "backend.agent.model-settings.master-keys.v1=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="
    })
class AgentToolServiceSettingsAcceptanceIT {
  @org.springframework.beans.factory.annotation.Autowired
  com.donts.backend.agent.application.model.ModelProviders modelProviders;

  @Autowired IdentityApi identity;
  @Autowired ModelProfiles profiles;
  @Autowired ToolServiceSettings settings;
  @Autowired TaskStore tasks;
  @Autowired ConversationStore conversations;
  @Autowired JdbcTemplate jdbc;
  @LocalServerPort int port;
  final HttpClient http = HttpClient.newHttpClient();

  @DynamicPropertySource
  static void isolated(DynamicPropertyRegistry registry) {
    String url = required("TEST_DATABASE_URL");
    if (!url.matches("jdbc:postgresql://127[.]0[.]0[.]1:[0-9]+/agent_test_[a-f0-9]+"))
      throw new IllegalStateException("Explicit dedicated TEST_DATABASE_URL required");
    registry.add("spring.datasource.url", () -> url);
    registry.add("spring.datasource.username", () -> required("TEST_DATABASE_USER"));
    registry.add("spring.datasource.password", () -> required("TEST_DATABASE_PASSWORD"));
    registry.add("spring.data.redis.host", () -> "127.0.0.1");
    registry.add("spring.data.redis.port", () -> required("TEST_REDIS_PORT"));
    registry.add("spring.data.redis.password", () -> "");
  }

  static String required(String key) {
    return Objects.requireNonNull(System.getenv(key), key);
  }

  @Test
  void actualHttpEncryptionReplayOwnershipAndTaskVersionBinding() throws Exception {
    String owner =
        identity
            .initialize(
                "svc-" + UUID.randomUUID().toString().substring(0, 12),
                "isolated-service-password-2026")
            .id();
    String other =
        identity
            .initialize(
                "svc-" + UUID.randomUUID().toString().substring(0, 12),
                "isolated-service-password-2026")
            .id();
    String token = cn.dev33.satoken.stp.StpUtil.getStpLogic().createLoginSession(owner);
    String otherToken = cn.dev33.satoken.stp.StpUtil.getStpLogic().createLoginSession(other);
    String path = "/api/v1/agent/service-settings/tavily";
    assertThat(request("GET", path, null, null).statusCode()).isEqualTo(401);
    var initial = request("GET", path, token, null);
    assertThat(initial.headers().firstValue("Cache-Control")).contains("no-store");
    assertThat(data(initial).get("revision")).isEqualTo(0);
    assertThat(data(initial).containsKey("templateId")).isTrue();
    var command = new LinkedHashMap<String, Object>();
    command.put("operationId", UUID.randomUUID().toString());
    command.put("baseRevision", 0);
    command.put("enabled", true);
    command.put("apiKey", "synthetic-private-service-key");
    command.put("templateId", null);
    command.put("clearCredential", false);
    String body = JsonUtils.toJson(command);
    var saved = request("PUT", path, token, body);
    assertThat(saved.statusCode()).isEqualTo(200);
    assertThat(data(saved).get("available")).isEqualTo(true);
    assertThat(saved.body()).doesNotContain("synthetic-private-service-key");
    String ciphertext =
        jdbc.queryForObject(
            "SELECT credential FROM agent_tool_service_versions WHERE owner_id=? AND provider='tavily'",
            String.class,
            owner);
    assertThat(ciphertext).startsWith("v1:").doesNotContain("synthetic-private-service-key");
    assertThat(data(request("GET", path, otherToken, null)).get("revision")).isEqualTo(0);
    PersonalModelFixture.select(modelProviders, profiles, owner);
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
    var admitted =
        request(
            "POST",
            "/api/v1/agent/conversations/" + conversation + "/messages",
            token,
            JsonUtils.toJson(
                Map.of("operationId", UUID.randomUUID().toString(), "content", "绑定配置")));
    assertThat(admitted.statusCode()).isEqualTo(200);
    String taskId = (String) ((Map<?, ?>) data(admitted).get("task")).get("id");
    var frozen = settings.forTask(owner, taskId, TAVILY).orElseThrow();
    command.put("operationId", UUID.randomUUID().toString());
    command.put("baseRevision", 1);
    command.put("apiKey", "rotated-private-service-key");
    assertThat(request("PUT", path, token, JsonUtils.toJson(command)).statusCode()).isEqualTo(200);
    assertThat(settings.current(owner, TAVILY).orElseThrow().apiKey())
        .isEqualTo("rotated-private-service-key");
    assertThat(settings.forTask(owner, taskId, TAVILY).orElseThrow()).isEqualTo(frozen);
    assertThat(request("PUT", path, token, body).body()).isEqualTo(saved.body());
    command.put("baseRevision", 0);
    assertThat(request("PUT", path, token, JsonUtils.toJson(command)).statusCode()).isEqualTo(409);
    command.put("operationId", UUID.randomUUID().toString());
    command.put("baseRevision", 2);
    command.put("enabled", false);
    command.put("apiKey", null);
    assertThat(request("PUT", path, token, JsonUtils.toJson(command)).statusCode()).isEqualTo(200);
    assertThat(settings.forTask(owner, taskId, TAVILY)).isEmpty();
    assertThat(settings.forCleanup(owner, TAVILY, frozen.version()).apiKey())
        .isEqualTo("synthetic-private-service-key");
    assertThat(settings.forTask(other, taskId, TAVILY)).isEmpty();
    assertThat(
            jdbc.queryForObject(
                "SELECT count(*) FROM agent_idempotency_operations WHERE scope='tool_service' AND receipt::text LIKE '%synthetic-private-service-key%'",
                Integer.class))
        .isZero();
    tasks.cancel(owner, taskId);
    cn.dev33.satoken.stp.StpUtil.logoutByTokenValue(token);
    assertThat(request("PUT", path, token, body).statusCode()).isEqualTo(401);
  }

  Map<?, ?> data(HttpResponse<String> response) {
    return (Map<?, ?>) JsonUtils.fromJson(response.body(), Map.class).get("data");
  }

  HttpResponse<String> request(String method, String path, String token, String body)
      throws Exception {
    var builder = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path));
    if (token != null) builder.header("Authorization", "Bearer " + token);
    builder.header("Content-Type", "application/json");
    builder.method(
        method,
        body == null
            ? HttpRequest.BodyPublishers.noBody()
            : HttpRequest.BodyPublishers.ofString(body));
    return http.send(builder.build(), HttpResponse.BodyHandlers.ofString());
  }
}
