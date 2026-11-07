package com.donts.backend.maintenance;

import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.maintenance.archive.model.BackupFileDigest;
import com.donts.backend.maintenance.archive.model.BackupManifest;
import com.donts.backend.maintenance.archive.model.BackupObjectFile;
import com.donts.backend.maintenance.archive.model.ExpectedBackupObject;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.nio.file.attribute.PosixFilePermissions;
import java.security.DigestOutputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import lombok.RequiredArgsConstructor;
import software.amazon.awssdk.core.ResponseInputStream;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.GetObjectRequest;
import software.amazon.awssdk.services.s3.model.GetObjectResponse;
import software.amazon.awssdk.services.s3.model.ListObjectsV2Request;
import software.amazon.awssdk.services.s3.model.ListObjectsV2Response;
import software.amazon.awssdk.services.s3.model.PutObjectRequest;
import software.amazon.awssdk.services.s3.model.S3Object;

/**
 * 停写窗口内的完整桶归档；只新建本次文件和目标对象，不删除或覆盖远端数据。
 */
@RequiredArgsConstructor
final class BackupArchive {
  /**
   * 所有离线归档失败统一净化为固定错误码，不回显路径或原始内容。
   */
  private static final String ARCHIVE_INTEGRITY = "archive_integrity";

  /**
   * 本工具的固定数据库自定义归档文件。
   */
  private static final String DATABASE_FILE = "database.dump";

  /**
   * 完整对象和数据库摘要的固定清单文件。
   */
  private static final String MANIFEST_FILE = "manifest.json";

  /**
   * 清单原始字节的固定校验文件。
   */
  private static final String MANIFEST_CHECKSUM_FILE = "manifest.sha256";

  /**
   * 归档声明的后端协议标识。
   */
  private static final String APPLICATION_NAME = "donts-backend";

  /**
   * 显式凭据、单次尝试和固定超时的成熟S3客户端。
   */
  private final S3Client client;

  /**
   * 本次明确指定的完整私有桶，不推断历史前缀。
   */
  private final String bucket;

