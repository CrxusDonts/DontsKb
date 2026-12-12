package com.donts.backend.integration;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.asset.api.TemporaryAssetState;
import com.donts.backend.asset.api.placement.*;
import com.donts.backend.asset.application.*;
import com.donts.backend.asset.domain.model.*;
import com.donts.backend.asset.domain.repository.EphemeralObjects;
import com.donts.backend.asset.domain.storage.PresignedReadStorage;
import com.donts.backend.asset.infrastructure.persistence.ephemeral.*;
import com.donts.backend.asset.infrastructure.persistence.metadata.*;
import com.donts.backend.asset.infrastructure.persistence.uploadrequest.*;
import com.donts.backend.asset.infrastructure.storage.S3ObjectStorage;
import java.net.URI;
import java.sql.*;
import java.time.*;
import java.util.*;
import javax.sql.DataSource;
import org.apache.ibatis.mapping.Environment;
import org.apache.ibatis.session.*;
import org.apache.ibatis.transaction.jdbc.JdbcTransactionFactory;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.support.StaticListableBeanFactory;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import software.amazon.awssdk.auth.credentials.*;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.*;

@EnabledIfEnvironmentVariable(
    named = "TEST_DATABASE_URL",
    matches = "jdbc:postgresql://127\\.0\\.0\\.1:[0-9]+/agent_sandbox_test_[a-f0-9]+")
class ManagedAssetPersistenceTest {
  static final String OWNER = "00000000-0000-4000-8000-000000000011";

  @Test
  void restartReclaimsAnOrphanRunUploadAfterItsSevenDayDeadline() throws Exception {
    // V1 显式写入 public。另建同一专用测试容器内的空库，避免影响备份用例的全库断言。
    String url = System.getenv("TEST_DATABASE_URL");
    String user = System.getenv("TEST_DATABASE_USER");
    String password = System.getenv("TEST_DATABASE_PASSWORD");
    String database = "agent_sandbox_test_" + UUID.randomUUID().toString().replace("-", "");
    try (Connection admin = DriverManager.getConnection(url, user, password);
        Statement sql = admin.createStatement()) {
      sql.execute("CREATE DATABASE " + database);
    }
    DataSource source =
        new DriverManagerDataSource(
            url.substring(0, url.lastIndexOf('/') + 1) + database, user, password);
    Flyway.configure()
        .dataSource(source)
        .cleanDisabled(true)
        .locations("classpath:db/migration")
        .load()
        .migrate();
    String owner = UUID.randomUUID().toString();
    try (Connection c = source.getConnection();
        PreparedStatement s =
            c.prepareStatement(
                "INSERT INTO identity_accounts(id,username,password_hash) VALUES(?,?,'fixture-unused')")) {
      s.setString(1, owner);
      s.setString(2, "orphan_" + owner);
      s.executeUpdate();
    }
    var config =
        new Configuration(new Environment("isolated", new JdbcTransactionFactory(), source));
    config.setMapUnderscoreToCamelCase(true);
    config.setArgNameBasedConstructorAutoMapping(true);
    config.addMapper(AssetMapper.class);
    config.addMapper(AssetUploadMapper.class);
    config.addMapper(EphemeralMapper.class);
    var sessions = new SqlSessionFactoryBuilder().build(config);
    var credentials =
        StaticCredentialsProvider.create(
            AwsBasicCredentials.create(
                System.getenv("TEST_ASSET_ACCESS_KEY"), System.getenv("TEST_ASSET_SECRET_KEY")));
    try (S3Client client =
            S3Client.builder()
                .endpointOverride(URI.create(System.getenv("TEST_ASSET_ENDPOINT")))
                .region(Region.US_EAST_1)
                .forcePathStyle(true)
                .credentialsProvider(credentials)
                .build();
        SqlSession session = sessions.openSession(true)) {
      String bucket = "orphan-" + UUID.randomUUID();
      client.createBucket(CreateBucketRequest.builder().bucket(bucket).build());
      var storage = new S3ObjectStorage(client, bucket);
      var requests = new MybatisAssetUploadRequests(session.getMapper(AssetUploadMapper.class));
      var ledger = new MybatisEphemeralObjects(session.getMapper(EphemeralMapper.class));
      var permanent =
          new MybatisAssets(
              session.getMapper(AssetMapper.class), (ignoredOwner, ignoredId) -> false);
      Instant created = Instant.now();
      var published =
          new IdempotentAssetUploads(
                  permanent, storage, requests, Clock.fixed(created, ZoneOffset.UTC))
              .uploadOnce(
                  owner,
                  UUID.randomUUID().toString(),
                  new ArtifactFilePlacement(
                      UUID.randomUUID().toString(), 1, ArtifactFileArea.SOURCE, "main.py"),
                  "main.py",
                  "text/plain",
                  new byte[] {9});
      var failingLedger = mock(EphemeralObjects.class);
      when(failingLedger.find(anyString(), anyString())).thenReturn(Optional.empty());
      doThrow(new IllegalStateException("metadata unavailable after PUT"))
          .when(failingLedger)
          .publish(any());
      String operation = UUID.randomUUID().toString();
      var placement =
          new TaskFilePlacement(
              UUID.randomUUID().toString(),
              UUID.randomUUID().toString(),
              TaskFileArea.RUNS,
              UUID.randomUUID().toString(),
              "execution.json");
      var beforeCrash =
          new TemporaryAssets(
              failingLedger,
              requests,
              storage,
              Clock.fixed(created, ZoneOffset.UTC),
              new StaticListableBeanFactory().getBeanProvider(PresignedReadStorage.class));
      assertThatThrownBy(
              () ->
                  beforeCrash.putTemporary(
                      owner,
                      operation,
                      placement,
                      "execution.json",
                      "application/json",
                      new byte[] {1, 2}))
          .isInstanceOf(IllegalStateException.class);
      Asset original = requests.find(owner, operation).orElseThrow();
      assertThat(storage.exists(original.objectKey())).isTrue();
      assertThat(ledger.find(owner, original.id())).isEmpty();
      var restarted =
          new TemporaryAssets(
              ledger,
              requests,
              storage,
              Clock.fixed(created.plus(Duration.ofDays(8)), ZoneOffset.UTC),
              new StaticListableBeanFactory().getBeanProvider(PresignedReadStorage.class));
      restarted.expireDue();
      assertThat(storage.exists(original.objectKey())).isFalse();
      assertThat(ledger.find(owner, original.id()).orElseThrow().state())
          .isEqualTo(TemporaryAssetState.EXPIRED);
      assertThat(permanent.findOwned(owner, published.id())).isPresent();
      assertThat(
              storage.exists(permanent.findOwned(owner, published.id()).orElseThrow().objectKey()))
          .isTrue();
      assertThat(permanent.findOwned(owner, original.id())).isEmpty();
    }
  }

