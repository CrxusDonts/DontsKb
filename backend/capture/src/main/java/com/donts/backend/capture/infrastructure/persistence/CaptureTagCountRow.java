package com.donts.backend.capture.infrastructure.persistence;

import lombok.Getter;
import lombok.Setter;

/**
 * 活跃标签计数统计 MyBatis 映射行。
 */
@Getter
@Setter
public class CaptureTagCountRow {
  /**
   * 规范化标签名称。
   */
  private String name;

  /**
   * 该标签关联的活跃未回收卡片数量。
   */
  private long count;
}
