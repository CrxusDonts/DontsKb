package com.donts.backend.knowledge.application.history;

import com.donts.backend.knowledge.domain.history.model.HistoryEntry;
import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.List;

/**
 * 按修订倒序的稳定游标页，允许读取过程中继续保存新修订。
 *
 * @param items      当前页历史摘要
 * @param nextCursor 首个尚未返回的修订，null 表示已结束
 */
public record HistoryPage(
    List<HistoryEntry> items, @JsonInclude(JsonInclude.Include.ALWAYS) String nextCursor) {
  public HistoryPage {
    items = List.copyOf(items);
  }
}
