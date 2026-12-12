package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.net.URLEncoder;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.Statement;
import java.time.Duration;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;
import org.testcontainers.junit.jupiter.Testcontainers;
import tools.jackson.databind.JsonNode;

@Testcontainers
class CaptureIT extends BackendTestSupport {
  private static Map<String, Object> createInput(String rawText) {
    return Map.of("clientOperationId", UUID.randomUUID().toString(), "rawText", rawText);
  }

  private static byte[] pngBytes(int width, int height) throws Exception {
    BufferedImage img = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    assertThat(ImageIO.write(img, "png", out)).isTrue();
    return out.toByteArray();
  }

  private static long creationCount(String clientOperationId) throws Exception {
    try (Connection connection = database();
        PreparedStatement query =
            connection.prepareStatement(
                "SELECT count(*) FROM capture_creation_receipts WHERE client_operation_id = ?")) {
      query.setString(1, clientOperationId);
      try (ResultSet result = query.executeQuery()) {
        result.next();
        return result.getLong(1);
      }
    }
  }

  @Test
  void concurrentPromotionReplaysOriginalDocumentWithoutRebuildingRandomBlocks() throws Exception {
    String token = login("alice");
    String other = login("bob");
    String card =
        responseData(request("POST", "/api/v1/captures", token, createInput("待转正的原文")))
            .get("id")
            .asString();
    String path = "/api/v1/captures/" + card;
    String promote = path + "/promote-document";
    String operation = UUID.randomUUID().toString();
    Map<String, Object> input = Map.of("clientOperationId", operation, "position", 0);

    var left =
        HTTP.sendAsync(
            buildRequest("POST", promote, token, input), HttpResponse.BodyHandlers.ofString());
    var right =
        HTTP.sendAsync(
            buildRequest("POST", promote, token, input), HttpResponse.BodyHandlers.ofString());
    HttpResponse<String> first = left.get(20, TimeUnit.SECONDS);
    HttpResponse<String> second = right.get(20, TimeUnit.SECONDS);
    assertThat(List.of(first.statusCode(), second.statusCode())).containsExactly(201, 201);
    JsonNode result = responseData(first);
    String documentId = result.get("documentId").asString();
    assertThat(responseData(second)).isEqualTo(result);
    assertThat(second.headers().firstValue("Location")).contains("/api/v1/documents/" + documentId);
    JsonNode tree = responseData(request("GET", "/api/v1/document-tree", token, null));

    // 原卡、追记与目标页面后续变化，不能让同一请求再次创建或覆盖页面。
    responseData(request("PATCH", path, token, Map.of("title", "后来的标题")));
    responseData(request("POST", path + "/entries", token, Map.of("body", "后来的追记")));
    responseData(
        request("PUT", "/api/v1/documents/" + documentId, token, input("编辑过的标题", "另存的正文", 1L)));
    assertThat(responseData(request("POST", promote, token, input))).isEqualTo(result);
    assertThat(countVersions(documentId)).isEqualTo(2);
    assertThat(responseData(request("GET", "/api/v1/document-tree", token, null)))
        .hasSize(tree.size());
    assertThat(request("POST", promote, other, input).statusCode()).isEqualTo(404);

    for (Map<String, Object> changed :
        List.<Map<String, Object>>of(
            Map.of("clientOperationId", operation, "position", 1),
            Map.of("clientOperationId", operation, "position", 0, "title", "新标题"),
            Map.of("clientOperationId", operation, "position", 0, "parentId", documentId))) {
      HttpResponse<String> conflict = request("POST", promote, token, changed);
      assertThat(conflict.statusCode()).isEqualTo(409);
      assertThat(JSON.readTree(conflict.body()).get("code").asString())
          .isEqualTo("operation_conflict");
    }
    String otherCard =
        responseData(request("POST", "/api/v1/captures", token, createInput("待转正的原文")))
            .get("id")
            .asString();
    assertThat(
            request("POST", "/api/v1/captures/" + otherCard + "/promote-document", token, input)
                .statusCode())
        .isEqualTo(409);
    Map<String, Object> direct = input("页面", "原生创建", null);
    direct.put("operationId", operation);
    assertThat(request("POST", "/api/v1/documents", token, direct).statusCode()).isEqualTo(409);
    assertThat(
            responseData(
                    request(
                        "POST",
                        promote,
                        token,
                        Map.of("clientOperationId", UUID.randomUUID().toString())))
                .get("documentId")
                .asString())
        .isNotEqualTo(documentId);
  }

