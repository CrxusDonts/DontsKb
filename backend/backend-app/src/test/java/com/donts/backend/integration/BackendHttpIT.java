package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.Statement;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.testcontainers.junit.jupiter.Testcontainers;
import tools.jackson.databind.JsonNode;

@Testcontainers
class BackendHttpIT extends BackendTestSupport {
  private static JsonNode treeNode(JsonNode nodes, String id) {
    for (JsonNode node : nodes) {
      if (id.equals(node.get("id").asString())) {
        return node;
      }
    }
    throw new AssertionError("响应缺少本次创建的树节点");
  }

  @Test
  void savesAndReopensDocumentAfterRealProcessRestart() throws Exception {
    String token = login("alice");
    HttpResponse<String> created =
        request("POST", "/api/v1/documents", token, input("初始标题", "第一段", null));
    assertThat(created.statusCode()).isEqualTo(201);
    JsonNode initial = responseData(created);
    assertThat(Instant.parse(initial.get("createdAt").asString())).isNotNull();
    assertThat(Instant.parse(initial.get("updatedAt").asString())).isNotNull();
    String id = initial.get("id").asString();
    assertThat(initial.get("revision").asLong()).isEqualTo(1);
    assertThat(created.headers().firstValue("location")).contains("/api/v1/documents/" + id);

    HttpResponse<String> saved =
        request("PUT", "/api/v1/documents/" + id, token, input("新标题", "保存后的正文", 1L));
    assertThat(saved.statusCode()).isEqualTo(200);
    assertThat(responseData(saved).get("revision").asLong()).isEqualTo(2);

    // 保持数据库和 Redis 容器不变，真正关闭并重新启动独立 JVM。
    stop();
    start();
    HttpResponse<String> reopened = request("GET", "/api/v1/documents/" + id, token, null);
    assertThat(reopened.statusCode()).isEqualTo(200);
    JsonNode document = responseData(reopened);
    assertThat(Instant.parse(document.get("createdAt").asString())).isNotNull();
    assertThat(Instant.parse(document.get("updatedAt").asString())).isNotNull();
    assertThat(document.get("title").asString()).isEqualTo("新标题");
    assertThat(document.get("revision").asLong()).isEqualTo(2);
    assertThat(
            document
                .get("content")
                .get("editor")
                .get("content")
                .get(0)
                .get("content")
                .get(0)
                .get("text")
                .asString())
        .isEqualTo("保存后的正文");
    assertThat(countVersions(id)).isEqualTo(2);
    JsonNode currentUser = responseData(request("GET", "/api/v1/auth/me", token, null));
    assertThat(currentUser.get("username").asString()).isEqualTo("alice");
    JsonNode summaries = responseData(request("GET", "/api/v1/documents", token, null));
    assertThat(summaries.isArray()).isTrue();
    assertThat(summaries.size()).isGreaterThan(0);
    for (JsonNode summary : summaries) {
      assertThat(Instant.parse(summary.get("updatedAt").asString())).isNotNull();
    }
  }

  @Test
  void rejectsUnauthorizedAndCrossOwnerAccess() throws Exception {
    assertThat(request("GET", "/api/v1/documents", null, null).statusCode()).isEqualTo(401);
    String alice = login("alice");
    String bob = login("bob");
    String id =
        responseData(request("POST", "/api/v1/documents", alice, input("私有文档", "不能跨账号读取", null)))
            .get("id")
            .asString();
    assertThat(request("GET", "/api/v1/documents/" + id, bob, null).statusCode()).isEqualTo(404);
    assertThat(request("PUT", "/api/v1/documents/" + id, bob, input("越权修改", "拒绝", 1L)).statusCode())
        .isEqualTo(404);
    assertThat(countVersions(id)).isEqualTo(1);
  }

  @Test
  void concurrentSavesHaveOneWinnerAndOneConflict() throws Exception {
    String token = login("alice");
    String id =
        responseData(request("POST", "/api/v1/documents", token, input("并发文档", "初始", null)))
            .get("id")
            .asString();
    HttpRequest first =
        buildRequest("PUT", "/api/v1/documents/" + id, token, input("版本甲", "甲", 1L));
    HttpRequest second =
        buildRequest("PUT", "/api/v1/documents/" + id, token, input("版本乙", "乙", 1L));
    CompletableFuture<HttpResponse<String>> a =
        HTTP.sendAsync(first, HttpResponse.BodyHandlers.ofString());
    CompletableFuture<HttpResponse<String>> b =
        HTTP.sendAsync(second, HttpResponse.BodyHandlers.ofString());
    HttpResponse<String> firstResult = a.get(20, TimeUnit.SECONDS);
    HttpResponse<String> secondResult = b.get(20, TimeUnit.SECONDS);
    assertThat(List.of(firstResult.statusCode(), secondResult.statusCode()))
        .containsExactlyInAnyOrder(200, 409);
    responseData(firstResult);
    responseData(secondResult);
    assertThat(countVersions(id)).isEqualTo(2);
  }

