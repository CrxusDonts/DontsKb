package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import javax.imageio.ImageIO;
import org.junit.jupiter.api.Test;
import org.testcontainers.junit.jupiter.Testcontainers;
import tools.jackson.databind.JsonNode;

@Testcontainers
class CaptureSnapshotIT extends BackendTestSupport {
  private static JsonNode awaitSnapshotSettled(String token, String id) {
    return await("后台网页快照任务在预算内结束 pending 状态")
        .atMost(Duration.ofSeconds(15))
        .pollInterval(Duration.ofMillis(100))
        .until(
            () -> responseData(request("GET", "/api/v1/captures/" + id, token, null)),
            detail -> {
              JsonNode snap = detail.get("snapshot");
              return snap != null && !snap.get("status").asString().equals("pending");
            });
  }

  @Test
  void rejectsPrivateTargetsSafelyWithoutMutatingCaptureAndAllowsRefreshWhenNotTrashed()
      throws Exception {
    String token = login("alice");
    String other = login("bob");
    String source = "http://127.0.0.1/private-metadata";
    String raw = "原始引用文字 " + source;

    JsonNode createRes =
        responseData(
            request(
                "POST",
                "/api/v1/captures",
                token,
                Map.of(
                    "clientOperationId", UUID.randomUUID().toString(),
                    "rawText", raw,
                    "sourceUrl", source)));
    String id = createRes.get("id").asString();
    JsonNode created = createRes.get("capture");
    assertThat(created.get("snapshot").get("status").asString()).isEqualTo("pending");
    assertThat(created.get("snapshot").get("origin").asString()).isEqualTo("server");
    assertThat(created.get("snapshot").get("coverAssetId").isNull()).isTrue();

    JsonNode settled = awaitSnapshotSettled(token, id);
    assertThat(settled.get("snapshot").get("status").asString()).isEqualTo("failed");
    assertThat(settled.get("snapshot").get("errorCode").asString()).isEqualTo("blocked_target");
    assertThat(settled.get("snapshot").get("readableMarkdown").isNull()).isTrue();
    assertThat(settled.get("rawText").asString()).isEqualTo(raw);
    assertThat(settled.get("sourceUrl").asString()).isEqualTo(source);
    assertThat(settled.get("revision").asLong()).isEqualTo(1L);
    assertThat(settled.get("updatedAt")).isEqualTo(created.get("updatedAt"));

    // 快照结束后，AI 理解不会被无限阻塞，无模型配置时收敛为 skipped
    await("快照失败后解锁并收敛 AI 理解任务")
        .atMost(Duration.ofSeconds(12))
        .pollInterval(Duration.ofMillis(100))
        .untilAsserted(
            () -> {
              JsonNode current =
                  responseData(request("GET", "/api/v1/captures/" + id, token, null));
              assertThat(current.get("enrichment").get("status").asString()).isEqualTo("skipped");
            });

    // 跨账号无权触发重抓或重跑理解
    assertThat(
            request("POST", "/api/v1/captures/" + id + "/refresh-snapshot", other, null)
                .statusCode())
        .isEqualTo(404);
    assertThat(request("POST", "/api/v1/captures/" + id + "/re-enrich", other, null).statusCode())
        .isEqualTo(404);

    // 重新排队抓取与理解
    JsonNode refreshed =
        responseData(request("POST", "/api/v1/captures/" + id + "/refresh-snapshot", token, null));
    assertThat(refreshed.get("snapshot").get("status").asString()).isEqualTo("pending");
    JsonNode afterRefresh = awaitSnapshotSettled(token, id);
    assertThat(afterRefresh.get("snapshot").get("status").asString()).isEqualTo("failed");

    JsonNode reEnriched =
        responseData(request("POST", "/api/v1/captures/" + id + "/re-enrich", token, null));
    assertThat(reEnriched.get("enrichment").get("status").asString()).isEqualTo("pending");

    // 回收后拒绝重抓或重跑理解
    assertThat(request("POST", "/api/v1/captures/" + id + "/trash", token, null).statusCode())
        .isEqualTo(200);
    assertThat(
            request("POST", "/api/v1/captures/" + id + "/refresh-snapshot", token, null)
                .statusCode())
        .isEqualTo(404);
    assertThat(request("POST", "/api/v1/captures/" + id + "/re-enrich", token, null).statusCode())
        .isEqualTo(404);

    // 无来源链接的纯笔记没有快照对象
    JsonNode note =
        responseData(
                request(
                    "POST",
                    "/api/v1/captures",
                    token,
                    Map.of("clientOperationId", UUID.randomUUID().toString(), "rawText", "纯文本随记")))
            .get("capture");
    assertThat(note.get("snapshot").isNull()).isTrue();
    assertThat(
            request(
                    "POST",
                    "/api/v1/captures/" + note.get("id").asString() + "/refresh-snapshot",
                    token,
                    null)
                .statusCode())
        .isEqualTo(404);
  }

