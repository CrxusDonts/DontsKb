package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.Statement;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.testcontainers.junit.jupiter.Testcontainers;
import tools.jackson.databind.JsonNode;

@Testcontainers
class KnowledgeWorkflowIT extends BackendTestSupport {
  @Test
  void manualCheckpointPreservesRevisionAndHistoryUsesRealCursorPages() throws Exception {
    String token = login("alice");
    String id =
        responseData(request("POST", "/api/v1/documents", token, input("历史分页", "第一版", null)))
            .get("id")
            .asString();
    String path = "/api/v1/documents/" + id;
    for (long revision = 1; revision <= 4; revision++) {
      assertThat(request("PUT", path, token, input("历史分页", "正文" + revision, revision)).statusCode())
          .isEqualTo(200);
    }
    JsonNode original = responseData(request("GET", path + "/versions/5", token, null));
    JsonNode checkpoint =
        responseData(
            request(
                "POST", path + "/versions", token, Map.of("baseRevision", 5, "summary", "发布前检查")));
    assertThat(checkpoint.get("revision").asLong()).isEqualTo(5);
    assertThat(checkpoint.get("summary").asString()).isEqualTo("发布前检查");
    assertThat(checkpoint.get("checkpointedAt").asString()).isNotBlank();
    assertThat(
            responseData(
                request(
                    "POST",
                    path + "/versions",
                    token,
                    Map.of("baseRevision", 5, "summary", "不能覆盖原说明"))))
        .isEqualTo(checkpoint);
    assertThat(countVersions(id)).isEqualTo(5);
    assertThat(responseData(request("GET", path + "/versions/5", token, null))).isEqualTo(original);
    assertThat(responseData(request("GET", path, token, null)).get("revision").asLong())
        .isEqualTo(5);
    JsonNode first = responseData(request("GET", path + "/versions?limit=2", token, null));
    assertThat(first.get("items").get(0).get("revision").asLong()).isEqualTo(5);
    assertThat(first.get("items").get(1).get("revision").asLong()).isEqualTo(4);
    assertThat(first.get("nextCursor").asString()).isEqualTo("3");
    JsonNode second =
        responseData(request("GET", path + "/versions?limit=2&cursor=3", token, null));
    assertThat(second.get("items").get(0).get("revision").asLong()).isEqualTo(3);
    JsonNode last =
        responseData(
            request(
                "GET",
                path + "/versions?limit=2&cursor=" + second.get("nextCursor").asString(),
                token,
                null));
    assertThat(last.get("items").get(0).get("revision").asLong()).isEqualTo(1);
    assertThat(last.get("nextCursor").isNull()).isTrue();
    assertThat(request("POST", path + "/versions", token, Map.of("baseRevision", 4)).statusCode())
        .isEqualTo(409);
    assertThat(request("GET", path + "/versions?cursor=bad", token, null).statusCode())
        .isEqualTo(400);
    assertThat(request("GET", path + "/versions", login("bob"), null).statusCode()).isEqualTo(404);
  }