  @Test
  void concurrentCreateReplaysOriginalReceiptAfterPatchAndKeepsOwnersIsolated() throws Exception {
    String token = login("alice");
    String other = login("bob");
    Map<String, Object> input = new HashMap<>(createInput("原始并发材料"));
    input.put("entry", "初始追记");
    input.put("tags", List.of("并发"));

    CompletableFuture<HttpResponse<String>> first =
        HTTP.sendAsync(
            buildRequest("POST", "/api/v1/captures", token, input),
            HttpResponse.BodyHandlers.ofString());
    CompletableFuture<HttpResponse<String>> second =
        HTTP.sendAsync(
            buildRequest("POST", "/api/v1/captures", token, input),
            HttpResponse.BodyHandlers.ofString());

    HttpResponse<String> createdResponse = first.get(20, TimeUnit.SECONDS);
    HttpResponse<String> duplicateResponse = second.get(20, TimeUnit.SECONDS);
    assertThat(createdResponse.statusCode()).isEqualTo(201);
    assertThat(duplicateResponse.statusCode()).isEqualTo(201);

    JsonNode createdPayload = responseData(createdResponse);
    assertThat(responseData(duplicateResponse).get("id")).isEqualTo(createdPayload.get("id"));
    String id = createdPayload.get("id").asString();
    assertThat(createdResponse.headers().firstValue("Location")).contains("/api/v1/captures/" + id);
    JsonNode detail = createdPayload.get("capture");
    assertThat(detail.propertyNames())
        .doesNotContain("ownerId", "objectKey", "requestHash", "source");
    assertThat(detail.get("kind").asString()).isEqualTo("note");
    assertThat(detail.get("entries")).hasSize(1);
    assertThat(detail.get("entries").get(0).get("body").asString()).isEqualTo("初始追记");

    // 局部即时更新无需强锁修订
    assertThat(
            request("PATCH", "/api/v1/captures/" + id, token, Map.of("title", "后续标题")).statusCode())
        .isEqualTo(200);

    // 同 clientOperationId 同输入幂等重放仍返回同一个 id；异输入返回 409
    assertThat(responseData(request("POST", "/api/v1/captures", token, input)).get("id").asString())
        .isEqualTo(id);
    assertThat(
            request(
                    "POST",
                    "/api/v1/captures",
                    token,
                    Map.of("clientOperationId", input.get("clientOperationId"), "rawText", "不同材料"))
                .statusCode())
        .isEqualTo(409);

    // 跨账号完全隔离
    assertThat(request("GET", "/api/v1/captures/" + id, other, null).statusCode()).isEqualTo(404);
    assertThat(
            request("PATCH", "/api/v1/captures/" + id, other, Map.of("title", "越权")).statusCode())
        .isEqualTo(404);
    assertThat(
            request("POST", "/api/v1/captures/" + id + "/entries", other, Map.of("body", "越权追记"))
                .statusCode())
        .isEqualTo(404);
    assertThat(request("POST", "/api/v1/captures/" + id + "/trash", other, null).statusCode())
        .isEqualTo(404);
    assertThat(
            request("POST", "/api/v1/captures/" + id + "/promote-document", other, null)
                .statusCode())
        .isEqualTo(404);

    assertThat(responseData(request("POST", "/api/v1/captures", other, input)).get("id").asString())
        .isNotEqualTo(id);
    assertThat(creationCount((String) input.get("clientOperationId"))).isEqualTo(2);
  }

  @Test
  void recentCapturesIgnorePinPriorityAndPageAcrossThePinBoundary() throws Exception {
    String token = login("features");
    String marker = "recent-" + UUID.randomUUID();
    String path = "/api/v1/captures";
    String pinned =
        responseData(request("POST", path, token, createInput(marker + "-old")))
            .get("id")
            .asString();
    String newest =
        responseData(request("POST", path, token, createInput(marker + "-new")))
            .get("id")
            .asString();
    String oldPath = path + "/" + pinned;
    responseData(request("PATCH", oldPath, token, Map.of("pinned", true)));

    String filter = "?limit=1&q=" + marker;
    JsonNode inbox = responseData(request("GET", path + filter, token, null));
    assertThat(inbox.at("/items/0/id").asString()).isEqualTo(pinned);

    String recent = path + filter + "&view=recent";
    JsonNode first = responseData(request("GET", recent, token, null));
    assertThat(first.at("/items/0/id").asString()).isEqualTo(newest);
    String next =
        "&cursor=" + URLEncoder.encode(first.get("nextCursor").asString(), StandardCharsets.UTF_8);
    JsonNode second = responseData(request("GET", recent + next, token, null));
    assertThat(second.at("/items/0/id").asString()).isEqualTo(pinned);
    assertThat(second.get("nextCursor").isNull()).isTrue();
    assertThat(request("GET", path + filter + next, token, null).statusCode()).isEqualTo(400);

    responseData(request("PATCH", oldPath, token, Map.of("archived", true)));
    assertThat(responseData(request("GET", recent + next, token, null)).get("items")).isEmpty();
  }

