package com.donts.backend.application.search.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.List;

/**
 * 跨业务的有界游标结果，不把截断列表冒充完整数据。
 *
 * @param items      当前页真实命中
 * @param nextCursor 含查询范围校验的下一页游标，结束时显式null
 */
public record SearchPage(
    List<SearchItem> items, @JsonInclude(JsonInclude.Include.ALWAYS) String nextCursor) {
  public SearchPage {
    items = List.copyOf(items);
  }
}
