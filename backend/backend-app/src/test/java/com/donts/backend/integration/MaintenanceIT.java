package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;

import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.common.json.JsonUtils;
import java.net.URI;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFilePermissions;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.Statement;
import java.util.*;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.postgresql.PostgreSQLContainer;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.CreateBucketRequest;
import software.amazon.awssdk.services.s3.model.GetObjectRequest;
import software.amazon.awssdk.services.s3.model.PutObjectRequest;
import tools.jackson.databind.JsonNode;

class MaintenanceIT extends BackendTestSupport {
  /**
   * 全新空目标PG容器，与源库和日常资源完全分离。
   */
  @Container
  static final PostgreSQLContainer TARGET_DATABASE =
      new PostgreSQLContainer(PGVECTOR_IMAGE)
          .withDatabaseName("restored_backend")
          .withUsername("restored_owner")
          .withPassword("isolated-target-only-password");

  /**
   * 恢复后重新登录使用的新Redis，不从备份导入任何旧会话。
   */
  @Container
  static final GenericContainer<?> TARGET_REDIS =
      new GenericContainer<>("redis:7.4.2-alpine")
          .withExposedPorts(6379)
          .waitingFor(Wait.forListeningPort());

  /**
   * 本方法独占的备份、包装器与无敏感输出日志。
   */
  @TempDir Path directory;

  private static S3Client storage() {
    return S3Client.builder()
        .endpointOverride(
            URI.create("http://" + OBJECTSTORE.getHost() + ":" + OBJECTSTORE.getMappedPort(8333)))
        .region(Region.US_EAST_1)
        .forcePathStyle(true)
        .credentialsProvider(
            StaticCredentialsProvider.create(
                AwsBasicCredentials.create(TEST_S3_ACCESS, TEST_S3_SECRET)))
        .build();
  }

  private static void startRestored(Map<String, String> target) throws Exception {
    Path log = Files.createTempFile("restored-jar-", ".log");
    ProcessBuilder builder =
        process("--server.port=0", "--server.address=127.0.0.1").redirectOutput(log.toFile());
    builder.environment().putAll(target);
    builder.environment().put("BACKEND_REDIS_HOST", TARGET_REDIS.getHost());
    builder.environment().put("BACKEND_REDIS_PORT", TARGET_REDIS.getMappedPort(6379).toString());
    application = builder.start();
    awaitReadiness(log);
  }

  @AfterEach
  void returnToSourceApplication() throws Exception {
    stop();
    start();
  }

  @Test
  void backupRejectsAnActiveSourceWriterWithoutPublishingAManifest() throws Exception {
    stop();
    Map<String, String> source = new HashMap<>(process().environment());
    source.put("JAVA_HOME", System.getProperty("java.home"));
    source.put("BACKEND_DATABASE_URL", POSTGRES.getJdbcUrl().split("\\?", 2)[0]);
    Path sourceTools =
        pgTools(
            "source-tools",
            POSTGRES.getContainerId(),
            POSTGRES.getUsername(),
            POSTGRES.getDatabaseName());
    Path blocked = directory.resolve("blocked");
    try (Connection writer = database()) {
      assertThat(writer.isClosed()).isFalse();
      assertThat(ops("backup", blocked, source, sourceTools)).isNotZero();
    }
    assertThat(blocked.resolve("manifest.sha256")).doesNotExist();
  }

