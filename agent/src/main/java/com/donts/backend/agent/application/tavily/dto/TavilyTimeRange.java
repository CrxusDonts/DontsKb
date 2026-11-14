package com.donts.backend.agent.application.tavily.dto;

import java.util.Arrays;
import java.util.List;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * Tavily 网络搜索支持的时间过滤范围。
 */
@Getter
@RequiredArgsConstructor
public enum TavilyTimeRange {
  /**
   * 最近一天。
   */
  DAY("day", "最近一天"),
  /**
   * 最近一周。
   */
  WEEK("week", "最近一周"),
  /**
   * 最近一月。
   */
  MONTH("month", "最近一月"),
  /**
   * 最近一年。
   */
  YEAR("year", "最近一年");

  /**
   * 工具参数 Schema 枚举列表。
   */
  public static final List<String> CODES =
      Arrays.stream(values()).map(TavilyTimeRange::getCode).toList();

  /**
   * 供应商协议约定的时间范围编码。
   */
  private final String code;

  /**
   * 时间范围的中文说明。
   */
  private final String desc;

  /**
   * 将输入字符串解析为受支持的时间范围。
   *
   * @param code 时间范围编码
   * @return 对应的时间范围枚举
   */
  public static TavilyTimeRange fromCode(String code) {
    for (TavilyTimeRange range : values()) {
      if (range.code.equals(code)) {
        return range;
      }
    }
    throw new IllegalArgumentException("Invalid time range");
  }
}
