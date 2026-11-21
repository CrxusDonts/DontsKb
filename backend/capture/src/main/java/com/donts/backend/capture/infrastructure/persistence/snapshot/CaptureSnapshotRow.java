package com.donts.backend.capture.infrastructure.persistence.snapshot;

import java.time.Instant;
import lombok.Getter;
import lombok.Setter;

/**
 * 网页正文快照与封面图任务 MyBatis 映射行。
 */
@Getter
@Setter
public class CaptureSnapshotRow {
  /**
   * 关联收集卡片主键。
   */
  private String captureId;

  /**
   * 归属账号主键。
   */
  private String ownerId;

  /**
   * 仅认领任务返回时从主表联查得到的原始来源网址。
   */
  private String sourceUrl;

  /**
   * 快照任务状态编码（pending / ready / failed）。
   */
  private String status;

  /**
   * 快照内容来源编码（server / extension）。
   */
  private String origin;

  /**
   * 网页标题。
   */
  private String title;

  /**
   * 网页摘要描述。
   */
  private String description;

  /**
   * 站点名称。
   */
  private String siteName;

  /**
   * 作者姓名。
   */
  private String author;

  /**
   * 转存私有存储后的封面图附件标识。
   */
  private String coverAssetId;

  /**
   * 封面图像素宽度。
   */
  private Integer coverWidth;

  /**
   * 封面图像素高度。
   */
  private Integer coverHeight;

  /**
   * 待下载远端封面图地址。
   */
  private String coverImageUrl;

  /**
   * 干净网页主文 Markdown 正文。
   */
  private String readableMarkdown;

  /**
   * 失败时的受控错误编码。
   */
  private String errorCode;

  /**
   * 累计抓取尝试次数。
   */
  private int attempts;

  /**
   * 抓取完成时刻。
   */
  private Instant fetchedAt;

  /**
   * 最近更新时间。
   */
  private Instant updatedAt;
}
