package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.testcontainers.junit.jupiter.Testcontainers;
import tools.jackson.databind.JsonNode;

@Testcontainers
class PublishingIT extends BackendTestSupport {
  private static final byte[] IMAGE_BYTES = {1, 2, 3};
  private static final byte[] HTML_BYTES =
      "<script>not-inline</script>".getBytes(StandardCharsets.UTF_8);

  @Test
  void confirmedSnapshotsFreezePrivateContentAndDrivePublicSearchAndDiscovery() throws Exception {
    PublicationDraft draft = preparePublication("alice");
    String token = draft.token();
    String publicBase = "/api/v1/public/blog/" + draft.key();
    String key = draft.key();
    String documentId = draft.documentId();
    JsonNode preview = draft.preview();
    String previewId = draft.preview().get("preview").get("id").asString();
    JsonNode image = draft.image();
    JsonNode html = draft.html();
    JsonNode retained = draft.retained();
    String other = login("features");
    assertThat(preview.get("html").asString())
        .contains("/api/v1/publishing/previews/", "FrozenPublishingNeedle")
        .doesNotContain("<script>");
    assertThat(request("GET", publicBase + "/posts/article", null, null).statusCode())
        .isEqualTo(404);
    assertThat(
            request(
                    "POST",
                    "/api/v1/publishing/publications",
                    other,
                    Map.of("previewId", previewId, "operationId", UUID.randomUUID().toString()))
                .statusCode())
        .isEqualTo(404);
    String operation = UUID.randomUUID().toString();
    Map<String, Object> confirm = Map.of("previewId", previewId, "operationId", operation);
    JsonNode receipt =
        responseData(request("POST", "/api/v1/publishing/publications", token, confirm));
    assertThat(receipt.get("status").asString()).isEqualTo("published");
    assertThat(responseData(request("POST", "/api/v1/publishing/publications", token, confirm)))
        .isEqualTo(receipt);
    JsonNode published = responseData(request("GET", publicBase + "/posts/article", null, null));
    String frozenHtml = published.get("html").asString();
    assertThat(frozenHtml).contains("<h1", "冻结标题", "</h1>");
    assertThat(published.get("headings").get(0).get("level").asInt()).isEqualTo(1);
    assertThat(published.toString())
        .doesNotContain(
            documentId,
            image.get("id").asString(),
            html.get("id").asString(),
            retained.get("id").asString(),
            "私人标题不会公开");
    assertThat(published.get("summary").get("tags").get(0).get("name").asString())
        .isEqualTo("公开标签");
    assertThat(
            request(
                    "PUT",
                    "/api/v1/documents/" + documentId,
                    token,
                    input("私人改名", "PrivateChangedNeedle", 1L))
                .statusCode())
        .isEqualTo(200);
    assertThat(
            responseData(request("GET", publicBase + "/posts/article", null, null))
                .get("html")
                .asString())
        .isEqualTo(frozenHtml);
    assertThat(
            responseData(
                    request("GET", publicBase + "/search?q=FrozenPublishingNeedle", null, null))
                .get("total")
                .asInt())
        .isEqualTo(1);
    assertThat(
            responseData(request("GET", publicBase + "/search?q=PrivateChangedNeedle", null, null))
                .get("total")
                .asInt())
        .isZero();
    assertThat(
            responseData(request("GET", publicBase + "/posts?tag=public-tag", null, null))
                .get("total")
                .asInt())
        .isEqualTo(1);
    assertThat(
            responseData(request("GET", publicBase + "/tags", null, null))
                .get("items")
                .get(0)
                .get("count")
                .asInt())
        .isEqualTo(1);
    assertThat(
            responseData(request("GET", publicBase + "/archive", null, null)).get("total").asInt())
        .isEqualTo(1);
    assertThat(raw(publicBase + "/feed.xml").body()).contains("<rss", "公开文章标题");
    assertThat(raw(publicBase + "/sitemap.xml").body()).contains("sitemap/1.xml");
    assertThat(raw(publicBase + "/sitemap/1.xml").body()).contains("/blog/" + key + "/article");
  }

