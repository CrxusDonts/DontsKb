package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.net.URI;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.Statement;
import java.time.Duration;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.testcontainers.DockerClientFactory;
import org.testcontainers.junit.jupiter.Testcontainers;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.http.urlconnection.UrlConnectionHttpClient;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.S3Exception;
import tools.jackson.databind.JsonNode;

@Testcontainers
class KnowledgeLifecycleIT extends BackendTestSupport {
  @Test
  void tagsSupportAtomicReplacementCaseInsensitiveUniquenessAndOwnerIsolation() throws Exception {
    String token = login("features");
    String other = login("outsider");
    String id = createDocument(token, "标签真实文档", "正文");
    HttpResponse<String> first = request("POST", "/api/v1/tags", token, Map.of("name", " Java  "));
    assertThat(first.statusCode()).isEqualTo(201);
    String javaTag = responseData(first).get("id").asString();
    assertThat(request("GET", "/api/v1/tags/" + javaTag, token, null).statusCode()).isEqualTo(200);
    assertThat(
            responseData(request("GET", "/api/v1/tags/by-name?name=java", token, null))
                .get("id")
                .asString())
        .isEqualTo(javaTag);
    assertThat(request("GET", "/api/v1/tags/by-name?name=java", other, null).statusCode())
        .isEqualTo(404);
    String readingTag =
        responseData(request("POST", "/api/v1/tags", token, Map.of("name", "Reading")))
            .get("id")
            .asString();
    String foreign =
        responseData(request("POST", "/api/v1/tags", other, Map.of("name", "Private")))
            .get("id")
            .asString();
    assertThat(request("POST", "/api/v1/tags", token, Map.of("name", "java")).statusCode())
        .isEqualTo(409);
    String path = "/api/v1/documents/" + id + "/tags";
    JsonNode selected =
        responseData(request("PUT", path, token, Map.of("tagIds", List.of(readingTag, javaTag))));
    assertThat(selected.get(0).get("name").asString()).isEqualTo("Java");
    assertThat(selected.size()).isEqualTo(2);
    assertThat(
            request("PUT", path, token, Map.of("tagIds", List.of(javaTag, foreign))).statusCode())
        .isEqualTo(404);
    assertThat(responseData(request("GET", path, token, null))).isEqualTo(selected);
    assertThat(
            request("PUT", path, token, Map.of("tagIds", List.of(javaTag, javaTag))).statusCode())
        .isEqualTo(400);
    assertThat(request("GET", path, other, null).statusCode()).isEqualTo(404);
    assertThat(
            responseData(request("GET", "/api/v1/tags/" + javaTag + "/documents", token, null))
                .get(0)
                .get("id")
                .asString())
        .isEqualTo(id);
    assertThat(
            request("PUT", "/api/v1/tags/" + readingTag, token, Map.of("name", "JAVA"))
                .statusCode())
        .isEqualTo(409);
    assertThat(request("DELETE", "/api/v1/tags/" + javaTag, other, null).statusCode())
        .isEqualTo(404);
    request("DELETE", "/api/v1/tags/" + javaTag, token, null);
    assertThat(responseData(request("GET", path, token, null)).size()).isEqualTo(1);
    assertThat(responseData(request("PUT", path, token, Map.of("tagIds", List.of()))).size())
        .isZero();
    assertThat(countVersions(id)).isEqualTo(1);
  }

