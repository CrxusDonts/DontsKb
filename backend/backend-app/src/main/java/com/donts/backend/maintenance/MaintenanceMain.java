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
   * 维护流程全部完成时输出给外部运维脚本的固定成功事件名。
   */
  private static final String COMPLETED_EVENT = "maintenance_completed";

  /**
   * 外部运维脚本注入的停写窗口确认环境变量名。
   */
  private static final String WRITERS_STOPPED_ENV = "BACKEND_MAINTENANCE_WRITERS_STOPPED";

  /**
   * 停写窗口已确认的环境变量期望值。
   */
  private static final String WRITERS_STOPPED_FLAG = "1";

  /**
   * 对象存储服务端点配置键名。
   */
  private static final String ASSET_ENDPOINT_ENV = "BACKEND_ASSET_ENDPOINT";

  /**
   * 对象存储区域配置键名。
   */
  private static final String ASSET_REGION_ENV = "BACKEND_ASSET_REGION";

  /**
   * 对象存储访问密钥标识配置键名。
   */
  private static final String ASSET_ACCESS_KEY_ENV = "BACKEND_ASSET_ACCESS_KEY";

  /**
   * 对象存储私密密钥配置键名。
   */
  private static final String ASSET_SECRET_KEY_ENV = "BACKEND_ASSET_SECRET_KEY";

  /**
   * 对象存储桶名称配置键名。
   */
  private static final String ASSET_BUCKET_ENV = "BACKEND_ASSET_BUCKET";

  /**
   * 允许使用的对象存储访问协议集合。
   */
  private static final Set<String> ALLOWED_ENDPOINT_SCHEMES = Set.of("http", "https");

  public static void main(String[] arguments) {
    try {
      execute(arguments, System.getenv());
      log.info(COMPLETED_EVENT);
    } catch (Exception failure) {
      String code = MaintenanceFailureCode.sanitize(failure.getMessage());
      log.error("{}", code);
      System.exit(1);
    }
  }

  static void execute(String[] arguments, Map<String, String> environment)
      throws IOException, SQLException {
    if (arguments.length != 2) {
      throw MaintenanceFailureCode.INVALID_MAINTENANCE_COMMAND.exception();
    }
    MaintenanceCommand command = MaintenanceCommand.fromCode(arguments[0]);
    Path directory = Path.of(arguments[1]);
    if (command == MaintenanceCommand.VERIFY) {
      BackupArchive.verify(directory);
      return;
    }
    if (!WRITERS_STOPPED_FLAG.equals(environment.get(WRITERS_STOPPED_ENV))) {
      throw MaintenanceFailureCode.WRITERS_MUST_BE_STOPPED.exception();
    }
    if (command == MaintenanceCommand.CHECK_SOURCE) {
      MaintenanceDatabase.inspect(environment, false);
      return;
    }
    Map<String, ExpectedBackupObject> expected =
        MaintenanceDatabase.inspect(environment, command == MaintenanceCommand.CHECK_TARGET);
    URI endpoint = requireEndpoint(environment);
    try (S3Client client = createS3Client(endpoint, environment)) {
      BackupArchive archive =
          new BackupArchive(client, MaintenanceDatabase.required(environment, ASSET_BUCKET_ENV));
      switch (command) {
        case CHECK_TARGET -> archive.requireEmptyBucket();
        case BACKUP_OBJECTS -> {
          archive.backup(directory, expected);
          try {
            MaintenanceDatabase.inspect(environment, false);
          } catch (Exception failure) {
            Files.deleteIfExists(directory.resolve(BackupArchive.MANIFEST_CHECKSUM_FILE));
            throw failure;
          }
        }
        case RESTORE_OBJECTS -> {
          archive.restore(directory, expected);
          MaintenanceDatabase.inspect(environment, false);
        }
        default -> throw MaintenanceFailureCode.INVALID_MAINTENANCE_COMMAND.exception();
      }
    }
  }

  private static URI requireEndpoint(Map<String, String> environment) {
    URI endpoint = URI.create(MaintenanceDatabase.required(environment, ASSET_ENDPOINT_ENV));
    if (!ALLOWED_ENDPOINT_SCHEMES.contains(endpoint.getScheme())
        || endpoint.getHost() == null
        || endpoint.getUserInfo() != null
        || endpoint.getQuery() != null
        || endpoint.getFragment() != null) {
      throw MaintenanceFailureCode.MISSING_EXPLICIT_CONFIGURATION.exception();
    }
    return endpoint;
  }

  private static S3Client createS3Client(URI endpoint, Map<String, String> environment) {
    Region region = Region.of(MaintenanceDatabase.required(environment, ASSET_REGION_ENV));
    String accessKey = MaintenanceDatabase.required(environment, ASSET_ACCESS_KEY_ENV);
    String secretKey = MaintenanceDatabase.required(environment, ASSET_SECRET_KEY_ENV);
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
    return S3Client.builder()
        .endpointOverride(endpoint)
        .region(region)
        .forcePathStyle(true)
        .credentialsProvider(credentialsProvider)
        .httpClientBuilder(httpClientBuilder)
        .overrideConfiguration(overrideConfiguration)
        .build();
  }
}