  @Test
  void postWithdrawalRevokesSelectedPublicMediaButKeepsTheSiteAvatar() throws Exception {
    PublicationDraft draft = preparePublication("bob");
    String token = draft.token();
    String publicBase = "/api/v1/public/blog/" + draft.key();
    String postId = draft.postId();
    String previewId = draft.preview().get("preview").get("id").asString();
    JsonNode publishedSite = draft.publishedSite();
    JsonNode image = draft.image();
    JsonNode retained = draft.retained();
    request(
        "POST",
        "/api/v1/publishing/publications",
        token,
        Map.of("previewId", previewId, "operationId", UUID.randomUUID().toString()));
    JsonNode published = responseData(request("GET", publicBase + "/posts/article", null, null));
    String download = published.get("downloads").get(0).get("url").asString();
    HttpResponse<byte[]> publicImage = binary(published.get("summary").get("cover").asString());
    assertThat(publicImage.statusCode()).isEqualTo(200);
    assertThat(publicImage.body()).containsExactly(IMAGE_BYTES);
    assertThat(publicImage.headers().firstValue("Content-Type")).contains("image/png");
    HttpResponse<byte[]> publicHtml = binary(download);
    assertThat(publicHtml.body()).containsExactly(HTML_BYTES);
    assertThat(publicHtml.headers().firstValue("content-type"))
        .contains("application/octet-stream");
    assertThat(publicHtml.headers().firstValue("content-disposition").orElseThrow())
        .startsWith("attachment;");
    assertThat(
            binary(publicBase + "/media/" + previewId + "/" + image.get("id").asString())
                .statusCode())
        .isEqualTo(404);
    assertThat(
            binary(publicBase + "/media/" + previewId + "/" + retained.get("id").asString())
                .statusCode())
        .isEqualTo(404);
    Map<String, Object> withdrawal =
        Map.of("baseRevision", 2, "operationId", UUID.randomUUID().toString());
    assertThat(
            request(
                    "POST",
                    "/api/v1/publishing/posts/" + postId + "/withdrawals",
                    token,
                    withdrawal)
                .statusCode())
        .isEqualTo(200);
    assertThat(request("GET", publicBase + "/posts/article", null, null).statusCode())
        .isEqualTo(404);
    assertThat(binary(download).statusCode()).isEqualTo(404);
    assertThat(binary(published.get("summary").get("cover").asString()).statusCode())
        .isEqualTo(404);
    assertThat(responseData(request("GET", publicBase + "/posts", null, null)).get("total").asInt())
        .isZero();
    assertThat(responseData(request("GET", publicBase + "/tags", null, null)).get("total").asInt())
        .isZero();
    assertThat(binary(publishedSite.get("avatar").asString()).statusCode()).isEqualTo(200);
  }

  @Test
  void siteWithdrawalChecksOwnershipAndRevisionAndInvalidatesPendingPreviews() throws Exception {
    PublicationDraft draft = preparePublication("outsider");
    String token = draft.token();
    String publicBase = "/api/v1/public/blog/" + draft.key();
    String postId = draft.postId();
    String previewId = draft.preview().get("preview").get("id").asString();
    JsonNode publishedSite = draft.publishedSite();
    request(
        "POST",
        "/api/v1/publishing/publications",
        token,
        Map.of("previewId", previewId, "operationId", UUID.randomUUID().toString()));
    String other = login("features");
    assertThat(publishedSite.get("aboutHtml").asString()).contains("关于作者");
    assertThat(binary(publishedSite.get("avatar").asString()).statusCode()).isEqualTo(200);
    // 文章撤回后仍可准备新预览；关闭站点必须使它失效，并保留不可变版本资源。
    assertThat(
            request(
                    "PUT",
                    "/api/v1/documents/" + draft.documentId(),
                    token,
                    input("私人改名", "PrivateChangedNeedle", 1L))
                .statusCode())
        .isEqualTo(200);
    assertThat(
            request(
                    "POST",
                    "/api/v1/publishing/posts/" + postId + "/withdrawals",
                    token,
                    Map.of("baseRevision", 2, "operationId", UUID.randomUUID().toString()))
                .statusCode())
        .isEqualTo(200);
    String pending =
        responseData(
                request(
                    "POST",
                    "/api/v1/publishing/previews",
                    token,
                    Map.of("postId", postId, "baseRevision", 3, "sourceRevision", 2)))
            .get("preview")
            .get("id")
            .asString();
    Map<String, Object> close =
        Map.of("baseRevision", 2, "operationId", UUID.randomUUID().toString());
    assertThat(request("POST", "/api/v1/publishing/site/withdrawals", other, close).statusCode())
        .isEqualTo(404);
    assertThat(
            request(
                    "POST",
                    "/api/v1/publishing/site/withdrawals",
                    token,
                    Map.of("baseRevision", 1, "operationId", UUID.randomUUID().toString()))
                .statusCode())
        .isEqualTo(409);
    JsonNode closed =
        responseData(request("POST", "/api/v1/publishing/site/withdrawals", token, close));
    assertThat(responseData(request("POST", "/api/v1/publishing/site/withdrawals", token, close)))
        .isEqualTo(closed);
    assertThat(request("GET", publicBase + "/site", null, null).statusCode()).isEqualTo(404);
    assertThat(binary(publishedSite.get("avatar").asString()).statusCode()).isEqualTo(404);
    assertThat(
            request(
                    "POST",
                    "/api/v1/publishing/publications",
                    token,
                    Map.of("previewId", pending, "operationId", UUID.randomUUID().toString()))
                .statusCode())
        .isEqualTo(409);
    try (Connection connection = database();
        PreparedStatement query =
            connection.prepareStatement(
                "SELECT count(*) FROM publishing_version_assets WHERE version_id=?")) {
      query.setString(1, previewId);
      try (ResultSet rows = query.executeQuery()) {
        rows.next();
        assertThat(rows.getInt(1)).isEqualTo(3);
      }
    }
  }

