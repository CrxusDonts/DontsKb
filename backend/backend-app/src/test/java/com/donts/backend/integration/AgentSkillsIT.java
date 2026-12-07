package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.*;
import static org.awaitility.Awaitility.await;

import com.donts.backend.agent.application.skill.SkillBundleArchive;
import com.donts.backend.agent.application.skill.dto.AgentSkillFile;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.sun.net.httpserver.HttpServer;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.testcontainers.junit.jupiter.Testcontainers;
import tools.jackson.databind.JsonNode;

/** 真实 PostgreSQL + Flyway V9 + Spring Boot JAR 下的 Agent Skills 全链路验收。 */
@Testcontainers
class AgentSkillsIT extends BackendTestSupport {
  private static HttpServer remoteSkillServer;
  private static final List<JsonNode> modelRequests = new CopyOnWriteArrayList<>();
  private static String aliceToken;
  private static String bobToken;

  @BeforeAll
  static void startWithSkillsLoopbackFixture() throws Exception {
    remoteSkillServer = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    String remoteSkillMd =
        """
        ---
        name: url-imported-skill
        description: 从公开链接导入的验收技能。
        ---

        # 远程导入技能

        按步骤输出摘要。
        """;
    remoteSkillServer.createContext(
        "/skills/SKILL.md",
        exchange -> {
          byte[] bytes = remoteSkillMd.getBytes(StandardCharsets.UTF_8);
          exchange.getResponseHeaders().set("Content-Type", "text/markdown; charset=utf-8");
          exchange.sendResponseHeaders(200, bytes.length);
          try (var out = exchange.getResponseBody()) {
            out.write(bytes);
          }
        });
    String longDescription =
        "Create branded architecture, flowchart, sequence, state machine, ER/data model diagrams. "
            .repeat(10)
            .strip();
    Map<String, byte[]> remoteRepoEntries = new LinkedHashMap<>();
    remoteRepoEntries.put(
        "diagram-repo-main/skills/diagram-it/SKILL.md",
        ("---\nname: diagram-it\ndescription: " + longDescription + "\n---\n# Diagram IT\n")
            .getBytes(StandardCharsets.UTF_8));
    remoteRepoEntries.put(
        "diagram-repo-main/skills/diagram-it/assets/card.html",
        "<svg><rect/></svg>".getBytes(StandardCharsets.UTF_8));
    remoteRepoEntries.put(
        "diagram-repo-main/skills/diagram-it/scripts/render.py",
        "print('diagram')\n".getBytes(StandardCharsets.UTF_8));
    remoteRepoEntries.put(
        "diagram-repo-main/skills/diagram-it/assets/preview.png",
        new byte[] {(byte) 0x89, 0x50, 0x4E, 0x47, 0});
    remoteRepoEntries.put(
        "diagram-repo-main/skills/helper-it/SKILL.md",
        "---\nname: helper-it\ndescription: Second skill in repo\n---\n# Helper\n"
            .getBytes(StandardCharsets.UTF_8));
    byte[] remoteRepoZip = buildZip(remoteRepoEntries);
    remoteSkillServer.createContext(
        "/repos/diagram-design.zip",
        exchange -> {
          exchange.getResponseHeaders().set("Content-Type", "application/zip");
          exchange.sendResponseHeaders(200, remoteRepoZip.length);
          try (var out = exchange.getResponseBody()) {
            out.write(remoteRepoZip);
          }
        });
    remoteSkillServer.createContext(
        "/v1/responses",
        exchange -> {
          JsonNode payload = JSON.readTree(exchange.getRequestBody().readAllBytes());
          modelRequests.add(payload);
          Map<String, Object> message =
              Map.of(
                  "id",
                  "msg-skill-it",
                  "type",
                  "message",
                  "role",
                  "assistant",
                  "status",
                  "completed",
                  "content",
                  List.of(
                      Map.of("type", "output_text", "text", "技能挂载验收完成", "annotations", List.of())));
          Map<String, Object> completedResponse =
              Map.of(
                  "id",
                  "resp-skill-it",
                  "created_at",
                  1,
                  "model",
                  "skills-it-model",
                  "output",
                  List.of(message),
                  "status",
                  "completed");
          String sse =
              "data: "
                  + JSON.writeValueAsString(
                      Map.of("type", "response.output_text.delta", "delta", "技能挂载验收完成"))
                  + "\n\ndata: "
                  + JSON.writeValueAsString(
                      Map.of("type", "response.completed", "response", completedResponse))
                  + "\n\ndata: [DONE]\n\n";
          byte[] body = sse.getBytes(StandardCharsets.UTF_8);
          exchange.getResponseHeaders().set("Content-Type", "text/event-stream");
          exchange.sendResponseHeaders(200, body.length);
          try (var out = exchange.getResponseBody()) {
            out.write(body);
          }
        });
    remoteSkillServer.start();

    stop();
    Path log = Path.of("target", "agent-skills-http.log");
    application =
        process(
                "--server.port=0",
                "--server.address=127.0.0.1",
                "--backend.agent.enabled=true",
                "--backend.agent.worker-enabled=true",
                "--backend.agent.allow-loopback-http=true",
                "--backend.agent.skills.allow-loopback-http=true",
                "--backend.agent.model-settings.master-keys.v1=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=")
            .redirectOutput(log.toFile())
            .start();
    awaitReadiness(log);

    aliceToken = login("alice");
    bobToken = login("bob");
    configurePersonalModel(aliceToken);
    configurePersonalModel(bobToken);
  }

