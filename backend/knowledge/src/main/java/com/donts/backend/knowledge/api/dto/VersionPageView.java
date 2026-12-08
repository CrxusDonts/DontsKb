package com.donts.backend.knowledge.api.dto;

import java.util.List;

/**
 * 按修订号倒序排列的游标分页历史记录。
 *
 * @param items      当前页历史摘要列表
 * @param nextCursor 下一页游标，无更多历史时为 null
 */
public record VersionPageView(List<VersionEntryView> items, String nextCursor) {
  public VersionPageView {
    items = items == null ? List.of() : List.copyOf(items);
  }
}