  @Test
  void privateEditAfterPreviewConflictsWithoutPublishingAnyVersion() throws Exception {
    String token = login("features");
    String id =
        responseData(request("POST", "/api/v1/documents", token, input("来源", "最初正文", null)))
            .get("id")
            .asString();
    String key = "stale-" + UUID.randomUUID().toString().substring(0, 8);
    Map<String, Object> about =
        Map.of(
            "schemaVersion",
            4,
            "editor",
            Map.of(
                "type",
                "doc",
                "content",
                List.of(Map.of("type", "paragraph", "attrs", Map.of("blockId", "about")))));
    Map<String, Object> site =
        Map.of(
            "siteKey",
            key,
            "name",
            "站点",
            "tagline",
            "",
            "role",
            "",
            "introduction",
            "",
            "about",
            about,
            "links",
            List.of());
    request("PUT", "/api/v1/publishing/site", token, Map.of("baseRevision", 0, "draft", site));
    Map<String, Object> metadata =
        Map.of(
            "title",
            "标题",
            "slug",
            "stale",
            "summary",
            "",
            "tags",
            List.of(),
            "pinned",
            false,
            "downloadAssetIds",
            List.of());
    String post =
        responseData(
                request(
                    "POST",
                    "/api/v1/publishing/posts/drafts",
                    token,
                    Map.of("sourceDocumentId", id, "baseRevision", 0, "metadata", metadata)))
            .get("id")
            .asString();
    String preview =
        responseData(
                request(
                    "POST",
                    "/api/v1/publishing/previews",
                    token,
                    Map.of("postId", post, "baseRevision", 1, "sourceRevision", 1)))
            .get("preview")
            .get("id")
            .asString();
    request("PUT", "/api/v1/documents/" + id, token, input("更新来源", "更新正文", 1L));
    assertThat(
            request(
                    "POST",
                    "/api/v1/publishing/publications",
                    token,
                    Map.of("previewId", preview, "operationId", UUID.randomUUID().toString()))
                .statusCode())
        .isEqualTo(409);
    try (Connection connection = database();
        PreparedStatement query =
            connection.prepareStatement(
                "SELECT count(*) FROM publishing_versions WHERE post_id=?")) {
      query.setString(1, post);
      try (ResultSet rows = query.executeQuery()) {
        rows.next();
        assertThat(rows.getInt(1)).isZero();
      }
    }
  }

  /**
   * 一个账号独占的站点、私有来源与文章预览，测试间不共享发布状态。
   */
  private record PublicationDraft(
      String token,
      String key,
      String documentId,
      String postId,
      JsonNode preview,
      JsonNode publishedSite,
      JsonNode image,
      JsonNode html,
      JsonNode retained) {}

