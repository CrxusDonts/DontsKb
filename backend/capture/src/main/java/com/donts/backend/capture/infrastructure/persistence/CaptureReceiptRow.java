package com.donts.backend.capture.infrastructure.persistence;

import java.time.Instant;
import lombok.Getter;
import lombok.Setter;

/**
 * 幂等创建回执 MyBatis 映射行。
 */
@Getter
@Setter
public class CaptureReceiptRow {
  /**
   * 客户端幂等操作标识。
   */
  private String clientOperationId;

  /**
   * 规范化请求指纹 SHA-256。
   */
  private String requestHash;

  /**
   * 已关联的收集卡片主键。
   */
  private String captureId;

  /**
   * 回执写入时刻。
   */
  private Instant createdAt;
}
