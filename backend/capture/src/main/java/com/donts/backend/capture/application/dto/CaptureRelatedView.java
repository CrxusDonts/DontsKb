package com.donts.backend.capture.application.dto;

import java.util.List;

/**
 * 卡片详情辅助信息：可能相关的已有知识页面与同链接重复卡片提示。
 *
 * @param items             按相关性排序的候选已有页面
 * @param duplicateCaptures 同来源链接的其他未回收卡片
 */
public record CaptureRelatedView(
    List<RelatedDocumentView> items, List<DuplicateCaptureView> duplicateCaptures) {
  public CaptureRelatedView {
    items = items == null ? List.of() : List.copyOf(items);
    duplicateCaptures = duplicateCaptures == null ? List.of() : List.copyOf(duplicateCaptures);
  }
}
