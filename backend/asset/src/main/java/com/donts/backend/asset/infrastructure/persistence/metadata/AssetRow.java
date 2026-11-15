package com.donts.backend.asset.infrastructure.persistence.metadata;

import java.time.Instant;
import lombok.Getter;
import lombok.Setter;

@Getter
@Setter
public class AssetRow {
  /**
   * 附件主键。
   */
  private String id;

  /**
   * 所属账号标识，所有业务读取必须限定该值。
   */
  private String ownerId;

  /**
   * 服务端随机对象键，仅在存储适配边界使用。
   */
  private String objectKey;

  /**
   * 经校验的展示文件名，不参与对象寻址。
   */
  private String fileName;

  /**
   * 上传媒体类型元数据，不用于浏览器直接执行。
   */
  private String contentType;

  /**
   * 原始内容长度，单位字节，最大 20 MiB。
   */
  private long size;

  /**
   * 原始字节 SHA-256 的小写十六进制摘要。
   */
  private String sha256;

  /**
   * 附件持久化状态编码，当前仅 stored。
   */
  private String state;

  /**
   * 元数据创建时刻。
   */
  private Instant createdAt;
}
