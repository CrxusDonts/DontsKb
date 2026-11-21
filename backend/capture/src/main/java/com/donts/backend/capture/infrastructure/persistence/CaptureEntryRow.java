package com.donts.backend.capture.infrastructure.persistence;

import java.time.Instant;
import lombok.Getter;
import lombok.Setter;

/**
 * 收集卡片轻追记时间线 MyBatis 映射行。
 */
@Getter
@Setter
public class CaptureEntryRow {
  /**
   * 追记主键标识。
   */
  private String id;

  /**
   * 归属账号主键。
   */
  private String ownerId;

  /**
   * 所属卡片主键。
   */
  private String captureId;

  /**
   * 追记正文文本。
   */
  private String body;

  /**
   * 创建时刻。
   */
  private Instant createdAt;

  /**
   * 更新时刻。
   */
  private Instant updatedAt;
}
