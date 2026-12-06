package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URLEncoder;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.Statement;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.Test;
import org.testcontainers.junit.jupiter.Testcontainers;
import tools.jackson.databind.JsonNode;

@Testcontainers
class ContentOperationsIT extends BackendTestSupport {
  private static Map<String, Object> nativeListItem(String id, String paragraphId, String text) {
    return Map.of(
        "type",
        "listItem",
        "attrs",
        Map.of("blockId", id),
        "content",
        List.of(
            Map.of(
                "type", "paragraph",
                "attrs", Map.of("blockId", paragraphId),
                "content", List.of(Map.of("type", "text", "text", text)))));
  }

  @Test
  void previewsNativeTextEditWithoutWritingThenCommitsAndReplaysOneRevision() throws Exception {
    String token = login("alice");
    JsonNode created =
        responseData(request("POST", "/api/v1/documents", token, input("公开内容操作", "原始文字", null)));
    String path = "/api/v1/documents/" + created.get("id").asString();
    String blockId =
        created
            .get("content")
            .get("editor")
            .get("content")
            .get(0)
            .get("attrs")
            .get("blockId")
            .asString();
    Map<String, Object> plan =
        Map.of(
            "operationId",
            UUID.randomUUID().toString(),
            "baseRevision",
            1,
            "operations",
            List.of(
                Map.of(
                    "type",
                    "replace_text",
                    "blockId",
                    blockId,
                    "text",
                    "原始",
                    "replacement",
                    "修改")));
    HttpResponse<String> previewResponse = request("POST", path + "/edits/preview", token, plan);
    assertThat(previewResponse.statusCode()).isEqualTo(200);
    JsonNode preview = responseData(previewResponse);
    assertThat(responseData(request("GET", path, token, null))).isEqualTo(created);
    Map<String, Object> commit = Map.of("plan", plan, "digest", preview.get("digest").asString());
    JsonNode first = responseData(request("POST", path + "/edits/commit", token, commit));
    assertThat(first.get("revision").asInt()).isEqualTo(2);
    assertThat(first.get("replayed").asBoolean()).isFalse();
    JsonNode replay = responseData(request("POST", path + "/edits/commit", token, commit));
    assertThat(replay.get("revision").asInt()).isEqualTo(2);
    assertThat(replay.get("replayed").asBoolean()).isTrue();
    assertThat(responseData(request("GET", path + "/content", token, null)).get("text").asString())
        .isEqualTo("修改文字");
  }

  @Test
  void patchesListAttributesBetweenRemovingItsOnlyItemAndInsertingTheFinalItem() throws Exception {
    String token = login("alice");
    Map<String, Object> creation = input("列表属性暂存", "占位", null);
    Map<String, Object> originalList =
        Map.of(
            "type", "orderedList",
            "attrs", Map.of("blockId", "list"),
            "content", List.of(nativeListItem("old-item", "old-paragraph", "旧条目")));
    creation.put(
        "content",
        Map.of(
            "schemaVersion", 4, "editor", Map.of("type", "doc", "content", List.of(originalList))));
    JsonNode created = responseData(request("POST", "/api/v1/documents", token, creation));
    String path = "/api/v1/documents/" + created.get("id").asString();
    Map<String, Object> plan =
        Map.of(
            "operationId",
            UUID.randomUUID().toString(),
            "baseRevision",
            1,
            "operations",
            List.of(
                Map.of("type", "delete_blocks", "blockIds", List.of("old-item")),
                Map.of(
                    "type", "set_attributes",
                    "blockId", "list",
                    "attributes", Map.of("start", 2)),
                Map.of(
                    "type", "insert_blocks",
                    "parentBlockId", "list",
                    "nodes", List.of(nativeListItem("new-item", "new-paragraph", "新条目")))));
    HttpResponse<String> previewResponse = request("POST", path + "/edits/preview", token, plan);
    assertThat(previewResponse.statusCode()).isEqualTo(200);
    JsonNode preview = responseData(previewResponse);
    assertThat(responseData(request("GET", path, token, null))).isEqualTo(created);
    JsonNode committed =
        responseData(
            request(
                "POST",
                path + "/edits/commit",
                token,
                Map.of("plan", plan, "digest", preview.get("digest").asString())));
    assertThat(committed.get("revision").asInt()).isEqualTo(2);
    JsonNode saved = responseData(request("GET", path, token, null));
    JsonNode list = saved.get("content").get("editor").get("content").get(0);
    assertThat(list.get("type").asString()).isEqualTo("orderedList");
    assertThat(list.get("attrs").get("start").asInt()).isEqualTo(2);
    assertThat(list.get("content").size()).isEqualTo(1);
    JsonNode item = list.get("content").get(0);
    assertThat(item.get("attrs").get("blockId").asString()).isEqualTo("new-item");
    assertThat(item.get("content").get(0).get("attrs").get("blockId").asString())
        .isEqualTo("new-paragraph");
    assertThat(responseData(request("GET", path + "/content", token, null)).get("text").asString())
        .isEqualTo("新条目");
  }