  @Test
  void realJointBackupRestoresOnlyIntoEmptyTargetsAndPreservesHistoricalPrivateBytes()
      throws Exception {
    String token = login("features");
    byte[] historicalBytes =
        Base64.getDecoder()
            .decode(
                "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1sAAAAASUVORK5CYII=");
    AssetView image =
        JsonUtils.fromJson(
            uploadAsset(token, "history.png", "image/png", historicalBytes).toString(),
            AssetView.class);
    AssetView attached =
        JsonUtils.fromJson(
            uploadAsset(token, "attachment.txt", "text/plain", "linked bytes".getBytes())
                .toString(),
            AssetView.class);
    Map<String, Object> firstContent =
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
                        "assetImage",
                        "attrs",
                        Map.of(
                            "blockId",
                            "old-image",
                            "assetId",
                            image.id(),
                            "filename",
                            image.fileName(),
                            "mimeType",
                            image.contentType(),
                            "size",
                            image.size())))));
    HttpResponse<String> creation =
        request(
            "POST", "/api/v1/documents", token, Map.of("title", "恢复演练", "content", firstContent));
    assertThat(creation.statusCode()).isEqualTo(201);
    JsonNode document = responseData(creation);
    String id = document.get("id").asString();
    Map<String, Object> currentContent =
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
                        Map.of("blockId", "current-paragraph"),
                        "content",
                        List.of(Map.of("type", "text", "text", "联合恢复后的真实正文"))))));
    assertThat(
            request(
                    "PUT",
                    "/api/v1/documents/" + id,
                    token,
                    Map.of("baseRevision", 1, "title", "恢复演练", "content", currentContent))
                .statusCode())
        .isEqualTo(200);
    assertThat(
            request(
                    "POST",
                    "/api/v1/documents/" + id + "/attachments",
                    token,
                    Map.of("assetId", attached.id()))
                .statusCode())
        .isEqualTo(200);
    String orphan = UUID.randomUUID().toString();
    byte[] orphanBytes = {0, -1, 17};
    String targetBucket = "restore-" + UUID.randomUUID();
    try (S3Client storage = storage()) {
      storage.putObject(
          PutObjectRequest.builder()
              .bucket("backend-integration")
              .key(orphan)
              .ifNoneMatch("*")
              .build(),
          RequestBody.fromBytes(orphanBytes));
      storage.createBucket(CreateBucketRequest.builder().bucket(targetBucket).build());
    }
    // 停止真正的JAR写端，再备份；只读连接护栏也会拒绝仍有客户端的源库。
    stop();
    Map<String, String> source = new HashMap<>(process().environment());
    source.put("JAVA_HOME", System.getProperty("java.home"));
    // Testcontainers的loggerLevel只是测试驱动选项，维护协议只接收数据库位置及显式TLS参数。
    source.put("BACKEND_DATABASE_URL", POSTGRES.getJdbcUrl().split("\\?", 2)[0]);
    Path sourceTools =
        pgTools(
            "source-tools",
            POSTGRES.getContainerId(),
            POSTGRES.getUsername(),
            POSTGRES.getDatabaseName());
    Path backup = directory.resolve("backup");
    assertThat(ops("backup", backup, source, sourceTools)).isZero();
    JsonNode manifest = JSON.readTree(Files.readString(backup.resolve("manifest.json")));
    assertThat(manifest.get("objects").size()).isEqualTo(3);
    assertThat(Files.getPosixFilePermissions(backup.resolve("database.dump")))
        .isEqualTo(PosixFilePermissions.fromString("rw-------"));
    Map<String, String> target = new HashMap<>(source);
    target.put("BACKEND_DATABASE_URL", TARGET_DATABASE.getJdbcUrl().split("\\?", 2)[0]);
    target.put("BACKEND_DATABASE_USER", TARGET_DATABASE.getUsername());
    target.put("BACKEND_DATABASE_PASSWORD", TARGET_DATABASE.getPassword());
    target.put("BACKEND_ASSET_BUCKET", targetBucket);
    Path targetTools =
        pgTools(
            "target-tools",
            TARGET_DATABASE.getContainerId(),
            TARGET_DATABASE.getUsername(),
            TARGET_DATABASE.getDatabaseName());
    // 正式归档恢复前不初始化或迁移目标，直接调用pg_restore，再恢复原始对象键和字节。
    assertThat(ops("restore", backup, target, targetTools)).isZero();
    try (Connection connection =
            DriverManager.getConnection(
                TARGET_DATABASE.getJdbcUrl(),
                TARGET_DATABASE.getUsername(),
                TARGET_DATABASE.getPassword());
        Statement query = connection.createStatement();
        ResultSet result = query.executeQuery("SELECT count(*) FROM knowledge_document_versions")) {
      result.next();
      assertThat(result.getLong(1)).isEqualTo(2);
    }
    try (S3Client storage = storage()) {
      assertThat(
              storage
                  .getObjectAsBytes(
                      GetObjectRequest.builder().bucket(targetBucket).key(orphan).build())
                  .asByteArray())
          .isEqualTo(orphanBytes);
    }
    // 只有恢复全部成功后才启动正常JAR迁移/校验，新Redis中的旧令牌无效，必须重新登录。
    startRestored(target);
    assertThat(request("GET", "/api/v1/documents/" + id, token, null).statusCode()).isEqualTo(401);
    String restoredToken = login("features");
    JsonNode restored =
        responseData(request("GET", "/api/v1/documents/" + id, restoredToken, null));
    assertThat(restored.get("revision").asLong()).isEqualTo(2);
    assertThat(restored.get("content").toString()).contains("联合恢复后的真实正文");
    JsonNode historical =
        responseData(
            request("GET", "/api/v1/documents/" + id + "/versions/1", restoredToken, null));
    assertThat(historical.get("content").toString()).contains(image.id());
    assertThat(
            responseData(
                    request("GET", "/api/v1/documents/" + id + "/attachments", restoredToken, null))
                .get(0)
                .get("id")
                .asString())
        .isEqualTo(attached.id());
    HttpRequest download =
        buildRequest("GET", "/api/v1/assets/" + image.id() + "/content", restoredToken, null);
    assertThat(HTTP.send(download, HttpResponse.BodyHandlers.ofByteArray()).body())
        .isEqualTo(historicalBytes);
    stop();
    // 已恢复的非空目标不能再次覆盖，源归档损坏也不能触发任何恢复写入。
    assertThat(ops("restore", backup, target, targetTools)).isNotZero();
    Path object = backup.resolve(manifest.get("objects").get(0).get("file").asString());
    Files.write(object, new byte[] {1, 2, 3});
    assertThat(ops("restore", backup, target, targetTools)).isNotZero();
    try (Connection connection =
            DriverManager.getConnection(
                TARGET_DATABASE.getJdbcUrl(),
                TARGET_DATABASE.getUsername(),
                TARGET_DATABASE.getPassword());
        Statement query = connection.createStatement();
        ResultSet result =
            query.executeQuery(
                "SELECT revision FROM knowledge_documents WHERE id = '" + id + "'")) {
      result.next();
      assertThat(result.getLong(1)).isEqualTo(2);
    }
  }

  @Test
  void restoreSucceedsIntoNonSuperuserDatabaseWithPreinstalledVectorExtension() throws Exception {
    stop();
    String nonSuperUser = "restored_app_role";
    String nonSuperPass = "non-super-isolated-password";
    String nonSuperDb = "restored_nonsuper_vector";
    try (Connection superConn =
            DriverManager.getConnection(
                TARGET_DATABASE.getJdbcUrl(),
                TARGET_DATABASE.getUsername(),
                TARGET_DATABASE.getPassword());
        Statement stmt = superConn.createStatement()) {
      stmt.execute(
          "CREATE ROLE " + nonSuperUser + " LOGIN NOSUPERUSER PASSWORD '" + nonSuperPass + "'");
      stmt.execute("CREATE DATABASE " + nonSuperDb + " OWNER " + nonSuperUser);
    }
    String baseJdbc = TARGET_DATABASE.getJdbcUrl().split("\\?", 2)[0];
    String nonSuperJdbc = baseJdbc.substring(0, baseJdbc.lastIndexOf('/') + 1) + nonSuperDb;
    try (Connection superDbConn =
            DriverManager.getConnection(
                nonSuperJdbc, TARGET_DATABASE.getUsername(), TARGET_DATABASE.getPassword());
        Statement stmt = superDbConn.createStatement()) {
      stmt.execute("CREATE EXTENSION IF NOT EXISTS vector");
      stmt.execute("CREATE EXTENSION IF NOT EXISTS pg_trgm");
    }
    String targetBucket = "restore-nonsuper-" + UUID.randomUUID();
    try (S3Client storage = storage()) {
      storage.createBucket(CreateBucketRequest.builder().bucket(targetBucket).build());
    }
    Map<String, String> source = new HashMap<>(process().environment());
    source.put("JAVA_HOME", System.getProperty("java.home"));
    source.put("BACKEND_DATABASE_URL", POSTGRES.getJdbcUrl().split("\\?", 2)[0]);
    Path sourceTools =
        pgTools(
            "nonsuper-source-tools",
            POSTGRES.getContainerId(),
            POSTGRES.getUsername(),
            POSTGRES.getDatabaseName());
    Path backup = directory.resolve("nonsuper-backup");
    assertThat(ops("backup", backup, source, sourceTools)).isZero();

    Map<String, String> target = new HashMap<>(source);
    target.put("BACKEND_DATABASE_URL", nonSuperJdbc);
    target.put("BACKEND_DATABASE_USER", nonSuperUser);
    target.put("BACKEND_DATABASE_PASSWORD", nonSuperPass);
    target.put("BACKEND_ASSET_BUCKET", targetBucket);
    Path targetTools =
        pgTools(
            "nonsuper-target-tools", TARGET_DATABASE.getContainerId(), nonSuperUser, nonSuperDb);
    assertThat(ops("restore", backup, target, targetTools)).isZero();

    try (Connection appConn =
            DriverManager.getConnection(nonSuperJdbc, nonSuperUser, nonSuperPass);
        Statement stmt = appConn.createStatement();
        ResultSet rs =
            stmt.executeQuery(
                "SELECT to_regclass('public.agent_embedding_settings') IS NOT NULL"
                    + " AND to_regclass('public.agent_memory_embeddings') IS NOT NULL"
                    + " AND to_regclass('public.agent_episode_embeddings') IS NOT NULL")) {
      rs.next();
      assertThat(rs.getBoolean(1)).isTrue();
    }
  }

  private Path pgTools(String name, String container, String user, String database)
      throws Exception {
    Path tools = Files.createDirectory(directory.resolve(name));
    for (String tool : List.of("pg_dump", "pg_restore")) {
      Path file = tools.resolve(tool);
      String command =
          "#!/bin/sh\nexec docker exec -i "
              + container
              + " "
              + tool
              + " --username="
              + user
              + ("pg_dump".equals(tool) ? " --dbname=" + database : "")
              + " \"$@\"\n";
      Files.writeString(file, command);
      Files.setPosixFilePermissions(file, PosixFilePermissions.fromString("rwx------"));
    }
    return tools;
  }

  private int ops(String action, Path backup, Map<String, String> environment, Path tools)
      throws Exception {
    Path log = Files.createTempFile(directory, "maintenance-", ".log");
    ProcessBuilder builder =
        new ProcessBuilder(
                "python3",
                "../scripts/ops/maintenance.py",
                action,
                "--jar",
                "target/donts-backend.jar",
                "--directory",
                backup.toString(),
                "--pg-bin-dir",
                tools.toString(),
                "--writers-stopped")
            .redirectErrorStream(true)
            .redirectOutput(log.toFile());
    builder.environment().clear();
    builder.environment().putAll(environment);
    Process child = builder.start();
    try {
      assertThat(child.waitFor(180, TimeUnit.SECONDS))
          .as("maintenance deadline; see %s", log)
          .isTrue();
      String output = Files.readString(log);
      assertThat(output)
          .doesNotContain(
              POSTGRES.getPassword(), TARGET_DATABASE.getPassword(), TEST_S3_SECRET, TEST_PASSWORD);
      return child.exitValue();
    } finally {
      if (child.isAlive()) {
        child.destroyForcibly();
        child.waitFor();
      }
    }
  }
}
