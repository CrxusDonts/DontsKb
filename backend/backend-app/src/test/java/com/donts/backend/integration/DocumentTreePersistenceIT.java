package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.http.HttpResponse;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.testcontainers.junit.jupiter.Testcontainers;
import tools.jackson.databind.JsonNode;

@Testcontainers
class DocumentTreePersistenceIT extends BackendTestSupport {
  @Test
  void concurrentRestoresShareTheLastSlotAndLeaveTheRejectedRevisionIntact() throws Exception {
    String token = login("alice");
    String first = trash(token, "first");
    String second = trash(token, "second");
    fillActivePages(first, 9999);

    var left = restore(token, first);
    var right = restore(token, second);
    HttpResponse<String> a = left.get(20, TimeUnit.SECONDS);
    HttpResponse<String> b = right.get(20, TimeUnit.SECONDS);
    assertThat(List.of(a.statusCode(), b.statusCode())).containsExactlyInAnyOrder(200, 400);
    boolean firstWon = a.statusCode() == 200;
    String restored = firstWon ? first : second;
    String rejected = firstWon ? second : first;
    assertThat(JSON.readTree((firstWon ? b : a).body()).path("code").asString())
        .isEqualTo("invalid_input");
    assertThat(countVersions(rejected)).isEqualTo(2);
    JsonNode tree = responseData(request("GET", "/api/v1/document-tree", token, null));
    assertThat(tree.size()).isEqualTo(10_000);
    assertThat(request("GET", "/api/v1/navigation", token, null).statusCode()).isEqualTo(200);

    responseData(
        request(
            "POST", "/api/v1/documents/" + restored + "/trash", token, Map.of("baseRevision", 3)));
    assertThat(
            responseData(restore(token, rejected).get(20, TimeUnit.SECONDS))
                .path("revision")
                .asLong())
        .isEqualTo(3);
    assertThat(countVersions(rejected)).isEqualTo(3);
  }

  @Test
  void appendsAndMovesPreserveUnchangedNavigationRows() throws Exception {
    String token = login("bob");
    String root = create(token, "unchanged");
    String original = rowVersion(root);
    String parent = create(token, "parent");
    String child = create(token, "child");
    assertThat(rowVersion(root)).isEqualTo(original);
    String path = "/api/v1/document-tree/" + child + "/position";
    Map<String, Object> move = Map.of("parentId", parent, "position", 0);
    assertThat(responseData(request("PUT", path, token, move)).size()).isEqualTo(3);
    assertThat(rowVersion(root)).isEqualTo(original);
    String moved = rowVersion(child);
    responseData(request("PUT", path, token, move));
    assertThat(rowVersion(child)).isEqualTo(moved);
    // 换父节点而同级序号仍为 0，也必须落库。
    responseData(request("PUT", path, token, Map.of("parentId", root, "position", 0)));
    JsonNode tree = responseData(request("GET", "/api/v1/document-tree", token, null));
    assertThat(tree.get(2).path("parentId").asString()).isEqualTo(root);
    assertThat(rowVersion(root)).isEqualTo(original);
    assertThat(countVersions(child)).isEqualTo(1);
  }

  private static String create(String token, String title) throws Exception {
    return responseData(request("POST", "/api/v1/documents", token, input(title, "正文", null)))
        .path("id")
        .asString();
  }

  private static String trash(String token, String title) throws Exception {
    String id = create(token, title);
    responseData(
        request("POST", "/api/v1/documents/" + id + "/trash", token, Map.of("baseRevision", 1)));
    return id;
  }

  private static CompletableFuture<HttpResponse<String>> restore(String token, String id)
      throws Exception {
    return HTTP.sendAsync(
        buildRequest("POST", "/api/v1/trash/" + id + "/restore", token, Map.of("baseRevision", 2)),
        HttpResponse.BodyHandlers.ofString());
  }

  private static void fillActivePages(String templateId, int count) throws Exception {
    try (Connection connection = database();
        PreparedStatement query =
            connection.prepareStatement(
                """
            INSERT INTO knowledge_documents
              (id, owner_id, title, content, search_text, revision, created_at, updated_at)
            SELECT gen_random_uuid()::text, owner_id, title, content, search_text, 1, now(), now()
            FROM knowledge_documents CROSS JOIN generate_series(1, ?)
            WHERE id = ?
            """)) {
      query.setInt(1, count);
      query.setString(2, templateId);
      assertThat(query.executeUpdate()).isEqualTo(count);
    }
  }

  private static String rowVersion(String id) throws Exception {
    try (Connection connection = database();
        PreparedStatement query =
            connection.prepareStatement(
                "SELECT xmin::text FROM knowledge_document_navigation WHERE document_id = ?")) {
      query.setString(1, id);
      try (ResultSet result = query.executeQuery()) {
        assertThat(result.next()).isTrue();
        return result.getString(1);
      }
    }
  }
}