  @Test
  void supportsViewsKeysetCursorsLiteralSearchRandomPinnedArchivedTrashRestoreAndPermanentDelete()
      throws Exception {
    String token = login("features");
    String marker = "literal%_" + UUID.randomUUID();
    String first =
        responseData(request("POST", "/api/v1/captures", token, createInput(marker + "一")))
            .get("id")
            .asString();
    String second =
        responseData(request("POST", "/api/v1/captures", token, createInput(marker + "二")))
            .get("id")
            .asString();
    request("POST", "/api/v1/captures", token, createInput("不能被百分号或下划线通配匹配"));

    String baseQuery =
        "/api/v1/captures?view=all&q="
            + URLEncoder.encode(marker, StandardCharsets.UTF_8)
            + "&limit=1";
    JsonNode pageOne = responseData(request("GET", baseQuery, token, null));
    assertThat(pageOne.get("items")).hasSize(1);
    String cursor = pageOne.get("nextCursor").asString();
    JsonNode pageTwo =
        responseData(
            request(
                "GET",
                baseQuery + "&cursor=" + URLEncoder.encode(cursor, StandardCharsets.UTF_8),
                token,
                null));
    assertThat(pageTwo.get("items")).hasSize(1);
    assertThat(pageTwo.get("nextCursor").isNull()).isTrue();
    assertThat(
            List.of(
                pageOne.get("items").get(0).get("id").asString(),
                pageTwo.get("items").get(0).get("id").asString()))
        .containsExactlyInAnyOrder(first, second);

    // 游标跨视图篡改校验失败
    assertThat(
            request(
                    "GET",
                    "/api/v1/captures?view=pinned&q="
                        + URLEncoder.encode(marker, StandardCharsets.UTF_8)
                        + "&cursor="
                        + URLEncoder.encode(cursor, StandardCharsets.UTF_8),
                    token,
                    null)
                .statusCode())
        .isEqualTo(400);

    // 随机漫步视图不允许携带游标
    JsonNode randomPage =
        responseData(request("GET", "/api/v1/captures?view=random&limit=2", token, null));
    assertThat(randomPage.get("items")).hasSize(2);
    assertThat(randomPage.get("nextCursor").isNull()).isTrue();
    assertThat(
            request(
                    "GET",
                    "/api/v1/captures?view=random&cursor="
                        + URLEncoder.encode(cursor, StandardCharsets.UTF_8),
                    token,
                    null)
                .statusCode())
        .isEqualTo(400);

    String firstPath = "/api/v1/captures/" + first;
    // 置顶与归档视图验证
    JsonNode pinned =
        responseData(request("PATCH", firstPath, token, Map.of("pinned", true, "title", "临时标题")));
    assertThat(pinned.get("pinned").asBoolean()).isTrue();
    assertThat(pinned.get("title").asString()).isEqualTo("临时标题");
    assertThat(pinned.get("revision").asLong()).isEqualTo(2L);

    JsonNode pinnedList = responseData(request("GET", "/api/v1/captures?view=pinned", token, null));
    assertThat(pinnedList.get("items"))
        .extracting(item -> item.get("id").asString())
        .contains(first);

    // clearTitle 与可选 baseRevision 冲突
    JsonNode cleared = responseData(request("PATCH", firstPath, token, Map.of("clearTitle", true)));
    assertThat(cleared.get("title").isNull()).isTrue();
    assertThat(cleared.get("revision").asLong()).isEqualTo(3L);
    assertThat(
            request("PATCH", firstPath, token, Map.of("baseRevision", 1, "pinned", false))
                .statusCode())
        .isEqualTo(409);

    JsonNode archived = responseData(request("PATCH", firstPath, token, Map.of("archived", true)));
    assertThat(archived.get("archived").asBoolean()).isTrue();
    assertThat(
            responseData(request("GET", "/api/v1/captures?view=archived", token, null))
                .get("items"))
        .extracting(item -> item.get("id").asString())
        .contains(first);

    // 未回收不可永久删除；回收 -> 恢复 -> 再回收 -> 永久删除
    assertThat(request("DELETE", firstPath, token, null).statusCode()).isEqualTo(400);
    assertThat(request("POST", firstPath + "/trash", token, null).statusCode()).isEqualTo(200);
    assertThat(request("PATCH", firstPath, token, Map.of("pinned", false)).statusCode())
        .isEqualTo(404);
    assertThat(
            responseData(request("GET", "/api/v1/captures?view=trashed", token, null)).get("items"))
        .extracting(item -> item.get("id").asString())
        .contains(first);

    JsonNode trashedStats = responseData(request("GET", "/api/v1/captures/stats", token, null));
    assertThat(trashedStats.get("trashed").asLong()).isGreaterThanOrEqualTo(1L);

    assertThat(request("POST", firstPath + "/restore", token, null).statusCode()).isEqualTo(200);
    assertThat(request("POST", firstPath + "/trash", token, null).statusCode()).isEqualTo(200);
    assertThat(request("DELETE", firstPath, token, null).statusCode()).isEqualTo(200);
    assertThat(request("GET", firstPath, token, null).statusCode()).isEqualTo(404);

    for (String badBody :
        List.of(
            "{\"rawText\":\"覆盖\"}",
            "{\"title\":\"冲突\",\"clearTitle\":true}",
            "{\"pinned\":\"true\"}",
            "{\"baseRevision\":1.5,\"pinned\":false}")) {
      assertThat(
              request("PATCH", "/api/v1/captures/" + second, token, JSON.readTree(badBody))
                  .statusCode())
          .isEqualTo(400);
    }
  }

