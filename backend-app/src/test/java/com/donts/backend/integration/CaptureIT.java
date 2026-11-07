package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URLEncoder;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.Statement;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.testcontainers.junit.jupiter.Testcontainers;
import tools.jackson.databind.JsonNode;

@Testcontainers
class CaptureIT extends BackendTestSupport {
  @Test
  void concurrentCreateReplaysOriginalReceiptAfterEditAndKeepsOwnersIsolated() throws Exception {
    String token = login("alice");
    String other = login("bob");
    Map<String, Object> input = createInput("原始并发材料");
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
    JsonNode created = responseData(createdResponse);
    assertThat(responseData(duplicateResponse)).isEqualTo(created);
    String id = created.get("id").asString();
    assertThat(createdResponse.headers().firstValue("Location")).contains("/api/v1/captures/" + id);
    assertThat(created.propertyNames()).doesNotContain("ownerId", "objectKey", "requestHash");
    assertThat(created.get("source").asString()).isEqualTo("web");
    assertThat(
            request(
                    "PATCH",
                    "/api/v1/captures/" + id,
                    token,
                    Map.of("baseRevision", 1, "userTitle", "后续标题"))
                .statusCode())
        .isEqualTo(200);
    assertThat(responseData(request("POST", "/api/v1/captures", token, input))).isEqualTo(created);
    assertThat(
            request(
                    "POST",
                    "/api/v1/captures",
                    token,
                    Map.of("clientOperationId", input.get("clientOperationId"), "rawText", "不同材料"))
                .statusCode())
        .isEqualTo(409);
    assertThat(request("GET", "/api/v1/captures/" + id, other, null).statusCode()).isEqualTo(404);
    assertThat(
            request(
                    "PATCH",
                    "/api/v1/captures/" + id,
                    other,
                    Map.of("baseRevision", 2, "note", "越权"))
                .statusCode())
        .isEqualTo(404);
    assertThat(
            request("POST", "/api/v1/captures/" + id + "/trash", other, Map.of("baseRevision", 2))
                .statusCode())
        .isEqualTo(404);
    assertThat(responseData(request("POST", "/api/v1/captures", other, input)).get("id").asString())
        .isNotEqualTo(id);
    assertThat(creationCount((String) input.get("clientOperationId"))).isEqualTo(2);
  }