  @Test
  void backlinksAndBlockProjectionFollowActualSaveRestoreTrashAndRollbackTransactions()
      throws Exception {
    String token = login("alice");
    String target =
        responseData(request("POST", "/api/v1/documents", token, input("引用目标", "目标正文", null)))
            .get("id")
            .asString();
    Map<String, Object> command = linkedInput(target);
    String source =
        responseData(request("POST", "/api/v1/documents", token, command)).get("id").asString();
    String sourcePath = "/api/v1/documents/" + source;
    String linksPath = "/api/v1/documents/" + target + "/backlinks";
    JsonNode initialLinks = responseData(request("GET", linksPath, token, null));
    assertThat(initialLinks.size()).isEqualTo(1);
    assertThat(initialLinks.get(0).get("sourceDocumentId").asString()).isEqualTo(source);
    assertThat(initialLinks.get(0).get("sourceBlockId").asString()).isEqualTo("actual-source");
    assertThat(initialLinks.get(0).get("targetBlockId").asString()).isEqualTo("target-block");
    assertThat(initialLinks.get(0).get("sourceExcerpt").asString()).contains("实际上下文", "引用标签");
    assertThat(responseData(request("GET", sourcePath + "/outbound-links", token, null)).size())
        .isEqualTo(1);
    assertThat(request("GET", linksPath, login("bob"), null).statusCode()).isEqualTo(404);
    assertThat(request("PUT", sourcePath, token, input("引用来源", "已移除链接", 1L)).statusCode())
        .isEqualTo(200);
    assertThat(responseData(request("GET", linksPath, token, null)).size()).isZero();
    command.put("baseRevision", 1);
    assertThat(request("PUT", sourcePath, token, command).statusCode()).isEqualTo(409);
    assertThat(responseData(request("GET", linksPath, token, null)).size()).isZero();
    assertThat(
            request("POST", sourcePath + "/versions/1/restore", token, Map.of("baseRevision", 2))
                .statusCode())
        .isEqualTo(200);
    assertThat(responseData(request("GET", linksPath, token, null))).isEqualTo(initialLinks);
    assertThat(
            request("POST", sourcePath + "/trash", token, Map.of("baseRevision", 3)).statusCode())
        .isEqualTo(200);
    assertThat(responseData(request("GET", linksPath, token, null)).size()).isZero();
    assertThat(
            request(
                    "POST",
                    "/api/v1/trash/" + source + "/restore",
                    token,
                    Map.of("baseRevision", 4))
                .statusCode())
        .isEqualTo(200);
    try (Connection connection = database();
        Statement sql = connection.createStatement()) {
      sql.execute(
          """
          CREATE FUNCTION reject_block_projection() RETURNS trigger LANGUAGE plpgsql AS $$
          BEGIN
            IF NEW.text = 'RollbackBlockNeedle' THEN RAISE EXCEPTION 'test-only block failure'; END IF;
            RETURN NEW;
          END $$;
          CREATE TRIGGER reject_block_projection BEFORE INSERT ON knowledge_document_blocks
          FOR EACH ROW EXECUTE FUNCTION reject_block_projection();
          """);
      try {
        assertThat(
                request("PUT", sourcePath, token, input("不提交", "RollbackBlockNeedle", 5L))
                    .statusCode())
            .isEqualTo(500);
        assertThat(responseData(request("GET", linksPath, token, null))).isEqualTo(initialLinks);
        assertThat(responseData(request("GET", sourcePath, token, null)).get("revision").asLong())
            .isEqualTo(5);
        assertThat(countVersions(source)).isEqualTo(5);
        assertThat(
                responseData(request("GET", "/api/v1/search?q=RollbackBlockNeedle", token, null))
                    .get("items")
                    .size())
            .isZero();
      } finally {
        sql.execute(
            "DROP TRIGGER reject_block_projection ON knowledge_document_blocks; DROP FUNCTION reject_block_projection()");
      }
    }
  }

  @Test
  void globalSearchReallyFiltersTagsSubtreeTimeAndCapturesWithStableBoundedPages()
      throws Exception {
    String token = login("features");
    String other = login("outsider");
    String marker = "literal%_" + UUID.randomUUID();
    String root = create(token, "子树根", "根正文", null);
    String titleHit = create(token, marker, "标题命中", root);
    String bodyHit = create(token, "正文匹配", "上下文 " + marker + " 尾部", root);
    String tagHit = create(token, "标签匹配", "没有正文关键字", root);
    String outside = create(token, marker, "不在子树", null);
    String tag =
        responseData(request("POST", "/api/v1/tags", token, Map.of("name", marker)))
            .get("id")
            .asString();
    request("PUT", "/api/v1/documents/" + tagHit + "/tags", token, Map.of("tagIds", List.of(tag)));
    String capture =
        responseData(
                request(
                    "POST",
                    "/api/v1/captures",
                    token,
                    Map.of(
                        "clientOperationId",
                        UUID.randomUUID().toString(),
                        "rawText",
                        marker,
                        "userTitle",
                        "收集标题")))
            .get("id")
            .asString();
    String query = "/api/v1/search?q=" + encode(marker);
    List<String> found = new ArrayList<>();
    String cursor = null;
    do {
      String pagePath =
          query + "&scope=all&limit=2" + (cursor == null ? "" : "&cursor=" + encode(cursor));
      JsonNode page = responseData(request("GET", pagePath, token, null));
      assertThat(page.get("items").size()).isLessThanOrEqualTo(2);
      for (JsonNode item : page.get("items")) {
        found.add(
            item.get("type").asString().equals("document")
                ? item.get("documentId").asString()
                : item.get("captureId").asString());
        assertThat(
                item.get("snippet")
                    .asString()
                    .codePointCount(0, item.get("snippet").asString().length()))
            .isLessThanOrEqualTo(180);
      }
      cursor = page.get("nextCursor").isNull() ? null : page.get("nextCursor").asString();
      assertThat(found.size()).isLessThanOrEqualTo(5);
    } while (cursor != null);
    assertThat(new HashSet<>(found))
        .hasSize(5)
        .contains(titleHit, bodyHit, tagHit, outside, capture);
    JsonNode subtree =
        responseData(request("GET", query + "&scope=all&rootDocumentId=" + root, token, null))
            .get("items");
    assertThat(subtree.size()).isEqualTo(3);
    JsonNode tagOnly =
        responseData(request("GET", query + "&tag=" + encode(marker), token, null)).get("items");
    assertThat(tagOnly.size()).isEqualTo(1);
    assertThat(tagOnly.get(0).get("documentId").asString()).isEqualTo(tagHit);
    assertThat(tagOnly.get(0).get("matchedBy").asString()).isEqualTo("tag");
    JsonNode documents =
        responseData(request("GET", query + "&scope=documents", token, null)).get("items");
    for (JsonNode item : documents) {
      if (item.get("documentId").asString().equals(bodyHit)) {
        assertThat(item.get("sourceBlockId").asString()).isEqualTo("paragraph-1");
        assertThat(item.get("matchedBy").asString()).isEqualTo("body");
      }
    }
    assertThat(
            responseData(
                    request(
                        "GET",
                        query
                            + "&updatedAfter="
                            + encode(Instant.now().plusSeconds(3600).toString()),
                        token,
                        null))
                .get("items")
                .size())
        .isZero();
    assertThat(responseData(request("GET", query, other, null)).get("items").size()).isZero();
    assertThat(request("GET", query + "&rootDocumentId=" + root, other, null).statusCode())
        .isEqualTo(404);
    assertThat(
            request("GET", query + "&scope=captures&tag=" + encode(marker), token, null)
                .statusCode())
        .isEqualTo(400);
    request("POST", "/api/v1/captures/" + capture + "/trash", token, Map.of("baseRevision", 1));
    assertThat(
            responseData(request("GET", query + "&scope=captures", token, null))
                .get("items")
                .size())
        .isZero();
  }

