package com.donts.backend.agent.application.execution.dto;

import java.util.List;

/**
 * 执行时间线的公开安全投影。
 * @param items 最新到最早的摘要页
 * @param nextCursor 下一页游标，可空
 */
public record ExecutionItemPage(List<ExecutionItem> items, String nextCursor) {
  public ExecutionItemPage {
    items = List.copyOf(items);
  }
}
