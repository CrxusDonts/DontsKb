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
import org.junit.jupiter.api.Test;
import org.testcontainers.junit.jupiter.Testcontainers;
import tools.jackson.databind.JsonNode;

@Testcontainers
class RichContentIT extends BackendTestSupport {
  private static final String RICH_MARKDOWN =
      """
      # 富文本真实验收

      > 引用中的 **粗体**
      >
      > - 嵌套列表检索词
      > - 第二项

      7. 第七项
      8. 第八项

      ```java
      String value = "代码保留";
      ```

      ---

      [标签检索词](https://example.com/UrlMustNotBeIndexed "链接说明") 和 ~~删除线~~
      """;

  @Test
  void previewsWithoutWritingThenPersistsAndIndexesRichContent() throws Exception {
    String token = login("alice");
    int before = documentCount();
    HttpResponse<String> previewResponse =
        request(
            "POST", "/api/v1/documents/markdown/preview", token, Map.of("markdown", RICH_MARKDOWN));
    assertThat(previewResponse.statusCode()).isEqualTo(200);
    assertThat(previewResponse.headers().firstValue("cache-control")).contains("no-store");
    JsonNode preview = responseData(previewResponse);
    assertThat(preview.get("warnings").size()).isZero();
    assertThat(documentCount()).isEqualTo(before);
    JsonNode content = preview.get("content");
    assertThat(content.get("schemaVersion").asInt()).isEqualTo(4);
    assertThat(content.toString())
        .contains("blockquote", "bulletList", "orderedList", "codeBlock", "horizontalRule", "link");

    // 预览不会生成文档；显式创建后，当前快照、搜索和历史才一起发布。
    HttpResponse<String> created =
        request("POST", "/api/v1/documents", token, Map.of("title", "交换验收", "content", content));
    assertThat(created.statusCode()).isEqualTo(201);
    JsonNode document = responseData(created);
    String id = document.get("id").asString();
    assertThat(document.get("content")).isEqualTo(content);
    assertThat(responseData(request("GET", "/api/v1/documents/" + id, token, null)).get("content"))
        .isEqualTo(content);
    for (String word : List.of("嵌套列表检索词", "标签检索词", "代码保留")) {
      JsonNode results =
          responseData(
                  request(
                      "GET",
                      "/api/v1/search?scope=documents&q="
                          + URLEncoder.encode(word, StandardCharsets.UTF_8),
                      token,
                      null))
              .get("items");
      assertThat(results.toString()).contains(id);
    }
    assertThat(
            responseData(
                    request(
                        "GET", "/api/v1/search?scope=documents&q=UrlMustNotBeIndexed", token, null))
                .get("items")
                .size())
        .isZero();
    try (Connection connection = database();
        PreparedStatement query =
            connection.prepareStatement(
                "SELECT search_text FROM knowledge_documents WHERE id = ?")) {
      query.setString(1, id);
      try (ResultSet rows = query.executeQuery()) {
        assertThat(rows.next()).isTrue();
        assertThat(rows.getString(1))
            .contains("嵌套列表检索词", "标签检索词", "代码保留")
            .doesNotContain("UrlMustNotBeIndexed");
      }
    }
  }

  @Test
  void restoresRichHistoryAsANewRevisionAndExportsReparseableMarkdown() throws Exception {
    String token = login("alice");
    int before = documentCount();
    JsonNode content =
        responseData(
                request(
                    "POST",
                    "/api/v1/documents/markdown/preview",
                    token,
                    Map.of("markdown", RICH_MARKDOWN)))
            .get("content");
    String id =
        responseData(
                request(
                    "POST",
                    "/api/v1/documents",
                    token,
                    Map.of("title", "交换验收", "content", content)))
            .get("id")
            .asString();
    // 保存为基础正文再恢复富文本历史，历史快照不被重写，恢复继续走修订CAS。
    assertThat(
            request("PUT", "/api/v1/documents/" + id, token, input("临时内容", "替换", 1L)).statusCode())
        .isEqualTo(200);
    HttpResponse<String> restored =
        request(
            "POST",
            "/api/v1/documents/" + id + "/versions/1/restore",
            token,
            Map.of("baseRevision", 2));
    assertThat(restored.statusCode()).isEqualTo(200);
    assertThat(responseData(restored).get("revision").asLong()).isEqualTo(3);
    assertThat(responseData(restored).get("content")).isEqualTo(content);
    assertThat(countVersions(id)).isEqualTo(3);
    JsonNode exported =
        responseData(request("GET", "/api/v1/documents/" + id + "/markdown", token, null));
    assertThat(exported.get("documentId").asString()).isEqualTo(id);
    assertThat(exported.get("revision").asLong()).isEqualTo(3);
    assertThat(exported.get("title").asString()).isEqualTo("交换验收");
    assertThat(exported.get("warnings").size()).isZero();
    String text = exported.get("markdown").asString();
    assertThat(text).contains("代码保留", "https://example.com/UrlMustNotBeIndexed", "标签检索词");
    HttpResponse<String> reparsed =
        request("POST", "/api/v1/documents/markdown/preview", token, Map.of("markdown", text));
    assertThat(reparsed.statusCode()).isEqualTo(200);
    assertThat(responseData(reparsed).get("warnings").size()).isZero();
    assertThat(documentCount()).isEqualTo(before + 1);
  }