  @Test
  void failedHistoryInsertRollsBackActualDocumentUpdate() throws Exception {
    String token = login("alice");
    String id =
        responseData(request("POST", "/api/v1/documents", token, input("回滚前", "原正文", null)))
            .get("id")
            .asString();
    try (Connection connection = database();
        Statement sql = connection.createStatement()) {
      sql.execute(
          """
          CREATE FUNCTION reject_test_history() RETURNS trigger LANGUAGE plpgsql AS $$
          BEGIN
            IF NEW.title = 'force-history-failure' THEN
              RAISE EXCEPTION 'test-only history rejection';
            END IF;
            RETURN NEW;
          END $$;
          CREATE TRIGGER reject_test_history BEFORE INSERT ON knowledge_document_versions
          FOR EACH ROW EXECUTE FUNCTION reject_test_history();
          """);
      try {
        assertThat(
                request(
                        "PUT",
                        "/api/v1/documents/" + id,
                        token,
                        input("force-history-failure", "不得保存", 1L))
                    .statusCode())
            .isEqualTo(500);
        JsonNode afterFailure =
            responseData(request("GET", "/api/v1/documents/" + id, token, null));
        assertThat(afterFailure.get("revision").asLong()).isEqualTo(1);
        assertThat(afterFailure.get("title").asString()).isEqualTo("回滚前");
        assertThat(countVersions(id)).isEqualTo(1);
      } finally {
        sql.execute(
            "DROP TRIGGER reject_test_history ON knowledge_document_versions; DROP FUNCTION"
                + " reject_test_history()");
      }
    }
  }

  @Test
  void validatesContentUnknownFieldsAndRequestSize() throws Exception {
    String token = login("alice");
    Map<String, Object> payload = input("未知字段", "正文", null);
    payload.put("ownerId", "someone-else");
    assertThat(request("POST", "/api/v1/documents", token, payload).statusCode()).isEqualTo(400);
    assertThat(
            request(
                    "POST",
                    "/api/v1/documents",
                    token,
                    Map.of(
                        "title",
                        "非法节点",
                        "content",
                        Map.of("schemaVersion", 4, "root", Map.of("type", "doc"))))
                .statusCode())
        .isEqualTo(400);
    assertThat(
            request("POST", "/api/v1/documents", token, input("过大正文", "a".repeat(8_388_609), null))
                .statusCode())
        .isEqualTo(413);
    assertThat(request("GET", "/api/v1/documents?limit=0", token, null).statusCode())
        .isEqualTo(400);
  }

