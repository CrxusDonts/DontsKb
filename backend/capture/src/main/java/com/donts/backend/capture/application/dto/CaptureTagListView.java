package com.donts.backend.capture.application.dto;

import java.util.List;

/**
 * 收集箱标签计数列表响应。
 *
 * @param items 按使用频次倒序的标签摘要
 */
public record CaptureTagListView(List<CaptureTagSummary> items) {
  public CaptureTagListView {
    items = items == null ? List.of() : List.copyOf(items);
  }
}
