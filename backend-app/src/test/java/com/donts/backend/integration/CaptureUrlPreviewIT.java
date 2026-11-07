package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Duration;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.testcontainers.junit.jupiter.Testcontainers;
import tools.jackson.databind.JsonNode;

@Testcontainers
class CaptureUrlPreviewIT extends BackendTestSupport {
  @Test
  void automaticPrivateTargetRejectionPersistsHonestStateWithoutChangingOriginalMaterial()
      throws Exception {
    String token = login("alice");
    String other = login("bob");
    String source = "http://127.0.0.1/private-metadata";
    String raw = "原始引用文字 " + source;
    JsonNode created =
        responseData(
            request(
                "POST",
                "/api/v1/captures",
                token,
                Map.of(
                    "clientOperationId",
                    UUID.randomUUID().toString(),
                    "rawText",
                    raw,
                    "sourceUrl",
                    source,
                    "source",
                    "web")));
    String id = created.get("id").asString();
    assertThat(created.get("previewStatus").asString()).isEqualTo("pending");
    assertThat(created.get("previewSourceRevision").asLong()).isEqualTo(1);
    assertThat(created.get("previewImageAssetId").isNull()).isTrue();
    JsonNode completed = awaitUnavailable(token, id);
    assertThat(completed.get("errorCode").asString()).isEqualTo("blocked_target");
    assertThat(completed.hasNonNull("metadata")).isFalse();
    JsonNode current = responseData(request("GET", "/api/v1/captures/" + id, token, null));
    assertThat(current.get("rawText").asString()).isEqualTo(raw);
    assertThat(current.get("sourceUrl").asString()).isEqualTo(source);
    assertThat(current.get("revision").asLong()).isEqualTo(1);
    assertThat(current.get("updatedAt")).isEqualTo(created.get("updatedAt"));
    assertThat(current.get("previewStatus").asString()).isEqualTo("unavailable");
    assertThat(current.get("previewTitle").isNull()).isTrue();
    assertThat(request("GET", "/api/v1/captures/" + id + "/url-preview", other, null).statusCode())
        .isEqualTo(404);
    assertThat(request("POST", "/api/v1/captures/" + id + "/url-preview", other, null).statusCode())
        .isEqualTo(404);
    assertThat(
            responseData(request("POST", "/api/v1/captures/" + id + "/url-preview", token, null))
                .get("status")
                .asString())
        .isEqualTo("pending");
    awaitUnavailable(token, id);
    assertThat(
            request("POST", "/api/v1/captures/" + id + "/trash", token, Map.of("baseRevision", 1))
                .statusCode())
        .isEqualTo(200);
    assertThat(request("GET", "/api/v1/captures/" + id + "/url-preview", token, null).statusCode())
        .isEqualTo(404);
    assertThat(request("POST", "/api/v1/captures/" + id + "/url-preview", token, null).statusCode())
        .isEqualTo(404);
    JsonNode note =
        responseData(
            request(
                "POST",
                "/api/v1/captures",
                token,
                Map.of(
                    "clientOperationId",
                    UUID.randomUUID().toString(),
                    "rawText",
                    "普通笔记",
                    "source",
                    "web")));
    assertThat(note.get("previewStatus").isNull()).isTrue();
    assertThat(note.get("previewSourceRevision").isNull()).isTrue();
    assertThat(
            request(
                    "GET",
                    "/api/v1/captures/" + note.get("id").asString() + "/url-preview",
                    token,
                    null)
                .statusCode())
        .isEqualTo(404);
  }

  private static JsonNode awaitUnavailable(String token, String id) throws Exception {
    long deadline = System.nanoTime() + Duration.ofSeconds(12).toNanos();
    JsonNode state;
    do {
      state = responseData(request("GET", "/api/v1/captures/" + id + "/url-preview", token, null));
      if (state.get("status").asString().equals("unavailable")) {
        return state;
      }
      Thread.sleep(100);
    } while (System.nanoTime() < deadline);
    throw new AssertionError("Expected bounded background preview to finish");
  }
}
