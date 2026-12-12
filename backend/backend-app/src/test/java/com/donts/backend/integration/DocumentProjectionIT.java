package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.http.HttpResponse;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.testcontainers.junit.jupiter.Testcontainers;

@Testcontainers
class DocumentProjectionIT extends BackendTestSupport {
  @Test
  void savesBlocksAndLinksAcrossBatchBoundariesAndReplacesThemOnNextRevision() throws Exception {
    String token = login("alice");
    String target =
        responseData(request("POST", "/api/v1/documents", token, input("引用目标", "正文", null)))
            .get("id")
            .asString();
    HttpResponse<String> created =
        request(
            "POST",
            "/api/v1/documents",
            token,
            Map.of("title", "长文", "content", content(1001, 0, target)));
    assertThat(created.statusCode()).isEqualTo(201);
    String id = responseData(created).get("id").asString();
    checkProjection(id, 1001, 0);
    String path = "/api/v1/documents/" + id;
    HttpResponse<String> saved =
        request(
            "PUT",
            path,
            token,
            Map.of("title", "长文", "baseRevision", 1, "content", content(2001, 1001, target)));
    assertThat(saved.statusCode()).isEqualTo(200);
    checkProjection(id, 2001, 1001);
    assertThat(request("PUT", path, token, input("旧版本", "过时正文", 1L)).statusCode()).isEqualTo(409);
    checkProjection(id, 2001, 1001);
    assertThat(request("PUT", path, token, input("缩短", "正文", 2L)).statusCode()).isEqualTo(200);
    checkProjection(id, 1, 0);
    assertThat(countVersions(id)).isEqualTo(3);
  }

  private static Map<String, Object> content(int blocks, int links, String target) {
    List<Object> paragraphs = new ArrayList<>();
    for (int i = 0; i < blocks; i++) {
      List<Object> inline = new ArrayList<>();
      inline.add(Map.of("type", "text", "text", "段落" + i));
      if (i < links) {
        inline.add(
            Map.of(
                "type",
                "internalLink",
                "attrs",
                Map.of("targetDocumentId", target, "label", "引用")));
      }
      paragraphs.add(
          Map.of("type", "paragraph", "attrs", Map.of("blockId", "p-" + i), "content", inline));
    }
    return Map.of("schemaVersion", 4, "editor", Map.of("type", "doc", "content", paragraphs));
  }

  private static void checkProjection(String id, int blocks, int links) throws Exception {
    try (Connection connection = database();
        PreparedStatement query =
            connection.prepareStatement(
                """
          SELECT block_id, position, 'block' AS kind FROM knowledge_document_blocks WHERE document_id = ?
          UNION ALL
          SELECT source_block_id, position, 'link' AS kind FROM knowledge_document_links WHERE source_document_id = ?
          ORDER BY kind, position
          """)) {
      query.setString(1, id);
      query.setString(2, id);
      try (ResultSet result = query.executeQuery()) {
        int blockCount = 0;
        int linkCount = 0;
        while (result.next()) {
          int expected = "block".equals(result.getString("kind")) ? blockCount++ : linkCount++;
          assertThat(result.getInt("position")).isEqualTo(expected);
          if (blocks > 1) assertThat(result.getString("block_id")).isEqualTo("p-" + expected);
        }
        assertThat(blockCount).isEqualTo(blocks);
        assertThat(linkCount).isEqualTo(links);
      }
    }
  }
}