  @Test
  void rejectsCoercedTypesAndInvalidUnicodeWithoutChangingDocumentOrHistory() throws Exception {
    String token = login("alice");
    JsonNode initial =
        responseData(request("POST", "/api/v1/documents", token, input("严格类型", "原始正文", null)));
    String id = initial.get("id").asString();
    String validBody = JSON.writeValueAsString(input("严格类型", "原始正文", 1L));
    Map<String, String> invalidBodies = new LinkedHashMap<>();
    invalidBodies.put(
        "decimal revision", validBody.replace("\"baseRevision\":1", "\"baseRevision\":1.9"));
    invalidBodies.put(
        "string revision", validBody.replace("\"baseRevision\":1", "\"baseRevision\":\"1\""));
    invalidBodies.put(
        "null revision", validBody.replace("\"baseRevision\":1", "\"baseRevision\":null"));
    invalidBodies.put(
        "nonpositive revision", validBody.replace("\"baseRevision\":1", "\"baseRevision\":0"));
    invalidBodies.put("missing revision", JSON.writeValueAsString(input("严格类型", "原始正文", null)));
    invalidBodies.put("numeric title", validBody.replace("\"title\":\"严格类型\"", "\"title\":12"));
    invalidBodies.put("boolean title", validBody.replace("\"title\":\"严格类型\"", "\"title\":true"));
    invalidBodies.put("numeric text", validBody.replace("\"text\":\"原始正文\"", "\"text\":12"));
    invalidBodies.put("boolean text", validBody.replace("\"text\":\"原始正文\"", "\"text\":true"));
    invalidBodies.put(
        "decimal schema version",
        validBody.replace("\"schemaVersion\":4", "\"schemaVersion\":4.9"));
    invalidBodies.put(
        "string schema version",
        validBody.replace("\"schemaVersion\":4", "\"schemaVersion\":\"4\""));
    invalidBodies.put("NUL text", validBody.replace("原始正文", "\\u0000"));
    invalidBodies.put("unpaired surrogate text", validBody.replace("原始正文", "\\ud800"));

    // 原始 JSON 直接通过 HTTP 发送，避免客户端重新编码隐藏非法 Unicode 或类型转换。
    for (Map.Entry<String, String> invalid : invalidBodies.entrySet()) {
      assertThat(invalid.getValue()).as(invalid.getKey()).isNotEqualTo(validBody);
      HttpRequest rejectedRequest =
          HttpRequest.newBuilder(URI.create(origin + "/api/v1/documents/" + id))
              .timeout(Duration.ofSeconds(15))
              .header("Authorization", "Bearer " + token)
              .header("Content-Type", "application/json")
              .PUT(HttpRequest.BodyPublishers.ofString(invalid.getValue()))
              .build();
      HttpResponse<String> rejected =
          HTTP.send(rejectedRequest, HttpResponse.BodyHandlers.ofString());
      assertThat(rejected.statusCode()).as(invalid.getKey()).isEqualTo(400);
      assertThat(responseData(rejected).isNull()).isTrue();
      assertThat(JSON.readTree(rejected.body()).get("code").asString()).isEqualTo("invalid_input");

      // 每个拒绝场景后重新读取正文并查询真实历史，确保失败未产生任何持久化变更。
      JsonNode unchanged = responseData(request("GET", "/api/v1/documents/" + id, token, null));
      assertThat(unchanged).as(invalid.getKey()).isEqualTo(initial);
      assertThat(unchanged.get("revision").asLong()).isEqualTo(1);
      assertThat(countVersions(id)).as(invalid.getKey()).isEqualTo(1);
    }
  }

  @Test
  void revokedSessionCannotReadPrivateDocuments() throws Exception {
    String token = login("bob");
    HttpResponse<String> loggedOut = request("POST", "/api/v1/auth/logout", token, null);
    assertThat(loggedOut.statusCode()).isEqualTo(200);
    assertThat(responseData(loggedOut).isNull()).isTrue();
    assertThat(request("GET", "/api/v1/documents", token, null).statusCode()).isEqualTo(401);
    assertThat(request("GET", "/api/v1/auth/me", token, null).statusCode()).isEqualTo(401);
  }

  @Test
  void loginIsLimitedAndNoPublicRegistrationExists() throws Exception {
    for (int attempt = 0; attempt < 10; attempt++) {
      assertThat(
              request(
                      "POST",
                      "/api/v1/auth/login",
                      null,
                      Map.of("username", "limited-user", "password", TEST_PASSWORD))
                  .statusCode())
          .isEqualTo(401);
    }
    assertThat(
            request(
                    "POST",
                    "/api/v1/auth/login",
                    null,
                    Map.of("username", "limited-user", "password", TEST_PASSWORD))
                .statusCode())
        .isEqualTo(429);
    assertThat(request("POST", "/api/v1/auth/register", null, Map.of()).statusCode())
        .isEqualTo(401);
  }

  @Test
  void healthRequiresRealDependenciesAndSensitiveEndpointsAreHidden() throws Exception {
    assertThat(request("GET", "/health/ready", null, null).statusCode()).isEqualTo(200);
    assertThat(request("GET", "/health/liveness", null, null).statusCode()).isEqualTo(200);
    for (String path : List.of("/env", "/configprops", "/health/env", "/actuator/env")) {
      assertThat(request("GET", path, null, null).statusCode()).as(path).isEqualTo(404);
    }
  }

