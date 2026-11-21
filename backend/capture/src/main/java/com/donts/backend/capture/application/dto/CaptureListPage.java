package com.donts.backend.capture.application.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.List;

/**
 * 游标分页的收集卡片列表页。
 *
 * @param items      当前页卡片摘要列表
 * @param nextCursor 下一页游标，无更多页或 random 视图时为 null
 */
public record CaptureListPage(
    List<CaptureCardView> items, @JsonInclude(JsonInclude.Include.ALWAYS) String nextCursor) {
  public CaptureListPage {
    items = items == null ? List.of() : List.copyOf(items);
  }
}