  @Test
  void archivesAndTrashesIndependentlyAndPaginatesLiteralFiltersWithoutLosingRows()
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
    String query =
        "/api/v1/captures?q=" + URLEncoder.encode(marker, StandardCharsets.UTF_8) + "&pageSize=1";
    JsonNode pageOne = responseData(request("GET", query + "&page=1", token, null));
    JsonNode pageTwo = responseData(request("GET", query + "&page=2", token, null));
    assertThat(pageOne.get("total").asLong()).isEqualTo(2);
    assertThat(pageTwo.get("total").asLong()).isEqualTo(2);
    assertThat(
            List.of(
                pageOne.get("items").get(0).get("id").asString(),
                pageTwo.get("items").get(0).get("id").asString()))
        .containsExactlyInAnyOrder(first, second);
    String path = "/api/v1/captures/" + first;
    JsonNode archived =
        responseData(request("POST", path + "/archive", token, Map.of("baseRevision", 1)));
    assertThat(archived.get("organizationState").asString()).isEqualTo("archived");
    assertThat(archived.get("archivedFrom").asString()).isEqualTo("pending");
    assertThat(request("POST", path + "/trash", token, Map.of("baseRevision", 1)).statusCode())
        .isEqualTo(409);
    assertThat(request("POST", path + "/trash", token, Map.of("baseRevision", 2)).statusCode())
        .isEqualTo(200);
    JsonNode garbage =
        responseData(
            request("GET", query + "&trashed=true&organizationState=archived", token, null));
    assertThat(garbage.get("total").asLong()).isEqualTo(1);
    assertThat(garbage.get("items").get(0).get("id").asString()).isEqualTo(first);
    assertThat(
            request("PATCH", path, token, Map.of("baseRevision", 3, "note", "不应修改回收材料"))
                .statusCode())
        .isEqualTo(404);
    assertThat(request("POST", path + "/restore", token, Map.of("baseRevision", 3)).statusCode())
        .isEqualTo(200);
    JsonNode restored =
        responseData(request("POST", path + "/unarchive", token, Map.of("baseRevision", 4)));
    assertThat(restored.get("organizationState").asString()).isEqualTo("pending");
    assertThat(restored.get("archivedFrom").isNull()).isTrue();
    assertThat(restored.get("revision").asLong()).isEqualTo(5);
    assertThat(restored.get("rawText").asString()).isEqualTo(marker + "一");
    for (String body :
        List.of(
            "{\"baseRevision\":5,\"rawText\":\"覆盖\"}",
            "{\"baseRevision\":5,\"userTitleProvided\":true}",
            "{\"baseRevision\":\"5\",\"note\":\"备注\"}")) {
      assertThat(request("PATCH", path, token, JSON.readTree(body)).statusCode()).isEqualTo(400);
    }
  }

  @Test
  void validatesPrivateResourcesAndLinksThroughKnowledgeApiWithAtomicCas() throws Exception {
    String token = login("alice");
    String other = login("bob");
    String ownAsset =
        uploadAsset(token, "capture.txt", "text/plain", "私有材料".getBytes(StandardCharsets.UTF_8))
            .get("id")
            .asString();
    String foreignAsset =
        uploadAsset(other, "private.txt", "text/plain", "其他账号".getBytes(StandardCharsets.UTF_8))
            .get("id")
            .asString();
    String failedOperation = UUID.randomUUID().toString();
    assertThat(
            request(
                    "POST",
                    "/api/v1/captures",
                    token,
                    Map.of(
                        "clientOperationId",
                        failedOperation,
                        "rawText",
                        "资源越权",
                        "assetIds",
                        List.of(foreignAsset)))
                .statusCode())
        .isEqualTo(404);
    assertThat(creationCount(failedOperation)).isZero();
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
                    "原文",
                    "sourceUrl",
                    "https://example.com/article?source=1",
                    "assetIds",
                    List.of(ownAsset))));
    String captureId = created.get("id").asString();
    String path = "/api/v1/captures/" + captureId;
    assertThat(created.get("kind").asString()).isEqualTo("quote");
    assertThat(created.get("assetIds").get(0).asString()).isEqualTo(ownAsset);
    String ownDocument = document(token, "收集关联目标");
    String foreignDocument = document(other, "他人页面");
    JsonNode beforeDocument =
        responseData(request("GET", "/api/v1/documents/" + ownDocument, token, null));
    assertThat(
            request(
                    "PUT",
                    path + "/document-links",
                    token,
                    Map.of("baseRevision", 1, "documentIds", List.of(ownDocument, foreignDocument)))
                .statusCode())
        .isEqualTo(404);
    assertThat(responseData(request("GET", path, token, null))).isEqualTo(created);
    JsonNode linked =
        responseData(
            request(
                "PUT",
                path + "/document-links",
                token,
                Map.of("baseRevision", 1, "documentIds", List.of(ownDocument))));
    assertThat(linked.get("organizationState").asString()).isEqualTo("organized");
    assertThat(linked.get("revision").asLong()).isEqualTo(2);
    assertThat(linked.get("linkedDocuments").get(0).get("id").asString()).isEqualTo(ownDocument);
    assertThat(responseData(request("GET", "/api/v1/documents/" + ownDocument, token, null)))
        .isEqualTo(beforeDocument);
    assertThat(countVersions(ownDocument)).isEqualTo(1);
    request(
        "POST", "/api/v1/documents/" + ownDocument + "/trash", token, Map.of("baseRevision", 1));
    JsonNode trashedTarget = responseData(request("GET", path, token, null));
    assertThat(trashedTarget.get("linkedDocuments").get(0).get("trashed").asBoolean()).isTrue();
    assertThat(trashedTarget.get("organizationState").asString()).isEqualTo("organized");
    JsonNode cleared =
        responseData(
            request(
                "PUT",
                path + "/document-links",
                token,
                Map.of("baseRevision", 2, "documentIds", List.of())));
    assertThat(cleared.get("organizationState").asString()).isEqualTo("pending");
    assertThat(cleared.get("assetIds")).isEqualTo(created.get("assetIds"));
  }

  @Test
  void receiptAndLinkInsertFailuresRollBackAllPriorCardChanges() throws Exception {
    String token = login("features");
    String marker = "capture-receipt-failure";
    String operation = UUID.randomUUID().toString();
    try (Connection connection = database();
        Statement sql = connection.createStatement()) {
      sql.execute(
          """
          CREATE FUNCTION reject_capture_receipt() RETURNS trigger LANGUAGE plpgsql AS $$
          BEGIN
            IF NEW.snapshot->>'rawText' = 'capture-receipt-failure' THEN
              RAISE EXCEPTION 'test-only capture receipt failure';
            END IF;
            RETURN NEW;
          END $$;
          CREATE TRIGGER reject_capture_receipt BEFORE INSERT ON capture_creation_receipts
          FOR EACH ROW EXECUTE FUNCTION reject_capture_receipt();
          """);
      try {
        assertThat(
                request(
                        "POST",
                        "/api/v1/captures",
                        token,
                        Map.of("clientOperationId", operation, "rawText", marker))
                    .statusCode())
            .isEqualTo(500);
        assertThat(creationCount(operation)).isZero();
        assertThat(
                responseData(request("GET", "/api/v1/captures?q=" + marker, token, null))
                    .get("total")
                    .asLong())
            .isZero();
      } finally {
        sql.execute(
            "DROP TRIGGER reject_capture_receipt ON capture_creation_receipts; DROP FUNCTION"
                + " reject_capture_receipt()");
      }
    }
    String firstDocument = document(token, "旧关联");
    String secondDocument = document(token, "失败的新关联");
    String id =
        responseData(request("POST", "/api/v1/captures", token, createInput("关系回滚材料")))
            .get("id")
            .asString();
    String path = "/api/v1/captures/" + id;
    JsonNode before =
        responseData(
            request(
                "PUT",
                path + "/document-links",
                token,
                Map.of("baseRevision", 1, "documentIds", List.of(firstDocument))));
    try (Connection connection = database();
        Statement sql = connection.createStatement()) {
      sql.execute(
          """
          CREATE FUNCTION reject_capture_link() RETURNS trigger LANGUAGE plpgsql AS $$
          BEGIN
            IF NEW.document_id = '%s' THEN RAISE EXCEPTION 'test-only link failure'; END IF;
            RETURN NEW;
          END $$;
          CREATE TRIGGER reject_capture_link BEFORE INSERT ON capture_document_links
          FOR EACH ROW EXECUTE FUNCTION reject_capture_link();
          """
              .formatted(secondDocument));
      try {
        assertThat(
                request(
                        "PUT",
                        path + "/document-links",
                        token,
                        Map.of("baseRevision", 2, "documentIds", List.of(secondDocument)))
                    .statusCode())
            .isEqualTo(500);
        assertThat(responseData(request("GET", path, token, null))).isEqualTo(before);
      } finally {
        sql.execute(
            "DROP TRIGGER reject_capture_link ON capture_document_links; DROP FUNCTION"
                + " reject_capture_link()");
      }
    }
  }

  private static Map<String, Object> createInput(String rawText) {
    return Map.of("clientOperationId", UUID.randomUUID().toString(), "rawText", rawText);
  }

  @Test
  void removingOneLinkCanRetainExistingTrashedTargetButCannotAddNewTrashedTarget()
      throws Exception {
    String token = login("alice");
    String first = document(token, "准备解除的关联");
    String existingTrashed = document(token, "保留的已回收关联");
    String newTrashed = document(token, "尚未关联的已回收页面");
    String id =
        responseData(request("POST", "/api/v1/captures", token, createInput("关系集合替换边界")))
            .get("id")
            .asString();
    String path = "/api/v1/captures/" + id;
    assertThat(
            request(
                    "PUT",
                    path + "/document-links",
                    token,
                    Map.of("baseRevision", 1, "documentIds", List.of(first, existingTrashed)))
                .statusCode())
        .isEqualTo(200);
    assertThat(
            request(
                    "POST",
                    "/api/v1/documents/" + existingTrashed + "/trash",
                    token,
                    Map.of("baseRevision", 1))
                .statusCode())
        .isEqualTo(200);
    assertThat(
            request(
                    "POST",
                    "/api/v1/documents/" + newTrashed + "/trash",
                    token,
                    Map.of("baseRevision", 1))
                .statusCode())
        .isEqualTo(200);
    HttpResponse<String> removed =
        request(
            "PUT",
            path + "/document-links",
            token,
            Map.of("baseRevision", 2, "documentIds", List.of(existingTrashed)));
    assertThat(removed.statusCode()).isEqualTo(200);
    JsonNode retained = responseData(removed);
    assertThat(retained.get("linkedDocuments").size()).isEqualTo(1);
    assertThat(retained.get("linkedDocuments").get(0).get("id").asString())
        .isEqualTo(existingTrashed);
    assertThat(retained.get("linkedDocuments").get(0).get("trashed").asBoolean()).isTrue();
    assertThat(
            request(
                    "PUT",
                    path + "/document-links",
                    token,
                    Map.of("baseRevision", 3, "documentIds", List.of(existingTrashed, newTrashed)))
                .statusCode())
        .isEqualTo(404);
    assertThat(responseData(request("GET", path, token, null))).isEqualTo(retained);
  }

  private static String document(String token, String title) throws Exception {
    return responseData(request("POST", "/api/v1/documents", token, input(title, "关联页面正文", null)))
        .get("id")
        .asString();
  }

  private static long creationCount(String operation) throws Exception {
    try (Connection connection = database();
        PreparedStatement query =
            connection.prepareStatement(
                "SELECT count(*) FROM capture_creation_receipts WHERE operation_id = ?")) {
      query.setString(1, operation);
      try (ResultSet result = query.executeQuery()) {
        result.next();
        return result.getLong(1);
      }
    }
  }
}