  @Test
  void concurrentCommitsReplayOneReceiptAndRejectChangedInputsAndStaleBases() throws Exception {
    String token = login("alice");
    JsonNode created =
        responseData(request("POST", "/api/v1/documents", token, input("并发编辑", "原始文字", null)));
    String path = "/api/v1/documents/" + created.get("id").asString();
    String blockId =
        created
            .get("content")
            .get("editor")
            .get("content")
            .get(0)
            .get("attrs")
            .get("blockId")
            .asString();
    Map<String, Object> plan =
        Map.of(
            "operationId",
            UUID.randomUUID().toString(),
            "baseRevision",
            1,
            "operations",
            List.of(
                Map.of(
                    "type",
                    "replace_text",
                    "blockId",
                    blockId,
                    "text",
                    "原始",
                    "replacement",
                    "并发")));
    JsonNode preview = responseData(request("POST", path + "/edits/preview", token, plan));
    Map<String, Object> commit = Map.of("plan", plan, "digest", preview.get("digest").asString());
    try (ExecutorService threads = Executors.newVirtualThreadPerTaskExecutor()) {
      Future<HttpResponse<String>> one =
          threads.submit(() -> request("POST", path + "/edits/commit", token, commit));
      Future<HttpResponse<String>> two =
          threads.submit(() -> request("POST", path + "/edits/commit", token, commit));
      assertThat(one.get().statusCode()).isEqualTo(200);
      assertThat(two.get().statusCode()).isEqualTo(200);
      assertThat(
              List.of(
                  responseData(one.get()).get("replayed").asBoolean(),
                  responseData(two.get()).get("replayed").asBoolean()))
          .containsExactlyInAnyOrder(false, true);
    }
    Map<String, Object> altered = new LinkedHashMap<>(plan);
    altered.put("title", "不同输入");
    assertThat(
            request(
                    "POST",
                    path + "/edits/commit",
                    token,
                    Map.of("plan", altered, "digest", preview.get("digest").asString()))
                .statusCode())
        .isEqualTo(409);
    assertThat(
            request(
                    "POST",
                    path + "/edits/commit",
                    token,
                    Map.of("plan", plan, "digest", "0".repeat(64)))
                .statusCode())
        .isEqualTo(409);
    assertThat(request("POST", path + "/edits/preview", token, plan).statusCode()).isEqualTo(409);
    assertThat(request("POST", path + "/edits/commit", login("bob"), commit).statusCode())
        .isEqualTo(404);
    assertThat(responseData(request("GET", path + "/versions", token, null)).get("items").size())
        .isEqualTo(2);
    // 即使后来有新修订，成功回执仍指向当次修订，不重复改写或回退当前正文。
    assertThat(request("PUT", path, token, input("后来编辑", "当前最新", 2L)).statusCode()).isEqualTo(200);
    assertThat(
            responseData(request("POST", path + "/edits/commit", token, commit))
                .get("revision")
                .asInt())
        .isEqualTo(2);
    assertThat(responseData(request("GET", path, token, null)).get("revision").asInt())
        .isEqualTo(3);
  }

  @Test
  void receiptFailureRollsBackDocumentHistorySearchAndAllowsSameRequestRetry() throws Exception {
    String token = login("alice");
    JsonNode created =
        responseData(request("POST", "/api/v1/documents", token, input("回执回滚", "原始文字", null)));
    String path = "/api/v1/documents/" + created.get("id").asString();
    Map<String, Object> plan =
        Map.of(
            "operationId",
            UUID.randomUUID().toString(),
            "baseRevision",
            1,
            "title",
            "ContentEditRollbackNeedle",
            "operations",
            List.of());
    String digest =
        responseData(request("POST", path + "/edits/preview", token, plan))
            .get("digest")
            .asString();
    Map<String, Object> commit = Map.of("plan", plan, "digest", digest);
    try (Connection connection = database();
        Statement sql = connection.createStatement()) {
      sql.execute(
          "CREATE FUNCTION reject_content_edit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'test receipt rollback'; END $$");
      sql.execute(
          "CREATE TRIGGER reject_content_edit BEFORE INSERT ON knowledge_operations FOR EACH ROW WHEN (NEW.scope = 'content_edit') EXECUTE FUNCTION reject_content_edit()");
      try {
        assertThat(request("POST", path + "/edits/commit", token, commit).statusCode())
            .isEqualTo(500);
        assertThat(responseData(request("GET", path, token, null))).isEqualTo(created);
        assertThat(
                responseData(request("GET", path + "/versions", token, null)).get("items").size())
            .isEqualTo(1);
        assertThat(
                responseData(
                        request(
                            "GET",
                            "/api/v1/search?scope=documents&q=ContentEditRollbackNeedle",
                            token,
                            null))
                    .get("items")
                    .size())
            .isZero();
      } finally {
        sql.execute("DROP TRIGGER reject_content_edit ON knowledge_operations");
        sql.execute("DROP FUNCTION reject_content_edit()");
      }
    }
    assertThat(
            responseData(request("POST", path + "/edits/commit", token, commit))
                .get("revision")
                .asInt())
        .isEqualTo(2);
  }

