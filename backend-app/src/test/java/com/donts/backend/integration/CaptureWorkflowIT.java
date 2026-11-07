package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.http.HttpResponse;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.Statement;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.testcontainers.junit.jupiter.Testcontainers;
import tools.jackson.databind.JsonNode;

@Testcontainers
class CaptureWorkflowIT extends BackendTestSupport {
  @Test
  void frozenCreatePreviewUsesPrivateResourcesAndConfirmationReplaysAfterLaterChanges()
      throws Exception {
    String token = login("alice");
    String other = login("bob");
    byte[] png =
        Base64.getDecoder()
            .decode(
                "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j2ioAAAAASUVORK5CYII=");
    String image = uploadAsset(token, "capture.png", "image/png", png).get("id").asString();
    JsonNode first = capture(token, "原始 **文字**\n第二行", List.of(image));
    JsonNode second = capture(token, "另一张材料", List.of());
    String operation = UUID.randomUUID().toString();
    Map<String, Object> input =
        Map.of(
            "clientOperationId",
            operation,
            "title",
            "材料整理",
            "items",
            List.of(selection(first, 1), selection(second, 1)));
    long before = documentCount("alice");
    HttpResponse<String> previewResult =
        request("POST", "/api/v1/captures/document-previews", token, input);
    assertThat(previewResult.statusCode()).isEqualTo(200);
    JsonNode preview = responseData(previewResult);
    assertThat(preview.get("content").get("schemaVersion").asInt()).isEqualTo(4);
    assertThat(preview.get("content").toString())
        .contains("assetImage", image, "image/png", "原始 **文字**");
    assertThat(documentCount("alice")).isEqualTo(before);
    assertThat(responseData(request("POST", "/api/v1/captures/document-previews", token, input)))
        .isEqualTo(preview);
    String path = "/api/v1/captures/document-previews/" + operation;
    assertThat(request("GET", path, other, null).statusCode()).isEqualTo(404);
    assertThat(
            request(
                    "POST",
                    path + "/confirm",
                    other,
                    Map.of("digest", preview.get("digest").asString()))
                .statusCode())
        .isEqualTo(404);
    JsonNode receipt =
        responseData(
            request(
                "POST",
                path + "/confirm",
                token,
                Map.of("digest", preview.get("digest").asString())));
    String document = receipt.get("documentId").asString();
    assertThat(documentCount("alice")).isEqualTo(before + 1);
    assertThat(receipt.get("items").size()).isEqualTo(2);
    JsonNode current = responseData(request("GET", "/api/v1/documents/" + document, token, null));
    assertThat(current.get("content")).isEqualTo(preview.get("content"));
    assertThat(
            responseData(
                    request(
                        "GET", "/api/v1/documents/" + document + "/content-assets", token, null))
                .get(0)
                .get("id")
                .asString())
        .isEqualTo(image);
    assertThat(card(token, first.get("id").asString()).get("organizationState").asString())
        .isEqualTo("organized");
    request(
        "PATCH",
        "/api/v1/captures/" + first.get("id").asString(),
        token,
        Map.of("baseRevision", 2, "userTitle", "之后修改的卡片"));
    request(
        "PUT",
        "/api/v1/documents/" + document,
        token,
        Map.of("baseRevision", 1, "title", "之后修改的页面", "content", current.get("content")));
    assertThat(
            responseData(
                request(
                    "POST",
                    path + "/confirm",
                    token,
                    Map.of("digest", preview.get("digest").asString()))))
        .isEqualTo(receipt);
    assertThat(documentCount("alice")).isEqualTo(before + 1);
    assertThat(countVersions(document)).isEqualTo(2);
  }