  @AfterAll
  static void stopRemoteSkillServer() {
    if (remoteSkillServer != null) {
      remoteSkillServer.stop(0);
    }
  }

  @Test
  void flywayV9CrudImportsOptimisticLockIsolationAndTaskMountingWorkEndToEnd() throws Exception {
    // 1. 核验 Flyway V2 技能表结构存在、无 files_json、且已清理废弃代码作品表
    try (Connection conn = database();
        PreparedStatement ps =
            conn.prepareStatement(
                "SELECT table_name FROM information_schema.tables WHERE table_schema='public' "
                    + "AND table_name IN ('agent_skills','agent_account_settings','agent_skill_preferences','agent_code_artifacts')")) {
      List<String> tables = new ArrayList<>();
      try (ResultSet rs = ps.executeQuery()) {
        while (rs.next()) {
          tables.add(rs.getString(1));
        }
      }
      assertThat(tables).containsExactlyInAnyOrder("agent_skills", "agent_account_settings");
    }
    try (Connection conn = database();
        PreparedStatement ps =
            conn.prepareStatement(
                "SELECT column_name FROM information_schema.columns WHERE table_schema='public' "
                    + "AND table_name='agent_skills'")) {
      List<String> columns = new ArrayList<>();
      try (ResultSet rs = ps.executeQuery()) {
        while (rs.next()) {
          columns.add(rs.getString(1));
        }
      }
      assertThat(columns)
          .doesNotContain("files_json")
          .contains("file_manifest", "bundle_asset_id", "bundle_sha256", "bundle_size");
    }

    // 2. 未认证返回 401；内置技能列表、详情、按账号偏好开关、只读保护
    assertThat(request("GET", "/api/v1/agent/skills", null, null).statusCode()).isEqualTo(401);
    HttpResponse<String> listResp = request("GET", "/api/v1/agent/skills", aliceToken, null);
    assertThat(listResp.statusCode()).isEqualTo(200);
    assertThat(listResp.headers().firstValue("Cache-Control")).contains("no-store");
    JsonNode builtInList = responseData(listResp);
    assertThat(builtInList).hasSize(4);
    assertThat(builtInList.get(0).get("id").asString()).isEqualTo("builtin:knowledge-synthesis");
    assertThat(builtInList.get(1).get("id").asString()).isEqualTo("builtin:data-analysis-chart");
    assertThat(builtInList.get(2).get("id").asString()).isEqualTo("builtin:technical-writing");
    assertThat(builtInList.get(3).get("id").asString()).isEqualTo("builtin:interactive-visual");

    JsonNode chartDetail =
        responseData(
            request("GET", "/api/v1/agent/skills/builtin:data-analysis-chart", aliceToken, null));
    assertThat(chartDetail.get("builtin").asBoolean()).isTrue();
    assertThat(chartDetail.get("files").size()).isEqualTo(1);
    assertThat(chartDetail.get("files").get(0).get("path").asString())
        .isEqualTo("references/chart-style.md");
    assertThat(chartDetail.get("files").get(0).has("content")).isFalse();

    // 内置技能单文件按需读取：合法路径 200，不存在 404，非法路径 400
    HttpResponse<String> chartFileResp =
        request(
            "GET",
            "/api/v1/agent/skills/builtin:data-analysis-chart/files?path="
                + URLEncoder.encode("references/chart-style.md", StandardCharsets.UTF_8),
            aliceToken,
            null);
    assertThat(chartFileResp.statusCode()).isEqualTo(200);
    assertThat(chartFileResp.headers().firstValue("Cache-Control")).contains("no-store");
    JsonNode chartFile = responseData(chartFileResp);
    assertThat(chartFile.get("path").asString()).isEqualTo("references/chart-style.md");
    assertThat(chartFile.get("content").asString()).isNotBlank();
    assertThat(
            request(
                    "GET",
                    "/api/v1/agent/skills/builtin:data-analysis-chart/files?path=references/missing.md",
                    aliceToken,
                    null)
                .statusCode())
        .isEqualTo(404);
    assertThat(
            request(
                    "GET",
                    "/api/v1/agent/skills/builtin:data-analysis-chart/files?path=../escape.md",
                    aliceToken,
                    null)
                .statusCode())
        .isEqualTo(400);

    // 停用内置技能仅影响 alice，不影响 bob
    HttpResponse<String> toggleBuiltIn =
        request(
            "PATCH",
            "/api/v1/agent/skills/builtin:technical-writing/enabled",
            aliceToken,
            Map.of("enabled", false));
    assertThat(toggleBuiltIn.statusCode()).isEqualTo(200);
    assertThat(responseData(toggleBuiltIn).get("enabled").asBoolean()).isFalse();
    assertThat(
            responseData(
                    request(
                        "GET", "/api/v1/agent/skills/builtin:technical-writing", bobToken, null))
                .get("enabled")
                .asBoolean())
        .isTrue();

    // 内置技能不可编辑/删除
    assertThat(
            request(
                    "PUT",
                    "/api/v1/agent/skills/builtin:technical-writing",
                    aliceToken,
                    Map.of("baseRevision", 1, "skillMd", "---\nname: x\ndescription: y\n---\nz"))
                .statusCode())
        .isEqualTo(400);
    assertThat(
            request("DELETE", "/api/v1/agent/skills/builtin:technical-writing", aliceToken, null)
                .statusCode())
        .isEqualTo(400);

    // 2.5 无附带文件自定义技能绝不写 R2，三列 bundle_* 均为 NULL
    long assetsBeforeZeroFile = countAllAssets();
    HttpResponse<String> zeroFileResp =
        request(
            "POST",
            "/api/v1/agent/skills",
            aliceToken,
            Map.of(
                "skillMd",
                "---\nname: text-only-skill\ndescription: 纯 SKILL.md 技能。\n---\n# 仅正文\n",
                "enabled",
                true));
    assertThat(zeroFileResp.statusCode()).isEqualTo(201);
    String zeroFileSkillId = responseData(zeroFileResp).get("id").asString();
    assertThat(countAllAssets()).isEqualTo(assetsBeforeZeroFile);
    try (Connection conn = database();
        PreparedStatement ps =
            conn.prepareStatement(
                "SELECT bundle_asset_id, bundle_sha256, bundle_size FROM agent_skills WHERE id = ?")) {
      ps.setString(1, zeroFileSkillId);
      try (ResultSet rs = ps.executeQuery()) {
        assertThat(rs.next()).isTrue();
        assertThat(rs.getObject(1)).isNull();
        assertThat(rs.getObject(2)).isNull();
        assertThat(rs.getObject(3)).isNull();
      }
    }

    // 3. 自定义技能 CRUD + 乐观锁 409 + 开关 + 跨账号 404
    String skillMdV1 =
        """
        ---
        name: weekly-review
        description: 整理每周复盘与下周计划。
        ---

        # 每周复盘

        先总结交付，再列风险。
        """;
    HttpResponse<String> createdResp =
        request(
            "POST",
            "/api/v1/agent/skills",
            aliceToken,
            Map.of(
                "skillMd",
                skillMdV1,
                "files",
                List.of(Map.of("path", "references/rubric.md", "content", "# 评分标准\n")),
                "enabled",
                true));
    assertThat(createdResp.statusCode()).isEqualTo(201);
    JsonNode created = responseData(createdResp);
    String skillId = created.get("id").asString();
    assertThat(created.get("revision").asLong()).isEqualTo(1L);
    assertThat(created.get("fileCount").asInt()).isEqualTo(1);
    assertThat(created.get("files").get(0).has("content")).isFalse();

    // 核验 R2/SeaweedFS bundle 资产已落库且原始 ZIP 仅含伴生文件（不含 SKILL.md）
    String bundleAssetIdV1;
    String bundleSha256V1;
    int bundleSizeV1;
    try (Connection conn = database();
        PreparedStatement ps =
            conn.prepareStatement(
                "SELECT bundle_asset_id, bundle_sha256, bundle_size, file_manifest::text "
                    + "FROM agent_skills WHERE id = ?")) {
      ps.setString(1, skillId);
      try (ResultSet rs = ps.executeQuery()) {
        assertThat(rs.next()).isTrue();
        bundleAssetIdV1 = rs.getString(1);
        bundleSha256V1 = rs.getString(2);
        bundleSizeV1 = rs.getInt(3);
        String manifestJson = rs.getString(4);
        assertThat(bundleAssetIdV1).isNotBlank();
        assertThat(bundleSha256V1).matches("[0-9a-f]{64}");
        assertThat(bundleSizeV1).isPositive();
        assertThat(manifestJson).contains("references/rubric.md");
      }
    }
    HttpResponse<byte[]> bundleContentV1 = downloadAssetBytes(aliceToken, bundleAssetIdV1);
    assertThat(bundleContentV1.statusCode()).isEqualTo(200);
    assertThat(bundleContentV1.body()).hasSize(bundleSizeV1);
    assertThat(ContentDigests.sha256(bundleContentV1.body())).isEqualTo(bundleSha256V1);
    assertThat(zipEntryNames(bundleContentV1.body())).containsExactly("references/rubric.md");
    assertThat(SkillBundleArchive.unpackAttachedFiles(bundleContentV1.body()))
        .extracting(AgentSkillFile::path, AgentSkillFile::content)
        .containsExactly(tuple("references/rubric.md", "# 评分标准\n"));

    // 按需读取单个附带文件：本人 200、缺席 404、非法路径 400、跨账号 404
    HttpResponse<String> userFileResp =
        request(
            "GET",
            "/api/v1/agent/skills/"
                + skillId
                + "/files?path="
                + URLEncoder.encode("references/rubric.md", StandardCharsets.UTF_8),
            aliceToken,
            null);
    assertThat(userFileResp.statusCode()).isEqualTo(200);
    assertThat(responseData(userFileResp).get("content").asString()).isEqualTo("# 评分标准\n");
    assertThat(
            request(
                    "GET",
                    "/api/v1/agent/skills/" + skillId + "/files?path=references/missing.md",
                    aliceToken,
                    null)
                .statusCode())
        .isEqualTo(404);
    assertThat(
            request(
                    "GET",
                    "/api/v1/agent/skills/" + skillId + "/files?path=SKILL.md",
                    aliceToken,
                    null)
                .statusCode())
        .isEqualTo(400);

    // 跨账号隔离：bob 访问/读文件/编辑/开关/删除均 404
    assertThat(request("GET", "/api/v1/agent/skills/" + skillId, bobToken, null).statusCode())
        .isEqualTo(404);
    assertThat(
            request(
                    "GET",
                    "/api/v1/agent/skills/" + skillId + "/files?path=references/rubric.md",
                    bobToken,
                    null)
                .statusCode())
        .isEqualTo(404);
    assertThat(
            request(
                    "PUT",
                    "/api/v1/agent/skills/" + skillId,
                    bobToken,
                    Map.of("baseRevision", 1, "skillMd", skillMdV1))
                .statusCode())
        .isEqualTo(404);
    assertThat(
            request(
                    "PATCH",
                    "/api/v1/agent/skills/" + skillId + "/enabled",
                    bobToken,
                    Map.of("enabled", false))
                .statusCode())
        .isEqualTo(404);
    assertThat(request("DELETE", "/api/v1/agent/skills/" + skillId, bobToken, null).statusCode())
        .isEqualTo(404);

    // 3.1 纯 SKILL.md 更新（1->2）走零 R2 快路径：bundleAssetId 不变且不产生资产写入
    long assetsBeforeMdOnly = countAllAssets();
    HttpResponse<String> mdOnlyResp =
        request(
            "PUT",
            "/api/v1/agent/skills/" + skillId,
            aliceToken,
            Map.of("baseRevision", 1, "skillMd", skillMdV1 + "\n纯正文更新。"));
    assertThat(mdOnlyResp.statusCode()).isEqualTo(200);
    assertThat(responseData(mdOnlyResp).get("revision").asLong()).isEqualTo(2L);
    assertThat(countAllAssets()).isEqualTo(assetsBeforeMdOnly);
    try (Connection conn = database();
        PreparedStatement ps =
            conn.prepareStatement("SELECT bundle_asset_id FROM agent_skills WHERE id = ?")) {
      ps.setString(1, skillId);
      try (ResultSet rs = ps.executeQuery()) {
        assertThat(rs.next()).isTrue();
        assertThat(rs.getString(1)).isEqualTo(bundleAssetIdV1);
      }
    }

    // 拒绝旧 whole-bundle files 字段与删除不存在路径（均返回 400）
    assertThat(
            request(
                    "PUT",
                    "/api/v1/agent/skills/" + skillId,
                    aliceToken,
                    Map.of("baseRevision", 2, "skillMd", skillMdV1, "files", List.of()))
                .statusCode())
        .isEqualTo(400);
    assertThat(
            request(
                    "PUT",
                    "/api/v1/agent/skills/" + skillId,
                    aliceToken,
                    Map.of(
                        "baseRevision",
                        2,
                        "skillMd",
                        skillMdV1,
                        "fileDeletes",
                        List.of("references/absent.md")))
                .statusCode())
        .isEqualTo(400);

    // 3.2 增量更新 2->3（fileUpserts 覆盖原文件 + 新增文件），旧 revision 返回 409 revision_conflict
    HttpResponse<String> updatedResp =
        request(
            "PUT",
            "/api/v1/agent/skills/" + skillId,
            aliceToken,
            Map.of(
                "baseRevision",
                2,
                "skillMd",
                skillMdV1 + "\n新增阻塞项检查。",
                "fileUpserts",
                List.of(Map.of("path", "references/rubric.md", "content", "# 评分标准 v2\n")),
                "enabled",
                false));
    assertThat(updatedResp.statusCode()).isEqualTo(200);
    assertThat(responseData(updatedResp).get("revision").asLong()).isEqualTo(3L);
    assertThat(responseData(updatedResp).get("enabled").asBoolean()).isFalse();

    // 更新成功后替换为新 bundle 资产，旧 bundle 资产异步从 PG 与 SeaweedFS 清理
    String bundleAssetIdV2;
    try (Connection conn = database();
        PreparedStatement ps =
            conn.prepareStatement("SELECT bundle_asset_id FROM agent_skills WHERE id = ?")) {
      ps.setString(1, skillId);
      try (ResultSet rs = ps.executeQuery()) {
        assertThat(rs.next()).isTrue();
        bundleAssetIdV2 = rs.getString(1);
      }
    }
    assertThat(bundleAssetIdV2).isNotEqualTo(bundleAssetIdV1);
    await()
        .atMost(Duration.ofSeconds(10))
        .untilAsserted(
            () -> {
              assertThat(countAssetRows(bundleAssetIdV1)).isZero();
              assertThat(downloadAssetBytes(aliceToken, bundleAssetIdV1).statusCode())
                  .isEqualTo(404);
            });
    assertThat(countAssetRows(bundleAssetIdV2)).isEqualTo(1);
    assertThat(downloadAssetBytes(aliceToken, bundleAssetIdV2).statusCode()).isEqualTo(200);
    assertThat(
            responseData(
                    request(
                        "GET",
                        "/api/v1/agent/skills/" + skillId + "/files?path=references/rubric.md",
                        aliceToken,
                        null))
                .get("content")
                .asString())
        .isEqualTo("# 评分标准 v2\n");

    long assetsBeforeConflict = countAllAssets();
    HttpResponse<String> conflictResp =
        request(
            "PUT",
            "/api/v1/agent/skills/" + skillId,
            aliceToken,
            Map.of("baseRevision", 1, "skillMd", skillMdV1));
    assertThat(conflictResp.statusCode()).isEqualTo(409);
    assertThat(JSON.readTree(conflictResp.body()).get("code").asString())
        .isEqualTo("revision_conflict");
    assertThat(countAllAssets()).isEqualTo(assetsBeforeConflict);

    // 4. 文件导入（.md 零 R2 & .zip 伴生包）+ URL 导入（单文件零 R2）+ SSRF 拒绝
    long assetsBeforeMdImport = countAllAssets();
    String mdImportContent = "---\nname: md-upload-skill\ndescription: 单文件 Markdown 导入。\n---\n内容";
    HttpResponse<String> mdImportResp =
        uploadMultipartSkill(
            aliceToken, "md-upload-skill.md", mdImportContent.getBytes(StandardCharsets.UTF_8));
    assertThat(mdImportResp.statusCode()).isEqualTo(201);
    JsonNode mdImported = responseData(mdImportResp);
    assertThat(mdImported.get("sourceKind").asString()).isEqualTo("upload_md");
    assertThat(mdImported.get("name").asString()).isEqualTo("md-upload-skill");
    assertThat(countAllAssets()).isEqualTo(assetsBeforeMdImport);

    Map<String, byte[]> zipMap = new LinkedHashMap<>();
    zipMap.put(
        "zip-pack/SKILL.md",
        "---\nname: zip-upload-skill\ndescription: 压缩包导入。\n---\nZIP 正文"
            .getBytes(StandardCharsets.UTF_8));
    zipMap.put("zip-pack/references/guide.md", "# ZIP 参考\n".getBytes(StandardCharsets.UTF_8));
    zipMap.put("__MACOSX/zip-pack/._SKILL.md", new byte[] {0, 1});
    HttpResponse<String> zipImportResp =
        uploadMultipartSkill(aliceToken, "zip-pack.zip", buildZip(zipMap));
    assertThat(zipImportResp.statusCode()).isEqualTo(201);
    JsonNode zipImported = responseData(zipImportResp);
    assertThat(zipImported.get("sourceKind").asString()).isEqualTo("upload_zip");
    assertThat(zipImported.get("files").get(0).get("path").asString())
        .isEqualTo("references/guide.md");

    String remoteUrl =
        "http://127.0.0.1:" + remoteSkillServer.getAddress().getPort() + "/skills/SKILL.md";
    HttpResponse<String> urlImportResp =
        request("POST", "/api/v1/agent/skills/import-url", aliceToken, Map.of("url", remoteUrl));
    assertThat(urlImportResp.statusCode()).isEqualTo(201);
    JsonNode urlImported = responseData(urlImportResp);
    assertThat(urlImported.get("sourceKind").asString()).isEqualTo("url");
    assertThat(urlImported.get("name").asString()).isEqualTo("url-imported-skill");

    // 4.5 多技能归档 inspect-url + 指定 skillPath 导入（含 >512 字符简介与附带文件，核验 V11 扩容迁移）
    String remoteZipUrl =
        "http://127.0.0.1:"
            + remoteSkillServer.getAddress().getPort()
            + "/repos/diagram-design.zip";
    HttpResponse<String> inspectResp =
        request(
            "POST", "/api/v1/agent/skills/inspect-url", aliceToken, Map.of("url", remoteZipUrl));
    assertThat(inspectResp.statusCode()).isEqualTo(200);
    assertThat(inspectResp.headers().firstValue("Cache-Control")).contains("no-store");
    JsonNode inspected = responseData(inspectResp);
    assertThat(inspected.get("sourceType").asString()).isEqualTo("zip_url");
    assertThat(inspected.get("skills")).hasSize(2);
    assertThat(inspected.get("skills").get(0).get("name").asString()).isEqualTo("diagram-it");
    assertThat(inspected.get("skills").get(0).get("fileCount").asInt()).isEqualTo(2);
    assertThat(inspected.get("skills").get(0).get("skippedFileCount").asInt()).isEqualTo(1);
    assertThat(inspected.get("skills").get(0).get("description").asString().length())
        .isGreaterThan(512);

    HttpResponse<String> repoImportResp =
        request(
            "POST",
            "/api/v1/agent/skills/import-url",
            aliceToken,
            Map.of("url", remoteZipUrl, "skillPath", "skills/diagram-it"));
    assertThat(repoImportResp.statusCode()).isEqualTo(201);
    JsonNode repoImported = responseData(repoImportResp);
    assertThat(repoImported.get("name").asString()).isEqualTo("diagram-it");
    assertThat(repoImported.get("fileCount").asInt()).isEqualTo(2);
    assertThat(repoImported.get("description").asString().length()).isGreaterThan(512);
    JsonNode repoFetched =
        responseData(
            request(
                "GET",
                "/api/v1/agent/skills/" + repoImported.get("id").asString(),
                aliceToken,
                null));
    assertThat(repoFetched.get("files")).hasSize(2);
    assertThat(repoFetched.get("files").get(0).get("path").asString())
        .isEqualTo("assets/card.html");
    assertThat(repoFetched.get("files").get(0).has("content")).isFalse();
    assertThat(repoFetched.get("files").get(1).get("path").asString())
        .isEqualTo("scripts/render.py");
    assertThat(repoFetched.get("files").get(1).has("content")).isFalse();
    assertThat(
            responseData(
                    request(
                        "GET",
                        "/api/v1/agent/skills/"
                            + repoImported.get("id").asString()
                            + "/files?path=assets/card.html",
                        aliceToken,
                        null))
                .get("content")
                .asString())
        .isEqualTo("<svg><rect/></svg>");
    assertThat(
            responseData(
                    request(
                        "GET",
                        "/api/v1/agent/skills/"
                            + repoImported.get("id").asString()
                            + "/files?path=scripts/render.py",
                        aliceToken,
                        null))
                .get("content")
                .asString())
        .isEqualTo("print('diagram')\n");

    // 非回环内网地址仍然被 SSRF 防护拒绝
    assertThat(
            request(
                    "POST",
                    "/api/v1/agent/skills/import-url",
                    aliceToken,
                    Map.of("url", "https://10.0.0.1/SKILL.md"))
                .statusCode())
        .isEqualTo(400);

    // 5. 任务创建显式挂载 skillIds（含停用技能）+ 能力快照冻结 + 幂等与冲突 + 跨账号 404
    String aliceConv =
        responseData(
                request(
                    "POST",
                    "/api/v1/agent/conversations",
                    aliceToken,
                    Map.of("operationId", UUID.randomUUID().toString())))
            .get("id")
            .asString();
    String bobConv =
        responseData(
                request(
                    "POST",
                    "/api/v1/agent/conversations",
                    bobToken,
                    Map.of("operationId", UUID.randomUUID().toString())))
            .get("id")
            .asString();

    // bob 不能挂载 alice 的自定义技能
    assertThat(
            request(
                    "POST",
                    "/api/v1/agent/conversations/" + bobConv + "/messages",
                    bobToken,
                    Map.of(
                        "operationId",
                        UUID.randomUUID().toString(),
                        "content",
                        "尝试越权挂载",
                        "skillIds",
                        List.of(skillId)))
                .statusCode())
        .isEqualTo(404);

    // alice 创建任务显式挂载已停用的 skillId 和内置 builtin:technical-writing
    String opId = UUID.randomUUID().toString();
    Map<String, Object> taskBody =
        Map.of(
            "operationId",
            opId,
            "content",
            "整理本周复盘",
            "skillIds",
            List.of("builtin:technical-writing", skillId));
    HttpResponse<String> taskResp =
        request(
            "POST", "/api/v1/agent/conversations/" + aliceConv + "/messages", aliceToken, taskBody);
    assertThat(taskResp.statusCode()).isEqualTo(200);
    String taskId = responseData(taskResp).get("task").get("id").asString();

    // 幂等重放相同 operationId + skillIds 返回同任务
    HttpResponse<String> replayResp =
        request(
            "POST", "/api/v1/agent/conversations/" + aliceConv + "/messages", aliceToken, taskBody);
    assertThat(replayResp.statusCode()).isEqualTo(200);
    assertThat(responseData(replayResp).get("task").get("id").asString()).isEqualTo(taskId);

    // 相同 operationId 但不同 skillIds 返回 409
    assertThat(
            request(
                    "POST",
                    "/api/v1/agent/conversations/" + aliceConv + "/messages",
                    aliceToken,
                    Map.of(
                        "operationId",
                        opId,
                        "content",
                        "整理本周复盘",
                        "skillIds",
                        List.of("builtin:knowledge-synthesis")))
                .statusCode())
        .isEqualTo(409);

    // 核验数据库 agent_tasks.attributes->'capabilities' 已冻结 pinned 技能与 load_skill
    try (Connection conn = database();
        PreparedStatement ps =
            conn.prepareStatement(
                "SELECT (attributes->'capabilities')::text FROM agent_tasks WHERE id = ?")) {
      ps.setString(1, taskId);
      try (ResultSet rs = ps.executeQuery()) {
        assertThat(rs.next()).isTrue();
        JsonNode snapshot = JSON.readTree(rs.getString(1));
        List<String> toolNames = new ArrayList<>();
        snapshot.get("toolNames").forEach(node -> toolNames.add(node.asString()));
        assertThat(toolNames).contains("load_skill");

        List<String> pinnedIds = new ArrayList<>();
        snapshot
            .get("skills")
            .forEach(
                node -> {
                  if (node.path("pinned").asBoolean()) {
                    pinnedIds.add(node.get("id").asString());
                  }
                });
        assertThat(pinnedIds).containsExactlyInAnyOrder("builtin:technical-writing", skillId);
      }
    }

    // 5.5 真实 Worker 端到端执行该任务，核验非沙箱路径暴露 <available_skills>、pinned_skills 与 load_skill
    await()
        .atMost(Duration.ofSeconds(30))
        .untilAsserted(
            () -> {
              JsonNode convSnapshot =
                  responseData(
                      request(
                          "GET",
                          "/api/v1/agent/conversations/" + aliceConv + "/snapshot",
                          aliceToken,
                          null));
              JsonNode current = convSnapshot.get("tasks").get(0);
              assertThat(current.get("status").asString())
                  .as("Task snapshot: %s", current.toString())
                  .isEqualTo("completed");
              assertThat(current.get("answer").asString()).isEqualTo("技能挂载验收完成");
            });
    assertThat(modelRequests).isNotEmpty();
    String modelPayloadText = modelRequests.getFirst().toString();
    assertThat(modelPayloadText)
        .contains("load_skill")
        .contains("<available_skills>")
        .contains("weekly-review")
        .contains("technical-writing");

    // 6. 删除自定义技能并返回 data: null，之后 GET 404 且异步清理对应 bundle 资产
    HttpResponse<String> deleteResp =
        request("DELETE", "/api/v1/agent/skills/" + skillId, aliceToken, null);
    assertThat(deleteResp.statusCode()).isEqualTo(200);
    assertThat(responseData(deleteResp).isNull()).isTrue();
    assertThat(request("GET", "/api/v1/agent/skills/" + skillId, aliceToken, null).statusCode())
        .isEqualTo(404);
    await()
        .atMost(Duration.ofSeconds(10))
        .untilAsserted(
            () -> {
              assertThat(countAssetRows(bundleAssetIdV2)).isZero();
              assertThat(downloadAssetBytes(aliceToken, bundleAssetIdV2).statusCode())
                  .isEqualTo(404);
            });
  }

