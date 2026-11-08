package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.Statement;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.testcontainers.junit.jupiter.Testcontainers;
import tools.jackson.databind.JsonNode;

@Testcontainers
class DeviceAuthorizationIT extends BackendTestSupport {
  @BeforeEach
  void resetPublicHandshakeQuota() throws Exception {
    // 只清理本类专用Redis的公开授权限流窗口，使限流场景不会影响其他场景的执行顺序。
    String keys =
        REDIS
            .execInContainer(
                "redis-cli",
                "--raw",
                "--scan",
                "--pattern",
                "*donts:identity:rate:device-authorize:*")
            .getStdout();
    for (String key : keys.lines().filter(value -> !value.isBlank()).toList()) {
      assertThat(REDIS.execInContainer("redis-cli", "DEL", key).getExitCode()).isZero();
    }
  }

  @Test
  void pendingChallengeRequiresTrustedApprovalAndExchangesOnlyOnce() throws Exception {
    String browser = login("alice");
    String other = login("bob");
    HttpResponse<String> created =
        request("POST", "/api/v1/auth/device/authorize", null, Map.of("displayName", "真实CLI"));
    assertThat(created.statusCode()).isEqualTo(200);
    assertThat(created.headers().firstValue("cache-control")).contains("no-store");
    JsonNode grant = responseData(created);
    String device = grant.get("deviceCode").asString();
    String code = grant.get("userCode").asString();
    assertThat(grant.get("verificationUriComplete").asString())
        .doesNotContain(device)
        .contains(code);
    assertThat(
            request("POST", "/api/v1/auth/device/inspect", null, Map.of("userCode", code))
                .statusCode())
        .isEqualTo(401);
    assertThat(
            responseData(
                    request(
                        "POST", "/api/v1/auth/device/inspect", browser, Map.of("userCode", code)))
                .get("displayName")
                .asString())
        .isEqualTo("真实CLI");
    HttpResponse<String> pending =
        request("POST", "/api/v1/auth/device/token", null, Map.of("deviceCode", device));
    assertThat(pending.statusCode()).isEqualTo(428);
    assertThat(JSON.readTree(pending.body()).get("code").asString())
        .isEqualTo("authorization_pending");
    assertThat(pending.headers().firstValue("retry-after")).contains("5");
    assertThat(
            request("POST", "/api/v1/auth/device/token", null, Map.of("deviceCode", device))
                .statusCode())
        .isEqualTo(429);
    assertThat(
            request(
                    "POST",
                    "/api/v1/auth/device/decision",
                    browser,
                    Map.of("userCode", code, "decision", "allow"))
                .statusCode())
        .isEqualTo(200);
    assertThat(
            request("POST", "/api/v1/auth/device/inspect", other, Map.of("userCode", code))
                .statusCode())
        .isEqualTo(404);
    // 隔离数据库中推进这一挑战的业务时间，不固定等待五秒，也不修改服务端时钟。
    try (Connection connection = database();
        PreparedStatement sql =
            connection.prepareStatement(
                "UPDATE identity_device_authorizations SET last_polled_at=CURRENT_TIMESTAMP - interval '6 seconds' WHERE device_hash=?")) {
      sql.setString(1, digest(device));
      assertThat(sql.executeUpdate()).isEqualTo(1);
    }
    CompletableFuture<HttpResponse<String>> first =
        HTTP.sendAsync(
            buildRequest("POST", "/api/v1/auth/device/token", null, Map.of("deviceCode", device)),
            HttpResponse.BodyHandlers.ofString());
    CompletableFuture<HttpResponse<String>> second =
        HTTP.sendAsync(
            buildRequest("POST", "/api/v1/auth/device/token", null, Map.of("deviceCode", device)),
            HttpResponse.BodyHandlers.ofString());
    HttpResponse<String> a = first.get(20, TimeUnit.SECONDS);
    HttpResponse<String> b = second.get(20, TimeUnit.SECONDS);
    assertThat(List.of(a.statusCode(), b.statusCode())).containsExactlyInAnyOrder(200, 400);
    JsonNode login = responseData(a.statusCode() == 200 ? a : b);
    assertThat(login.get("user").get("username").asString()).isEqualTo("alice");
    assertThat(login.propertyNames())
        .containsExactlyInAnyOrder("token", "tokenType", "expiresAt", "user");
    String token = login.get("token").asString();
    assertThat(request("GET", "/api/v1/auth/me", token, null).statusCode()).isEqualTo(200);
  }