  @Test
  void trashReturnsRealPagesAndAccurateTotalAfterRestore() throws Exception {
    String token = login("outsider");
    List<String> ids = new ArrayList<>();
    for (int index = 0; index < 3; index++) {
      String id = create(token, "回收分页" + index, "正文", null);
      ids.add(id);
      assertThat(
              request(
                      "POST",
                      "/api/v1/documents/" + id + "/trash",
                      token,
                      Map.of("baseRevision", 1))
                  .statusCode())
          .isEqualTo(200);
    }
    JsonNode first = responseData(request("GET", "/api/v1/trash?pageSize=2&page=1", token, null));
    JsonNode second = responseData(request("GET", "/api/v1/trash?pageSize=2&page=2", token, null));
    assertThat(first.get("total").asLong()).isEqualTo(3);
    assertThat(first.get("items").size()).isEqualTo(2);
    assertThat(second.get("items").size()).isEqualTo(1);
    List<String> found = new ArrayList<>();
    for (JsonNode page : List.of(first, second)) {
      for (JsonNode item : page.get("items")) {
        found.add(item.get("id").asString());
      }
    }
    assertThat(found).containsExactlyInAnyOrderElementsOf(ids);
    assertThat(
            request(
                    "POST",
                    "/api/v1/trash/" + ids.getFirst() + "/restore",
                    token,
                    Map.of("baseRevision", 2))
                .statusCode())
        .isEqualTo(200);
    assertThat(
            responseData(request("GET", "/api/v1/trash?page=9&pageSize=2", token, null))
                .get("total")
                .asLong())
        .isEqualTo(2);
    assertThat(request("GET", "/api/v1/trash?page=0", token, null).statusCode()).isEqualTo(400);
  }

  private String create(String token, String title, String text, String parent) throws Exception {
    Map<String, Object> command = input(title, text, null);
    if (parent != null) {
      command.put("parentId", parent);
    }
    return responseData(request("POST", "/api/v1/documents", token, command)).get("id").asString();
  }

  private Map<String, Object> linkedInput(String target) {
    Map<String, Object> command = new LinkedHashMap<>();
    command.put("title", "引用来源");
    command.put(
        "content",
        Map.of(
            "schemaVersion",
            4,
            "editor",
            Map.of(
                "type",
                "doc",
                "content",
                List.of(
                    Map.of(
                        "type",
                        "paragraph",
                        "attrs",
                        Map.of("blockId", "actual-source"),
                        "content",
                        List.of(
                            Map.of("type", "text", "text", "实际上下文 "),
                            Map.of(
                                "type",
                                "internalLink",
                                "attrs",
                                Map.of(
                                    "targetDocumentId",
                                    target,
                                    "targetBlockId",
                                    "target-block",
                                    "label",
                                    "引用标签")),
                            Map.of(
                                "type",
                                "text",
                                "text",
                                " 重复标记",
                                "marks",
                                List.of(
                                    Map.of(
                                        "type",
                                        "link",
                                        "attrs",
                                        Map.of(
                                            "href",
                                            "/documents/"
                                                + target
                                                + "?block=target-block"))))))))));
    return command;
  }

  private String encode(String value) {
    return URLEncoder.encode(value, StandardCharsets.UTF_8);
  }
}