  @Test
  void appendPreservesNativeBlocksAndRejectsChangedOrNonNativeTargets() throws Exception {
    String token = login("bob");
    JsonNode material = capture(token, "待追加原始材料", List.of());
    JsonNode target = nativeDocument(token, "目标原标题");
    String document = target.get("id").asString();
    JsonNode originalBlock = target.get("content").get("editor").get("content").get(0);
    String operation = UUID.randomUUID().toString();
    Map<String, Object> input = appendInput(operation, material, 1, document, 1);
    JsonNode preview =
        responseData(request("POST", "/api/v1/captures/document-previews", token, input));
    assertThat(preview.get("title").asString()).isEqualTo("目标原标题");
    assertThat(preview.get("content").get("editor").get("content").get(0)).isEqualTo(originalBlock);
    request(
        "PUT",
        "/api/v1/documents/" + document,
        token,
        Map.of("baseRevision", 1, "title", "目标竞争修改", "content", target.get("content")));
    assertThat(
            request(
                    "POST",
                    "/api/v1/captures/document-previews/" + operation + "/confirm",
                    token,
                    Map.of("digest", preview.get("digest").asString()))
                .statusCode())
        .isEqualTo(409);
    assertThat(card(token, material.get("id").asString()).get("revision").asLong()).isEqualTo(1);
    String nextOperation = UUID.randomUUID().toString();
    JsonNode next =
        responseData(
            request(
                "POST",
                "/api/v1/captures/document-previews",
                token,
                appendInput(nextOperation, material, 1, document, 2)));
    JsonNode receipt =
        responseData(
            request(
                "POST",
                "/api/v1/captures/document-previews/" + nextOperation + "/confirm",
                token,
                Map.of("digest", next.get("digest").asString())));
    assertThat(receipt.get("revision").asLong()).isEqualTo(3);
    JsonNode appended = responseData(request("GET", "/api/v1/documents/" + document, token, null));
    assertThat(appended.get("title").asString()).isEqualTo("目标竞争修改");
    assertThat(appended.get("content").get("editor").get("content").get(0))
        .isEqualTo(originalBlock);
    assertThat(appended.get("content").toString()).contains("待追加原始材料");
    JsonNode fresh = capture(token, "另一次材料", List.of());
    Map<String, Object> forbidden =
        new LinkedHashMap<>(appendInput(UUID.randomUUID().toString(), fresh, 1, document, 3));
    forbidden.put("parentId", null);
    assertThat(request("POST", "/api/v1/captures/document-previews", token, forbidden).statusCode())
        .isEqualTo(400);
  }

