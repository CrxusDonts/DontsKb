package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.Statement;
import java.time.Duration;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.testcontainers.junit.jupiter.Testcontainers;
import tools.jackson.databind.JsonNode;

@Testcontainers
class DocumentMediaIT extends BackendTestSupport {
  /**
   * 本次临时对象存储使用的固定1像素PNG，不读取用户文件或远程图片。
   */
  private static final byte[] PNG =
      Base64.getDecoder()
          .decode(
              "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j2ioAAAAASUVORK5CYII=");

  private static Map<String, Object> mediaBlock(
      String token, String type, String assetId, String caption, String blockId) throws Exception {
    // 正向场景使用真实上传元数据；归属/缺失的负向场景提供合法节点以触发服务端归属检查。
    HttpResponse<String> response = request("GET", "/api/v1/assets/" + assetId, token, null);
    assertThat(response.statusCode()).isIn(200, 404);
    JsonNode asset = response.statusCode() == 200 ? responseData(response) : null;
    return Map.of(
        "type",
        type,
        "attrs",
        Map.of(
            "blockId",
            blockId,
            "assetId",
            assetId,
            "alt",
            caption,
            "filename",
            asset == null ? "missing.png" : asset.get("fileName").asString(),
            "mimeType",
            asset == null ? "image/png" : asset.get("contentType").asString(),
            "size",
            asset == null ? 12L : asset.get("size").asLong()));
  }

  private static Map<String, Object> mediaInput(
      String title, List<Map<String, Object>> blocks, Long revision) {
    Map<String, Object> input = new LinkedHashMap<>();
    input.put("title", title);
    input.put(
        "content", Map.of("schemaVersion", 4, "editor", Map.of("type", "doc", "content", blocks)));
    if (revision != null) {
      input.put("baseRevision", revision);
    }
    return input;
  }

  private static JsonNode createDocumentWithRepeatedImageAndFile(
      String token, String image, String file) throws Exception {
    Map<String, Object> initial =
        mediaInput(
            "正文媒体",
            List.of(
                mediaBlock(token, "assetImage", image, "图片检索词", "image-1"),
                mediaBlock(token, "attachment", file, "文件说明", "file-1"),
                mediaBlock(token, "assetImage", image, "重复使用同一图片", "image-2")),
            null);
    HttpResponse<String> created = request("POST", "/api/v1/documents", token, initial);
    assertThat(created.statusCode()).isEqualTo(201);
    return responseData(created);
  }

  private static long referenceCount(String table, String id, Long revision) throws Exception {
    try (Connection connection = database();
        PreparedStatement query =
            connection.prepareStatement(
                "SELECT count(*) FROM "
                    + table
                    + " WHERE document_id = ?"
                    + (revision == null ? "" : " AND revision = ?"))) {
      query.setString(1, id);
      if (revision != null) {
        query.setLong(2, revision);
      }
      try (ResultSet rows = query.executeQuery()) {
        rows.next();
        return rows.getLong(1);
      }
    }
  }

  private static long totalDocumentCount() throws Exception {
    try (Connection connection = database();
        Statement query = connection.createStatement();
        ResultSet rows = query.executeQuery("SELECT count(*) FROM knowledge_documents")) {
      rows.next();
      return rows.getLong(1);
    }
  }

