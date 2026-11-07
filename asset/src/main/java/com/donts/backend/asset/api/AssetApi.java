package com.donts.backend.asset.api;

import java.time.Instant;
import java.util.Arrays;
import java.util.List;
import java.util.Objects;

public interface AssetApi {
  AssetView upload(String ownerId, String fileName, String mediaType, byte[] bytes);

  AssetView get(String ownerId, String assetId);

  /**
   * 一次查询最多 100 个附件元数据，按输入标识去重并保序，忽略不存在或非归属附件。
   */
  List<AssetView> listOwned(String ownerId, List<String> assetIds);

  AssetDownload read(String ownerId, String assetId);

  /**
   * 可公开的私有附件元数据，不包含归属、桶、对象键或签名地址。
   *
   * @param id 附件标识
   * @param fileName 展示和下载文件名
   * @param contentType 上传时规范化的媒体类型，仅作元数据，不决定浏览器执行方式
   * @param size 原始字节数，范围为 0..20971520
   * @param sha256 原始字节的 SHA-256 小写十六进制摘要
   * @param createdAt 上传元数据创建时刻，HTTP 使用 ISO 8601 UTC 字符串
   */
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
   * @param bytes 已通过长度与 SHA-256 校验的原始内容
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
      // 直接读取同类私有字段；record 解构会调用 bytes()，为比较额外复制整份附件。
      return other instanceof AssetDownload download
          && Objects.equals(metadata, download.metadata)
          && Arrays.equals(bytes, download.bytes);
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
}