  private static List<String> zipEntryNames(byte[] zipBytes) throws IOException {
    List<String> names = new ArrayList<>();
    try (ZipInputStream zip = new ZipInputStream(new ByteArrayInputStream(zipBytes))) {
      ZipEntry entry;
      while ((entry = zip.getNextEntry()) != null) {
        names.add(entry.getName());
      }
    }
    return names;
  }

  private static HttpResponse<byte[]> downloadAssetBytes(String token, String assetId)
      throws Exception {
    HttpRequest req =
        HttpRequest.newBuilder(URI.create(origin + "/api/v1/assets/" + assetId + "/content"))
            .timeout(Duration.ofSeconds(15))
            .header("Authorization", "Bearer " + token)
            .GET()
            .build();
    return HTTP.send(req, HttpResponse.BodyHandlers.ofByteArray());
  }

  private static long countAssetRows(String assetId) throws Exception {
    try (Connection conn = database();
        PreparedStatement ps = conn.prepareStatement("SELECT count(*) FROM assets WHERE id = ?")) {
      ps.setString(1, assetId);
      try (ResultSet rs = ps.executeQuery()) {
        rs.next();
        return rs.getLong(1);
      }
    }
  }

  private static long countAllAssets() throws Exception {
    try (Connection conn = database();
        PreparedStatement ps = conn.prepareStatement("SELECT count(*) FROM assets");
        ResultSet rs = ps.executeQuery()) {
      rs.next();
      return rs.getLong(1);
    }
  }

