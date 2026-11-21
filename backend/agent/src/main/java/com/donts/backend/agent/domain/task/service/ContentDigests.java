package com.donts.backend.agent.domain.task.service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;

/** 纯 JDK SHA-256 摘要辅助，供沙箱、工作区与技能模块共用。 */
public final class ContentDigests {
  private ContentDigests() {}

  /** 计算字节数组的小写十六进制 SHA-256 摘要。 */
  public static String sha256(byte[] bytes) {
    try {
      byte[] digest = MessageDigest.getInstance("SHA-256").digest(bytes);
      return HexFormat.of().formatHex(digest);
    } catch (NoSuchAlgorithmException impossible) {
      throw new IllegalStateException("SHA-256 unavailable", impossible);
    }
  }

  /** 计算 UTF-8 字符串的小写十六进制 SHA-256 摘要。 */
  public static String sha256(String text) {
    return sha256(text.getBytes(StandardCharsets.UTF_8));
  }
}