  @Test
  void boundedReadPreservesUnicodeAndBindsCursorToRevisionAndOwner() throws Exception {
    String token = login("alice");
    String text = "x".repeat(255) + "😀" + "y".repeat(400);
    JsonNode created =
        responseData(request("POST", "/api/v1/documents", token, input("有界读取", text, null)));
    String path = "/api/v1/documents/" + created.get("id").asString();
    JsonNode first = responseData(request("GET", path + "/content?limit=256", token, null));
    assertThat(first.get("text").asString()).isEqualTo("x".repeat(255));
    String cursor = URLEncoder.encode(first.get("nextCursor").asString(), StandardCharsets.UTF_8);
    JsonNode next = responseData(request("GET", path + "/content?cursor=" + cursor, token, null));
    assertThat(next.get("text").asString()).startsWith("😀");
    assertThat(
            request("GET", path + "/content?cursor=" + cursor + "&view=outline", token, null)
                .statusCode())
        .isEqualTo(400);
    assertThat(request("GET", path + "/content?cursor=bad", login("bob"), null).statusCode())
        .isEqualTo(404);
    String blockId =
        created
            .get("content")
            .get("editor")
            .get("content")
            .get(0)
            .get("attrs")
            .get("blockId")
            .asString();
    JsonNode block = responseData(request("GET", path + "/blocks/" + blockId, token, null));
    assertThat(block.get("parentBlockId").isNull()).isTrue();
    assertThat(block.get("node"))
        .isEqualTo(created.get("content").get("editor").get("content").get(0));
    assertThat(request("PUT", path, token, input("已更新", "新内容", 1L)).statusCode()).isEqualTo(200);
    assertThat(request("GET", path + "/content?cursor=" + cursor, token, null).statusCode())
        .isEqualTo(409);
  }

  @Test
  void strictOperationShapesAndForeignMediaCannotWriteDocuments() throws Exception {
    String token = login("alice");
    JsonNode created =
        responseData(request("POST", "/api/v1/documents", token, input("严格编辑契约", "原始文字", null)));
    String path = "/api/v1/documents/" + created.get("id").asString();
    String blockId =
        created
            .get("content")
            .get("editor")
            .get("content")
            .get(0)
            .get("attrs")
            .get("blockId")
            .asString();
    Map<String, Object> nullContent =
        new LinkedHashMap<>(Map.of("type", "set_content", "blockId", blockId));
    nullContent.put("content", null);
    for (Map<String, Object> operation :
        List.of(
            Map.<String, Object>of("type", "set_content", "blockId", blockId),
            nullContent,
            Map.<String, Object>of(
                "type", "delete_blocks", "blockIds", List.of(blockId), "surprise", true),
            Map.<String, Object>of(
                "type",
                "set_attributes",
                "blockId",
                blockId,
                "attributes",
                Map.of("blockId", "new-id")),
            Map.<String, Object>of(
                "type",
                "replace_text",
                "blockId",
                blockId,
                "text",
                "原始",
                "replacement",
                "新",
                "expectedOccurrences",
                2),
            Map.<String, Object>of("type", "unknown", "blockId", blockId))) {
      assertThat(
              request(
                      "POST",
                      path + "/edits/preview",
                      token,
                      Map.of(
                          "operationId",
                          UUID.randomUUID().toString(),
                          "baseRevision",
                          1,
                          "operations",
                          List.of(operation)))
                  .statusCode())
          .isEqualTo(400);
      assertThat(responseData(request("GET", path, token, null))).isEqualTo(created);
    }
    JsonNode foreign = uploadAsset(login("bob"), "private.txt", "text/plain", new byte[] {1, 2, 3});
    Map<String, Object> node =
        Map.of(
            "type",
            "attachment",
            "attrs",
            Map.of(
                "blockId",
                "foreign-file",
                "assetId",
                foreign.get("id").asString(),
                "filename",
                foreign.get("fileName").asString(),
                "mimeType",
                foreign.get("contentType").asString(),
                "size",
                3));
    assertThat(
            request(
                    "POST",
                    path + "/edits/preview",
                    token,
                    Map.of(
                        "operationId",
                        UUID.randomUUID().toString(),
                        "baseRevision",
                        1,
                        "operations",
                        List.of(Map.of("type", "insert_blocks", "nodes", List.of(node)))))
                .statusCode())
        .isEqualTo(404);
    assertThat(responseData(request("GET", path, token, null))).isEqualTo(created);
  }
}
