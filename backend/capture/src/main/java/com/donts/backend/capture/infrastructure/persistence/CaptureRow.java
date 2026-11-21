package com.donts.backend.capture.infrastructure.persistence;

import java.time.Instant;
import lombok.Getter;
import lombok.Setter;

/**
 * 收集卡片主表 MyBatis 映射行。
 */
@Getter
@Setter
public class CaptureRow {
  /**
   * 收集卡片主键标识。
   */
  private String id;

  /**
   * 卡片归属账号主键。
   */
  private String ownerId;

  /**
   * 卡片材料分类标识（note / link / quote / image）。
   */
  private String kind;

  /**
   * 不可变收集正文原始文本。
   */
  private String rawText;

  /**
   * 不可变来源网址（可为空）。
   */
  private String sourceUrl;

  /**
   * 来源网址规范化主机名（可为空）。
   */
  private String sourceHostname;

  /**
   * 用户显式设置的标题（可为空）。
   */
  private String title;

  /**
   * 是否置顶。
   */
  private boolean pinned;

  /**
   * 是否已归档。
   */
  private boolean archived;

  /**
   * 单调递增修订号。
   */
  private long revision;

  /**
   * 移入回收站时刻（为空表示活跃卡片）。
   */
  private Instant trashedAt;

  /**
   * 创建时刻。
   */
  private Instant createdAt;

  /**
   * 最近更新时间。
   */
  private Instant updatedAt;
}