  @Test
  void deviceRevocationSurvivesRestartAndLeavesBrowserSessionWorking() throws Exception {
    String browser = login("features");
    String other = login("outsider");
    JsonNode grant =
        responseData(
            request(
                "POST", "/api/v1/auth/device/authorize", null, Map.of("displayName", "待撤销CLI")));
    assertThat(
            request(
                    "POST",
                    "/api/v1/auth/device/decision",
                    browser,
                    Map.of("userCode", grant.get("userCode").asString(), "decision", "allow"))
                .statusCode())
        .isEqualTo(200);
    HttpResponse<String> exchanged =
        request(
            "POST",
            "/api/v1/auth/device/token",
            null,
            Map.of("deviceCode", grant.get("deviceCode").asString()));
    assertThat(exchanged.statusCode()).isEqualTo(200);
    String token = responseData(exchanged).get("token").asString();
    JsonNode devices =
        responseData(request("GET", "/api/v1/auth/devices?pageSize=1", browser, null));
    assertThat(devices.get("total").asLong()).isEqualTo(1);
    JsonNode metadata = devices.get("items").get(0);
    assertThat(metadata.propertyNames())
        .containsExactlyInAnyOrder("id", "clientName", "createdAt", "expiresAt", "revokedAt");
    assertThat(metadata.get("revokedAt").isNull()).isTrue();
    String id = metadata.get("id").asString();
    assertThat(request("POST", "/api/v1/auth/devices/" + id + "/revoke", other, null).statusCode())
        .isEqualTo(404);
    assertThat(request("GET", "/api/v1/auth/me", token, null).statusCode()).isEqualTo(200);
    assertThat(
            request("POST", "/api/v1/auth/devices/" + id + "/revoke", browser, null).statusCode())
        .isEqualTo(200);
    assertThat(request("GET", "/api/v1/auth/me", token, null).statusCode()).isEqualTo(401);
    assertThat(request("GET", "/api/v1/auth/me", browser, null).statusCode()).isEqualTo(200);
    stop();
    start();
    assertThat(request("GET", "/api/v1/auth/me", token, null).statusCode()).isEqualTo(401);
    assertThat(request("GET", "/api/v1/auth/me", browser, null).statusCode()).isEqualTo(200);
    assertThat(
            responseData(request("GET", "/api/v1/auth/devices", browser, null))
                .get("items")
                .get(0)
                .get("revokedAt")
                .isString())
        .isTrue();
  }

  @Test
  void deniedExpiredAndMalformedChallengesNeverBecomeCredentials() throws Exception {
    String browser = login("alice");
    JsonNode grant =
        responseData(
            request("POST", "/api/v1/auth/device/authorize", null, Map.of("displayName", "拒绝设备")));
    assertThat(
            request(
                    "POST",
                    "/api/v1/auth/device/decision",
                    browser,
                    Map.of("userCode", grant.get("userCode").asString(), "decision", "deny"))
                .statusCode())
        .isEqualTo(200);
    assertThat(
            request(
                    "POST",
                    "/api/v1/auth/device/token",
                    null,
                    Map.of("deviceCode", grant.get("deviceCode").asString()))
                .statusCode())
        .isEqualTo(403);
    JsonNode expired =
        responseData(
            request("POST", "/api/v1/auth/device/authorize", null, Map.of("displayName", "过期设备")));
    try (Connection connection = database();
        PreparedStatement sql =
            connection.prepareStatement(
                "UPDATE identity_device_authorizations SET created_at=CURRENT_TIMESTAMP - interval '20 minutes', expires_at=CURRENT_TIMESTAMP - interval '10 minutes' WHERE device_hash=?")) {
      sql.setString(1, digest(expired.get("deviceCode").asString()));
      assertThat(sql.executeUpdate()).isEqualTo(1);
    }
    HttpResponse<String> expiredResult =
        request(
            "POST",
            "/api/v1/auth/device/token",
            null,
            Map.of("deviceCode", expired.get("deviceCode").asString()));
    assertThat(expiredResult.statusCode()).isEqualTo(400);
    assertThat(JSON.readTree(expiredResult.body()).get("code").asString())
        .isEqualTo("device_authorization_expired");
    assertThat(
            request(
                    "POST",
                    "/api/v1/auth/device/authorize",
                    null,
                    Map.of("displayName", "CLI", "ownerId", "spoof"))
                .statusCode())
        .isEqualTo(400);
    assertThat(
            request("POST", "/api/v1/auth/device/token", null, Map.of("deviceCode", 123))
                .statusCode())
        .isEqualTo(400);
    assertThat(request("GET", "/api/v1/auth/devices", null, null).statusCode()).isEqualTo(401);
  }

