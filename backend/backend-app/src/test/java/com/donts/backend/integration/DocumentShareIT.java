package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Test;
import org.testcontainers.junit.jupiter.Testcontainers;
import tools.jackson.databind.JsonNode;

@Testcontainers
class DocumentShareIT extends BackendTestSupport {
  private static final byte[] PNG_BYTES = {
    (byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D
  };
  private static final byte[] STATIC_HTML_BYTES =
      "<!doctype html><html><head><style>.card{color:#2f6f8f}</style></head><body><div class=\"card\">StaticShareCard</div></body></html>"
          .getBytes(StandardCharsets.UTF_8);
  private static final Pattern SHARE_MEDIA_PATTERN =
      Pattern.compile("/s/[A-Za-z0-9_-]{32,64}/media/[a-f0-9]{32}");

  @Test
  void shareLinkServesLiveArticleWithMediaIsolationRotationExpiryAndOwnerBoundary()
      throws Exception {
    String alice = login("alice");
    String bob = login("bob");

    JsonNode image = uploadAsset(alice, "diagram.png", "image/png", PNG_BYTES);
    JsonNode staticHtml = uploadAsset(alice, "chart.html", "text/html", STATIC_HTML_BYTES);
    JsonNode secretPdf =
        uploadAsset(
            alice,
            "secret.pdf",
            "application/pdf",
            "%PDF-1.7 private".getBytes(StandardCharsets.UTF_8));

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
                    Map.of("blockId", "h1", "level", 2),
                    "content",
                    List.of(Map.of("type", "text", "text", "分享小节"))),
                Map.of(
                    "type",
                    "paragraph",
                    "attrs",
                    Map.of("blockId", "p1"),
                    "content",
                    List.of(Map.of("type", "text", "text", "ShareBodyV1"))),
                assetNode("assetImage", "img1", image, "架构配图"),
                htmlEmbedNode("html1", staticHtml, "静态卡片"),
                assetNode("attachment", "pdf1", secretPdf, null)));

    HttpResponse<String> created =
        request(
            "POST",
            "/api/v1/documents",
            alice,
            Map.of("title", "私密分享文章", "content", Map.of("schemaVersion", 4, "editor", editor)));
    assertThat(created.statusCode()).isEqualTo(201);
    String documentId = responseData(created).get("id").asString();

    // 未创建分享前 GET 返回 data: null
    HttpResponse<String> initialGet =
        request("GET", "/api/v1/shares/documents/" + documentId, alice, null);
    assertThat(initialGet.statusCode()).isEqualTo(200);
    assertThat(JSON.readTree(initialGet.body()).get("data").isNull()).isTrue();

    // 创建分享（无需任何博客站点配置）
    HttpResponse<String> upsertResp =
        request(
            "PUT",
            "/api/v1/shares/documents/" + documentId,
            alice,
            Map.of("enabled", true, "expirationPolicy", "never", "baseRevision", 0));
    assertThat(upsertResp.statusCode()).isEqualTo(200);
    JsonNode share = responseData(upsertResp);
    String shareToken = share.get("token").asString();
    assertThat(shareToken).matches("^[A-Za-z0-9_-]{43}$");
    assertThat(share.get("url").asString()).endsWith("/s/" + shareToken);
    assertThat(share.get("enabled").asBoolean()).isTrue();
    assertThat(share.get("expired").asBoolean()).isFalse();
    assertThat(share.get("expiresAt").isNull()).isTrue();
    assertThat(share.get("revision").asLong()).isEqualTo(1L);

    // 跨账号严格隔离
    assertThat(request("GET", "/api/v1/shares/documents/" + documentId, bob, null).statusCode())
        .isEqualTo(404);
    assertThat(
            request(
                    "PUT",
                    "/api/v1/shares/documents/" + documentId,
                    bob,
                    Map.of("enabled", false, "baseRevision", 1))
                .statusCode())
        .isEqualTo(404);
    assertThat(responseData(request("GET", "/api/v1/shares", bob, null))).isEmpty();

    // 匿名访问 /s/{token}：成功渲染实时文章、内联静态 HTML 作品、图片 mediaKey 可读，安全头齐全
    HttpResponse<String> pageV1 = raw("/s/" + shareToken);
    assertThat(pageV1.statusCode()).isEqualTo(200);
    assertThat(pageV1.headers().firstValue("Cache-Control")).contains("no-store");
    assertThat(pageV1.headers().firstValue("X-Robots-Tag")).contains("noindex, nofollow");
    assertThat(pageV1.headers().firstValue("Referrer-Policy")).contains("no-referrer");
    assertThat(pageV1.headers().firstValue("X-Content-Type-Options")).contains("nosniff");
    assertThat(pageV1.body())
        .contains("私密分享文章", "ShareBodyV1", "StaticShareCard", "template shadowrootmode=\"open\"")
        .doesNotContain(
            documentId, image.get("id").asString(), secretPdf.get("id").asString(), "/blog/");

    Matcher matcher = SHARE_MEDIA_PATTERN.matcher(pageV1.body());
    assertThat(matcher.find()).isTrue();
    String imageMediaPath = matcher.group();
    HttpResponse<byte[]> imageResp = binary(imageMediaPath);
    assertThat(imageResp.statusCode()).isEqualTo(200);
    assertThat(imageResp.body()).isEqualTo(PNG_BYTES);
    assertThat(imageResp.headers().firstValue("Referrer-Policy")).contains("no-referrer");

    // 同步验证边缘代理上游路径 /api/v1/public/shares/{token} 及媒体路径匿名可读
    HttpResponse<String> upstreamPage = raw("/api/v1/public/shares/" + shareToken);
    assertThat(upstreamPage.statusCode()).isEqualTo(200);
    assertThat(upstreamPage.body()).contains("私密分享文章", "ShareBodyV1");
    String upstreamMediaPath = imageMediaPath.replaceFirst("^/s/", "/api/v1/public/shares/");
    assertThat(binary(upstreamMediaPath).body()).isEqualTo(PNG_BYTES);

    // 实时同步：更新正文后 /s/{token} 立即呈现最新内容
    assertThat(
            request(
                    "PUT",
                    "/api/v1/documents/" + documentId,
                    alice,
                    input("私密分享文章（已修订）", "ShareBodyV2Live", 1L))
                .statusCode())
        .isEqualTo(200);
    HttpResponse<String> pageV2 = raw("/s/" + shareToken);
    assertThat(pageV2.statusCode()).isEqualTo(200);
    assertThat(pageV2.body())
        .contains("私密分享文章（已修订）", "ShareBodyV2Live")
        .doesNotContain("ShareBodyV1");

    // 设置未来有效期
    String futureIso = Instant.now().plusSeconds(86400).toString();
    JsonNode withExpiry =
        responseData(
            request(
                "PUT",
                "/api/v1/shares/documents/" + documentId,
                alice,
                Map.of(
                    "enabled",
                    true,
                    "expirationPolicy",
                    "until",
                    "expiresAt",
                    futureIso,
                    "baseRevision",
                    1)));
    assertThat(withExpiry.get("revision").asLong()).isEqualTo(2L);
    assertThat(withExpiry.get("expiresAt").isNull()).isFalse();

    // 轮换链接：旧链接 404，新链接 200
    JsonNode rotated =
        responseData(
            request(
                "POST",
                "/api/v1/shares/documents/" + documentId + "/rotate",
                alice,
                Map.of("baseRevision", 2)));
    String newToken = rotated.get("token").asString();
    assertThat(newToken).isNotEqualTo(shareToken);
    assertThat(rotated.get("revision").asLong()).isEqualTo(3L);
    HttpResponse<String> oldLinkResp = raw("/s/" + shareToken);
    assertThat(oldLinkResp.statusCode()).isEqualTo(404);
    assertThat(oldLinkResp.body()).contains("分享链接无效或已过期").doesNotContain("/blog/");
    assertThat(raw("/s/" + newToken).statusCode()).isEqualTo(200);

    // 关闭分享立即 404
    JsonNode disabled =
        responseData(
            request(
                "PUT",
                "/api/v1/shares/documents/" + documentId,
                alice,
                Map.of("enabled", false, "expirationPolicy", "keep", "baseRevision", 3)));
    assertThat(disabled.get("enabled").asBoolean()).isFalse();
    assertThat(raw("/s/" + newToken).statusCode()).isEqualTo(404);

    // 重新开启后恢复 200；移入回收站后 404 且列表显示 documentActive=false
    assertThat(
            request(
                    "PUT",
                    "/api/v1/shares/documents/" + documentId,
                    alice,
                    Map.of("enabled", true, "expirationPolicy", "keep", "baseRevision", 4))
                .statusCode())
        .isEqualTo(200);
    assertThat(raw("/s/" + newToken).statusCode()).isEqualTo(200);

    assertThat(
            request(
                    "POST",
                    "/api/v1/documents/" + documentId + "/trash",
                    alice,
                    Map.of("baseRevision", 2))
                .statusCode())
        .isEqualTo(200);
    assertThat(raw("/s/" + newToken).statusCode()).isEqualTo(404);

    JsonNode shareList = responseData(request("GET", "/api/v1/shares", alice, null));
    assertThat(shareList).hasSize(1);
    assertThat(shareList.get(0).get("documentActive").asBoolean()).isFalse();

    // 删除分享记录
    assertThat(
            request("DELETE", "/api/v1/shares/documents/" + documentId, alice, null).statusCode())
        .isEqualTo(200);
    assertThat(responseData(request("GET", "/api/v1/shares", alice, null))).isEmpty();
  }

  private Map<String, Object> htmlEmbedNode(String blockId, JsonNode asset, String title) {
    Map<String, Object> attrs = new LinkedHashMap<>();
    attrs.put("blockId", blockId);
    attrs.put("assetId", asset.get("id").asString());
    attrs.put("filename", asset.get("fileName").asString());
    attrs.put("mimeType", asset.get("contentType").asString());
    attrs.put("size", asset.get("size").asLong());
    attrs.put("title", title);
    attrs.put("widthPercent", 100);
    attrs.put("alignment", "left");
    attrs.put("height", 420);
    attrs.put("externalResources", false);
    return Map.of("type", "htmlEmbed", "attrs", attrs);
  }

  private Map<String, Object> assetNode(String type, String blockId, JsonNode asset, String alt) {
    Map<String, Object> attrs = new LinkedHashMap<>();
    attrs.put("blockId", blockId);
    attrs.put("assetId", asset.get("id").asString());
    attrs.put("filename", asset.get("fileName").asString());
    attrs.put("mimeType", asset.get("contentType").asString());
    attrs.put("size", asset.get("size").asLong());
    if (alt != null) {
      attrs.put("alt", alt);
    }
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
