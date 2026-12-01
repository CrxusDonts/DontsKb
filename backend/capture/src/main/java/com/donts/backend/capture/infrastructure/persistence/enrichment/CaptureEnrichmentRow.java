package com.donts.backend.capture.infrastructure.persistence.enrichment;

import java.time.Instant;
import lombok.Getter;
import lombok.Setter;

/**
 * 收集卡片 AI 理解结果与后台任务 MyBatis 映射行。
 */
@Getter
@Setter
public class CaptureEnrichmentRow {
  /**
   * 关联收集卡片主键。
   */
  private String captureId;

  /**
   * 归属账号主键。
   */
  private String ownerId;

  /**
   * AI 理解任务状态编码（pending / ready / skipped / failed）。
   */
  private String status;

  /**
   * AI 提取的结构化摘要。
   */
  private String summary;

  /**
   * 多模态图片内容说明。
   */
  private String imageCaption;

  /**
   * 实际执行理解所使用的模型名。
   */
  private String modelName;

  /** 该次成功请求的摘要材料来源。 */
  private String basis;

  /**
   * 失败时的受控错误编码。
   */
  private String errorCode;

  /**
   * 累计执行尝试次数。
   */
  private int attempts;

  /**
   * AI 理解完成时刻。
   */
  private Instant enrichedAt;

  /**
   * 最近更新时间。
   */
  private Instant updatedAt;
}
