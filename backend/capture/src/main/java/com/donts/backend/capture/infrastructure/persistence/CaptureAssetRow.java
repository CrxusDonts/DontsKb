package com.donts.backend.capture.infrastructure.persistence;

import lombok.Getter;
import lombok.Setter;

/**
 * 收集卡片附件关联及像素宽高 MyBatis 映射行。
 */
@Getter
@Setter
public class CaptureAssetRow {
  /**
   * 所属卡片主键。
   */
  private String captureId;

  /**
   * 私有附件主键。
   */
  private String assetId;

  /**
   * 附件在卡片内的顺序序号。
   */
  private int position;

  /**
   * 解码得到的图片像素宽度（非图片或未解析时为空）。
   */
  private Integer width;

  /**
   * 解码得到的图片像素高度（非图片或未解析时为空）。
   */
  private Integer height;
}
