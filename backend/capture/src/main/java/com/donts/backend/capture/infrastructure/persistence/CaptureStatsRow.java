package com.donts.backend.capture.infrastructure.persistence;

import lombok.Getter;
import lombok.Setter;

/**
 * 收集箱各视图卡片计数统计 MyBatis 映射行。
 */
@Getter
@Setter
public class CaptureStatsRow {
  /**
   * 活跃未归档未回收卡片总数（对应 all 视图）。
   */
  private long total;

  /**
   * 活跃未归档且置顶卡片总数（对应 pinned 视图）。
   */
  private long pinned;

  /**
   * 已归档且未回收卡片总数（对应 archived 视图）。
   */
  private long archived;

  /**
   * 已移入回收站卡片总数（对应 trashed 视图）。
   */
  private long trashed;
}
