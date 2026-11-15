package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.awaitility.Awaitility.await;

import com.donts.backend.asset.domain.model.Asset;
import java.net.URI;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.testcontainers.junit.jupiter.Testcontainers;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.http.urlconnection.UrlConnectionHttpClient;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.HeadObjectRequest;
import software.amazon.awssdk.services.s3.model.S3Exception;
import tools.jackson.databind.JsonNode;

@Testcontainers
class DirectAssetUploadIT extends BackendTestSupport {
  @Test
  void concurrentPreparationIsStableOwnerScopedAndDoesNotPublishMetadata() throws Exception {
    String token = login("alice");
    String other = login("bob");
    Map<String, Object> input = uploadInput("concurrent.txt", new byte[] {1, 2, 3});
    CompletableFuture<HttpResponse<String>> first =
        HTTP.sendAsync(
            buildRequest("POST", "/api/v1/assets/uploads", token, input),
            HttpResponse.BodyHandlers.ofString());
    CompletableFuture<HttpResponse<String>> second =
        HTTP.sendAsync(
            buildRequest("POST", "/api/v1/assets/uploads", token, input),
            HttpResponse.BodyHandlers.ofString());
    HttpResponse<String> a = first.get(20, TimeUnit.SECONDS);
    HttpResponse<String> b = second.get(20, TimeUnit.SECONDS);
    assertThat(List.of(a.statusCode(), b.statusCode())).containsOnly(201);
    JsonNode ticket = responseData(a);
    assertThat(responseData(b).path("asset")).isEqualTo(ticket.path("asset"));
    String id = ticket.path("asset").path("id").asString();
    assertThat(
            count(
                "SELECT count(*) FROM asset_direct_uploads WHERE operation_id=?",
                input.get("operationId").toString()))
        .isEqualTo(1);
    assertThat(count("SELECT count(*) FROM assets WHERE id=?", id)).isZero();
    assertThat(request("GET", "/api/v1/assets/" + id, token, null).statusCode()).isEqualTo(404);
    assertThat(request("GET", "/api/v1/assets/uploads/" + id, other, null).statusCode())
        .isEqualTo(404);
    assertThat(
            request("POST", "/api/v1/assets/uploads/" + id + "/complete", other, null).statusCode())
        .isEqualTo(404);
    input.put("fileName", "different.txt");
    assertThat(request("POST", "/api/v1/assets/uploads", token, input).statusCode()).isEqualTo(409);
    JsonNode restored = responseData(request("GET", "/api/v1/assets/uploads/" + id, token, null));
    assertThat(restored.path("expiresAt")).isEqualTo(ticket.path("expiresAt"));
    assertThat(restored.path("asset")).isEqualTo(ticket.path("asset"));
  }

  @Test
  void signatureRequiresConditionalCreationAndReplayCannotOverwritePublishedBytes()
      throws Exception {
    String token = login("alice");
    byte[] original = "immutable-upload".getBytes(StandardCharsets.UTF_8);
    JsonNode ticket = prepare(token, "immutable.txt", original);
    String id = ticket.path("asset").path("id").asString();
    // 使用纳秒精度时间，验证会话 JSON 与 PostgreSQL 保存的元数据一致。
    Clock clock = Clock.fixed(Instant.parse("2026-11-08T00:00:00.123456789Z"), ZoneOffset.UTC);
    Asset prepared =
        Asset.prepare(
            "alice",
            "immutable.txt",
            "application/octet-stream",
            original.length,
            Asset.sha256(original),
            clock.instant());
    try (Connection connection = database();
        PreparedStatement sql =
            connection.prepareStatement(
                "UPDATE asset_direct_uploads SET prepared=jsonb_set(prepared, '{createdAt}', to_jsonb(?::text)) WHERE asset_id=?")) {
      sql.setString(1, prepared.createdAt().toString());
      sql.setString(2, id);
      sql.executeUpdate();
    }
    assertThat(put(ticket, original, false).statusCode()).isEqualTo(403);
    assertThat(put(ticket, original, true).statusCode()).isIn(200, 201, 204);
    HttpResponse<String> completed =
        request("POST", "/api/v1/assets/uploads/" + id + "/complete", token, null);
    assertThat(completed.statusCode()).isEqualTo(201);
    assertThat(completed.headers().firstValue("Location")).contains("/api/v1/assets/" + id);
    JsonNode metadata = responseData(completed);
    assertThat(responseData(request("GET", "/api/v1/assets/" + id, token, null)))
        .isEqualTo(metadata);
    assertThat(
            responseData(
                request("POST", "/api/v1/assets/uploads/" + id + "/complete", token, null)))
        .isEqualTo(metadata);
    byte[] changed = original.clone();
    changed[0] = 0;
    assertThat(put(ticket, changed, true).statusCode()).isEqualTo(412);
    HttpResponse<byte[]> downloaded =
        HTTP.send(
            buildRequest("GET", "/api/v1/assets/" + id + "/content", token, null),
            HttpResponse.BodyHandlers.ofByteArray());
    assertThat(downloaded.statusCode()).isEqualTo(200);
    assertThat(downloaded.body()).isEqualTo(original);
    JsonNode finished = responseData(request("GET", "/api/v1/assets/uploads/" + id, token, null));
    assertThat(finished.path("status").asString()).isEqualTo("completed");
    assertThat(finished.has("method") && finished.get("method").isNull()).isTrue();
    assertThat(finished.has("url") && finished.get("url").isNull()).isTrue();
    assertThat(finished.path("headers").isEmpty()).isTrue();
  }

