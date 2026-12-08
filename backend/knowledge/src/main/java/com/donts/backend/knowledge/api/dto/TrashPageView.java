package com.donts.backend.knowledge.api.dto;

import java.util.List;

/**
 * 回收站分页视图。
 *
 * @param items    当前页回收站文档列表
 * @param total    回收站总条数
 * @param page     当前页码（从 1 开始）
 * @param pageSize 单页条数
 */
public record TrashPageView(List<TrashedDocumentView> items, long total, int page, int pageSize) {
  public TrashPageView {
    items = items == null ? List.of() : List.copyOf(items);
  }
}
