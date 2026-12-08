package com.donts.backend.capture.api.dto;

import java.util.List;

/**
 * 游标分页的收集卡片列表页。
 *
 * @param items      当前页卡片摘要列表
 * @param nextCursor 下一页游标，无更多页或 random 视图时为 null
 */
public record CaptureListPageView(List<CaptureCardSummary> items, String nextCursor) {
  public CaptureListPageView {
    items = items == null ? List.of() : List.copyOf(items);
  }
}