  @Test
  void trashHidesEveryNormalEntryPreservesTagsAndRestoresAsRootWithNewRevision() throws Exception {
    String token = login("features");
    String other = login("outsider");
    String id = createDocument(token, "RecycleNeedle", "回收站专用搜索词");
    String child = createDocument(token, "存活孩子", "孩子");
    String grandchild = createDocument(token, "存活后代", "后代");
    request(
        "PUT",
        "/api/v1/document-tree/" + child + "/position",
        token,
        Map.of("parentId", id, "position", 0));
    request(
        "PUT",
        "/api/v1/document-tree/" + grandchild + "/position",
        token,
        Map.of("parentId", child, "position", 0));
    String tag =
        responseData(request("POST", "/api/v1/tags", token, Map.of("name", "TrashPreserved")))
            .get("id")
            .asString();
    request("PUT", "/api/v1/documents/" + id + "/tags", token, Map.of("tagIds", List.of(tag)));
    assertThat(
            request("POST", "/api/v1/documents/" + id + "/trash", other, Map.of("baseRevision", 1))
                .statusCode())
        .isEqualTo(404);
    HttpResponse<String> trashed =
        request("POST", "/api/v1/documents/" + id + "/trash", token, Map.of("baseRevision", 1));
    assertThat(trashed.statusCode()).isEqualTo(200);
    assertThat(responseData(trashed).get("revision").asLong()).isEqualTo(2);
    for (String suffix : List.of("", "/versions", "/tags", "/attachments")) {
      assertThat(request("GET", "/api/v1/documents/" + id + suffix, token, null).statusCode())
          .as(suffix)
          .isEqualTo(404);
    }
    assertThat(
            request("PUT", "/api/v1/documents/" + id, token, input("不能写入", "垃圾文档", 2L))
                .statusCode())
        .isEqualTo(404);
    assertThat(
            responseData(request("GET", "/api/v1/documents/search?q=RecycleNeedle", token, null))
                .size())
        .isZero();
    assertThat(
            responseData(request("GET", "/api/v1/tags/" + tag + "/documents", token, null)).size())
        .isZero();
    JsonNode tree = responseData(request("GET", "/api/v1/document-tree", token, null));
    assertThat(nodeIds(tree)).doesNotContain(id).contains(child, grandchild);
    assertThat(node(tree, child).get("parentId").isNull()).isTrue();
    assertThat(node(tree, grandchild).get("parentId").asString()).isEqualTo(child);
    JsonNode garbage = responseData(request("GET", "/api/v1/trash", token, null)).get("items");
    assertThat(nodeIds(garbage)).contains(id);
    assertThat(
            request("POST", "/api/v1/trash/" + id + "/restore", token, Map.of("baseRevision", 1))
                .statusCode())
        .isEqualTo(409);
    JsonNode restored =
        responseData(
            request("POST", "/api/v1/trash/" + id + "/restore", token, Map.of("baseRevision", 2)));
    assertThat(restored.get("revision").asLong()).isEqualTo(3);
    assertThat(countVersions(id)).isEqualTo(3);
    assertThat(
            responseData(request("GET", "/api/v1/documents/" + id + "/tags", token, null))
                .get(0)
                .get("id")
                .asString())
        .isEqualTo(tag);
    JsonNode restoredTree = responseData(request("GET", "/api/v1/document-tree", token, null));
    assertThat(node(restoredTree, id).get("parentId").isNull()).isTrue();
    assertThat(node(restoredTree, child).get("parentId").isNull()).isTrue();
    assertThat(responseData(request("GET", "/api/v1/trash", token, null)).get("items").size())
        .isZero();
  }

  @Test
  void historyFailureRollsBackTrashStateAndNavigationInRealTransaction() throws Exception {
    String token = login("features");
    String id = createDocument(token, "trash-history-failure", "未删除");
    String child = createDocument(token, "故障孩子", "仍跟随");
    request(
        "PUT",
        "/api/v1/document-tree/" + child + "/position",
        token,
        Map.of("parentId", id, "position", 0));
    try (Connection connection = database();
        Statement sql = connection.createStatement()) {
      sql.execute(
          """
          CREATE FUNCTION reject_trash_history() RETURNS trigger LANGUAGE plpgsql AS $$
          BEGIN
            IF NEW.title = 'trash-history-failure' THEN RAISE EXCEPTION 'test-only failure'; END IF;
            RETURN NEW;
          END $$;
          CREATE TRIGGER reject_trash_history BEFORE INSERT ON knowledge_document_versions
          FOR EACH ROW EXECUTE FUNCTION reject_trash_history();
          """);
      try {
        assertThat(
                request(
                        "POST",
                        "/api/v1/documents/" + id + "/trash",
                        token,
                        Map.of("baseRevision", 1))
                    .statusCode())
            .isEqualTo(500);
        assertThat(
                responseData(request("GET", "/api/v1/documents/" + id, token, null))
                    .get("revision")
                    .asLong())
            .isEqualTo(1);
        JsonNode tree = responseData(request("GET", "/api/v1/document-tree", token, null));
        assertThat(node(tree, child).get("parentId").asString()).isEqualTo(id);
        assertThat(countVersions(id)).isEqualTo(1);
      } finally {
        sql.execute(
            "DROP TRIGGER reject_trash_history ON knowledge_document_versions; DROP FUNCTION reject_trash_history()");
      }
    }
  }

