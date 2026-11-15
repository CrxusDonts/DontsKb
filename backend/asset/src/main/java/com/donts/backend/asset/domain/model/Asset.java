package com.donts.backend.asset.domain.model;

import com.donts.backend.asset.api.placement.AssetPlacement;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.HexFormat;
import java.util.Locale;
import java.util.UUID;

/**
 * 私有不可变附件的持久化状态，内部对象键不能作为公开协议输出。
 *
 * @param id          附件标识
 * @param ownerId     可信服务端身份对应的账号标识
 * @param objectKey   服务端随机生成的独立对象键
 * @param fileName    经校验的展示文件名，不是文件系统路径
 * @param contentType 规范化媒体类型，仅用于元数据
 * @param size        原始字节数，包含空文件；新上传最多6MiB，已存对象使用独立读取预算
 * @param sha256      原始字节的 SHA-256 小写十六进制
 * @param state       对象已写入后的业务状态
 * @param createdAt   元数据创建时刻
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
   * 单个新上传附件的最大原始字节数，6 MiB；调用存储前必须校验。
   */
  public static final int MAX_BYTES = 6 * 1024 * 1024;

  /**
   * 已持久化对象的有界读取预算；上传策略收紧不能令合法历史对象不可读。
   */
  /**
   * 已持久化对象的有界读取预算；上传策略收紧不能令合法历史对象不可读。
   */
  public static final int MAX_STORED_BYTES = 20 * 1024 * 1024;

  /**
   * 未提供或空白媒体类型时的默认二进制流类型。
   */
  private static final String DEFAULT_CONTENT_TYPE = "application/octet-stream";

  public static Asset create(
      String ownerId, String fileName, String mediaType, byte[] bytes, Instant createdAt) {
    if (bytes == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (bytes.length > MAX_BYTES) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    return prepare(ownerId, fileName, mediaType, bytes.length, sha256(bytes), createdAt);
  }

  /** 固定位置与随机资产身份分开；位置只来自内部类型化调用。 */
  public static Asset preparePlaced(
      String owner,
      String fileName,
      String mediaType,
      byte[] bytes,
      Instant now,
      AssetPlacement placement) {
    Asset checked = create(owner, fileName, mediaType, bytes, now);
    return new Asset(
        checked.id(),
        owner,
        AssetObjectKeys.key(owner, placement),
        checked.fileName(),
        checked.contentType(),
        checked.size(),
        checked.sha256(),
        checked.state(),
        checked.createdAt());
  }

  /**
   * 在没有原始字节时固定预期内容及随机寻址；本方法不会发布或写入对象。
   */
  public static Asset prepare(
      String ownerId, String fileName, String mediaType, long size, String sha256, Instant now) {
    // 1. 新上传预算与历史读取预算分离，任何无效输入都在访问存储之前拒绝。
    if (ownerId == null
        || ownerId.isBlank()
        || size < 0
        || now == null
        || sha256 == null
        || !sha256.matches("[0-9a-f]{64}")) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (size > MAX_BYTES) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    String contentType = validateMetadata(fileName, mediaType);

    // 2. 随机标识和对象键不使用客户端文件名；时间对齐PG微秒精度，确保会话JSON与发布后查询一致。
    return new Asset(
        UUID.randomUUID().toString(),
        ownerId,
        AssetObjectKeys.RANDOM_OBJECT_KEY_PREFIX + UUID.randomUUID(),
        fileName,
        contentType,
        size,
        sha256,
        AssetState.STORED,
        now.truncatedTo(ChronoUnit.MICROS));
  }

  private static String validateMetadata(String fileName, String mediaType) {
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
            ? DEFAULT_CONTENT_TYPE
            : mediaType.strip().toLowerCase(Locale.ROOT);
    if (contentType.length() > 127
        || !contentType.matches("[a-z0-9][a-z0-9!#$&^_.+-]*/[a-z0-9][a-z0-9!#$&^_.+-]*")) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }

    return contentType;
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
