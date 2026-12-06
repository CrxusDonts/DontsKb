package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.http.HttpResponse;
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
class DocumentCreationIT extends BackendTestSupport {
  @Test
  void concurrentRetriesCreateExactlyOneDocumentAndReplayImmutableReceiptAcrossRestart()
      throws Exception {
    String token = login("alice");
    String operation = UUID.randomUUID().toString();
    Map<String, Object> command = input("创建幂等", "初始正文", null);
    command.put("operationId", operation);
    CompletableFuture<HttpResponse<String>> first =
        HTTP.sendAsync(
            buildRequest("POST", "/api/v1/documents", token, command),
            HttpResponse.BodyHandlers.ofString());
    CompletableFuture<HttpResponse<String>> second =
        HTTP.sendAsync(
            buildRequest("POST", "/api/v1/documents", token, command),
            HttpResponse.BodyHandlers.ofString());
    HttpResponse<String> a = first.get(20, TimeUnit.SECONDS);
    HttpResponse<String> b = second.get(20, TimeUnit.SECONDS);
    assertThat(List.of(a.statusCode(), b.statusCode())).containsOnly(201);
    JsonNode original = responseData(a);
    assertThat(responseData(b)).isEqualTo(original);
    String id = original.get("id").asString();
    assertThat(countVersions(id)).isEqualTo(1);
    assertThat(receiptCount(operation)).isEqualTo(1);
    assertThat(
            request("PUT", "/api/v1/documents/" + id, token, input("后续标题", "已经修改", 1L))
                .statusCode())
        .isEqualTo(200);
    stop();
    start();
    assertThat(responseData(request("POST", "/api/v1/documents", token, command)))
        .isEqualTo(original);
    assertThat(
            responseData(request("GET", "/api/v1/documents/" + id, token, null))
                .get("revision")
                .asLong())
        .isEqualTo(2);
    command.put("title", "不能复用标识");
    HttpResponse<String> conflict = request("POST", "/api/v1/documents", token, command);
    assertThat(conflict.statusCode()).isEqualTo(409);
    assertThat(JSON.readTree(conflict.body()).get("code").asString())
        .isEqualTo("operation_conflict");
    assertThat(countVersions(id)).isEqualTo(2);
    String other = login("bob");
    assertThat(
            responseData(request("POST", "/api/v1/documents", other, command)).get("id").asString())
        .isNotEqualTo(id);
    assertThat(receiptCount(operation)).isEqualTo(2);
  }

  @Test
  void parentPositionIsAtomicAndInvalidTargetsLeaveNoDocumentHistoryOrReceipt() throws Exception {
    String token = login("alice");
    String other = login("bob");
    String parent =
        responseData(request("POST", "/api/v1/documents", token, input("父页面", "正文", null)))
            .get("id")
            .asString();
    String foreign =
        responseData(request("POST", "/api/v1/documents", other, input("外部父页面", "正文", null)))
            .get("id")
            .asString();
    Map<String, Object> command = input("原子子页面", "正文", null);
    command.put("operationId", UUID.randomUUID().toString());
    command.put("parentId", parent);
    command.put("position", 0);
    String child =
        responseData(request("POST", "/api/v1/documents", token, command)).get("id").asString();
    JsonNode tree = responseData(request("GET", "/api/v1/document-tree", token, null));
    JsonNode childNode = null;
    for (JsonNode node : tree) {
      if (node.get("id").asString().equals(child)) {
        childNode = node;
      }
    }
    assertThat(childNode).isNotNull();
    assertThat(childNode.get("parentId").asString()).isEqualTo(parent);
    assertThat(childNode.get("position").asInt()).isZero();
    command.put("title", "must-not-exist-invalid-parent");
    command.put("operationId", UUID.randomUUID().toString());
    command.put("parentId", foreign);
    assertThat(request("POST", "/api/v1/documents", token, command).statusCode()).isEqualTo(404);
    command.put("parentId", parent);
    command.put("position", 1000);
    assertThat(request("POST", "/api/v1/documents", token, command).statusCode()).isEqualTo(400);
    assertThat(documentCount("must-not-exist-invalid-parent")).isZero();
    assertThat(receiptCount(command.get("operationId").toString())).isZero();
    assertThat(responseData(request("GET", "/api/v1/document-tree", token, null))).isEqualTo(tree);
  }

  @Test
  void receiptFailureRollsBackBodyHistoryResourcesAndNavigation() throws Exception {
    String token = login("alice");
    JsonNode before = responseData(request("GET", "/api/v1/document-tree", token, null));
    Map<String, Object> command = input("creation-receipt-failure", "未提交", null);
    String operation = UUID.randomUUID().toString();
    command.put("operationId", operation);
    command.put("position", 0);
    try (Connection connection = database();
        Statement sql = connection.createStatement()) {
      sql.execute(
          """
          CREATE FUNCTION reject_creation_receipt() RETURNS trigger LANGUAGE plpgsql AS $$
          BEGIN
            IF NEW.scope = 'document_create' AND NEW.receipt->>'title' = 'creation-receipt-failure' THEN RAISE EXCEPTION 'test-only receipt failure'; END IF;
            RETURN NEW;
          END $$;
          CREATE TRIGGER reject_creation_receipt BEFORE INSERT ON knowledge_operations
          FOR EACH ROW EXECUTE FUNCTION reject_creation_receipt();
          """);
      try {
        assertThat(request("POST", "/api/v1/documents", token, command).statusCode())
            .isEqualTo(500);
        assertThat(documentCount("creation-receipt-failure")).isZero();
        assertThat(receiptCount(operation)).isZero();
        assertThat(responseData(request("GET", "/api/v1/document-tree", token, null)))
            .isEqualTo(before);
      } finally {
        sql.execute(
            "DROP TRIGGER reject_creation_receipt ON knowledge_operations; DROP FUNCTION reject_creation_receipt()");
      }
    }
    assertThat(request("POST", "/api/v1/documents", token, command).statusCode()).isEqualTo(201);
    assertThat(receiptCount(operation)).isEqualTo(1);
  }

  private long receiptCount(String operation) throws Exception {
    try (Connection connection = database();
        PreparedStatement sql =
            connection.prepareStatement(
                "SELECT count(*) FROM knowledge_operations WHERE scope = 'document_create' AND operation_id = ?")) {
      sql.setString(1, operation);
      try (ResultSet result = sql.executeQuery()) {
        result.next();
        return result.getLong(1);
      }
    }
  }

  private long documentCount(String title) throws Exception {
    try (Connection connection = database();
        PreparedStatement sql =
            connection.prepareStatement(
                "SELECT count(*) FROM knowledge_documents WHERE title = ?")) {
      sql.setString(1, title);
      try (ResultSet result = sql.executeQuery()) {
        result.next();
        return result.getLong(1);
      }
    }
  }
}
