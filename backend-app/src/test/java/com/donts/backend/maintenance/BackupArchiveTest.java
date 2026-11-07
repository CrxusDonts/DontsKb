package com.donts.backend.maintenance;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.maintenance.archive.model.BackupFileDigest;
import com.donts.backend.maintenance.archive.model.BackupManifest;
import com.donts.backend.maintenance.archive.model.BackupObjectFile;
import com.donts.backend.maintenance.archive.model.ExpectedBackupObject;
import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import software.amazon.awssdk.core.ResponseInputStream;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.GetObjectRequest;
import software.amazon.awssdk.services.s3.model.GetObjectResponse;
import software.amazon.awssdk.services.s3.model.ListObjectsV2Request;
import software.amazon.awssdk.services.s3.model.ListObjectsV2Response;
import software.amazon.awssdk.services.s3.model.S3Object;

class BackupArchiveTest {
  /** 当前测试独占的归档目录，不触碰用户备份。 */
  @TempDir Path directory;

  @Test
  void backsUpEntireBucketIncludingUnreferencedObjectsAndVerifiesAllBytes() throws Exception {
    Files.write(directory.resolve("database.dump"), new byte[] {80, 71, 68, 77, 80, 1});
    S3Client client = mock(S3Client.class);
    when(client.listObjectsV2(any(ListObjectsV2Request.class)))
        .thenReturn(
            ListObjectsV2Response.builder()
                .contents(
                    S3Object.builder().key("private-key").size(3L).build(),
                    S3Object.builder().key("unreferenced-key").size(3L).build())
                .isTruncated(false)
                .build());
    when(client.getObject(any(GetObjectRequest.class)))
        .thenAnswer(
            invocation ->
                new ResponseInputStream<>(
                    GetObjectResponse.builder()
                        .contentLength(3L)
                        .contentType("application/octet-stream")
                        .build(),
                    new ByteArrayInputStream(new byte[] {0, -1, 42})));
    BackupArchive archive = new BackupArchive(client, "source-bucket");
    BackupManifest manifest = archive.backup(directory, Map.of());
    assertThat(manifest.objects()).hasSize(2);
    assertThat(manifest.objects())
        .extracting(BackupObjectFile::key)
        .containsExactly("private-key", "unreferenced-key");
    assertThat(BackupArchive.verify(directory)).isEqualTo(manifest);
    assertThat(Files.getPosixFilePermissions(directory.resolve("manifest.json"))).hasSize(2);
    Files.write(directory.resolve(manifest.objects().getFirst().file()), new byte[] {0, -1, 43});
    assertThatThrownBy(() -> BackupArchive.verify(directory))
        .hasMessageContaining("archive_integrity");
  }

  @Test
  void rejectsIncompleteArchiveAndNeverContactsRemoteRestoreTarget() throws Exception {
    S3Client client = mock(S3Client.class);
    Files.writeString(directory.resolve("manifest.json"), "{}");
    assertThatThrownBy(() -> new BackupArchive(client, "target").restore(directory, Map.of()))
        .hasMessageContaining("archive_integrity");
    verifyNoInteractions(client);
  }

  @Test
  void rejectsDuplicateObjectKeysInAChecksummedManifestBeforeContactingRestoreTarget()
      throws Exception {
    byte[] bytes = new byte[] {1, 2, 3};
    Files.createDirectory(directory.resolve("objects"));
    Files.write(directory.resolve("objects/00000000.bin"), bytes);
    Files.write(directory.resolve("objects/00000001.bin"), bytes);
    writeLocalManifest(
        List.of(
            new BackupObjectFile(
                "private-key", "objects/00000000.bin", 3, sha256(bytes), "text/plain"),
            new BackupObjectFile(
                "private-key", "objects/00000001.bin", 3, sha256(bytes), "text/plain")));
    S3Client client = mock(S3Client.class);

    assertThatThrownBy(() -> new BackupArchive(client, "target").restore(directory, Map.of()))
        .hasMessage("archive_integrity")
        .hasNoCause();
    verifyNoInteractions(client);
  }

  @Test
  void rejectsObjectDigestMismatchDespiteValidManifestChecksumBeforeContactingRestoreTarget()
      throws Exception {
    Files.createDirectory(directory.resolve("objects"));
    Files.write(directory.resolve("objects/00000000.bin"), new byte[] {1, 2, 3});
    writeLocalManifest(
        List.of(
            new BackupObjectFile(
                "private-key", "objects/00000000.bin", 3, "0".repeat(64), "text/plain")));
    S3Client client = mock(S3Client.class);

    assertThatThrownBy(() -> new BackupArchive(client, "target").restore(directory, Map.of()))
        .hasMessage("archive_integrity")
        .hasNoCause();
    verifyNoInteractions(client);
  }

  @Test
  void rejectsMissingOrCorruptMetadataObjectsBeforePublishingCompletion() throws Exception {
    Files.write(directory.resolve("database.dump"), new byte[] {80, 71, 68, 77, 80, 1});
    S3Client client = mock(S3Client.class);
    when(client.listObjectsV2(any(ListObjectsV2Request.class)))
        .thenReturn(ListObjectsV2Response.builder().contents(List.of()).isTruncated(false).build());
    assertThatThrownBy(
            () ->
                new BackupArchive(client, "source")
                    .backup(
                        directory, Map.of("missing", new ExpectedBackupObject(3, "0".repeat(64)))))
        .hasMessageContaining("metadata_integrity");
    assertThat(directory.resolve("manifest.sha256")).doesNotExist();
  }

  private void writeLocalManifest(List<BackupObjectFile> objects) throws Exception {
    byte[] database = new byte[] {80, 71, 68, 77, 80, 1};
    Files.write(directory.resolve("database.dump"), database);
    BackupManifest manifest =
        new BackupManifest(
            1,
            "donts-backend",
            Instant.parse("2026-11-07T00:00:00Z"),
            "source-bucket",
            new BackupFileDigest("database.dump", database.length, sha256(database)),
            objects);
    byte[] json = JsonUtils.toJson(manifest).getBytes(StandardCharsets.UTF_8);
    Files.write(directory.resolve("manifest.json"), json);
    Files.writeString(directory.resolve("manifest.sha256"), sha256(json));
  }

  private static String sha256(byte[] bytes) throws Exception {
    return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
  }
}
