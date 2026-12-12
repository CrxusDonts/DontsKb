package com.donts.backend.capture.infrastructure.search;

import java.time.Instant;
import lombok.Getter;
import lombok.Setter;

/**
 * 全局检索收集卡片命中的 MyBatis 映射行。
 */
@Getter
@Setter
public class CaptureSearchRow {
  /**
   * 卡片主键。
   */
  private String captureId;

  /** 搜索观察到的修订。 */
  private long revision;

  /**
   * 材料分类编码。
   */
  private String kind;

  /**
   * 用户显式标题。
   */
  private String title;

  /**
   * 快照网页标题。
   */
  private String snapshotTitle;

  /**
   * 卡片原始正文。
   */
  private String rawText;

  /**
   * 原始来源网址。
   */
  private String sourceUrl;

  /**
   * 来源主机名。
   */
  private String sourceHostname;

  /**
   * 快照摘要描述。
   */
  private String snapshotDescription;

  /**
   * 快照网页主文 Markdown。
   */
  private String snapshotMarkdown;

  /**
   * AI 生成摘要。
   */
  private String enrichmentSummary;

  /**
   * AI 生成图片说明。
   */
  private String imageCaption;

  /**
   * 命中的首个标签名称。
   */
  private String matchedTag;

  /**
   * 命中的最新轻追记正文。
   */
  private String matchedEntry;

  /**
   * 最高命中维度（title / note / raw）。
   */
  private String matchedBy;

  /**
   * 匹配得分（3 / 2 / 1）。
   */
  private int score;

  /**
   * 卡片最近更新时刻。
   */
  private Instant updatedAt;
}
