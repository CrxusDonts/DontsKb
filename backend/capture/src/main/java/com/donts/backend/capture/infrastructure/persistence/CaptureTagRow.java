package com.donts.backend.capture.infrastructure.persistence;

import lombok.Getter;
import lombok.Setter;

/**
 * 收集卡片标签关联 MyBatis 映射行（含来源区分）。
 */
@Getter
@Setter
public class CaptureTagRow {
  /**
   * 所属卡片主键。
   */
  private String captureId;

  /**
   * 规范化标签名称。
   */
  private String name;

  /**
   * 标签来源标识（user / ai）。
   */
  private String origin;
}
