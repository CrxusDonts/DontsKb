package com.donts.backend.common.dto;

import java.util.List;

/**
 * 分页结果；items 只包含当前页。
 *
 * @param items    当前页的有序结果
 * @param total    同一筛选下的结果总数
 * @param page     从1开始的页码
 * @param pageSize 本次请求的每页数量
 * @param <T>      结果类型
 */
public record PageResult<T>(List<T> items, long total, int page, int pageSize) {
  public PageResult {
    items = List.copyOf(items);
    if (total < 0 || page < 1 || pageSize < 1 || items.size() > pageSize) {
      throw new IllegalArgumentException("Invalid page result");
    }
  }
}