  @Test
  void missingOrWrongBytesCannotCreateMetadataAndExpiredTicketsDoNotReopen() throws Exception {
    String token = login("bob");
    byte[] expected = {1, 2, 3};
    JsonNode ticket = prepare(token, "integrity.bin", expected);
    String id = ticket.path("asset").path("id").asString();
    String complete = "/api/v1/assets/uploads/" + id + "/complete";
    assertThat(request("POST", complete, token, null).statusCode()).isEqualTo(409);
    assertThat(put(ticket, new byte[] {9, 8, 7}, true).statusCode()).isIn(200, 201, 204);
    assertThat(request("POST", complete, token, null).statusCode()).isEqualTo(409);
    assertThat(count("SELECT count(*) FROM assets WHERE id=?", id)).isZero();
    try (Connection connection = database();
        PreparedStatement sql =
            connection.prepareStatement(
                "UPDATE asset_direct_uploads SET expires_at=now()-interval '1 minute' WHERE asset_id=?")) {
      sql.setString(1, id);
      sql.executeUpdate();
    }
    assertThat(request("GET", "/api/v1/assets/uploads/" + id, token, null).statusCode())
        .isEqualTo(409);
    assertThat(request("POST", complete, token, null).statusCode()).isEqualTo(409);
    assertThat(request("GET", "/api/v1/assets/" + id, token, null).statusCode()).isEqualTo(404);
  }

  @Test
  void pendingQuotaIsAtomicPerOwnerAndDoesNotBlockAnotherOwner() throws Exception {
    String token = login("outsider");
    List<CompletableFuture<HttpResponse<String>>> pending = new ArrayList<>();
    for (int index = 0; index < 21; index++) {
      pending.add(
          HTTP.sendAsync(
              buildRequest(
                  "POST",
                  "/api/v1/assets/uploads",
                  token,
                  uploadInput("quota-" + index, new byte[0])),
              HttpResponse.BodyHandlers.ofString()));
    }
    List<Integer> statuses = new ArrayList<>();
    for (CompletableFuture<HttpResponse<String>> result : pending) {
      statuses.add(result.get(20, TimeUnit.SECONDS).statusCode());
    }
    assertThat(statuses).filteredOn(status -> status == 201).hasSize(20);
    assertThat(statuses).filteredOn(status -> status == 429).hasSize(1);
    String other = login("features");
    JsonNode ticket = prepare(other, "empty.txt", new byte[0]);
    assertThat(put(ticket, new byte[0], true).statusCode()).isIn(200, 201, 204);
    String id = ticket.path("asset").path("id").asString();
    assertThat(
            request("POST", "/api/v1/assets/uploads/" + id + "/complete", other, null).statusCode())
        .isEqualTo(201);
  }