  @Test
  void adjacentTextWithMatchingMarksExportsWithoutExtraStyleDelimiters() throws Exception {
    String token = login("alice");
    String id =
        responseData(request("POST", "/api/v1/documents", token, input("交换验收", "初稿", null)))
            .get("id")
            .asString();
    // 编辑器可以把相同样式拆成相邻文本；导出再读不得凭空增加样式分隔符。
    Map<String, Object> splitContent =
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
                        Map.of("blockId", "split-marks"),
                        "content",
                        List.of(
                            Map.of(
                                "type",
                                "text",
                                "text",
                                "a",
                                "marks",
                                List.of(Map.of("type", "bold"))),
                            Map.of(
                                "type",
                                "text",
                                "text",
                                "b",
                                "marks",
                                List.of(Map.of("type", "bold"))))))));
    assertThat(
            request(
                    "PUT",
                    "/api/v1/documents/" + id,
                    token,
                    Map.of("title", "交换验收", "baseRevision", 1, "content", splitContent))
                .statusCode())
        .isEqualTo(200);
    JsonNode splitExport =
        responseData(request("GET", "/api/v1/documents/" + id + "/markdown", token, null));
    JsonNode splitPreview =
        responseData(
            request(
                "POST",
                "/api/v1/documents/markdown/preview",
                token,
                Map.of("markdown", splitExport.get("markdown").asString())));
    JsonNode textNode =
        splitPreview.get("content").get("editor").get("content").get(0).get("content").get(0);
    assertThat(textNode.get("text").asString()).isEqualTo("ab");
    assertThat(textNode.get("marks").get(0).get("type").asString()).isEqualTo("bold");
    assertThat(countVersions(id)).isEqualTo(2);
  }

  @Test
  void rejectsInvalidStructureBeforeWritingAndReportsLossWithoutExecutingOrFetching()
      throws Exception {
    String token = login("alice");
    int before = documentCount();
    for (Object body :
        List.of(
            Map.of(),
            Map.of("markdown", "a", "ownerId", "spoof"),
            Map.of("markdown", "x".repeat(262145)),
            Map.of("markdown", "bad\u0000value"))) {
      assertThat(request("POST", "/api/v1/documents/markdown/preview", token, body).statusCode())
          .isEqualTo(400);
    }
    Map<String, Object> unsafeLink =
        Map.of(
            "type",
            "text",
            "text",
            "label",
            "marks",
            List.of(Map.of("type", "link", "attrs", Map.of("href", "javascript:alert(1)"))));
    Map<String, Object> unsafeContent =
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
                        Map.of("blockId", "invalid-p"),
                        "content",
                        List.of(unsafeLink)))));
    assertThat(
            request(
                    "POST",
                    "/api/v1/documents",
                    token,
                    Map.of("title", "拒绝", "content", unsafeContent))
                .statusCode())
        .isEqualTo(400);
    String lossy =
        "<script>alert('no-execute')</script>\n\n![图片说明](https://127.0.0.1:1/no-fetch)\n\n[label](javascript:alert)\n";
    HttpResponse<String> preview =
        request("POST", "/api/v1/documents/markdown/preview", token, Map.of("markdown", lossy));
    assertThat(preview.statusCode()).isEqualTo(200);
    JsonNode result = responseData(preview);
    assertThat(result.get("warnings").toString())
        .contains("html_as_text", "image_as_text", "unsafe_link");
    assertThat(result.get("content").toString()).contains("图片说明", "no-execute", "label");
    assertThat(documentCount()).isEqualTo(before);
  }

  @Test
  void protectsNativeExportByTrustedOwnerAndActiveState() throws Exception {
    assertThat(
            request("POST", "/api/v1/documents/markdown/preview", null, Map.of("markdown", "x"))
                .statusCode())
        .isEqualTo(401);
    String token = login("alice");
    String other = login("bob");
    JsonNode document =
        responseData(request("POST", "/api/v1/documents", token, input("原生正文交换", "基础正文", null)));
    String path = "/api/v1/documents/" + document.get("id").asString();
    assertThat(request("GET", path + "/markdown", other, null).statusCode()).isEqualTo(404);
    assertThat(request("GET", path + "/markdown", null, null).statusCode()).isEqualTo(401);
    assertThat(
            responseData(request("GET", path + "/markdown", token, null))
                .get("markdown")
                .asString())
        .contains("基础正文");
    assertThat(request("POST", path + "/trash", token, Map.of("baseRevision", 1)).statusCode())
        .isEqualTo(200);
    assertThat(request("GET", path + "/markdown", token, null).statusCode()).isEqualTo(404);
  }

  private int documentCount() throws Exception {
    try (Connection connection = database();
        Statement query = connection.createStatement();
        ResultSet rows = query.executeQuery("SELECT count(*) FROM knowledge_documents")) {
      rows.next();
      return rows.getInt(1);
    }
  }
}