  BackupManifest backup(Path directory, Map<String, ExpectedBackupObject> expected)
      throws IOException {
    // dump已经在停写后由pg_dump生成；对象键永不直接用作本地路径。
    Path root = directory.toRealPath();
    BackupFileDigest database = digestFile(root, DATABASE_FILE);
    requireDump(root.resolve(DATABASE_FILE));
    Files.createDirectory(
        root.resolve("objects"),
        PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rwx------")));
    List<BackupObjectFile> objects = new ArrayList<>();
    String continuation = null;
    do {
      ListObjectsV2Response page =
          client.listObjectsV2(
              ListObjectsV2Request.builder()
                  .bucket(bucket)
                  .continuationToken(continuation)
                  .build());
      for (S3Object object : page.contents()) {
        String file = "objects/" + String.format(Locale.ROOT, "%08d", objects.size()) + ".bin";
        objects.add(downloadObject(root, object, file));
      }
      continuation = Boolean.TRUE.equals(page.isTruncated()) ? page.nextContinuationToken() : null;
      if (Boolean.TRUE.equals(page.isTruncated())
          && (continuation == null || continuation.isBlank()))
        throw new IllegalStateException("object_listing_incomplete");
    } while (continuation != null);
    validateMetadata(objects, expected);
    BackupManifest manifest =
        new BackupManifest(
            1, APPLICATION_NAME, Instant.now(), bucket, database, List.copyOf(objects));
    Path manifestFile = root.resolve(MANIFEST_FILE);
    createPrivateFile(manifestFile);
    Files.writeString(manifestFile, JsonUtils.toJson(manifest) + "\n", StandardOpenOption.WRITE);
    Path checksum = root.resolve(MANIFEST_CHECKSUM_FILE);
    createPrivateFile(checksum);
    Files.writeString(
        checksum, digestFile(root, MANIFEST_FILE).sha256() + "\n", StandardOpenOption.WRITE);
    return verify(root);
  }

  /**
   * 将单个对象下载到受控编号文件，并核对远端声明长度及实际摘要。
   */
  private BackupObjectFile downloadObject(Path root, S3Object object, String file)
      throws IOException {
    Path target = root.resolve(file);
    createPrivateFile(target);
    GetObjectRequest request = GetObjectRequest.builder().bucket(bucket).key(object.key()).build();
    GetObjectResponse response;
    long copied;
    try (ResponseInputStream<GetObjectResponse> source = client.getObject(request);
        OutputStream output = Files.newOutputStream(target, StandardOpenOption.WRITE)) {
      response = source.response();
      copied = source.transferTo(output);
    }
    if (object.size() == null
        || copied != object.size()
        || response.contentLength() == null
        || copied != response.contentLength()) throw new IllegalStateException("object_integrity");
    BackupFileDigest digest = digestFile(root, file);
    return new BackupObjectFile(
        object.key(),
        file,
        digest.size(),
        digest.sha256(),
        response.contentType() == null ? "application/octet-stream" : response.contentType());
  }

  static BackupManifest verify(Path directory) throws IOException {
    // 所有核验都保持离线；完整通过后，调用者才能检查或修改恢复目标。
    try {
      if (Files.isSymbolicLink(directory)
          || !Files.isDirectory(directory, LinkOption.NOFOLLOW_LINKS)) {
        throw new IllegalStateException(ARCHIVE_INTEGRITY);
      }
      Path root = directory.toRealPath();
      BackupManifest manifest = readManifest(root);
      validateManifestShape(manifest);
      verifyFileDigests(root, manifest);
      return manifest;
    } catch (IOException | RuntimeException _) {
      // 原始异常可能包含私有对象键、文件路径或数据内容，不携带cause或原消息。
      throw new IllegalStateException(ARCHIVE_INTEGRITY);
    }
  }

  /**
   * 先限制清单读取预算并验证原始字节摘要，再进行JSON解析。
   */
  private static BackupManifest readManifest(Path root) throws IOException {
    Path manifestFile = safeFile(root, MANIFEST_FILE);
    Path checksum = safeFile(root, MANIFEST_CHECKSUM_FILE);
    if (Files.size(manifestFile) > 64L * 1024 * 1024 || Files.size(checksum) > 128) {
      throw new IllegalStateException(ARCHIVE_INTEGRITY);
    }
    if (!digestFile(root, MANIFEST_FILE).sha256().equals(Files.readString(checksum).strip())) {
      throw new IllegalStateException(ARCHIVE_INTEGRITY);
    }
    return JsonUtils.fromJson(Files.readString(manifestFile), BackupManifest.class);
  }

  /**
   * 完整离线清单形状：协议头、固定数据库文件及不重复的对象键和编号文件。
   */
  private static void validateManifestShape(BackupManifest manifest) {
    if (manifest == null
        || manifest.version() != 1
        || !APPLICATION_NAME.equals(manifest.application())
        || manifest.createdAt() == null
        || manifest.sourceBucket() == null
        || manifest.sourceBucket().isBlank()
        || manifest.database() == null
        || !DATABASE_FILE.equals(manifest.database().file())
        || manifest.objects() == null) {
      throw new IllegalStateException(ARCHIVE_INTEGRITY);
    }
    Set<String> keys = new HashSet<>();
    Set<String> files = new HashSet<>();
    for (BackupObjectFile object : manifest.objects()) {
      if (object == null
          || object.key() == null
          || object.key().isEmpty()
          || object.file() == null
          || !object.file().matches("objects/\\d{8}\\.bin")
          || object.contentType() == null
          || !keys.add(object.key())
          || !files.add(object.file())) {
        throw new IllegalStateException(ARCHIVE_INTEGRITY);
      }
    }
  }

  /**
   * 逐一读取实际字节，核验数据库格式及清单内全部对象的长度与摘要。
   */
  private static void verifyFileDigests(Path root, BackupManifest manifest) throws IOException {
    if (!manifest.database().equals(digestFile(root, DATABASE_FILE))) {
      throw new IllegalStateException(ARCHIVE_INTEGRITY);
    }
    requireDump(root.resolve(DATABASE_FILE));
    for (BackupObjectFile object : manifest.objects()) {
      BackupFileDigest digest = digestFile(root, object.file());
      if (object.size() != digest.size() || !digest.sha256().equals(object.sha256())) {
        throw new IllegalStateException(ARCHIVE_INTEGRITY);
      }
    }
  }

  void requireEmptyBucket() {
    ListObjectsV2Response result =
        client.listObjectsV2(ListObjectsV2Request.builder().bucket(bucket).maxKeys(1).build());
    if (!result.contents().isEmpty() || Boolean.TRUE.equals(result.isTruncated()))
      throw new IllegalStateException("target_bucket_not_empty");
  }

  void restore(Path directory, Map<String, ExpectedBackupObject> expected) throws IOException {
    BackupManifest manifest = verify(directory);
    validateMetadata(manifest.objects(), expected);
    requireEmptyBucket();
    Path root = directory.toRealPath();
    for (BackupObjectFile object : manifest.objects()) {
      // 条件新建同时防止检查后出现的键碰撞，失败不删除既有或结果不明的对象。
      client.putObject(
          PutObjectRequest.builder()
              .bucket(bucket)
              .key(object.key())
              .contentLength(object.size())
              .contentType(object.contentType())
              .ifNoneMatch("*")
              .build(),
          RequestBody.fromFile(safeFile(root, object.file())));
      MessageDigest digest = sha256();
      long copied;
      try (ResponseInputStream<GetObjectResponse> source =
              client.getObject(
                  GetObjectRequest.builder().bucket(bucket).key(object.key()).build());
          DigestOutputStream verifier =
              new DigestOutputStream(OutputStream.nullOutputStream(), digest)) {
        copied = source.transferTo(verifier);
      }
      if (copied != object.size()
          || !HexFormat.of().formatHex(digest.digest()).equals(object.sha256()))
        throw new IllegalStateException("restored_object_integrity");
    }
  }

  private static void validateMetadata(
      List<BackupObjectFile> objects, Map<String, ExpectedBackupObject> expected) {
    Map<String, BackupObjectFile> byKey = new HashMap<>();
    for (BackupObjectFile object : objects)
      if (byKey.put(object.key(), object) != null)
        throw new IllegalStateException("object_listing_duplicate");
    for (Map.Entry<String, ExpectedBackupObject> entry : expected.entrySet()) {
      BackupObjectFile object = byKey.get(entry.getKey());
      if (object == null
          || object.size() != entry.getValue().size()
          || !object.sha256().equals(entry.getValue().sha256()))
        throw new IllegalStateException("metadata_integrity");
    }
  }

  private static Path safeFile(Path root, String file) throws IOException {
    Path path = root.resolve(file).normalize();
    if (!path.startsWith(root)
        || Files.isSymbolicLink(path)
        || !Files.isRegularFile(path, LinkOption.NOFOLLOW_LINKS)
        || !path.toRealPath().startsWith(root)) throw new IllegalStateException(ARCHIVE_INTEGRITY);
    return path;
  }

  private static void requireDump(Path path) throws IOException {
    try (InputStream source = Files.newInputStream(path)) {
      if (!Arrays.equals(source.readNBytes(5), new byte[] {80, 71, 68, 77, 80}))
        throw new IllegalStateException(ARCHIVE_INTEGRITY);
    }
  }

  private static BackupFileDigest digestFile(Path root, String file) throws IOException {
    Path path = safeFile(root, file);
    MessageDigest digest = sha256();
    long size;
    try (InputStream source = Files.newInputStream(path);
        DigestOutputStream verifier =
            new DigestOutputStream(OutputStream.nullOutputStream(), digest)) {
      size = source.transferTo(verifier);
    }
    return new BackupFileDigest(file, size, HexFormat.of().formatHex(digest.digest()));
  }

  private static MessageDigest sha256() {
    try {
      return MessageDigest.getInstance("SHA-256");
    } catch (NoSuchAlgorithmException _) {
      throw new IllegalStateException("sha256_unavailable");
    }
  }

  private static void createPrivateFile(Path path) throws IOException {
    Files.createFile(
        path, PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rw-------")));
  }
}
