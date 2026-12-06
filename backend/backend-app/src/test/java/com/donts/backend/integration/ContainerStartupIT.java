package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.UUID;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.Network;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.images.builder.ImageFromDockerfile;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@Testcontainers
class ContainerStartupIT {
  /**
   * 本次镜像验收专用的容器网络，不连接日常服务网络。
   */
  private static final Network NETWORK = Network.newNetwork();

  /**
   * 镜像应用使用的专用 PostgreSQL。
   */
  @Container
  private static final PostgreSQLContainer POSTGRES =
      new PostgreSQLContainer(
              DockerImageName.parse("pgvector/pgvector:0.8.2-pg17")
                  .asCompatibleSubstituteFor("postgres"))
          .withNetwork(NETWORK)
          .withNetworkAliases("postgres");

  /**
   * 镜像应用使用的专用 Redis。
   */
  @Container
  private static final GenericContainer<?> REDIS =
      new GenericContainer<>("redis:7.4.2-alpine")
          .withNetwork(NETWORK)
          .withNetworkAliases("redis")
          .withExposedPorts(6379);

  /**
   * 从本次已打包 JAR 和正式 Dockerfile 构建的临时镜像，结束后删除。
   */
  private static final ImageFromDockerfile IMAGE =
      new ImageFromDockerfile("donts-backend-test:" + UUID.randomUUID(), true)
          .withFileFromPath("Dockerfile", Path.of("..", "Dockerfile"))
          .withFileFromPath(
              "backend-app/target/donts-backend.jar", Path.of("target", "donts-backend.jar"));

  /**
   * 以非 root 用户运行的应用容器，仅连接测试专用中间件。
   */
  @Container
  private static final GenericContainer<?> BACKEND =
      new GenericContainer<>(IMAGE)
          .withNetwork(NETWORK)
          .dependsOn(POSTGRES, REDIS)
          .withExposedPorts(8080)
          .withEnv(
              "BACKEND_DATABASE_URL",
              "jdbc:postgresql://postgres:5432/" + POSTGRES.getDatabaseName())
          .withEnv("BACKEND_DATABASE_USER", POSTGRES.getUsername())
          .withEnv("BACKEND_DATABASE_PASSWORD", POSTGRES.getPassword())
          .withEnv("BACKEND_REDIS_HOST", "redis")
          .waitingFor(
              Wait.forHttp("/health/ready")
                  .forStatusCode(200)
                  .withStartupTimeout(Duration.ofSeconds(90)));

  @AfterAll
  static void cleanupOwnedNetwork() {
    BACKEND.stop();
    POSTGRES.stop();
    REDIS.stop();
    NETWORK.close();
  }

  @Test
  void packagedImageMigratesStartsAndConnectsToRealDependencies() throws Exception {
    String origin = "http://" + BACKEND.getHost() + ":" + BACKEND.getMappedPort(8080);
    HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build();
    HttpResponse<String> ready =
        http.send(
            HttpRequest.newBuilder(URI.create(origin + "/health/ready"))
                .timeout(Duration.ofSeconds(5))
                .GET()
                .build(),
            HttpResponse.BodyHandlers.ofString());
    assertThat(ready.statusCode()).isEqualTo(200);
    assertThat(ready.body()).isEqualTo("{\"status\":\"UP\"}");
    HttpResponse<String> login =
        http.send(
            HttpRequest.newBuilder(URI.create(origin + "/api/v1/auth/login"))
                .timeout(Duration.ofSeconds(5))
                .header("Content-Type", "application/json")
                .POST(
                    HttpRequest.BodyPublishers.ofString(
                        "{\"username\":\"nobody\",\"password\":\"integration-only\"}"))
                .build(),
            HttpResponse.BodyHandlers.ofString());
    assertThat(login.statusCode()).isEqualTo(401);
    JsonNode failure = JsonMapper.builder().build().readTree(login.body());
    assertThat(failure.propertyNames()).containsExactlyInAnyOrder("code", "desc", "data");
    assertThat(failure.get("code").asString()).isEqualTo("invalid_credentials");
    assertThat(failure.get("desc").isString()).isTrue();
    assertThat(failure.get("desc").asString()).isNotBlank();
    assertThat(failure.get("data").isNull()).isTrue();
    assertThat(BACKEND.execInContainer("id", "-u").getStdout().strip()).isEqualTo("10001");
    Files.writeString(Path.of("target", "container-startup.log"), BACKEND.getLogs());
  }
}
