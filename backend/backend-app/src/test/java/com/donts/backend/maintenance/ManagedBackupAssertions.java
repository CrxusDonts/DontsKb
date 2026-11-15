package com.donts.backend.maintenance;

import static org.assertj.core.api.Assertions.*;

import java.nio.file.*;
import java.util.*;
import java.util.concurrent.TimeUnit;
import software.amazon.awssdk.services.s3.S3Client;

/** 专用数据库测试的真实pg_dump与S3备份核验；不操作日常数据。 */
public final class ManagedBackupAssertions {
  private ManagedBackupAssertions() {}

  public static void verify(S3Client storage, String bucket, String expectedKey) throws Exception {
    Map<String, String> env = new HashMap<>();
    env.put("BACKEND_DATABASE_URL", System.getenv("TEST_DATABASE_URL"));
    env.put("BACKEND_DATABASE_USER", System.getenv("TEST_DATABASE_USER"));
    env.put("BACKEND_DATABASE_PASSWORD", System.getenv("TEST_DATABASE_PASSWORD"));
    var expected = MaintenanceDatabase.inspect(env, false);
    assertThat(expected.keySet()).containsExactly(expectedKey);
    String container = Objects.requireNonNull(System.getenv("TEST_POSTGRES_CONTAINER_ID"));
    String run = Objects.requireNonNull(System.getenv("TEST_RUN_ID"));
    assertThat(container).matches("[0-9a-f]{64}");
    Process inspect =
        new ProcessBuilder(
                "docker",
                "inspect",
                "--format",
                "{{index .Config.Labels \"com.donts.client-test\"}}",
                container)
            .start();
    assertThat(inspect.waitFor(10, TimeUnit.SECONDS)).isTrue();
    assertThat(new String(inspect.getInputStream().readAllBytes()).strip()).isEqualTo(run);
    Path directory = Files.createTempDirectory("managed-backup-");
    try {
      Path dump = directory.resolve("database.dump");
      Process process =
          new ProcessBuilder(
                  "docker",
                  "exec",
                  container,
                  "pg_dump",
                  "-U",
                  "sandbox_test",
                  "--format=custom",
                  "--no-owner",
                  "agent_sandbox_test_" + run)
              .redirectOutput(dump.toFile())
              .redirectError(directory.resolve("dump.log").toFile())
              .start();
      assertThat(process.waitFor(30, TimeUnit.SECONDS)).isTrue();
      assertThat(process.exitValue()).isZero();
      var manifest = new BackupArchive(storage, bucket).backup(directory, expected);
      assertThat(manifest.objects()).hasSize(1);
      assertThat(manifest.objects().getFirst().key()).isEqualTo(expectedKey);
    } finally {
      try (var paths = Files.walk(directory)) {
        for (Path file : paths.sorted(Comparator.reverseOrder()).toList()) {
          Files.delete(file);
        }
      }
    }
  }
}