  @Test
  void listsOnlyLatestEntryPerCardInDetailTimelineOrder() throws Exception {
    String token = login("features");
    String marker = "capture-timeline-" + UUID.randomUUID();
    String captureId =
        responseData(request("POST", "/api/v1/captures", token, createInput(marker)))
            .get("id")
            .asString();
    request("POST", "/api/v1/captures", token, createInput(marker + "-empty"));
    Map<String, Object> single = new HashMap<>(createInput(marker + "-single"));
    single.put("entry", "单条追记");
    request("POST", "/api/v1/captures", token, single);
    assertThat(request("POST", "/api/v1/captures", login("bob"), single).statusCode())
        .isEqualTo(201);

    // 构造同一创建时刻的两条追记；更旧的一条最后编辑且 ID 最大。
    String prefix = UUID.randomUUID().toString().substring(0, 35);
    try (Connection conn = database();
        PreparedStatement insert =
            conn.prepareStatement(
                """
                INSERT INTO capture_entries (id, owner_id, capture_id, body, created_at, updated_at)
                SELECT ? || suffix, c.owner_id, c.id, body, created_at_utc, updated_at_utc
                FROM captures c CROSS JOIN (VALUES
                  ('3', '最早', TIMESTAMPTZ '2026-01-01 00:00Z', TIMESTAMPTZ '2026-01-03 00:00Z'),
                  ('2', '末条', TIMESTAMPTZ '2026-01-02 00:00Z', TIMESTAMPTZ '2026-01-02 00:00Z'),
                  ('1', '中间', TIMESTAMPTZ '2026-01-02 00:00Z', TIMESTAMPTZ '2026-01-02 00:00Z')
                ) e(suffix, body, created_at_utc, updated_at_utc)
                WHERE c.id = ?
                """)) {
      insert.setString(1, prefix);
      insert.setString(2, captureId);
      assertThat(insert.executeUpdate()).isEqualTo(3);
    }

    JsonNode detail = responseData(request("GET", "/api/v1/captures/" + captureId, token, null));
    assertThat(detail.get("entryCount").asInt()).isEqualTo(3);
    assertThat(detail.get("entries"))
        .extracting(entry -> entry.get("body").asString())
        .containsExactly("最早", "中间", "末条");
    JsonNode cards =
        responseData(request("GET", "/api/v1/captures?q=" + marker, token, null)).get("items");
    assertThat(cards).hasSize(3);
    Map<String, JsonNode> byText = new HashMap<>();
    cards.forEach(card -> byText.put(card.get("rawText").asString(), card));
    JsonNode summary = byText.get(marker);
    assertThat(summary.get("entryCount").asInt()).isEqualTo(3);
    assertThat(summary.has("entries")).isFalse();
    assertThat(summary.get("latestEntry")).isEqualTo(detail.get("entries").get(2));
    assertThat(byText.get(marker + "-empty").get("entryCount").asInt()).isZero();
    assertThat(byText.get(marker + "-empty").get("latestEntry").isNull()).isTrue();
    assertThat(byText.get(marker + "-single").get("entryCount").asInt()).isOne();
    assertThat(byText.get(marker + "-single").get("latestEntry").get("body").asString())
        .isEqualTo("单条追记");
  }