  @Test
  void concurrentSaveAndTrashCannotBothCommitTheSameBaseRevision() throws Exception {
    String token = login("features");
    String id = createDocument(token, "竞争初始", "原始");
    CompletableFuture<HttpResponse<String>> save =
        HTTP.sendAsync(
            buildRequest("PUT", "/api/v1/documents/" + id, token, input("竞争保存", "修改", 1L)),
            HttpResponse.BodyHandlers.ofString());
    CompletableFuture<HttpResponse<String>> trash =
        HTTP.sendAsync(
            buildRequest(
                "POST", "/api/v1/documents/" + id + "/trash", token, Map.of("baseRevision", 1)),
            HttpResponse.BodyHandlers.ofString());
    HttpResponse<String> saveResult = save.get(20, TimeUnit.SECONDS);
    HttpResponse<String> trashResult = trash.get(20, TimeUnit.SECONDS);
    List<Integer> statuses = List.of(saveResult.statusCode(), trashResult.statusCode());
    assertThat(statuses.stream().filter(status -> status == 200).count()).isEqualTo(1);
    assertThat(statuses).allMatch(status -> status == 200 || status == 404 || status == 409);
    responseData(saveResult);
    responseData(trashResult);
    assertThat(countVersions(id)).isEqualTo(2);
  }