  @Test
  void batchIsAtomicIdempotentAndOnlyValidatesAssociationsThatAreNewForSomeCard() throws Exception {
    String token = login("features");
    JsonNode first = capture(token, "批量第一份", List.of());
    JsonNode second = capture(token, "批量第二份", List.of());
    String operation = UUID.randomUUID().toString();
    assertThat(
            request(
                    "POST",
                    "/api/v1/captures/batch",
                    token,
                    Map.of(
                        "clientOperationId",
                        operation,
                        "action",
                        "archive",
                        "items",
                        List.of(selection(first, 1), selection(second, 2))))
                .statusCode())
        .isEqualTo(409);
    assertThat(card(token, first.get("id").asString()).get("revision").asLong()).isEqualTo(1);
    Map<String, Object> archive =
        Map.of(
            "clientOperationId",
            operation,
            "action",
            "archive",
            "items",
            List.of(selection(first, 1), selection(second, 1)));
    JsonNode receipt = responseData(request("POST", "/api/v1/captures/batch", token, archive));
    request(
        "PATCH",
        "/api/v1/captures/" + first.get("id").asString(),
        token,
        Map.of("baseRevision", 2, "userTitle", "归档之后修改"));
    assertThat(responseData(request("POST", "/api/v1/captures/batch", token, archive)))
        .isEqualTo(receipt);
    assertThat(
            request(
                    "POST",
                    "/api/v1/captures/batch",
                    token,
                    Map.of(
                        "clientOperationId",
                        operation,
                        "action",
                        "trash",
                        "items",
                        List.of(selection(first, 1), selection(second, 1))))
                .statusCode())
        .isEqualTo(409);
    assertThat(
            request(
                    "POST",
                    "/api/v1/captures/batch",
                    token,
                    Map.of(
                        "clientOperationId",
                        UUID.randomUUID().toString(),
                        "action",
                        "unarchive",
                        "items",
                        List.of(selection(first, 3), selection(second, 2))))
                .statusCode())
        .isEqualTo(200);
    String document =
        responseData(request("POST", "/api/v1/documents", token, input("批量关联页", "正文", null)))
            .get("id")
            .asString();
    assertThat(
            request(
                    "POST",
                    "/api/v1/captures/batch",
                    token,
                    Map.of(
                        "clientOperationId",
                        UUID.randomUUID().toString(),
                        "action",
                        "link",
                        "documentIds",
                        List.of(document),
                        "items",
                        List.of(selection(first, 4), selection(second, 3))))
                .statusCode())
        .isEqualTo(200);
    request("POST", "/api/v1/documents/" + document + "/trash", token, Map.of("baseRevision", 1));
    assertThat(
            request(
                    "POST",
                    "/api/v1/captures/batch",
                    token,
                    Map.of(
                        "clientOperationId",
                        UUID.randomUUID().toString(),
                        "action",
                        "link",
                        "documentIds",
                        List.of(document),
                        "items",
                        List.of(selection(first, 5), selection(second, 4))))
                .statusCode())
        .isEqualTo(200);
    JsonNode third = capture(token, "从未关联的新卡片", List.of());
    assertThat(
            request(
                    "POST",
                    "/api/v1/captures/batch",
                    token,
                    Map.of(
                        "clientOperationId",
                        UUID.randomUUID().toString(),
                        "action",
                        "link",
                        "documentIds",
                        List.of(document),
                        "items",
                        List.of(selection(first, 6), selection(third, 1))))
                .statusCode())
        .isEqualTo(404);
    assertThat(card(token, first.get("id").asString()).get("revision").asLong()).isEqualTo(6);
    assertThat(card(token, third.get("id").asString()).get("revision").asLong()).isEqualTo(1);
  }

  @Test
  void confirmationReceiptFailureRollsBackDocumentHistoryCardAndRelationsAndExpiryReturns400()
      throws Exception {
    String token = login("outsider");
    JsonNode material = capture(token, "回执失败不留半份", List.of());
    JsonNode target = nativeDocument(token, "追加事务回滚");
    String document = target.get("id").asString();
    JsonNode before = responseData(request("GET", "/api/v1/documents/" + document, token, null));
    String operation = UUID.randomUUID().toString();
    JsonNode preview =
        responseData(
            request(
                "POST",
                "/api/v1/captures/document-previews",
                token,
                appendInput(operation, material, 1, document, 1)));
    String confirmPath = "/api/v1/captures/document-previews/" + operation + "/confirm";
    try (Connection connection = database();
        Statement sql = connection.createStatement()) {
      sql.execute(
          """
          CREATE FUNCTION reject_capture_workflow_receipt() RETURNS trigger LANGUAGE plpgsql AS $$
          BEGIN
            IF NEW.operation_id = '%s' THEN RAISE EXCEPTION 'test-only workflow receipt failure'; END IF;
            RETURN NEW;
          END $$;
          CREATE TRIGGER reject_capture_workflow_receipt BEFORE INSERT ON capture_workflow_receipts
          FOR EACH ROW EXECUTE FUNCTION reject_capture_workflow_receipt();
          """
              .formatted(operation));
      try {
        assertThat(
                request(
                        "POST",
                        confirmPath,
                        token,
                        Map.of("digest", preview.get("digest").asString()))
                    .statusCode())
            .isEqualTo(500);
        assertThat(responseData(request("GET", "/api/v1/documents/" + document, token, null)))
            .isEqualTo(before);
        assertThat(card(token, material.get("id").asString())).isEqualTo(material);
        assertThat(countVersions(document)).isEqualTo(1);
      } finally {
        sql.execute(
            "DROP TRIGGER reject_capture_workflow_receipt ON capture_workflow_receipts; DROP"
                + " FUNCTION reject_capture_workflow_receipt()");
      }
    }
    JsonNode success =
        responseData(
            request(
                "POST", confirmPath, token, Map.of("digest", preview.get("digest").asString())));
    assertThat(success.get("revision").asLong()).isEqualTo(2);
    String expiredOperation = UUID.randomUUID().toString();
    JsonNode expired =
        responseData(
            request(
                "POST",
                "/api/v1/captures/document-previews",
                token,
                appendInput(expiredOperation, material, 2, document, 2)));
    try (Connection connection = database();
        PreparedStatement sql =
            connection.prepareStatement(
                """
                UPDATE capture_document_previews SET expires_at = now() - interval '1 hour',
                  payload = jsonb_set(payload, '{expiresAt}', to_jsonb('2000-01-01T00:00:00Z'::text))
                WHERE operation_id = ?
                """)) {
      sql.setString(1, expiredOperation);
      assertThat(sql.executeUpdate()).isEqualTo(1);
    }
    assertThat(
            request(
                    "POST",
                    "/api/v1/captures/document-previews/" + expiredOperation + "/confirm",
                    token,
                    Map.of("digest", expired.get("digest").asString()))
                .statusCode())
        .isEqualTo(400);
    assertThat(countVersions(document)).isEqualTo(2);
    assertThat(
            responseData(
                request(
                    "POST",
                    confirmPath,
                    token,
                    Map.of("digest", preview.get("digest").asString()))))
        .isEqualTo(success);
  }

