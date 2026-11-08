package com.donts.backend.maintenance;

import com.donts.backend.maintenance.archive.model.ExpectedBackupObject;
import java.io.IOException;
import java.net.URI;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.SQLException;
import java.time.Duration;
import java.util.Map;
import java.util.Set;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.core.client.config.ClientOverrideConfiguration;
import software.amazon.awssdk.http.urlconnection.UrlConnectionHttpClient;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.retries.StandardRetryStrategy;
import software.amazon.awssdk.services.s3.S3Client;

/**
 * PropertiesLauncher纯工具入口；不创建Spring上下文、不运行Flyway、不使用默认连接或凭据链。
 */
@Slf4j
@NoArgsConstructor(access = AccessLevel.PRIVATE)
public final class MaintenanceMain {
  /**
   * 参数形状或动作不属于本工具公开命令时使用的固定失败码。
   */
  private static final String INVALID_COMMAND = "invalid_maintenance_command";

  /**
   * 只检查空恢复目标，不写入数据库或对象的维护命令。
   */
  private static final String CHECK_TARGET = "check-target";

  /**
   * 只允许输出这些固定业务失败码，底层异常消息可能含端点或凭据而不能回显。
   */
  private static final Set<String> SAFE_FAILURES =
      Set.of(
          "archive_integrity",
          "object_integrity",
          "metadata_integrity",
          "object_listing_incomplete",
          "object_listing_duplicate",
          "target_bucket_not_empty",
          "restored_object_integrity",
          "invalid_database_configuration",
          "missing_explicit_configuration",
          "database_has_other_clients",
          "target_database_not_empty",
          "source_not_initialized_backend",
          "writers_must_be_stopped",
          INVALID_COMMAND);

  public static void main(String[] arguments) {
    try {
      execute(arguments, System.getenv());
      log.info("maintenance_completed");
    } catch (Exception failure) {
      String code =
          failure.getMessage() != null && SAFE_FAILURES.contains(failure.getMessage())
              ? failure.getMessage()
              : "maintenance_failed";
      log.error("{}", code);
      System.exit(1);
    }
  }

  static void execute(String[] arguments, Map<String, String> environment)
      throws IOException, SQLException {
    if (arguments.length != 2) throw new IllegalStateException(INVALID_COMMAND);
    String action = arguments[0];
    Path directory = Path.of(arguments[1]);
    if ("verify".equals(action)) {
      BackupArchive.verify(directory);
      return;
    }
    if (!"1".equals(environment.get("BACKEND_MAINTENANCE_WRITERS_STOPPED")))
      throw new IllegalStateException("writers_must_be_stopped");
    if (!Set.of("check-source", CHECK_TARGET, "backup-objects", "restore-objects").contains(action))
      throw new IllegalStateException(INVALID_COMMAND);
    if ("check-source".equals(action)) {
      MaintenanceDatabase.inspect(environment, false);
      return;
    }
    Map<String, ExpectedBackupObject> expected =
        MaintenanceDatabase.inspect(environment, CHECK_TARGET.equals(action));
    URI endpoint = URI.create(MaintenanceDatabase.required(environment, "BACKEND_ASSET_ENDPOINT"));
    if (!Set.of("http", "https").contains(endpoint.getScheme())
        || endpoint.getHost() == null
        || endpoint.getUserInfo() != null
        || endpoint.getQuery() != null
        || endpoint.getFragment() != null)
      throw new IllegalStateException("missing_explicit_configuration");
    Region region = Region.of(MaintenanceDatabase.required(environment, "BACKEND_ASSET_REGION"));
    String accessKey = MaintenanceDatabase.required(environment, "BACKEND_ASSET_ACCESS_KEY");
    String secretKey = MaintenanceDatabase.required(environment, "BACKEND_ASSET_SECRET_KEY");
    AwsBasicCredentials credentials = AwsBasicCredentials.create(accessKey, secretKey);
    StaticCredentialsProvider credentialsProvider = StaticCredentialsProvider.create(credentials);
    UrlConnectionHttpClient.Builder httpClientBuilder =
        UrlConnectionHttpClient.builder()
            .connectionTimeout(Duration.ofSeconds(5))
            .socketTimeout(Duration.ofSeconds(60));
    StandardRetryStrategy retryStrategy = StandardRetryStrategy.builder().maxAttempts(1).build();
    ClientOverrideConfiguration overrideConfiguration =
        ClientOverrideConfiguration.builder()
            .apiCallTimeout(Duration.ofMinutes(5))
            .apiCallAttemptTimeout(Duration.ofMinutes(5))
            .retryStrategy(retryStrategy)
            .build();
    try (S3Client client =
        S3Client.builder()
            .endpointOverride(endpoint)
            .region(region)
            .forcePathStyle(true)
            .credentialsProvider(credentialsProvider)
            .httpClientBuilder(httpClientBuilder)
            .overrideConfiguration(overrideConfiguration)
            .build()) {
      BackupArchive archive =
          new BackupArchive(
              client, MaintenanceDatabase.required(environment, "BACKEND_ASSET_BUCKET"));
      switch (action) {
        case CHECK_TARGET -> archive.requireEmptyBucket();
        case "backup-objects" -> {
          archive.backup(directory, expected);
          try {
            MaintenanceDatabase.inspect(environment, false);
          } catch (Exception failure) {
            Files.deleteIfExists(directory.resolve("manifest.sha256"));
            throw failure;
          }
        }
        case "restore-objects" -> {
          archive.restore(directory, expected);
          MaintenanceDatabase.inspect(environment, false);
        }
        default -> throw new IllegalStateException(INVALID_COMMAND);
      }
    }
  }
}
