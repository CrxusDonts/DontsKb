package com.donts.backend.agent.application.tavily.dto;

import java.util.Arrays;
import java.util.Set;
import java.util.stream.Collectors;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/** Tavily 联网能力的固定精简目录（仅公开搜索与公开网页提取），不能由模型扩展端点或参数。 */
@Getter
@RequiredArgsConstructor
public enum TavilyOperation {
  /** 有界公开网络搜索。 */
  SEARCH("web_search", "搜索互联网", "/search", "search"),
  /** 指定公开网页正文提取（支持批量最多 3 个 URL）。 */
  EXTRACT("web_fetch", "提取公开网页", "/extract", "extract");

  /** 可装配的全部 Tavily 联网工具名集合。 */
  public static final Set<String> NAMES =
      Arrays.stream(values()).map(TavilyOperation::getCode).collect(Collectors.toUnmodifiableSet());

  /** 对模型公开的稳定工具编码。 */
  private final String code;

  /** 能力的中文说明。 */
  private final String desc;

  /** 固定供应商相对路径，不接收任意 URL。 */
  private final String path;

  /** 生成冻结证据来源标识时使用的操作子键。 */
  private final String sourceKey;
}