  private static void configurePersonalModel(String token) throws Exception {
    JsonNode provider =
        responseData(
            request(
                "POST",
                "/api/v1/agent/model-providers",
                token,
                Map.of(
                    "operationId",
                    UUID.randomUUID().toString(),
                    "baseRevision",
                    0,
                    "name",
                    "测试服务商",
                    "apiStyle",
                    "responses",
                    "baseUrl",
                    "http://127.0.0.1:" + remoteSkillServer.getAddress().getPort() + "/v1",
                    "apiKey",
                    "isolated-synthetic-only",
                    "useProxy",
                    false)));
    JsonNode profile =
        responseData(
            request(
                "POST",
                "/api/v1/agent/model-profiles",
                token,
                Map.of(
                    "operationId",
                    UUID.randomUUID().toString(),
                    "baseRevision",
                    0,
                    "name",
                    "技能验收模型",
                    "providerId",
                    provider.get("id").asText(),
                    "modelName",
                    "skills-it-model",
                    "enabled",
                    true)));
    long revision =
        responseData(request("GET", "/api/v1/agent/model-profiles", token, null))
            .get("revision")
            .asLong();
    responseData(
        request(
            "PUT",
            "/api/v1/agent/model-profiles/default",
            token,
            Map.of(
                "operationId",
                UUID.randomUUID().toString(),
                "catalogRevision",
                revision,
                "selection",
                Map.of(
                    "source",
                    "personal",
                    "profileId",
                    profile.get("id").asString(),
                    "expectedRevision",
                    profile.get("revision").asLong(),
                    "catalogRevision",
                    revision,
                    "expectedModelVersion",
                    profile.get("configurationVersionId").asString()))));
  }