  @Test
  void preservesExtensionReadableMarkdownOnCoverFailureAndPersistsImageDimensions()
      throws Exception {
    String token = login("features");

    BufferedImage img = new BufferedImage(240, 120, BufferedImage.TYPE_INT_RGB);
    ByteArrayOutputStream png = new ByteArrayOutputStream();
    assertThat(ImageIO.write(img, "png", png)).isTrue();
    String imageAssetId =
        uploadAsset(token, "cover.png", "image/png", png.toByteArray()).get("id").asString();

    JsonNode createdRes =
        responseData(
            request(
                "POST",
                "/api/v1/captures",
                token,
                Map.of(
                    "clientOperationId", UUID.randomUUID().toString(),
                    "rawText", "https://example.com/ext-article",
                    "assetIds", List.of(imageAssetId),
                    "clientSnapshot",
                        Map.of(
                            "title", "扩展直传文章",
                            "description", "扩展提取简介",
                            "siteName", "ExampleSite",
                            "author", "Lin",
                            "coverImageUrl", "http://127.0.0.1/ssrf-cover.png",
                            "readableMarkdown", "这是扩展直接提取的清晰 Markdown 正文。"))));
    String id = createdRes.get("id").asString();
    JsonNode created = createdRes.get("capture");
    assertThat(created.get("kind").asString()).isEqualTo("link");
    assertThat(created.get("assets").get(0).get("width").asInt()).isEqualTo(240);
    assertThat(created.get("assets").get(0).get("height").asInt()).isEqualTo(120);
    assertThat(created.get("snapshot").get("status").asString()).isEqualTo("pending");
    assertThat(created.get("snapshot").get("origin").asString()).isEqualTo("extension");

    // 即使私有 coverImageUrl 被 SSRF 策略拦截，扩展直传正文依然保持 ready 不丢失
    JsonNode settled = awaitSnapshotSettled(token, id);
    assertThat(settled.get("snapshot").get("status").asString()).isEqualTo("ready");
    assertThat(settled.get("snapshot").get("origin").asString()).isEqualTo("extension");
    assertThat(settled.get("snapshot").get("coverAssetId").isNull()).isTrue();
    assertThat(settled.get("snapshot").get("readableMarkdown").asString())
        .isEqualTo("这是扩展直接提取的清晰 Markdown 正文。");

    // 列表响应省略大段 readableMarkdown，仅提供摘要字段 hasReadableContent
    JsonNode listPage =
        responseData(request("GET", "/api/v1/captures?view=all&q=扩展直传文章", token, null));
    assertThat(listPage.get("items")).hasSize(1);
    JsonNode listSnap = listPage.get("items").get(0).get("snapshot");
    assertThat(listSnap.get("hasReadableContent").asBoolean()).isTrue();
    assertThat(listSnap.has("readableMarkdown")).isFalse();

    // 验证 capture_snapshots 落库状态真实一致
    try (Connection conn = database();
        PreparedStatement ps =
            conn.prepareStatement(
                "SELECT status, origin, title, author, cover_image_url FROM capture_snapshots WHERE capture_id = ?")) {
      ps.setString(1, id);
      try (ResultSet rs = ps.executeQuery()) {
        assertThat(rs.next()).isTrue();
        assertThat(rs.getString("status")).isEqualTo("ready");
        assertThat(rs.getString("origin")).isEqualTo("extension");
        assertThat(rs.getString("title")).isEqualTo("扩展直传文章");
        assertThat(rs.getString("author")).isEqualTo("Lin");
        assertThat(rs.getString("cover_image_url")).isNull();
      }
    }
  }
}