  @Test
  void searchesRealTitleAndProjectionUsingLiteralTextWithinOwner() throws Exception {
    String token = login("features");
    String other = login("outsider");
    String titleId =
        responseData(
                request(
                    "POST",
                    "/api/v1/documents",
                    token,
                    input("隔离检索 SearchNeedle %_\\", "普通内容", null)))
            .get("id")
            .asString();
    String bodyId =
        responseData(request("POST", "/api/v1/documents", token, input("投影命中", "正文含隔离检索", null)))
            .get("id")
            .asString();
    request("POST", "/api/v1/documents", other, input("隔离检索", "他人内容", null));

    JsonNode found =
        responseData(
                request(
                    "GET",
                    "/api/v1/search?scope=documents&q="
                        + URLEncoder.encode("隔离检索", StandardCharsets.UTF_8),
                    token,
                    null))
            .get("items");
    List<String> ids = new ArrayList<>();
    for (JsonNode summary : found) {
      ids.add(summary.get("documentId").asString());
      Instant.parse(summary.get("updatedAt").asString());
    }
    assertThat(ids).containsExactlyInAnyOrder(titleId, bodyId);
    JsonNode literal =
        responseData(
                request(
                    "GET",
                    "/api/v1/search?scope=documents&q="
                        + URLEncoder.encode("%_\\", StandardCharsets.UTF_8),
                    token,
                    null))
            .get("items");
    assertThat(literal.size()).isEqualTo(1);
    assertThat(literal.get(0).get("documentId").asString()).isEqualTo(titleId);
    JsonNode folded =
        responseData(request("GET", "/api/v1/search?scope=documents&q=searchneedle", token, null))
            .get("items");
    assertThat(folded.size()).isEqualTo(1);
    assertThat(folded.get(0).get("documentId").asString()).isEqualTo(titleId);
    assertThat(
            responseData(
                    request(
                        "GET",
                        "/api/v1/search?scope=documents&q=no-such-search-needle",
                        token,
                        null))
                .get("items")
                .size())
        .isZero();
    assertThat(request("GET", "/api/v1/search?scope=documents", token, null).statusCode())
        .isEqualTo(400);
    assertThat(
            request("GET", "/api/v1/search?scope=documents&q=ok&limit=101", token, null)
                .statusCode())
        .isEqualTo(400);
  }

  @Test
  void restoresImmutableHistoricalSnapshotAsNewRevisionWithConflictAndOwnerChecks()
      throws Exception {
    String token = login("features");
    String other = login("outsider");
    JsonNode initial =
        responseData(request("POST", "/api/v1/documents", token, input("历史原始", "需要恢复的正文", null)));
    String id = initial.get("id").asString();
    String versionsPath = "/api/v1/documents/" + id + "/versions";
    request("PUT", "/api/v1/documents/" + id, token, input("历史更新", "新版正文", 1L));
    JsonNode versions = responseData(request("GET", versionsPath, token, null)).get("items");
    assertThat(versions.size()).isEqualTo(2);
    assertThat(versions.get(0).get("revision").asLong()).isEqualTo(2);
    assertThat(versions.get(1).get("revision").asLong()).isEqualTo(1);
    Instant.parse(versions.get(0).get("savedAt").asString());
    JsonNode snapshot = responseData(request("GET", versionsPath + "/1", token, null));
    assertThat(snapshot.get("content")).isEqualTo(initial.get("content"));
    JsonNode restored =
        responseData(
            request("POST", versionsPath + "/1/restore", token, Map.of("baseRevision", 2)));
    assertThat(restored.get("revision").asLong()).isEqualTo(3);
    assertThat(restored.get("title").asString()).isEqualTo("历史原始");
    assertThat(restored.get("content")).isEqualTo(initial.get("content"));
    assertThat(responseData(request("GET", versionsPath + "/1", token, null))).isEqualTo(snapshot);
    assertThat(
            request("POST", versionsPath + "/1/restore", token, Map.of("baseRevision", 2))
                .statusCode())
        .isEqualTo(409);
    assertThat(request("POST", versionsPath + "/1/restore", token, Map.of()).statusCode())
        .isEqualTo(400);
    assertThat(request("GET", versionsPath + "/999", token, null).statusCode()).isEqualTo(404);
    assertThat(request("GET", versionsPath, other, null).statusCode()).isEqualTo(404);
    assertThat(
            request("POST", versionsPath + "/1/restore", other, Map.of("baseRevision", 3))
                .statusCode())
        .isEqualTo(404);
    assertThat(countVersions(id)).isEqualTo(3);
  }