  @Test
  void supportsImageAssetDimensionsUserVsAiTagsEntriesTimelineAndPromoteToDocument()
      throws Exception {
    String token = login("alice");
    String other = login("bob");

    byte[] png = pngBytes(320, 180);
    String ownImageAsset = uploadAsset(token, "diagram.png", "image/png", png).get("id").asString();
    String foreignAsset =
        uploadAsset(other, "other.txt", "text/plain", "私有文件".getBytes(StandardCharsets.UTF_8))
            .get("id")
            .asString();

    String failedOp = UUID.randomUUID().toString();
    assertThat(
            request(
                    "POST",
                    "/api/v1/captures",
                    token,
                    Map.of(
                        "clientOperationId",
                        failedOp,
                        "rawText",
                        "资源越权",
                        "assetIds",
                        List.of(ownImageAsset, foreignAsset)))
                .statusCode())
        .isEqualTo(404);
    assertThat(creationCount(failedOp)).isZero();

    JsonNode createRes =
        responseData(
            request(
                "POST",
                "/api/v1/captures",
                token,
                Map.of(
                    "clientOperationId", UUID.randomUUID().toString(),
                    "rawText", "值得深入的一段材料摘录",
                    "sourceUrl", "https://example.com/posts/deep-dive?utm=test",
                    "title", "深度摘录卡片",
                    "tags", List.of("工程"),
                    "assetIds", List.of(ownImageAsset),
                    "clientSnapshot",
                        Map.of(
                            "siteName", "ExampleEng",
                            "author", "Alice",
                            "readableMarkdown", "## 原文小节\n\n干净的网页正文段落。"))));
    String id = createRes.get("id").asString();
    String path = "/api/v1/captures/" + id;
    JsonNode detail = createRes.get("capture");
    assertThat(detail.get("kind").asString()).isEqualTo("quote");
    assertThat(detail.get("assets").get(0).get("width").asInt()).isEqualTo(320);
    assertThat(detail.get("assets").get(0).get("height").asInt()).isEqualTo(180);
    assertThat(detail.get("snapshot").get("status").asString()).isEqualTo("ready");
    assertThat(detail.get("snapshot").get("origin").asString()).isEqualTo("extension");

    // 验证 AI 标签与 User 标签区分，及用户追加升级
    try (Connection conn = database();
        Statement st = conn.createStatement()) {
      String aiTagId = UUID.randomUUID().toString();
      st.execute(
          """
          INSERT INTO capture_tags (id, owner_id, name, created_at)
          SELECT '%s', owner_id, 'ai建议', now() FROM captures WHERE id = '%s'
          """
              .formatted(aiTagId, id));
      st.execute(
          """
          INSERT INTO capture_tag_links (owner_id, capture_id, tag_id, origin, created_at)
          SELECT owner_id, '%s', '%s', 'ai', now() FROM captures WHERE id = '%s'
          """
              .formatted(id, aiTagId, id));
    }
    JsonNode withTags =
        responseData(request("POST", path + "/tags", token, Map.of("name", "ai建议")));
    assertThat(withTags.get("tags"))
        .anySatisfy(
            tag -> {
              assertThat(tag.get("name").asString()).isEqualTo("ai建议");
              assertThat(tag.get("origin").asString()).isEqualTo("user");
            });

    JsonNode tagStats = responseData(request("GET", "/api/v1/captures/tags", token, null));
    assertThat(tagStats.get("items"))
        .extracting(item -> item.get("name").asString())
        .contains("工程", "ai建议");

    assertThat(
            request(
                    "DELETE",
                    path + "/tags/" + URLEncoder.encode("ai建议", StandardCharsets.UTF_8),
                    token,
                    null)
                .statusCode())
        .isEqualTo(200);

    // 追记时间线增删改
    HttpResponse<String> addEntryResp =
        request("POST", path + "/entries", token, Map.of("body", "第一条轻追记"));
    assertThat(addEntryResp.statusCode()).isEqualTo(201);
    JsonNode afterEntry = responseData(addEntryResp);
    assertThat(afterEntry.get("entryCount").asInt()).isEqualTo(1);
    String entryId = afterEntry.get("entries").get(0).get("id").asString();

    JsonNode editedEntry =
        responseData(
            request("PATCH", path + "/entries/" + entryId, token, Map.of("body", "修订后轻追记")));
    assertThat(editedEntry.get("entries").get(0).get("body").asString()).isEqualTo("修订后轻追记");

    JsonNode secondEntry =
        responseData(request("POST", path + "/entries", token, Map.of("body", "临时追记")));
    String secondEntryId = secondEntry.get("entries").get(1).get("id").asString();
    assertThat(
            responseData(request("DELETE", path + "/entries/" + secondEntryId, token, null))
                .get("entryCount")
                .asInt())
        .isEqualTo(1);

    // 一键转正为正式 schemaVersion=4 知识库页面
    HttpResponse<String> promoteResp =
        request(
            "POST",
            path + "/promote-document",
            token,
            Map.of("clientOperationId", UUID.randomUUID().toString()));
    assertThat(promoteResp.statusCode()).isEqualTo(201);
    JsonNode promoted = responseData(promoteResp);
    String documentId = promoted.get("documentId").asString();
    assertThat(promoteResp.headers().firstValue("Location"))
        .contains("/api/v1/documents/" + documentId);

    JsonNode doc = responseData(request("GET", "/api/v1/documents/" + documentId, token, null));
    assertThat(doc.get("title").asString()).isEqualTo("深度摘录卡片");
    String docContentJson = JSON.writeValueAsString(doc.get("content"));
    assertThat(docContentJson)
        .contains("\"schemaVersion\":4")
        .contains("值得深入的一段材料摘录")
        .contains("干净的网页正文段落")
        .contains("修订后轻追记")
        .contains(ownImageAsset);

    // 后台 AI 理解在未配置模型时优雅降级为 skipped
    await("无默认模型时AI理解收敛为skipped")
        .atMost(Duration.ofSeconds(10))
        .pollInterval(Duration.ofMillis(100))
        .untilAsserted(
            () -> {
              JsonNode current = responseData(request("GET", path, token, null));
              assertThat(current.get("enrichment").get("status").asString()).isEqualTo("skipped");
            });
  }