  @Test
  void privateMediaAreDeduplicatedSearchableAndRoundTripThroughMarkdown() throws Exception {
    String token = login("alice");
    String other = login("bob");
    String image = uploadAsset(token, "pixel.png", "image/png", PNG).get("id").asString();
    byte[] text = "immutable file bytes".getBytes(StandardCharsets.UTF_8);
    String file = uploadAsset(token, "notes.txt", "text/plain", text).get("id").asString();
    JsonNode document = createDocumentWithRepeatedImageAndFile(token, image, file);
    String id = document.get("id").asString();
    String path = "/api/v1/documents/" + id;
    JsonNode metadata = responseData(request("GET", path + "/content-assets", token, null));
    assertThat(metadata.size()).isEqualTo(2);
    assertThat(metadata.get(0).get("id").asString()).isEqualTo(image);
    assertThat(metadata.get(1).get("id").asString()).isEqualTo(file);
    assertThat(request("GET", path + "/content-assets", other, null).statusCode()).isEqualTo(404);
    assertThat(referenceCount("knowledge_document_content_assets", id, null)).isEqualTo(2);
    assertThat(referenceCount("knowledge_document_version_assets", id, 1L)).isEqualTo(2);
    assertThat(
            responseData(
                    request(
                        "GET",
                        "/api/v1/search?scope=documents&q="
                            + URLEncoder.encode("图片检索词", StandardCharsets.UTF_8),
                        token,
                        null))
                .get("items")
                .toString())
        .contains(id);

    JsonNode exported = responseData(request("GET", path + "/markdown", token, null));
    assertThat(exported.get("markdown").asString()).contains("asset:" + image, "asset:" + file);
    JsonNode preview =
        responseData(
            request(
                "POST",
                "/api/v1/documents/markdown/preview",
                token,
                Map.of("markdown", exported.get("markdown").asString())));
    assertThat(preview.get("content").get("schemaVersion").asInt()).isEqualTo(4);
    assertThat(preview.get("warnings").size()).isZero();
    assertThat(preview.get("content").toString()).contains("assetImage", "attachment", "图片检索词");
  }

  @Test
  void removingMediaPreservesHistoryAndRestoreAndTrashKeepItsReferences() throws Exception {
    String token = login("alice");
    String image = uploadAsset(token, "pixel.png", "image/png", PNG).get("id").asString();
    byte[] text = "immutable file bytes".getBytes(StandardCharsets.UTF_8);
    String file = uploadAsset(token, "notes.txt", "text/plain", text).get("id").asString();
    JsonNode document = createDocumentWithRepeatedImageAndFile(token, image, file);
    String id = document.get("id").asString();
    String path = "/api/v1/documents/" + id;
    JsonNode content = document.get("content");
    assertThat(
            request(
                    "PUT",
                    path,
                    token,
                    mediaInput(
                        "删除当前文件引用",
                        List.of(mediaBlock(token, "assetImage", image, "仍保留图片", "image-1")),
                        1L))
                .statusCode())
        .isEqualTo(200);
    assertThat(referenceCount("knowledge_document_content_assets", id, null)).isEqualTo(1);
    assertThat(referenceCount("knowledge_document_version_assets", id, 1L)).isEqualTo(2);
    assertThat(referenceCount("knowledge_document_version_assets", id, 2L)).isEqualTo(1);
    assertThat(responseData(request("GET", path + "/attachments", token, null)).size()).isZero();
    assertThat(request("GET", "/api/v1/assets/" + file, token, null).statusCode()).isEqualTo(200);

    HttpResponse<String> restored =
        request("POST", path + "/versions/1/restore", token, Map.of("baseRevision", 2));
    assertThat(restored.statusCode()).isEqualTo(200);
    assertThat(responseData(restored).get("content")).isEqualTo(content);
    assertThat(referenceCount("knowledge_document_content_assets", id, null)).isEqualTo(2);
    assertThat(referenceCount("knowledge_document_version_assets", id, 3L)).isEqualTo(2);
    assertThat(request("POST", path + "/trash", token, Map.of("baseRevision", 3)).statusCode())
        .isEqualTo(200);
    assertThat(request("GET", path + "/content-assets", token, null).statusCode()).isEqualTo(404);
    assertThat(referenceCount("knowledge_document_version_assets", id, 4L)).isEqualTo(2);
    assertThat(
            request("POST", "/api/v1/trash/" + id + "/restore", token, Map.of("baseRevision", 4))
                .statusCode())
        .isEqualTo(200);
    assertThat(responseData(request("GET", path + "/content-assets", token, null)).size())
        .isEqualTo(2);
    assertThat(countVersions(id)).isEqualTo(5);

    HttpResponse<byte[]> bytes =
        HTTP.send(
            HttpRequest.newBuilder(URI.create(origin + "/api/v1/assets/" + image + "/content"))
                .timeout(Duration.ofSeconds(15))
                .header("Authorization", "Bearer " + token)
                .GET()
                .build(),
            HttpResponse.BodyHandlers.ofByteArray());
    assertThat(bytes.statusCode()).isEqualTo(200);
    assertThat(bytes.body()).isEqualTo(PNG);
    assertThat(bytes.headers().firstValue("content-type")).contains("application/octet-stream");
  }

