package com.donts.backend.agent.infrastructure.sandbox;

import java.net.URI;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * 待挂载进沙箱只读技能目录的受控技能目标描述，不泄露签名 URL 或原始压缩包字节。
 *
 * @param name 技能目录名称，必须匹配小写安全标识格式
 * @param sha256 技能 ZIP 归档的小写 SHA-256 十六进制摘要
 * @param presignedUrl 可选的预签名下载 URL，与内联字节二选一
 * @param inlineZipBytes 可选的内联技能 ZIP 字节，与预签名 URL 二选一
 */
public record SkillMountTarget(
    String name, String sha256, URI presignedUrl, byte[] inlineZipBytes) {
  /** 合法技能目录名称格式。 */
  private static final Pattern NAME_PATTERN = Pattern.compile("^[a-z0-9][a-z0-9_-]{0,63}$");

  /** 合法 SHA-256 十六进制摘要格式。 */
  private static final Pattern SHA256_PATTERN = Pattern.compile("^[0-9a-fA-F]{64}$");

  public SkillMountTarget {
    if (name == null || name.isBlank() || !NAME_PATTERN.matcher(name).matches()) {
      throw new IllegalArgumentException("Invalid skill mount name");
    }
    if (sha256 == null || !SHA256_PATTERN.matcher(sha256).matches()) {
      throw new IllegalArgumentException("Invalid skill mount sha256");
    }
    if ((presignedUrl != null) == (inlineZipBytes != null)) {
      throw new IllegalArgumentException(
          "Exactly one of presignedUrl or inlineZipBytes is required");
    }
    sha256 = sha256.toLowerCase(Locale.ROOT);
    inlineZipBytes = inlineZipBytes == null ? null : inlineZipBytes.clone();
  }

  @Override
  public byte[] inlineZipBytes() {
    return inlineZipBytes == null ? null : inlineZipBytes.clone();
  }

  @Override
  public String toString() {
    String source = presignedUrl != null ? "presignedUrl(REDACTED)" : "inlineZipBytes(REDACTED)";
    return "SkillMountTarget[name=" + name + ", sha256=" + sha256 + ", source=" + source + "]";
  }
}