  @Test
  void receiptInsertFailureRollsBackCaptureSnapshotEnrichmentAndEntries() throws Exception {
    String token = login("features");
    String marker = "capture-rollback-" + UUID.randomUUID();
    String operation = UUID.randomUUID().toString();
    try (Connection connection = database();
        Statement sql = connection.createStatement()) {
      sql.execute(
          """
          CREATE FUNCTION reject_capture_receipt() RETURNS trigger LANGUAGE plpgsql AS $$
          BEGIN
            IF NEW.client_operation_id = '%s' THEN
              RAISE EXCEPTION 'test-only capture receipt failure';
            END IF;
            RETURN NEW;
          END $$;
          CREATE TRIGGER reject_capture_receipt BEFORE INSERT ON capture_creation_receipts
          FOR EACH ROW EXECUTE FUNCTION reject_capture_receipt();
          """
              .formatted(operation));
      try {
        assertThat(
                request(
                        "POST",
                        "/api/v1/captures",
                        token,
                        Map.of(
                            "clientOperationId", operation,
                            "rawText", marker,
                            "entry", "随卡追记"))
                    .statusCode())
            .isEqualTo(500);
        assertThat(creationCount(operation)).isZero();
        JsonNode found =
            responseData(
                request(
                    "GET",
                    "/api/v1/captures?q=" + URLEncoder.encode(marker, StandardCharsets.UTF_8),
                    token,
                    null));
        assertThat(found.get("items")).isEmpty();
      } finally {
        sql.execute(
            "DROP TRIGGER reject_capture_receipt ON capture_creation_receipts; DROP FUNCTION"
                + " reject_capture_receipt()");
      }
    }
  }
}
