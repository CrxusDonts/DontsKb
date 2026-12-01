package com.donts.backend.asset.api;

import java.net.URI;
import java.time.Duration;
import java.time.Instant;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import lombok.Builder;

public interface AssetApi {
  AssetView upload(String ownerId, String fileName, String mediaType, byte[] bytes);

  AssetView get(String ownerId, String assetId);

  /**
   * 一次查询最多 100 个附件元数据，按输入标识去重并保序，忽略不存在或非归属附件。
   */
  List<AssetView> listOwned(String ownerId, List<String> assetIds);

  /**
   * 与 listOwned 共用 100 个输入标识的上限。按输入首现顺序返回不可变映射，
   * 任一附件缺失或不属于该账号时整批以 NOT_FOUND 失败。
   */
  Map<String, AssetView> requireOwned(String ownerId, List<String> assetIds);

  AssetDownload read(String ownerId, String assetId);

  /**
   * 仅限内部受控调用：在校验归属后为私有附件签发短时只读预签名地址，对象存储预签名不可用时返回空。
   *
   * @param ownerId 可信服务端归属账号标识
   * @param assetId 私有附件标识
   * @param validity 短时签名有效时长，允许范围 1..120 秒
   * @return 含短时只读签名地址与不可变完整性摘要的结果；预签名存储不可用时为空
   */
  default Optional<PresignedDownload> presignRead(
      String ownerId, String assetId, Duration validity) {
    return Optional.empty();
  }

  /**
   * 仅在任何业务表均未引用该归属附件时补偿删除元数据与原始对象；若仍被引用或不存在则安全跳过。
   *
   * @param ownerId 可信归属账号标识
   * @param assetId 待补偿删除的附件标识
   */
  default void discardUnreferenced(String ownerId, String assetId) {}

  /**
   * 可公开的私有附件元数据，不包含归属、桶、对象键或签名地址。
   *
   * @param id          附件标识
   * @param fileName    展示和下载文件名
   * @param contentType 上传时规范化的媒体类型，仅作元数据，不决定浏览器执行方式
   * @param size        原始字节数，范围为 0..20971520
   * @param sha256      原始字节的 SHA-256 小写十六进制摘要
   * @param createdAt   上传元数据创建时刻，HTTP 使用 ISO 8601 UTC 字符串
   */
  @Builder
  record AssetView(
      String id,
      String fileName,
      String contentType,
      long size,
      String sha256,
      Instant createdAt) {}

  /**
   * 已校验归属与完整性的下载结果，字节防御复制，不允许调用方修改内部状态。
   *
   * @param metadata 可公开元数据
   * @param bytes    已通过长度与 SHA-256 校验的原始内容
   */
  record AssetDownload(AssetView metadata, byte[] bytes) {
    public AssetDownload {
      bytes = bytes.clone();
    }

    @Override
    public byte[] bytes() {
      return bytes.clone();
    }

    @Override
    public boolean equals(Object other) {
      if (this == other) {
        return true;
      }
      if (other == null || getClass() != other.getClass()) {
        return false;
      }
      // 类型已严格一致，比较内部字节，不经防御复制访问器分配整份副本。
      AssetDownload download = (AssetDownload) other;
      return Objects.equals(metadata, download.metadata) && Arrays.equals(bytes, download.bytes);
    }

    @Override
    public int hashCode() {
      return 31 * Objects.hashCode(metadata) + Arrays.hashCode(bytes);
    }

    @Override
    public String toString() {
      return "AssetDownload[assetId=" + metadata.id() + ", bytes=REDACTED]";
    }
  }

  /**
   * 仅供内部模块使用的短时只读预签名结果，签名地址不得暴露给 HTTP 接口或写入日志。
   *
   * @param url 短时只读预签名地址，不允许为空
   * @param size 已登记原始字节数，不能为负数
   * @param sha256 已登记原始字节 SHA-256 摘要，不允许为空白
   * @param expiresAt 预签名预计失效时刻，不允许为空
   */
  record PresignedDownload(URI url, long size, String sha256, Instant expiresAt) {
    public PresignedDownload {
      if (url == null) {
        throw new IllegalArgumentException("Presigned download url must not be null");
      }
      if (size < 0) {
        throw new IllegalArgumentException("Presigned download size must not be negative");
      }
      if (sha256 == null || sha256.isBlank()) {
        throw new IllegalArgumentException("Presigned download sha256 must not be blank");
      }
      if (expiresAt == null) {
        throw new IllegalArgumentException("Presigned download expiresAt must not be null");
      }
    }

    @Override
    public String toString() {
      return "PresignedDownload[size="
          + size
          + ", sha256="
          + sha256
          + ", expiresAt="
          + expiresAt
          + ", url=REDACTED]";
    }
  }
}