  private static HttpResponse<String> uploadMultipartSkill(
      String token, String filename, byte[] fileBytes) throws Exception {
    String boundary = "----DontsKbSkillBoundary" + UUID.randomUUID().toString().replace("-", "");
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    out.write(("--" + boundary + "\r\n").getBytes(StandardCharsets.UTF_8));
    out.write(
        ("Content-Disposition: form-data; name=\"file\"; filename=\"" + filename + "\"\r\n")
            .getBytes(StandardCharsets.UTF_8));
    out.write("Content-Type: application/octet-stream\r\n\r\n".getBytes(StandardCharsets.UTF_8));
    out.write(fileBytes);
    out.write(("\r\n--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8));
    HttpRequest req =
        HttpRequest.newBuilder(URI.create(origin + "/api/v1/agent/skills/import"))
            .timeout(Duration.ofSeconds(15))
            .header("Authorization", "Bearer " + token)
            .header("Content-Type", "multipart/form-data; boundary=" + boundary)
            .POST(HttpRequest.BodyPublishers.ofByteArray(out.toByteArray()))
            .build();
    HttpResponse<String> response = HTTP.send(req, HttpResponse.BodyHandlers.ofString());
    responseData(response);
    return response;
  }

  private static byte[] buildZip(Map<String, byte[]> files) throws IOException {
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    try (ZipOutputStream zip = new ZipOutputStream(out)) {
      for (Map.Entry<String, byte[]> entry : files.entrySet()) {
        zip.putNextEntry(new ZipEntry(entry.getKey()));
        zip.write(entry.getValue());
        zip.closeEntry();
      }
    }
    return out.toByteArray();
  }
}
