package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

import com.donts.backend.asset.domain.model.Asset;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.time.Duration;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@Testcontainers
abstract class BackendTestSupport {
  /**
   * 兼容 pgvector 0.8.2 的专用 PostgreSQL 镜像定义。
   */
  protected static final DockerImageName PGVECTOR_IMAGE =
      DockerImageName.parse("pgvector/pgvector:0.8.2-pg17").asCompatibleSubstituteFor("postgres");

  /**
   * 本类专用的 PostgreSQL，不读取日常数据库连接。
   */
  @Container
  protected static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer(PGVECTOR_IMAGE);

  /**
   * 本类专用的 Redis，保存会话与登录限流状态。
   */
  @Container
  protected static final GenericContainer<?> REDIS =
      new GenericContainer<>("redis:7.4.2-alpine")
          .withExposedPorts(6379)
          .waitingFor(Wait.forListeningPort());

  /**
   * 仅用于隔离测试账号的固定密码，不能用作真实部署默认凭据。
   */
  protected static final String TEST_PASSWORD = "integration-only-password-2026";

  /**
   * 设置超时的 HTTP 客户端。
   */
  protected static final HttpClient HTTP =
      HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build();

  /**
   * HTTP 测试输入输出的 JSON 编解码器。
   */
  protected static final JsonMapper JSON = JsonMapper.builder().build();

  /**
   * 仅限隔离测试的 S3 接入标识，不作为开发或生产默认值。
   */
  protected static final String TEST_S3_ACCESS = "integration-access";

  /**
   * 仅限本类专用对象存储的测试凭据。
   */
  protected static final String TEST_S3_SECRET = "integration-secret-only-2026";

  /**
   * 测试专用的 S3 兼容服务和存储桶，结束后回收容器数据。
   */
  @Container
  protected static final GenericContainer<?> OBJECTSTORE =
      new GenericContainer<>("chrislusf/seaweedfs:4.52")
          .withCommand(
              "mini",
              "-dir=/data",
              "-s3.port=8333",
              "-webdav=false",
              "-admin.ui=false",
              "-s3.port.iceberg=0",
              "-s3.port.lance=0")
          .withEnv("AWS_ACCESS_KEY_ID", TEST_S3_ACCESS)
          .withEnv("AWS_SECRET_ACCESS_KEY", TEST_S3_SECRET)
          .withEnv("S3_BUCKET", "backend-integration")
          .withExposedPorts(8333)
          .waitingFor(Wait.forHttp("/healthz").forStatusCode(200));

  /**
   * 由本类启动并停止的应用进程。
   */
  protected static Process application;

  /**
   * 从实际启动日志中取得的随机本机 HTTP 地址。
   */
  protected static String origin;

  @BeforeAll
  static void startRealApplication() throws Exception {
    initialize("alice");
    initialize("bob");
    initialize("features");
    initialize("outsider");
    start();
  }

  @AfterAll
  static void stopRealApplication() throws Exception {
    stop();
  }

  protected static String login(String username) throws Exception {
    HttpResponse<String> response =
        request(
            "POST",
            "/api/v1/auth/login",
            null,
            Map.of("username", username, "password", TEST_PASSWORD));
    assertThat(response.statusCode()).isEqualTo(200);
    assertThat(response.headers().firstValue("set-cookie")).isEmpty();
    JsonNode payload = responseData(response);
    assertThat(Instant.parse(payload.get("expiresAt").asString())).isNotNull();
    assertThat(payload.get("user").get("username").asString()).isEqualTo(username);
    return payload.get("token").asString();
  }