  @Test
  void sqlFailureCompensatesRedisSessionAndRetryCanExchangeAfterRollback() throws Exception {
    String browser = login("alice");
    JsonNode grant =
        responseData(
            request(
                "POST",
                "/api/v1/auth/device/authorize",
                null,
                Map.of("displayName", "session-metadata-failure")));
    String device = grant.get("deviceCode").asString();
    request(
        "POST",
        "/api/v1/auth/device/decision",
        browser,
        Map.of("userCode", grant.get("userCode").asString(), "decision", "allow"));
    long before = tokenKeyCount();
    try (Connection connection = database();
        Statement sql = connection.createStatement()) {
      sql.execute(
          """
          CREATE FUNCTION reject_device_metadata() RETURNS trigger LANGUAGE plpgsql AS $$
          BEGIN
            IF NEW.client_name = 'session-metadata-failure' THEN RAISE EXCEPTION 'test-only device metadata failure'; END IF;
            RETURN NEW;
          END $$;
          CREATE TRIGGER reject_device_metadata BEFORE INSERT ON identity_device_sessions
          FOR EACH ROW EXECUTE FUNCTION reject_device_metadata();
          """);
      try {
        assertThat(
                request("POST", "/api/v1/auth/device/token", null, Map.of("deviceCode", device))
                    .statusCode())
            .isEqualTo(500);
        assertThat(tokenKeyCount()).isEqualTo(before);
        try (PreparedStatement query =
            connection.prepareStatement(
                "SELECT state FROM identity_device_authorizations WHERE device_hash=?")) {
          query.setString(1, digest(device));
          try (ResultSet row = query.executeQuery()) {
            assertThat(row.next()).isTrue();
            assertThat(row.getString(1)).isEqualTo("approved");
          }
        }
      } finally {
        sql.execute(
            "DROP TRIGGER reject_device_metadata ON identity_device_sessions; DROP FUNCTION reject_device_metadata()");
      }
    }
    HttpResponse<String> success =
        request("POST", "/api/v1/auth/device/token", null, Map.of("deviceCode", device));
    assertThat(success.statusCode()).isEqualTo(200);
    assertThat(tokenKeyCount()).isEqualTo(before + 1);
    assertThat(
            request("GET", "/api/v1/auth/me", responseData(success).get("token").asString(), null)
                .statusCode())
        .isEqualTo(200);
    String token = responseData(success).get("token").asString();
    assertThat(request("POST", "/api/v1/auth/logout", token, null).statusCode()).isEqualTo(200);
    assertThat(request("GET", "/api/v1/auth/me", token, null).statusCode()).isEqualTo(401);
    JsonNode listed = responseData(request("GET", "/api/v1/auth/devices", browser, null));
    boolean recorded = false;
    for (JsonNode session : listed.get("items")) {
      if (session.get("clientName").asString().equals("session-metadata-failure")) {
        recorded = true;
        assertThat(session.get("revokedAt").isString()).isTrue();
      }
    }
    assertThat(recorded).isTrue();
  }

  @Test
  void publicHandshakeRateLimitIsSharedAndFailsWithHonest429() throws Exception {
    boolean limited = false;
    for (int index = 0; index < 11; index++) {
      int status =
          request(
                  "POST",
                  "/api/v1/auth/device/authorize",
                  null,
                  Map.of("displayName", "rate-check"))
              .statusCode();
      if (status == 429) {
        limited = true;
        break;
      }
      assertThat(status).isEqualTo(200);
    }
    assertThat(limited).isTrue();
  }

  private long tokenKeyCount() throws Exception {
    // 原始测试令牌只在JVM内计数，不输出键名或凭据。
    String keys =
        REDIS
            .execInContainer(
                "redis-cli", "--raw", "--scan", "--pattern", "Authorization:login:token:*")
            .getStdout();
    return keys.lines().filter(value -> !value.isBlank()).count();
  }

  private String digest(String code) throws Exception {
    return HexFormat.of()
        .formatHex(
            MessageDigest.getInstance("SHA-256").digest(code.getBytes(StandardCharsets.UTF_8)));
  }
}
