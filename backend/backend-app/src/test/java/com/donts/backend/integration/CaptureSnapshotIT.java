package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

import com.donts.backend.capture.domain.enrichment.model.CaptureEnrichment;
import com.donts.backend.capture.domain.enrichment.model.EnrichmentJob;
import com.donts.backend.capture.domain.enrichment.model.EnrichmentStatus;
import com.donts.backend.capture.infrastructure.persistence.enrichment.CaptureEnrichmentMapper;
import com.donts.backend.capture.infrastructure.persistence.enrichment.MybatisCaptureEnrichments;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import javax.imageio.ImageIO;
import org.apache.ibatis.datasource.unpooled.UnpooledDataSource;
import org.apache.ibatis.mapping.Environment;
import org.apache.ibatis.session.Configuration;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactoryBuilder;
import org.apache.ibatis.transaction.jdbc.JdbcTransactionFactory;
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

  @Test
  void hidesUnsupportedLegacyEnrichmentButPreservesOriginalDirectorySnapshot() throws Exception {
    String token = login("features");
    String title = "Legacy Motion Directory";
    String navigation =
        """
        [Shots](/shots)
        807
        [Apps](/apps)
        [App Sites](/app-sites)
        [Motion](/motion)
        """
            .strip();
    String id = createLink(token, "https://directory.example.test/motion", title, navigation);
    awaitSnapshotSettled(token, id);
    awaitEnrichmentSkipped(token, id);
    try (Connection connection = database();
        PreparedStatement statement =
            connection.prepareStatement(
                """
                UPDATE capture_enrichments
                SET status = 'ready', summary = 'Unsupported legacy summary',
                    image_caption = 'Unsupported legacy caption', model_name = 'legacy-fixture',
                    error_code = NULL, enriched_at = now()
                WHERE capture_id = ?
                """)) {
      statement.setString(1, id);
      assertThat(statement.executeUpdate()).isEqualTo(1);
    }

    JsonNode detail = responseData(request("GET", "/api/v1/captures/" + id, token, null));
    JsonNode detailSnapshot = detail.get("snapshot");
    assertThat(detailSnapshot.get("status").asString()).isEqualTo("ready");
    assertThat(detailSnapshot.get("hasReadableContent").asBoolean()).isFalse();
    assertThat(detailSnapshot.get("readableMarkdown").asString()).isEqualTo(navigation);
    assertUnsupportedEnrichment(detail.get("enrichment"));

    JsonNode card = findCard(token, "Legacy%20Motion%20Directory", id);
    assertThat(card.get("snapshot").get("hasReadableContent").asBoolean()).isFalse();
    assertThat(card.get("snapshot").has("readableMarkdown")).isFalse();
    assertUnsupportedEnrichment(card.get("enrichment"));
  }

  @Test
  void persistsNewSummaryBasisAndReturnsReadableProjectInListAndDetail() throws Exception {
    String token = login("features");
    String title = "Reliable Project README";
    String markdown =
        """
        # Fixture project

        This project turns recorded interface interactions into a reusable timeline.
        Install the dependencies before running the example from the project root.

        ```sh
        pnpm install && pnpm demo
        ```
        """
            .strip();
    String id = createLink(token, "https://code.example.test/project", title, markdown);
    awaitSnapshotSettled(token, id);
    awaitEnrichmentSkipped(token, id);

    String summary = "The project builds a reusable timeline from recorded interactions.";
    persistReadySummary(id, summary);

    JsonNode detail = responseData(request("GET", "/api/v1/captures/" + id, token, null));
    assertThat(detail.get("snapshot").get("hasReadableContent").asBoolean()).isTrue();
    assertThat(detail.get("snapshot").get("readableMarkdown").asString()).isEqualTo(markdown);
    assertReadySummary(detail, summary);

    JsonNode card = findCard(token, "Reliable%20Project%20README", id);
    assertThat(card.get("snapshot").get("hasReadableContent").asBoolean()).isTrue();
    assertThat(card.get("snapshot").has("readableMarkdown")).isFalse();
    assertReadySummary(card, summary);

    try (Connection connection = database();
        PreparedStatement statement =
            connection.prepareStatement(
                "UPDATE capture_enrichments SET basis = NULL WHERE capture_id = ?")) {
      statement.setString(1, id);
      assertThat(statement.executeUpdate()).isEqualTo(1);
    }
    JsonNode unverified = responseData(request("GET", "/api/v1/captures/" + id, token, null));
    assertThat(unverified.get("snapshot").get("hasReadableContent").asBoolean()).isTrue();
    assertUnsupportedEnrichment(unverified.get("enrichment"));
    assertUnsupportedEnrichment(
        findCard(token, "Reliable%20Project%20README", id).get("enrichment"));

    JsonNode rerun =
        responseData(request("POST", "/api/v1/captures/" + id + "/re-enrich", token, null));
    assertThat(rerun.get("enrichment").get("status").asString()).isEqualTo("pending");
    assertThat(rerun.get("enrichment").hasNonNull("summary")).isFalse();
  }

  private static void persistReadySummary(String id, String summary) throws Exception {
    String owner;
    try (Connection connection = database();
        PreparedStatement statement =
            connection.prepareStatement(
                """
                UPDATE capture_enrichments
                SET status = 'pending', lease_owner = 'fixture-worker',
                    lease_expires_at = now() + interval '5 minutes'
                WHERE capture_id = ?
                RETURNING owner_id
                """)) {
      statement.setString(1, id);
      try (ResultSet row = statement.executeQuery()) {
        assertThat(row.next()).isTrue();
        owner = row.getString(1);
      }
    }

    var dataSource =
        new UnpooledDataSource(
            "org.postgresql.Driver",
            POSTGRES.getJdbcUrl(),
            POSTGRES.getUsername(),
            POSTGRES.getPassword());
    var config =
        new Configuration(
            new Environment("capture-fixture", new JdbcTransactionFactory(), dataSource));
    config.addMapper(CaptureEnrichmentMapper.class);
    try (SqlSession session = new SqlSessionFactoryBuilder().build(config).openSession()) {
      var repository =
          new MybatisCaptureEnrichments(session.getMapper(CaptureEnrichmentMapper.class));
      var job = new EnrichmentJob(id, owner, 1, "fixture-worker");
      Instant now = Instant.now();
      var result =
          CaptureEnrichment.builder()
              .captureId(id)
              .ownerId(owner)
              .status(EnrichmentStatus.READY)
              .summary(summary)
              .basis("page_text")
              .attempts(job.attempts())
              .enrichedAt(now)
              .updatedAt(now)
              .build();
      assertThat(repository.complete(job, result)).isTrue();
      session.commit();
    }
  }

  private static void assertReadySummary(JsonNode capture, String summary) {
    JsonNode enrichment = capture.get("enrichment");
    assertThat(enrichment.get("status").asString()).isEqualTo("ready");
    assertThat(enrichment.get("basis").asString()).isEqualTo("page_text");
    assertThat(enrichment.get("summary").asString()).isEqualTo(summary);
  }

  private static String createLink(String token, String url, String title, String markdown)
      throws Exception {
    JsonNode created =
        responseData(
            request(
                "POST",
                "/api/v1/captures",
                token,
                Map.of(
                    "clientOperationId", UUID.randomUUID().toString(),
                    "rawText", url,
                    "clientSnapshot", Map.of("title", title, "readableMarkdown", markdown))));
    return created.get("id").asString();
  }

  private static void awaitEnrichmentSkipped(String token, String id) {
    await("隔离环境没有模型配置，AI 摘要任务结束并释放租约")
        .atMost(Duration.ofSeconds(12))
        .pollInterval(Duration.ofMillis(100))
        .untilAsserted(
            () -> {
              JsonNode detail = responseData(request("GET", "/api/v1/captures/" + id, token, null));
              assertThat(detail.get("enrichment").get("status").asString()).isEqualTo("skipped");
            });
  }

  private static JsonNode findCard(String token, String query, String id) throws Exception {
    JsonNode page =
        responseData(request("GET", "/api/v1/captures?view=all&q=" + query, token, null));
    assertThat(page.get("items")).hasSize(1);
    JsonNode item = page.get("items").get(0);
    assertThat(item.get("id").asString()).isEqualTo(id);
    return item;
  }

  private static void assertUnsupportedEnrichment(JsonNode enrichment) {
    assertThat(enrichment.get("status").asString()).isEqualTo("skipped");
    assertThat(enrichment.get("errorCode").asString()).isEqualTo("insufficient_material");
    assertThat(enrichment.get("summary").isNull()).isTrue();
    assertThat(enrichment.get("imageCaption").isNull()).isTrue();
    assertThat(enrichment.get("modelName").isNull()).isTrue();
    assertThat(enrichment.hasNonNull("basis")).isFalse();
  }
}