  protected static Map<String, Object> input(String title, String text, Long baseRevision) {
    Map<String, Object> payload = new LinkedHashMap<>();
    payload.put("title", title);
    payload.put(
        "content",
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
                        Map.of("blockId", "paragraph-1"),
                        "content",
                        List.of(Map.of("type", "text", "text", text)))))));
    if (baseRevision != null) {
      payload.put("baseRevision", baseRevision);
    }
    return payload;
  }

  protected static HttpRequest buildRequest(String method, String path, String token, Object body) {
    HttpRequest.Builder builder =
        HttpRequest.newBuilder(URI.create(origin + path)).timeout(Duration.ofSeconds(15));
    if (token != null) {
      builder.header("Authorization", "Bearer " + token);
    }
    if (body == null) {
      builder.method(method, HttpRequest.BodyPublishers.noBody());
    } else {
      builder
          .header("Content-Type", "application/json")
          .method(method, HttpRequest.BodyPublishers.ofString(JSON.writeValueAsString(body)));
    }
    return builder.build();
  }

  protected static HttpResponse<String> request(
      String method, String path, String token, Object body) throws Exception {
    HttpResponse<String> response =
        HTTP.send(buildRequest(method, path, token, body), HttpResponse.BodyHandlers.ofString());
    if (path.startsWith("/api/")) {
      responseData(response);
    }
    return response;
  }

  protected static JsonNode uploadAsset(
      String token, String fileName, String mediaType, byte[] bytes) throws Exception {
    HttpResponse<String> response = uploadResponse(token, fileName, mediaType, bytes, false);
    assertThat(response.statusCode()).isEqualTo(201);
    return responseData(response);
  }

  protected static HttpResponse<String> uploadResponse(
      String token, String fileName, String mediaType, byte[] bytes, boolean extraField)
      throws Exception {
    Map<String, Object> input = new LinkedHashMap<>();
    input.put("operationId", UUID.randomUUID().toString());
    input.put("fileName", fileName);
    input.put("contentType", mediaType);
    input.put("size", bytes.length);
    input.put("sha256", Asset.sha256(bytes));
    if (extraField) {
      input.put("unexpected", true);
    }
    HttpResponse<String> prepared = request("POST", "/api/v1/assets/uploads", token, input);
    if (prepared.statusCode() != 201) {
      return prepared;
    }
    JsonNode ticket = responseData(prepared);
    if (ticket.path("status").asString().equals("pending")) {
      HttpRequest.Builder put =
          HttpRequest.newBuilder(URI.create(ticket.path("url").asString()))
              .timeout(Duration.ofSeconds(30));
      ticket
          .path("headers")
          .properties()
          .forEach(header -> put.header(header.getKey(), header.getValue().asString()));
      // 原始HTTP客户端只带签名头，绝不向S3发送应用Bearer。
      HttpResponse<String> stored =
          HTTP.send(
              put.PUT(HttpRequest.BodyPublishers.ofByteArray(bytes)).build(),
              HttpResponse.BodyHandlers.ofString());
      assertThat(stored.statusCode()).isIn(200, 201, 204, 412);
    }
    return request(
        "POST",
        "/api/v1/assets/uploads/" + ticket.path("asset").path("id").asString() + "/complete",
        token,
        null);
  }

  protected static JsonNode responseData(HttpResponse<String> response) throws Exception {
    JsonNode envelope = JSON.readTree(response.body());
    assertThat(envelope.isObject()).isTrue();
    assertThat(envelope.propertyNames()).containsExactlyInAnyOrder("code", "desc", "data");
    assertThat(envelope.get("code").isString()).isTrue();
    assertThat(envelope.get("desc").isString()).isTrue();
    if (response.statusCode() < 400) {
      assertThat(envelope.get("code").asString()).isEqualTo("success");
      assertThat(envelope.get("desc").asString()).isEqualTo("成功");
    } else {
      assertThat(envelope.get("code").asString()).isNotBlank().isNotEqualTo("success");
      assertThat(envelope.get("desc").asString()).isNotBlank();
      assertThat(envelope.get("data").isNull()).isTrue();
    }
    return envelope.get("data");
  }

  protected static Connection database() throws Exception {
    return DriverManager.getConnection(
        POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
  }

  protected static long countVersions(String id) throws Exception {
    try (Connection connection = database();
        PreparedStatement query =
            connection.prepareStatement(
                "SELECT count(*) FROM knowledge_document_versions WHERE document_id = ?")) {
      query.setString(1, id);
      try (ResultSet result = query.executeQuery()) {
        result.next();
        return result.getLong(1);
      }
    }
  }

  protected static ProcessBuilder process(String... arguments) {
    String java = Path.of(System.getProperty("java.home"), "bin", "java").toString();
    List<String> command =
        new ArrayList<>(
            List.of(
                java,
                "-jar",
                "target/donts-backend.jar",
                "--spring.config.location=classpath:/application.yaml"));
    command.addAll(List.of(arguments));
    ProcessBuilder builder = new ProcessBuilder(command).redirectErrorStream(true);
    // 先移除父进程配置来源，再显式设置本次容器连接；不能让日常库覆盖测试别名。
    builder.environment().clear();
    builder.environment().putAll(TestProcessEnvironment.inheritOsOnly(System.getenv()));
    builder.environment().put("BACKEND_DATABASE_URL", POSTGRES.getJdbcUrl());
    builder.environment().put("BACKEND_DATABASE_USER", POSTGRES.getUsername());
    builder.environment().put("BACKEND_DATABASE_PASSWORD", POSTGRES.getPassword());
    builder.environment().put("BACKEND_REDIS_PASSWORD", "");
    builder.environment().put("BACKEND_REDIS_HOST", REDIS.getHost());
    builder.environment().put("BACKEND_REDIS_PORT", REDIS.getMappedPort(6379).toString());
    builder.environment().put("BACKEND_ASSET_ENABLED", "true");
    builder
        .environment()
        .put(
            "BACKEND_ASSET_ENDPOINT",
            "http://" + OBJECTSTORE.getHost() + ":" + OBJECTSTORE.getMappedPort(8333));
    builder.environment().put("BACKEND_ASSET_REGION", "us-east-1");
    builder.environment().put("BACKEND_ASSET_BUCKET", "backend-integration");
    builder.environment().put("BACKEND_ASSET_ACCESS_KEY", TEST_S3_ACCESS);
    builder.environment().put("BACKEND_ASSET_SECRET_KEY", TEST_S3_SECRET);
    return builder;
  }

  protected static void initialize(String username) throws Exception {
    ProcessBuilder builder = process("--backend.initialize-user=" + username);
    builder.environment().put("BACKEND_INITIAL_PASSWORD", TEST_PASSWORD);
    Path log = Path.of("target", "initialize-" + username + "-" + UUID.randomUUID() + ".log");
    Process initializer = builder.redirectOutput(log.toFile()).start();
    try {
      assertThat(initializer.waitFor(60, TimeUnit.SECONDS)).isTrue();
      assertThat(initializer.exitValue()).as("Initialization failed; see %s", log).isZero();
    } finally {
      if (initializer.isAlive()) {
        initializer.destroyForcibly();
        initializer.waitFor();
      }
    }
  }

  protected static void start() throws Exception {
    Path log = Path.of("target", "backend-http.log");
    application =
        process("--server.port=0", "--server.address=127.0.0.1")
            .redirectOutput(log.toFile())
            .start();
    awaitReadiness(log);
  }

  /**
   * 以实际HTTP readiness判定进程就绪；启动失败立即终止，仅连接尚未建立时继续等待。
   */
  protected static void awaitReadiness(Path log) throws Exception {
    Pattern portPattern = Pattern.compile("Tomcat started on port (\\d+)");
    try {
      await("Backend readiness; see " + log)
          .atMost(Duration.ofSeconds(60))
          .pollInterval(Duration.ofMillis(100))
          .pollDelay(Duration.ZERO)
          .pollInSameThread()
          .until(
              () -> {
                if (!application.isAlive()) {
                  throw new IllegalStateException("Backend exited; see " + log);
                }
                Matcher port = portPattern.matcher(Files.readString(log));
                if (!port.find()) {
                  return false;
                }
                origin = "http://127.0.0.1:" + port.group(1);
                try {
                  return request("GET", "/health/ready", null, null).statusCode() == 200;
                } catch (IOException _) {
                  // Tomcat已公布端口但尚未接受连接，仍以真实readiness成功为准。
                  return false;
                }
              });
    } catch (Exception failure) {
      stop();
      throw failure;
    }
  }

  protected static void stop() throws Exception {
    if (application != null && application.isAlive()) {
      application.destroy();
      if (!application.waitFor(10, TimeUnit.SECONDS)) {
        application.destroyForcibly();
        application.waitFor();
      }
    }
  }
}