  @Test
  void movesTreeNodesAndRejectsCyclesAndForeignParentsWithoutChangingContentRevision()
      throws Exception {
    String token = login("features");
    String other = login("outsider");
    String a =
        responseData(request("POST", "/api/v1/documents", token, input("树甲", "甲", null)))
            .get("id")
            .asString();
    String b =
        responseData(request("POST", "/api/v1/documents", token, input("树乙", "乙", null)))
            .get("id")
            .asString();
    String c =
        responseData(request("POST", "/api/v1/documents", token, input("树丙", "丙", null)))
            .get("id")
            .asString();
    String foreign =
        responseData(request("POST", "/api/v1/documents", other, input("他人树", "私有", null)))
            .get("id")
            .asString();
    JsonNode moved =
        responseData(
            request(
                "PUT",
                "/api/v1/document-tree/" + b + "/position",
                token,
                Map.of("parentId", a, "position", 0)));
    assertThat(treeNode(moved, b).get("parentId").asString()).isEqualTo(a);
    moved =
        responseData(
            request(
                "PUT",
                "/api/v1/document-tree/" + c + "/position",
                token,
                Map.of("parentId", a, "position", 0)));
    assertThat(treeNode(moved, c).get("position").asInt()).isZero();
    assertThat(treeNode(moved, b).get("position").asInt()).isEqualTo(1);
    assertThat(
            request(
                    "PUT",
                    "/api/v1/document-tree/" + a + "/position",
                    token,
                    Map.of("parentId", b, "position", 0))
                .statusCode())
        .isEqualTo(400);
    assertThat(
            request(
                    "PUT",
                    "/api/v1/document-tree/" + b + "/position",
                    token,
                    Map.of("parentId", foreign, "position", 0))
                .statusCode())
        .isEqualTo(404);
    assertThat(
            request(
                    "PUT",
                    "/api/v1/document-tree/" + a + "/position",
                    token,
                    Map.of("parentId", a, "position", 0))
                .statusCode())
        .isEqualTo(400);
    assertThat(
            request(
                    "PUT",
                    "/api/v1/document-tree/" + a + "/position",
                    token,
                    Map.of("position", 99999))
                .statusCode())
        .isEqualTo(400);
    Map<String, Object> rootPosition = new LinkedHashMap<>();
    rootPosition.put("parentId", null);
    rootPosition.put("position", 0);
    JsonNode rooted =
        responseData(
            request("PUT", "/api/v1/document-tree/" + b + "/position", token, rootPosition));
    assertThat(treeNode(rooted, b).get("parentId").isNull()).isTrue();
    assertThat(treeNode(rooted, b).get("position").asInt()).isZero();
    assertThat(responseData(request("GET", "/api/v1/document-tree", token, null)))
        .isEqualTo(rooted);
    JsonNode unchanged = responseData(request("GET", "/api/v1/documents/" + b, token, null));
    assertThat(unchanged.get("revision").asLong()).isEqualTo(1);
    assertThat(countVersions(b)).isEqualTo(1);
  }

  @Test
  void concurrentOpposingTreeMovesCannotCreateCycle() throws Exception {
    String token = login("features");
    String a =
        responseData(request("POST", "/api/v1/documents", token, input("并发树甲", "甲", null)))
            .get("id")
            .asString();
    String b =
        responseData(request("POST", "/api/v1/documents", token, input("并发树乙", "乙", null)))
            .get("id")
            .asString();
    HttpRequest first =
        buildRequest(
            "PUT",
            "/api/v1/document-tree/" + a + "/position",
            token,
            Map.of("parentId", b, "position", 0));
    HttpRequest second =
        buildRequest(
            "PUT",
            "/api/v1/document-tree/" + b + "/position",
            token,
            Map.of("parentId", a, "position", 0));
    CompletableFuture<HttpResponse<String>> x =
        HTTP.sendAsync(first, HttpResponse.BodyHandlers.ofString());
    CompletableFuture<HttpResponse<String>> y =
        HTTP.sendAsync(second, HttpResponse.BodyHandlers.ofString());
    HttpResponse<String> xResult = x.get(20, TimeUnit.SECONDS);
    HttpResponse<String> yResult = y.get(20, TimeUnit.SECONDS);
    assertThat(List.of(xResult.statusCode(), yResult.statusCode()))
        .containsExactlyInAnyOrder(200, 400);
    responseData(xResult);
    responseData(yResult);
    JsonNode tree = responseData(request("GET", "/api/v1/document-tree", token, null));
    boolean aUnderB = b.equals(treeNode(tree, a).get("parentId").stringValue());
    boolean bUnderA = a.equals(treeNode(tree, b).get("parentId").stringValue());
    assertThat(aUnderB ^ bUnderA).isTrue();
  }
}