  @Test
  void expiredCleanupRemovesOnlyUnpublishedObjectsAndNeverCompletedAssets() throws Exception {
    String token = login("features");
    byte[] bytes = {5, 6};
    JsonNode abandoned = prepare(token, "abandoned.bin", bytes);
    assertThat(put(abandoned, bytes, true).statusCode()).isIn(200, 201, 204);
    String abandonedId = abandoned.path("asset").path("id").asString();
    String objectKey;
    try (Connection connection = database();
        PreparedStatement sql =
            connection.prepareStatement(
                "SELECT prepared->>'objectKey' FROM asset_direct_uploads WHERE asset_id=?")) {
      sql.setString(1, abandonedId);
      try (ResultSet result = sql.executeQuery()) {
        assertThat(result.next()).isTrue();
        objectKey = result.getString(1);
      }
    }
    JsonNode completed = prepare(token, "keep.bin", bytes);
    assertThat(put(completed, bytes, true).statusCode()).isIn(200, 201, 204);
    String completedId = completed.path("asset").path("id").asString();
    assertThat(
            request("POST", "/api/v1/assets/uploads/" + completedId + "/complete", token, null)
                .statusCode())
        .isEqualTo(201);
    try (Connection connection = database();
        PreparedStatement sql =
            connection.prepareStatement(
                "UPDATE asset_direct_uploads SET expires_at=now()-interval '2 hours' WHERE asset_id IN (?,?)")) {
      sql.setString(1, abandonedId);
      sql.setString(2, completedId);
      sql.executeUpdate();
    }
    // 只将本测试票据回溯时间，实际定时工作仍经真实数据库和S3运行。
    await()
        .atMost(Duration.ofSeconds(75))
        .pollInterval(Duration.ofMillis(250))
        .untilAsserted(
            () ->
                assertThat(
                        count(
                            "SELECT count(*) FROM asset_direct_uploads WHERE asset_id=?",
                            abandonedId))
                    .isZero());
    assertThat(
            count(
                "SELECT count(*) FROM asset_direct_uploads WHERE asset_id=? AND status='completed'",
                completedId))
        .isEqualTo(1);
    assertThat(request("GET", "/api/v1/assets/" + completedId, token, null).statusCode())
        .isEqualTo(200);
    try (S3Client storage =
        S3Client.builder()
            .endpointOverride(
                URI.create(
                    "http://" + OBJECTSTORE.getHost() + ":" + OBJECTSTORE.getMappedPort(8333)))
            .region(Region.US_EAST_1)
            .forcePathStyle(true)
            .credentialsProvider(
                StaticCredentialsProvider.create(
                    AwsBasicCredentials.create(TEST_S3_ACCESS, TEST_S3_SECRET)))
            .httpClientBuilder(UrlConnectionHttpClient.builder())
            .build()) {
      HeadObjectRequest missing =
          HeadObjectRequest.builder().bucket("backend-integration").key(objectKey).build();
      assertThatThrownBy(() -> storage.headObject(missing))
          .isInstanceOfSatisfying(
              S3Exception.class, failure -> assertThat(failure.statusCode()).isEqualTo(404));
    }
  }

  private static Map<String, Object> uploadInput(String name, byte[] bytes) {
    Map<String, Object> input = new LinkedHashMap<>();
    input.put("operationId", UUID.randomUUID().toString());
    input.put("fileName", name);
    input.put("contentType", "application/octet-stream");
    input.put("size", bytes.length);
    input.put("sha256", Asset.sha256(bytes));
    return input;
  }

  private static JsonNode prepare(String token, String name, byte[] bytes) throws Exception {
    HttpResponse<String> prepared =
        request("POST", "/api/v1/assets/uploads", token, uploadInput(name, bytes));
    assertThat(prepared.statusCode()).isEqualTo(201);
    return responseData(prepared);
  }

  private static HttpResponse<String> put(JsonNode ticket, byte[] bytes, boolean conditional)
      throws Exception {
    HttpRequest.Builder request =
        HttpRequest.newBuilder(URI.create(ticket.path("url").asString()))
            .timeout(Duration.ofSeconds(30));
    ticket
        .path("headers")
        .properties()
        .forEach(
            header -> {
              if (conditional || !header.getKey().equalsIgnoreCase("If-None-Match")) {
                request.header(header.getKey(), header.getValue().asString());
              }
            });
    return HTTP.send(
        request.PUT(HttpRequest.BodyPublishers.ofByteArray(bytes)).build(),
        HttpResponse.BodyHandlers.ofString());
  }

  private static long count(String query, String id) throws Exception {
    try (Connection connection = database();
        PreparedStatement sql = connection.prepareStatement(query)) {
      sql.setString(1, id);
      try (ResultSet result = sql.executeQuery()) {
        result.next();
        return result.getLong(1);
      }
    }
  }
}