  private PublicationDraft preparePublication(String username) throws Exception {
    String token = login(username);
    String key = "site-" + UUID.randomUUID().toString().substring(0, 8);
    JsonNode image = uploadAsset(token, "image.png", "image/png", IMAGE_BYTES);
    JsonNode html = uploadAsset(token, "work.html", "text/html", HTML_BYTES);
    JsonNode retained =
        uploadAsset(
            token, "private.txt", "text/plain", "private-only".getBytes(StandardCharsets.UTF_8));
    Map<String, Object> editor =
        Map.of(
            "type",
            "doc",
            "content",
            List.of(
                Map.of(
                    "type",
                    "heading",
                    "attrs",
                    Map.of("blockId", "heading"),
                    "content",
                    List.of(Map.of("type", "text", "text", "冻结标题"))),
                Map.of(
                    "type",
                    "paragraph",
                    "attrs",
                    Map.of("blockId", "text"),
                    "content",
                    List.of(
                        Map.of(
                            "type",
                            "text",
                            "text",
                            "FrozenPublishingNeedle <script>文字</script>",
                            "marks",
                            List.of(Map.of("type", "bold"))))),
                assetNode("assetImage", "image", image, "图片说明"),
                assetNode("attachment", "html", html, null),
                assetNode("attachment", "retained", retained, null)));
    Map<String, Object> content = Map.of("schemaVersion", 4, "editor", editor);
    HttpResponse<String> created =
        request(
            "POST", "/api/v1/documents", token, Map.of("title", "私人标题不会公开", "content", content));
    assertThat(created.statusCode()).isEqualTo(201);
    String documentId = responseData(created).get("id").asString();
    Map<String, Object> about =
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
                        Map.of("blockId", "about"),
                        "content",
                        List.of(Map.of("type", "text", "text", "关于作者"))))));
    Map<String, Object> site = new LinkedHashMap<>();
    site.put("siteKey", key);
    site.put("name", "真实公开站点");
    site.put("tagline", "个人写作");
    site.put("role", "作者");
    site.put("introduction", "独立公开快照");
    site.put("about", about);
    site.put("avatarAssetId", image.get("id").asString());
    site.put("links", List.of());
    assertThat(
            request(
                    "PUT",
                    "/api/v1/publishing/site",
                    token,
                    Map.of("baseRevision", 0, "draft", site))
                .statusCode())
        .isEqualTo(200);
    String publicBase = "/api/v1/public/blog/" + key;
    assertThat(request("GET", publicBase + "/site", null, null).statusCode()).isEqualTo(404);
    JsonNode sitePreview =
        responseData(
                request(
                    "POST", "/api/v1/publishing/site/previews", token, Map.of("baseRevision", 1)))
            .get("preview");
    assertThat(
            request(
                    "POST",
                    "/api/v1/publishing/publications",
                    token,
                    Map.of(
                        "previewId",
                        sitePreview.get("id").asString(),
                        "operationId",
                        UUID.randomUUID().toString()))
                .statusCode())
        .isEqualTo(200);
    JsonNode publishedSite = responseData(request("GET", publicBase + "/site", null, null));
    Map<String, Object> metadata = new LinkedHashMap<>();
    metadata.put("title", "公开文章标题");
    metadata.put("slug", "article");
    metadata.put("summary", "明确确认后的摘要");
    metadata.put("tags", List.of(Map.of("name", "公开标签", "slug", "public-tag")));
    metadata.put("pinned", true);
    metadata.put("coverAssetId", image.get("id").asString());
    metadata.put("downloadAssetIds", List.of(html.get("id").asString()));
    JsonNode draft =
        responseData(
            request(
                "POST",
                "/api/v1/publishing/posts/drafts",
                token,
                Map.of("sourceDocumentId", documentId, "baseRevision", 0, "metadata", metadata)));
    String postId = draft.get("id").asString();
    JsonNode preview =
        responseData(
            request(
                "POST",
                "/api/v1/publishing/previews",
                token,
                Map.of("postId", postId, "baseRevision", 1, "sourceRevision", 1)));
    return new PublicationDraft(
        token, key, documentId, postId, preview, publishedSite, image, html, retained);
  }

  private Map<String, Object> assetNode(String type, String blockId, JsonNode asset, String alt) {
    Map<String, Object> attrs = new LinkedHashMap<>();
    attrs.put("blockId", blockId);
    attrs.put("assetId", asset.get("id").asString());
    attrs.put("filename", asset.get("fileName").asString());
    attrs.put("mimeType", asset.get("contentType").asString());
    attrs.put("size", asset.get("size").asLong());
    attrs.put("alt", alt);
    return Map.of("type", type, "attrs", attrs);
  }

  private HttpResponse<byte[]> binary(String path) throws Exception {
    return HTTP.send(
        HttpRequest.newBuilder(URI.create(origin + path)).GET().build(),
        HttpResponse.BodyHandlers.ofByteArray());
  }

  private HttpResponse<String> raw(String path) throws Exception {
    return HTTP.send(
        HttpRequest.newBuilder(URI.create(origin + path)).GET().build(),
        HttpResponse.BodyHandlers.ofString());
  }
}