  @Test
  void longKeysTemporaryExpirationAndRealObjectBytes() throws Exception {
    DataSource source =
        new DriverManagerDataSource(
            System.getenv("TEST_DATABASE_URL"),
            System.getenv("TEST_DATABASE_USER"),
            System.getenv("TEST_DATABASE_PASSWORD"));
    var migrations =
        Flyway.configure()
            .dataSource(source)
            .cleanDisabled(true)
            .locations("classpath:db/migration");
    if (System.getenv("SANDBOX_TEST_SCHEMA_TARGET") != null) {
      migrations.target(System.getenv("SANDBOX_TEST_SCHEMA_TARGET"));
    }
    migrations.load().migrate();
    try (Connection c = source.getConnection();
        Statement s = c.createStatement()) {
      s.execute(
          "INSERT INTO identity_accounts(id,username,password_hash) VALUES('"
              + OWNER
              + "','managed_test','fixture-unused')");
    }
    var config =
        new Configuration(new Environment("isolated", new JdbcTransactionFactory(), source));
    config.setMapUnderscoreToCamelCase(true);
    config.setArgNameBasedConstructorAutoMapping(true);
    config.addMapper(AssetMapper.class);
    config.addMapper(AssetUploadMapper.class);
    config.addMapper(EphemeralMapper.class);
    SqlSessionFactory sessions = new SqlSessionFactoryBuilder().build(config);
    var credentials =
        StaticCredentialsProvider.create(
            AwsBasicCredentials.create(
                System.getenv("TEST_ASSET_ACCESS_KEY"), System.getenv("TEST_ASSET_SECRET_KEY")));
    String bucket = "managed-" + UUID.randomUUID();
    String expected;
    try (S3Client client =
        S3Client.builder()
            .endpointOverride(URI.create(System.getenv("TEST_ASSET_ENDPOINT")))
            .region(Region.US_EAST_1)
            .forcePathStyle(true)
            .credentialsProvider(credentials)
            .build()) {
      try (SqlSession session = sessions.openSession(true)) {
        client.createBucket(CreateBucketRequest.builder().bucket(bucket).build());
        var storage = new S3ObjectStorage(client, bucket);
        var requests = new MybatisAssetUploadRequests(session.getMapper(AssetUploadMapper.class));
        var assets =
            new MybatisAssets(
                session.getMapper(AssetMapper.class), (ignoredOwner, ignoredId) -> false);
        var uploads = new IdempotentAssetUploads(assets, storage, requests, Clock.systemUTC());
        String artifact = UUID.randomUUID().toString();
        String path = "folder/" + "p".repeat(210) + ".py";
        var placement = new ArtifactFilePlacement(artifact, 1, ArtifactFileArea.SOURCE, path);
        String operation = UUID.randomUUID().toString();
        byte[] bytes = "print('可复用')".getBytes(java.nio.charset.StandardCharsets.UTF_8);
        var permanent =
            uploads.uploadOnce(OWNER, operation, placement, "main.py", "text/plain", bytes);
        assertThat(uploads.uploadOnce(OWNER, operation, placement, "main.py", "text/plain", bytes))
            .isEqualTo(permanent);
        expected = "agent/" + OWNER + "/artifacts/" + artifact + "/versions/v1/source/" + path;
        assertThat(expected.length()).isGreaterThan(300);
        assertThat(
                client
                    .getObjectAsBytes(
                        GetObjectRequest.builder().bucket(bucket).key(expected).build())
                    .asByteArray())
            .isEqualTo(bytes);
        var ephemeral = new MybatisEphemeralObjects(session.getMapper(EphemeralMapper.class));
        var temporary =
            new TemporaryAssets(
                ephemeral,
                requests,
                storage,
                Clock.systemUTC(),
                new StaticListableBeanFactory().getBeanProvider(PresignedReadStorage.class));
        var tempPlace =
            new TaskFilePlacement(
                UUID.randomUUID().toString(),
                UUID.randomUUID().toString(),
                TaskFileArea.SNAPSHOTS,
                UUID.randomUUID().toString(),
                "workspace.tar");
        String tempOp = UUID.randomUUID().toString();
        var temp =
            temporary.putTemporary(
                OWNER,
                tempOp,
                tempPlace,
                "workspace.tar",
                "application/x-tar",
                new byte[] {1, 2, 3});
        assertThat(assets.findOwned(OWNER, temp.id())).isEmpty();
        temporary.expireTemporary(OWNER, UUID.randomUUID().toString(), temp.id());
        assertThat(ephemeral.find(OWNER, temp.id()).orElseThrow().state())
            .isEqualTo(TemporaryAssetState.EXPIRED);
        assertThat(storage.exists(AssetObjectKeys.key(OWNER, tempPlace))).isFalse();
        assertThat(
                temporary
                    .putTemporary(
                        OWNER,
                        tempOp,
                        tempPlace,
                        "workspace.tar",
                        "application/x-tar",
                        new byte[] {1, 2, 3})
                    .state())
            .isEqualTo("expired");
        assertThat(
                client
                    .listObjectsV2(
                        ListObjectsV2Request.builder()
                            .bucket(bucket)
                            .prefix("agent/" + OWNER + "/")
                            .build())
                    .contents())
            .extracting(S3Object::key)
            .containsExactly(expected);
        try (Connection c = source.getConnection();
            Statement s = c.createStatement();
            ResultSet r = s.executeQuery("SELECT count(*) FROM asset_placements")) {
          r.next();
          assertThat(r.getInt(1)).isEqualTo(1);
        }
      }
      com.donts.backend.maintenance.ManagedBackupAssertions.verify(client, bucket, expected);
    }
  }
}
