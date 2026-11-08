package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.testcontainers.junit.jupiter.Testcontainers;
import tools.jackson.databind.JsonNode;

@Testcontainers
class PublishingTagsIT extends BackendTestSupport {
  private static String createDocument(String token) throws Exception {
    return responseData(request("POST", "/api/v1/documents", token, input("发布来源", "正文", null)))
        .get("id")
        .asString();
  }

  private static String draft(
      String token, String source, String slug, List<Map<String, String>> tags) throws Exception {
    JsonNode created =
        responseData(
            request(
                "POST",
                "/api/v1/publishing/posts/drafts",
                token,
                Map.of(
                    "sourceDocumentId",
                    source,
                    "baseRevision",
                    0,
                    "metadata",
                    Map.of(
                        "title",
                        slug,
                        "slug",
                        slug,
                        "summary",
                        "",
                        "tags",
                        tags,
                        "pinned",
                        false,
                        "downloadAssetIds",
                        List.of()))));
    return created.get("id").asString();
  }

  private static void publishPreview(String token, String id) throws Exception {
    assertThat(
            request(
                    "POST",
                    "/api/v1/publishing/publications",
                    token,
                    Map.of("previewId", id, "operationId", UUID.randomUUID().toString()))
                .statusCode())
        .isEqualTo(200);
  }

  @Test
  void fullPrivateTagCatalogAndAtomicCasMergeDoNotRewritePublishedSnapshot() throws Exception {
    String token = login("alice");
    String other = login("bob");
    String key = "tags-" + UUID.randomUUID().toString().substring(0, 8);
    Map<String, Object> site = new LinkedHashMap<>();
    site.put("siteKey", key);
    site.put("name", "标签测试");
    site.put("tagline", "");
    site.put("role", "");
    site.put("introduction", "");
    site.put("about", input("about", "简介", null).get("content"));
    site.put("links", List.of());
    assertThat(
            request(
                    "PUT",
                    "/api/v1/publishing/site",
                    token,
                    Map.of("baseRevision", 0, "draft", site))
                .statusCode())
        .isEqualTo(200);
    publishPreview(
        token,
        responseData(
                request(
                    "POST", "/api/v1/publishing/site/previews", token, Map.of("baseRevision", 1)))
            .get("preview")
            .get("id")
            .asString());
    String firstSource = createDocument(token);
    String secondSource = createDocument(token);
    String first =
        draft(
            token,
            firstSource,
            "first",
            List.of(
                Map.of("name", "Alpha", "slug", "old"), Map.of("name", "Existing", "slug", "new")));
    String second =
        draft(token, secondSource, "second", List.of(Map.of("name", "Beta", "slug", "old")));
    JsonNode directory =
        responseData(
            request("GET", "/api/v1/publishing/tags?q=old&page=1&pageSize=1", token, null));
    assertThat(directory.get("total").asLong()).isEqualTo(1);
    assertThat(directory.get("items").get(0).get("count").asLong()).isEqualTo(2);
    assertThat(directory.get("items").get(0).get("names").toString()).contains("Alpha", "Beta");
    assertThat(
            responseData(request("GET", "/api/v1/publishing/tags?pageSize=1", token, null))
                .get("total")
                .asLong())
        .isEqualTo(2);
    publishPreview(
        token,
        responseData(
                request(
                    "POST",
                    "/api/v1/publishing/previews",
                    token,
                    Map.of("postId", first, "baseRevision", 1, "sourceRevision", 1)))
            .get("preview")
            .get("id")
            .asString());
    Map<String, Object> change = new LinkedHashMap<>();
    change.put("slug", "old");
    change.put("replacement", Map.of("name", "统一", "slug", "new"));
    change.put(
        "posts",
        List.of(Map.of("id", first, "baseRevision", 2), Map.of("id", second, "baseRevision", 9)));
    assertThat(request("POST", "/api/v1/publishing/tags/changes", token, change).statusCode())
        .isEqualTo(409);
    assertThat(
            responseData(request("GET", "/api/v1/publishing/sources/" + firstSource, token, null))
                .get("post")
                .get("revision")
                .asLong())
        .isEqualTo(2);
    change.put(
        "posts",
        List.of(Map.of("id", first, "baseRevision", 2), Map.of("id", second, "baseRevision", 1)));
    assertThat(request("POST", "/api/v1/publishing/tags/changes", other, change).statusCode())
        .isEqualTo(404);
    JsonNode changed =
        responseData(request("POST", "/api/v1/publishing/tags/changes", token, change));
    assertThat(changed.size()).isEqualTo(2);
    assertThat(changed.get(0).get("revision").asLong()).isEqualTo(3);
    assertThat(changed.get(1).get("revision").asLong()).isEqualTo(2);
    assertThat(changed.get(0).get("metadata").get("tags").size()).isEqualTo(1);
    JsonNode after = responseData(request("GET", "/api/v1/publishing/tags", token, null));
    assertThat(after.get("total").asLong()).isEqualTo(1);
    assertThat(after.get("items").get(0).get("count").asLong()).isEqualTo(2);
    JsonNode publicPost =
        responseData(request("GET", "/api/v1/public/blog/" + key + "/posts/first", null, null));
    assertThat(publicPost.get("summary").get("tags").toString())
        .contains("Alpha", "old", "Existing")
        .doesNotContain("统一");
    Map<String, Object> delete = new LinkedHashMap<>();
    delete.put("slug", "new");
    delete.put("replacement", null);
    delete.put(
        "posts",
        List.of(Map.of("id", first, "baseRevision", 3), Map.of("id", second, "baseRevision", 2)));
    assertThat(request("POST", "/api/v1/publishing/tags/changes", token, delete).statusCode())
        .isEqualTo(200);
    assertThat(
            responseData(request("GET", "/api/v1/publishing/tags", token, null))
                .get("total")
                .asLong())
        .isZero();
    assertThat(
            request(
                    "POST",
                    "/api/v1/publishing/tags/changes",
                    token,
                    Map.of("slug", "new", "posts", List.of(Map.of("id", first, "baseRevision", 4))))
                .statusCode())
        .isEqualTo(400);
  }
}
