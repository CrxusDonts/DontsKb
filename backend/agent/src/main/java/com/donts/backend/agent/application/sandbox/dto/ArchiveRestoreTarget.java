package com.donts.backend.agent.application.sandbox.dto;

import java.net.URI;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * 待在远端沙箱直接拉取并校验解压的受控工作区归档目标，不泄露签名 URL。
 *
 * @param presignedUrl 临时对象存储的预签名下载 URL，不允许为空
 * @param expectedSize 归档精确字节数，必须在 (0, 6291456] 范围内
 * @param sha256 归档预期 SHA-256 十六进制摘要
 */
public record ArchiveRestoreTarget(URI presignedUrl, long expectedSize, String sha256) {
  /** 允许的最大工作区归档字节数（6 MiB）。 */
  private static final long MAX_ARCHIVE_BYTES = 6_291_456L;

  /** 合法 SHA-256 十六进制摘要格式。 */
  private static final Pattern SHA256_PATTERN = Pattern.compile("^[0-9a-fA-F]{64}$");

  public ArchiveRestoreTarget {
    if (presignedUrl == null) {
      throw new IllegalArgumentException("Presigned URL is required");
    }
    if (expectedSize <= 0 || expectedSize > MAX_ARCHIVE_BYTES) {
      throw new IllegalArgumentException("Invalid archive expected size");
    }
    if (sha256 == null || !SHA256_PATTERN.matcher(sha256).matches()) {
      throw new IllegalArgumentException("Invalid archive sha256");
    }
    sha256 = sha256.toLowerCase(Locale.ROOT);
  }

  @Override
  public String toString() {
    return "ArchiveRestoreTarget[presignedUrl=REDACTED, expectedSize="
        + expectedSize
        + ", sha256="
        + sha256
        + "]";
  }
}
