package com.donts.backend.capture.domain.model;

/**
 * 列表卡片的追记总数和按创建时刻、标识排序的最后一条追记。
 *
 * @param count 追记总数
 * @param latest 最新追记，无追记时为空
 */
public record CaptureEntrySummary(int count, CaptureEntry latest) {
  /** 无追记卡片的列表摘要。 */
  public static final CaptureEntrySummary EMPTY = new CaptureEntrySummary(0, null);
}
