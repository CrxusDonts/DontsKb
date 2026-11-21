package com.donts.backend.capture.application.dto;

import java.util.List;

/**
 * 当前账号活跃收集标签集合响应体。
 *
 * @param items 按使用计数降序排列的标签列表
 */
public record CaptureTagListView(List<CaptureTagSummary> items) {
  public CaptureTagListView {
    items = items == null ? List.of() : List.copyOf(items);
  }
}
