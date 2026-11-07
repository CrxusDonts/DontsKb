package com.donts.backend.asset.domain.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.HexFormat;
import java.util.Locale;
import java.util.UUID;

/**
 * 私有不可变附件的持久化状态，内部对象键不能作为公开协议输出。
 *
 * @param id 附件标识
 * @param ownerId 可信服务端身份对应的账号标识
 * @param objectKey 服务端随机生成的独立对象键
 * @param fileName 经校验的展示文件名，不是文件系统路径
 * @param contentType 规范化媒体类型，仅用于元数据
 * @param size 原始字节数，包含空文件，不超过 20 MiB
 * @param sha256 原始字节的 SHA-256 小写十六进制
 * @param state 对象已写入后的业务状态
 * @param createdAt 元数据创建时刻
 */
public record Asset(
    String id,
    String ownerId,
    String objectKey,
    String fileName,
    String contentType,
    long size,
    String sha256,
    AssetState state,
    Instant createdAt) {
  /**
   * 单个附件的最大原始字节数，20 MiB；调用存储前必须校验。
   */
  public static final int MAX_BYTES = 20 * 1024 * 1024;

  public static Asset create(
      String ownerId, String fileName, String mediaType, byte[] bytes, Instant createdAt) {
    // 1. 先拒绝无效字节与超大附件，避免远程写入后才发现输入无法持久化。
    if (bytes == null || ownerId == null || ownerId.isBlank()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (bytes.length > MAX_BYTES) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    if (fileName == null
        || fileName.isBlank()
        || fileName.codePointCount(0, fileName.length()) > 255
        || fileName.equals(".")
        || fileName.equals("..")
        || fileName.indexOf('/') >= 0
        || fileName.indexOf('\\') >= 0
        || fileName
            .codePoints()
            .anyMatch(
                value -> Character.isISOControl(value) || (value >= 0xD800 && value <= 0xDFFF))) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String contentType =
        mediaType == null || mediaType.isBlank()
            ? "application/octet-stream"
            : mediaType.strip().toLowerCase(Locale.ROOT);
    if (contentType.length() > 127
        || !contentType.matches("[a-z0-9][a-z0-9!#$&^_.+-]*/[a-z0-9][a-z0-9!#$&^_.+-]*")) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }

    // 2. 每次上传生成新的独立标识和随机对象键，文件名与客户端输入不参与对象寻址。
    return new Asset(
        UUID.randomUUID().toString(),
        ownerId,
        "objects/" + UUID.randomUUID(),
        fileName,
        contentType,
        bytes.length,
        sha256(bytes),
        AssetState.STORED,
        createdAt);
  }

  public static String sha256(byte[] bytes) {
    try {
      return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
    } catch (NoSuchAlgorithmException error) {
      throw new IllegalStateException("JDK SHA-256 不可用", error);
    }
  }

  @Override
  public String toString() {
    return "Asset[id=" + id + ", state=" + state.getCode() + "]";
  }
}
