package com.donts.backend.agent.application.skill.dto;

import com.donts.backend.agent.application.skill.SkillBundleArchive;
import com.donts.backend.agent.application.skill.SkillContentValidator;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.google.common.base.Utf8;
import java.net.URI;
import java.util.Locale;
import java.util.regex.Pattern;
import lombok.Builder;

/**
 * 待挂载进沙箱只读技能目录的受控技能目标描述，不泄露签名 URL、SKILL.md 正文或原始压缩包字节。
 *
 * @param name 技能目录名称，必须匹配小写安全标识格式
 * @param skillMd 来自 PostgreSQL 或内置目录的权威 SKILL.md 正文（UTF-8 <= 512 KiB）
 * @param mountDigest 沙箱热复用校验摘要 {@code sha256(COALESCE(bundleSha256, "") + "\n" + sha256(skillMd))}
 * @param bundleAssetId 可选私有对象存储中的伴生文件 bundle 资产 ID（内置技能与 0 附带文件技能为 null）
 * @param bundleSha256 可选伴生 ZIP 归档的小写 SHA-256 十六进制摘要（0 附带文件时为 null）
 * @param bundleSize 可选伴生 ZIP 归档的字节大小（0 附带文件时为 null）
 * @param presignedUrl 可选的预签名下载 URL，有伴生包时与内联字节二选一
 * @param inlineZipBytes 可选的内联伴生 ZIP 字节，有伴生包时与预签名 URL 二选一
 */
@Builder(toBuilder = true)
public record SkillMountTarget(
    String name,
    String skillMd,
    String mountDigest,
    String bundleAssetId,
    String bundleSha256,
    Integer bundleSize,
    URI presignedUrl,
    byte[] inlineZipBytes) {
  /** 合法技能目录名称格式。 */
  private static final Pattern NAME_PATTERN = Pattern.compile("^[a-z0-9][a-z0-9_-]{0,63}$");

  /** 合法 SHA-256 十六进制摘要格式。 */
  private static final Pattern SHA256_PATTERN = Pattern.compile("^[0-9a-fA-F]{64}$");

  public SkillMountTarget {
    validateIdentity(name, skillMd);
    boolean hasSource = presignedUrl != null || inlineZipBytes != null;
    boolean hasBundleMeta = bundleAssetId != null || bundleSha256 != null || bundleSize != null;
    if (hasSource || hasBundleMeta) {
      bundleSha256 =
          validateBundleFields(
              bundleAssetId, bundleSha256, bundleSize, presignedUrl, inlineZipBytes);
    }
    mountDigest = resolveMountDigest(mountDigest, bundleSha256, skillMd);
    inlineZipBytes = inlineZipBytes == null ? null : inlineZipBytes.clone();
  }

  private static void validateIdentity(String name, String skillMd) {
    if (name == null || name.isBlank() || !NAME_PATTERN.matcher(name).matches()) {
      throw new IllegalArgumentException("Invalid skill mount name");
    }
    if (skillMd == null
        || skillMd.isBlank()
        || skillMd.indexOf('\0') >= 0
        || Utf8.encodedLength(skillMd) > SkillContentValidator.MAX_SINGLE_FILE_BYTES) {
      throw new IllegalArgumentException("Invalid skill mount skillMd");
    }
  }

  private static String validateBundleFields(
      String bundleAssetId,
      String bundleSha256,
      Integer bundleSize,
      URI presignedUrl,
      byte[] inlineZipBytes) {
    if ((presignedUrl != null) == (inlineZipBytes != null)) {
      throw new IllegalArgumentException(
          "Exactly one of presignedUrl or inlineZipBytes is required when bundle is present");
    }
    if (bundleSha256 == null || !SHA256_PATTERN.matcher(bundleSha256).matches()) {
      throw new IllegalArgumentException("Invalid skill mount bundleSha256");
    }
    if (bundleSize == null
        || bundleSize <= 0
        || bundleSize > SkillBundleArchive.MAX_BUNDLE_ZIP_BYTES) {
      throw new IllegalArgumentException("Invalid skill mount bundleSize");
    }
    if (bundleAssetId != null && bundleAssetId.isBlank()) {
      throw new IllegalArgumentException("Invalid skill mount bundleAssetId");
    }
    if (inlineZipBytes != null && inlineZipBytes.length != bundleSize) {
      throw new IllegalArgumentException("Inline zip bytes length must match bundleSize");
    }
    return bundleSha256.toLowerCase(Locale.ROOT);
  }

  private static String resolveMountDigest(
      String mountDigest, String normalizedBundleSha256, String skillMd) {
    String expectedDigest = computeMountDigest(normalizedBundleSha256, skillMd);
    if (mountDigest == null) {
      return expectedDigest;
    }
    if (!SHA256_PATTERN.matcher(mountDigest).matches()) {
      throw new IllegalArgumentException("Invalid skill mountDigest");
    }
    String normalizedDigest = mountDigest.toLowerCase(Locale.ROOT);
    if (!normalizedDigest.equals(expectedDigest)) {
      throw new IllegalArgumentException("Mismatched skill mountDigest");
    }
    return normalizedDigest;
  }

  /**
   * 按规范公式计算挂载缓存摘要：{@code sha256(COALESCE(bundleSha256, "") + "\n" + sha256(skillMd))}。
   *
   * @param bundleSha256 可选伴生 ZIP 的 SHA-256 摘要
   * @param skillMd 权威 SKILL.md 正文
   * @return 64 位小写十六进制挂载摘要
   */
  public static String computeMountDigest(String bundleSha256, String skillMd) {
    String normalizedBundle = bundleSha256 == null ? "" : bundleSha256.toLowerCase(Locale.ROOT);
    String skillMdSha256 = ContentDigests.sha256(skillMd);
    return ContentDigests.sha256(normalizedBundle + "\n" + skillMdSha256);
  }

  /** 判断当前挂载目标是否附带伴生文件压缩包。 */
  public boolean hasBundle() {
    return bundleSha256 != null;
  }

  @Override
  public byte[] inlineZipBytes() {
    return inlineZipBytes == null ? null : inlineZipBytes.clone();
  }

  @Override
  public String toString() {
    String source;
    if (presignedUrl != null) {
      source = "presignedUrl(REDACTED)";
    } else if (inlineZipBytes != null) {
      source = "inlineZipBytes(REDACTED)";
    } else {
      source = "none";
    }
    return "SkillMountTarget[name="
        + name
        + ", mountDigest="
        + mountDigest
        + ", bundleAssetId="
        + bundleAssetId
        + ", bundleSha256="
        + bundleSha256
        + ", bundleSize="
        + bundleSize
        + ", source="
        + source
        + "]";
  }

  /** 覆盖 Builder 文本表示，避免日志或异常信息泄露预签名 URL、SKILL.md 正文或压缩包字节。 */
  public static class SkillMountTargetBuilder {
    @Override
    public String toString() {
      return "SkillMountTargetBuilder[REDACTED]";
    }
  }
}