  private static JsonNode capture(String token, String rawText, List<String> assetIds)
      throws Exception {
    HttpResponse<String> result =
        request(
            "POST",
            "/api/v1/captures",
            token,
            Map.of(
                "clientOperationId",
                UUID.randomUUID().toString(),
                "rawText",
                rawText,
                "assetIds",
                assetIds));
    assertThat(result.statusCode()).isEqualTo(201);
    return responseData(result);
  }

  private static JsonNode card(String token, String id) throws Exception {
    return responseData(request("GET", "/api/v1/captures/" + id, token, null));
  }

  private static Map<String, Object> selection(JsonNode card, long revision) {
    return Map.of("id", card.get("id").asString(), "baseRevision", revision);
  }

  private static Map<String, Object> appendInput(
      String operation,
      JsonNode material,
      long cardRevision,
      String document,
      long documentRevision) {
    return Map.of(
        "clientOperationId",
        operation,
        "mode",
        "append",
        "items",
        List.of(selection(material, cardRevision)),
        "targetDocumentId",
        document,
        "targetBaseRevision",
        documentRevision);
  }

  private static JsonNode nativeDocument(String token, String title) throws Exception {
    Map<String, Object> original =
        Map.of(
            "type",
            "paragraph",
            "attrs",
            Map.of("blockId", UUID.randomUUID().toString(), "textAlign", "center"),
            "content",
            List.of(
                Map.of(
                    "type", "text", "text", "保留原生块与样式", "marks", List.of(Map.of("type", "bold")))));
    HttpResponse<String> result =
        request(
            "POST",
            "/api/v1/documents",
            token,
            Map.of(
                "title",
                title,
                "content",
                Map.of(
                    "schemaVersion",
                    4,
                    "editor",
                    Map.of("type", "doc", "content", List.of(original)))));
    assertThat(result.statusCode()).isEqualTo(201);
    return responseData(result);
  }

  private static long documentCount(String username) throws Exception {
    try (Connection connection = database();
        PreparedStatement query =
            connection.prepareStatement(
                "SELECT count(*) FROM knowledge_documents d JOIN identity_accounts a ON a.id ="
                    + " d.owner_id WHERE a.username = ?")) {
      query.setString(1, username);
      try (ResultSet result = query.executeQuery()) {
        result.next();
        return result.getLong(1);
      }
    }
  }
}