  @Test
  void privateAttachmentBytesAndMetadataAreSafeAndS3ConditionalWritesAreImmutable()
      throws Exception {
    String token = login("alice");
    String other = login("bob");
    byte[] bytes = "附件中文内容\n".getBytes(StandardCharsets.UTF_8);
    HttpResponse<String> upload = upload(token, "notes.txt", bytes, false);
    assertThat(upload.statusCode()).isEqualTo(201);
    JsonNode asset = responseData(upload);
    String id = asset.get("id").asString();
    assertThat(asset.get("size").asLong()).isEqualTo(bytes.length);
    assertThat(asset.get("sha256").asString())
        .isEqualTo(HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes)));
    assertThat(asset.propertyNames())
        .containsExactlyInAnyOrder("id", "fileName", "contentType", "size", "sha256", "createdAt");
    assertThat(responseData(request("GET", "/api/v1/assets/" + id, token, null))).isEqualTo(asset);
    HttpResponse<byte[]> downloaded =
        HTTP.send(
            buildRequest("GET", "/api/v1/assets/" + id + "/content", token, null),
            HttpResponse.BodyHandlers.ofByteArray());
    assertThat(downloaded.statusCode()).isEqualTo(200);
    assertThat(downloaded.body()).isEqualTo(bytes);
    assertThat(downloaded.headers().firstValue("Content-Type"))
        .contains("application/octet-stream");
    assertThat(downloaded.headers().firstValue("Content-Disposition"))
        .hasValueSatisfying(value -> assertThat(value).startsWith("attachment;"));
    assertThat(downloaded.headers().firstValue("Cache-Control")).contains("no-store");
    assertThat(request("GET", "/api/v1/assets/" + id, other, null).statusCode()).isEqualTo(404);
    assertThat(request("GET", "/api/v1/assets/" + id + "/content", other, null).statusCode())
        .isEqualTo(404);
    String key = assetKey(id);
    HttpResponse<String> anonymous =
        HTTP.send(
            HttpRequest.newBuilder(URI.create(storageOrigin() + "/backend-integration/" + key))
                .GET()
                .build(),
            HttpResponse.BodyHandlers.ofString());
    assertThat(anonymous.statusCode()).isEqualTo(403);
    try (S3Client s3 = storageClient()) {
      assertThatThrownBy(
              () ->
                  s3.putObject(
                      builder -> builder.bucket("backend-integration").key(key).ifNoneMatch("*"),
                      RequestBody.fromBytes("must-not-overwrite".getBytes(StandardCharsets.UTF_8))))
          .isInstanceOfSatisfying(
              S3Exception.class, error -> assertThat(error.statusCode()).isEqualTo(412));
      assertThat(
              s3.getObjectAsBytes(builder -> builder.bucket("backend-integration").key(key))
                  .asByteArray())
          .isEqualTo(bytes);
      // 模拟本次测试拥有的对象在存储端损坏，服务器必须拒绝输出错误字节。
      s3.putObject(
          builder -> builder.bucket("backend-integration").key(key),
          RequestBody.fromBytes(new byte[bytes.length]));
      assertThat(request("GET", "/api/v1/assets/" + id + "/content", token, null).statusCode())
          .isEqualTo(500);
    }
  }

  @Test
  void invalidUploadAndMetadataFailureDoNotPublishOrLeaveConfirmedNewObjects() throws Exception {
    String token = login("alice");
    long before = countAssets();
    assertThat(upload(token, "oversized.bin", new byte[20 * 1024 * 1024 + 1], false).statusCode())
        .isEqualTo(413);
    assertThat(upload(token, "unexpected.txt", new byte[] {1}, true).statusCode()).isEqualTo(400);
    try (S3Client s3 = storageClient();
        Connection connection = database();
        Statement sql = connection.createStatement()) {
      int objectCount =
          s3.listObjectsV2(builder -> builder.bucket("backend-integration")).contents().size();
      sql.execute(
          """
          CREATE FUNCTION reject_asset_metadata() RETURNS trigger LANGUAGE plpgsql AS $$
          BEGIN
            IF NEW.file_name = 'metadata-failure.bin' THEN RAISE EXCEPTION 'test-only metadata failure'; END IF;
            RETURN NEW;
          END $$;
          CREATE TRIGGER reject_asset_metadata BEFORE INSERT ON assets
          FOR EACH ROW EXECUTE FUNCTION reject_asset_metadata();
          """);
      try {
        assertThat(upload(token, "metadata-failure.bin", new byte[] {1, 2, 3}, false).statusCode())
            .isEqualTo(500);
        assertThat(countAssets()).isEqualTo(before);
        assertThat(
                s3.listObjectsV2(builder -> builder.bucket("backend-integration"))
                    .contents()
                    .size())
            .isEqualTo(objectCount);
      } finally {
        sql.execute(
            "DROP TRIGGER reject_asset_metadata ON assets; DROP FUNCTION reject_asset_metadata()");
      }
    }
  }

  @Test
  void attachmentAssociationsRespectOwnershipAndSurviveTrashWithoutDeletingBytes()
      throws Exception {
    String token = login("alice");
    String other = login("bob");
    String document = createDocument(token, "附件文档", "附件保留");
    String asset =
        responseData(upload(token, "document.txt", new byte[] {7, 8}, false)).get("id").asString();
    String foreign =
        responseData(upload(other, "private.txt", new byte[] {9}, false)).get("id").asString();
    String path = "/api/v1/documents/" + document + "/attachments";
    assertThat(request("POST", path, token, Map.of("assetId", foreign)).statusCode())
        .isEqualTo(404);
    assertThat(request("POST", path, other, Map.of("assetId", asset)).statusCode()).isEqualTo(404);
    request("POST", path, token, Map.of("assetId", asset));
    request("POST", path, token, Map.of("assetId", asset));
    assertThat(responseData(request("GET", path, token, null)).size()).isEqualTo(1);
    assertThat(countVersions(document)).isEqualTo(1);
    request("POST", "/api/v1/documents/" + document + "/trash", token, Map.of("baseRevision", 1));
    assertThat(request("GET", path, token, null).statusCode()).isEqualTo(404);
    request("POST", "/api/v1/trash/" + document + "/restore", token, Map.of("baseRevision", 2));
    assertThat(responseData(request("GET", path, token, null)).get(0).get("id").asString())
        .isEqualTo(asset);
    assertThat(responseData(request("DELETE", path + "/" + asset, token, null)).isNull()).isTrue();
    assertThat(responseData(request("GET", path, token, null)).size()).isZero();
    assertThat(request("GET", "/api/v1/assets/" + asset, token, null).statusCode()).isEqualTo(200);
  }

  @Test
  void redisClientUsesExpiringLimiterStateAndFailsClosedWhenDependencyStopsResponding()
      throws Exception {
    request(
        "POST",
        "/api/v1/auth/login",
        null,
        Map.of("username", "expiry-probe", "password", TEST_PASSWORD));
    String keys =
        REDIS
            .execInContainer(
                "redis-cli", "--raw", "--scan", "--pattern", "donts:login:rate:account:*")
            .getStdout()
            .strip();
    assertThat(keys).isNotBlank();
    for (String key : keys.split("\\R")) {
      long ttl =
          Long.parseLong(
              REDIS.execInContainer("redis-cli", "--raw", "PTTL", key).getStdout().strip());
      assertThat(ttl).isPositive().isLessThanOrEqualTo(300_000);
    }
    String token = login("bob");
    DockerClientFactory.instance().client().pauseContainerCmd(REDIS.getContainerId()).exec();
    try {
      assertThat(request("GET", "/api/v1/documents", token, null).statusCode()).isEqualTo(503);
      assertThat(request("GET", "/health/ready", null, null).statusCode()).isEqualTo(503);
    } finally {
      DockerClientFactory.instance().client().unpauseContainerCmd(REDIS.getContainerId()).exec();
    }
    long deadline = System.nanoTime() + Duration.ofSeconds(15).toNanos();
    while (System.nanoTime() < deadline) {
      if (request("GET", "/health/ready", null, null).statusCode() == 200) {
        return;
      }
      Thread.sleep(100);
    }
    throw new AssertionError("恢复本次Redis后readiness未恢复");
  }

  private static String createDocument(String token, String title, String text) throws Exception {
    return responseData(request("POST", "/api/v1/documents", token, input(title, text, null)))
        .get("id")
        .asString();
  }

  private static List<String> nodeIds(JsonNode nodes) {
    List<String> ids = new ArrayList<>();
    for (JsonNode node : nodes) {
      ids.add(node.get("id").asString());
    }
    return ids;
  }

  private static JsonNode node(JsonNode nodes, String id) {
    for (JsonNode node : nodes) {
      if (id.equals(node.get("id").asString())) {
        return node;
      }
    }
    throw new AssertionError("响应缺少本次测试文档");
  }

  private static HttpResponse<String> upload(
      String token, String fileName, byte[] bytes, boolean extraField) throws Exception {
    String boundary = "boundary-" + UUID.randomUUID();
    String prefix =
        "--"
            + boundary
            + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\""
            + fileName
            + "\"\r\nContent-Type: application/octet-stream\r\n\r\n";
    String ending =
        "\r\n"
            + (extraField
                ? "--"
                    + boundary
                    + "\r\nContent-Disposition: form-data; name=\"unexpected\"\r\n\r\nvalue\r\n"
                : "")
            + "--"
            + boundary
            + "--\r\n";
    HttpRequest request =
        HttpRequest.newBuilder(URI.create(origin + "/api/v1/assets"))
            .timeout(Duration.ofSeconds(30))
            .header("Authorization", "Bearer " + token)
            .header("Content-Type", "multipart/form-data; boundary=" + boundary)
            .POST(
                HttpRequest.BodyPublishers.concat(
                    HttpRequest.BodyPublishers.ofString(prefix),
                    HttpRequest.BodyPublishers.ofByteArray(bytes),
                    HttpRequest.BodyPublishers.ofString(ending)))
            .build();
    HttpResponse<String> response = HTTP.send(request, HttpResponse.BodyHandlers.ofString());
    responseData(response);
    return response;
  }

  private static String storageOrigin() {
    return "http://" + OBJECTSTORE.getHost() + ":" + OBJECTSTORE.getMappedPort(8333);
  }

  private static S3Client storageClient() {
    return S3Client.builder()
        .endpointOverride(URI.create(storageOrigin()))
        .region(Region.US_EAST_1)
        .forcePathStyle(true)
        .credentialsProvider(
            StaticCredentialsProvider.create(
                AwsBasicCredentials.create(TEST_S3_ACCESS, TEST_S3_SECRET)))
        .httpClientBuilder(
            UrlConnectionHttpClient.builder()
                .connectionTimeout(Duration.ofSeconds(3))
                .socketTimeout(Duration.ofSeconds(5)))
        .build();
  }

  private static String assetKey(String assetId) throws Exception {
    try (Connection connection = database();
        PreparedStatement query =
            connection.prepareStatement("SELECT object_key FROM assets WHERE id = ?")) {
      query.setString(1, assetId);
      try (ResultSet result = query.executeQuery()) {
        assertThat(result.next()).isTrue();
        return result.getString(1);
      }
    }
  }

  private static long countAssets() throws Exception {
    try (Connection connection = database();
        Statement query = connection.createStatement();
        ResultSet result = query.executeQuery("SELECT count(*) FROM assets")) {
      result.next();
      return result.getLong(1);
    }
  }
}
