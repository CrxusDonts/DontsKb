package com.donts.backend.capture.infrastructure.search;

import java.time.Instant;
import lombok.Getter;
import lombok.Setter;

@Getter
@Setter
public class CaptureSearchRow {
  /**
   * 卡片主键。
   */
  private String id;

  /**
   * 材料类型的稳定编码。
   */
  private String kind;

  /**
   * 用户指定的标题，可能为空。
   */
  private String userTitle;

  /**
   * 摘要使用的原始材料，不直接作为公开全文返回。
   */
  private String rawText;

  /**
   * 备注命中的摘要来源。
   */
  private String note;

  /**
   * 原始来源，仅在移除 query 和 fragment 后返回。
   */
  private String sourceUrl;

  /**
   * 用户修改时间，参与全局排序。
   */
  private Instant updatedAt;

  /**
   * 当前最高优先级命中，取值 1..3。
   */
  private int score;
}