  @Test
  void foreignMissingAndUnsupportedImageReferencesNeverPublishDocumentsOrHistory()
      throws Exception {
    String token = login("alice");
    String other = login("bob");
    String foreign = uploadAsset(other, "foreign.png", "image/png", PNG).get("id").asString();
    String svg =
        uploadAsset(token, "unsafe.svg", "image/svg+xml", "<svg/>".getBytes(StandardCharsets.UTF_8))
            .get("id")
            .asString();
    long before = totalDocumentCount();
    for (String id : List.of(foreign, UUID.randomUUID().toString())) {
      assertThat(
              request(
                      "POST",
                      "/api/v1/documents",
                      token,
                      mediaInput(
                          "拒绝外归属",
                          List.of(mediaBlock(token, "assetImage", id, "不发布", "image")),
                          null))
                  .statusCode())
          .isEqualTo(404);
    }
    assertThat(
            request(
                    "POST",
                    "/api/v1/documents",
                    token,
                    mediaInput(
                        "拒绝SVG图片",
                        List.of(mediaBlock(token, "assetImage", svg, "不执行", "image")),
                        null))
                .statusCode())
        .isEqualTo(400);
    assertThat(totalDocumentCount()).isEqualTo(before);
    // SVG可以作为不可执行文件保存；原始下载保持attachment和octet-stream。
    assertThat(
            request(
                    "POST",
                    "/api/v1/documents",
                    token,
                    mediaInput(
                        "SVG普通文件",
                        List.of(mediaBlock(token, "attachment", svg, "源码附件", "file")),
                        null))
                .statusCode())
        .isEqualTo(201);
    assertThat(totalDocumentCount()).isEqualTo(before + 1);
  }

  @Test
  void failedHistoryReferenceInsertRollsBackCurrentContentSearchAndAllReferenceRows()
      throws Exception {
    String token = login("alice");
    String image = uploadAsset(token, "before.png", "image/png", PNG).get("id").asString();
    String second = uploadAsset(token, "after.png", "image/png", PNG).get("id").asString();
    HttpResponse<String> created =
        request(
            "POST",
            "/api/v1/documents",
            token,
            mediaInput(
                "资源回滚", List.of(mediaBlock(token, "assetImage", image, "原始说明", "image")), null));
    assertThat(created.statusCode()).isEqualTo(201);
    JsonNode initial = responseData(created);
    String id = initial.get("id").asString();
    String path = "/api/v1/documents/" + id;
    try (Connection connection = database();
        Statement sql = connection.createStatement()) {
      sql.execute(
          """
          CREATE FUNCTION reject_media_history() RETURNS trigger LANGUAGE plpgsql AS $$
          BEGIN
            IF NEW.revision = 2 THEN RAISE EXCEPTION 'test-only media reference failure'; END IF;
            RETURN NEW;
          END $$;
          CREATE TRIGGER reject_media_history BEFORE INSERT ON knowledge_document_version_assets
          FOR EACH ROW EXECUTE FUNCTION reject_media_history();
          """);
      try {
        assertThat(
                request(
                        "PUT",
                        path,
                        token,
                        mediaInput(
                            "不应更新",
                            List.of(
                                mediaBlock(
                                    token, "assetImage", second, "RollbackMediaNeedle", "image")),
                            1L))
                    .statusCode())
            .isEqualTo(500);
        JsonNode current = responseData(request("GET", path, token, null));
        assertThat(current).isEqualTo(initial);
        assertThat(countVersions(id)).isEqualTo(1);
        assertThat(referenceCount("knowledge_document_content_assets", id, null)).isEqualTo(1);
        assertThat(referenceCount("knowledge_document_version_assets", id, 1L)).isEqualTo(1);
        assertThat(
                responseData(request("GET", path + "/content-assets", token, null))
                    .get(0)
                    .get("id")
                    .asString())
            .isEqualTo(image);
        assertThat(
                responseData(
                        request(
                            "GET",
                            "/api/v1/search?scope=documents&q=RollbackMediaNeedle",
                            token,
                            null))
                    .get("items")
                    .size())
            .isZero();
      } finally {
        sql.execute(
            "DROP TRIGGER reject_media_history ON knowledge_document_version_assets; DROP FUNCTION reject_media_history()");
      }
    }
  }
}
