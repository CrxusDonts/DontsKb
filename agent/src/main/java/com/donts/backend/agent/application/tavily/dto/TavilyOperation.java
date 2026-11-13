package com.donts.backend.agent.application.tavily.dto;

import java.util.Arrays;
import java.util.Set;
import java.util.stream.Collectors;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/** Tavily能力的固定目录，不能由模型扩展端点或参数。 */
@Getter
@RequiredArgsConstructor
public enum TavilyOperation {
  /** 有界网络搜索。 */
  SEARCH("tavily_search", "/search"),
  /** 指定公开网页提取。 */
  EXTRACT("tavily_extract", "/extract"),
  /** 同站有界爬取。 */
  CRAWL("tavily_crawl", "/crawl"),
  /** 发起一次异步研究。 */
  RESEARCH("tavily_research", "/research"),
  /** 查询本人任务已绑定研究。 */
  RESULT("tavily_research_result", "/research/");

  /** 对模型公开的稳定工具名。 */
  private final String toolName;

  /** 固定供应商相对路径，不接收任意URL。 */
  private final String path;

  /** 本切片可以装配的全部工具。 */
  public static final Set<String> NAMES =
      Arrays.stream(values())
          .map(TavilyOperation::getToolName)
          .collect(Collectors.toUnmodifiableSet());
}
