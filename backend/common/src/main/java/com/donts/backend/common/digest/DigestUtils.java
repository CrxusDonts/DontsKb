package com.donts.backend.common.digest;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.Objects;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;

/**
 * 基于 JDK {@link MessageDigest} 的只读摘要辅助，统一小写十六进制输出与算法异常映射。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
public final class DigestUtils {
  /**
   * 标准 SHA-256 摘要算法名称。
   */
  private static final String SHA_256 = "SHA-256";

  /**
   * 复用不可变小写十六进制格式化器。
   */
  private static final HexFormat LOWERCASE_HEX = HexFormat.of();

  /**
   * 计算原始字节数组的 SHA-256 小写十六进制摘要。
   *
   * @param bytes 输入字节数组，不允许为空
   * @return 64 位小写十六进制摘要
   */
  public static String sha256Hex(byte[] bytes) {
    Objects.requireNonNull(bytes, "bytes must not be null");
    MessageDigest digest = newSha256();
    return LOWERCASE_HEX.formatHex(digest.digest(bytes));
  }

  /**
   * 按 UTF-8 编码计算字符串的 SHA-256 小写十六进制摘要。
   *
   * @param value 输入文本，不允许为空
   * @return 64 位小写十六进制摘要
   */
  public static String sha256Hex(String value) {
    Objects.requireNonNull(value, "value must not be null");
    return sha256Hex(value.getBytes(StandardCharsets.UTF_8));
  }

  /**
   * 创建新的 SHA-256 {@link MessageDigest} 实例，供流式分块摘要计算使用。
   *
   * @return 新的 SHA-256 摘要实例
   */
  public static MessageDigest newSha256() {
    try {
      return MessageDigest.getInstance(SHA_256);
    } catch (NoSuchAlgorithmException unavailable) {
      throw new IllegalStateException("JDK SHA-256 unavailable", unavailable);
    }
  }

  /**
   * 完成流式摘要计算并返回小写十六进制字符串。
   *
   * @param digest 已更新完数据的摘要实例，不允许为空
   * @return 64 位小写十六进制摘要
   */
  public static String hex(MessageDigest digest) {
    Objects.requireNonNull(digest, "digest must not be null");
    return LOWERCASE_HEX.formatHex(digest.digest());
  }
}
