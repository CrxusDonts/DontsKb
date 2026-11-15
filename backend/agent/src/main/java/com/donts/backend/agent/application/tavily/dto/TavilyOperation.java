package com.donts.backend.agent.application.tavily.dto;

import java.util.Arrays;
import java.util.Set;
import java.util.stream.Collectors;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * Tavily能力的固定目录，不能由模型扩展端点或参数。
 */
@Getter
@RequiredArgsConstructor
public enum TavilyOperation {
  /**
   * 有界网络搜索。
   */
  SEARCH("tavily_search", "搜索互联网", "/search", "search"),
  /**
   * 指定公开网页提取。
   */
  EXTRACT("tavily_extract", "提取公开网页", "/extract", "extract"),
  /**
   * 同站有界爬取。
   */
  CRAWL("tavily_crawl", "爬取公开站点", "/crawl", "crawl"),
  /**
   * 发起一次异步研究。
   */
  RESEARCH("tavily_research", "发起网络研究", "/research", "research"),
  /**
   * 查询本人任务已绑定研究。
   */
  RESULT("tavily_research_result", "读取网络研究结果", "/research/", "result");

  /**
   * 可装配的全部 Tavily 工具。
   */
  public static final Set<String> NAMES =
      Arrays.stream(values()).map(TavilyOperation::getCode).collect(Collectors.toUnmodifiableSet());

  /**
   * 对模型公开的稳定工具编码。
   */
  private final String code;

  /**
   * 能力的中文说明。
   */
  private final String desc;

  /**
   * 固定供应商相对路径，不接收任意URL。
   */
  private final String path;

  /**
   * 生成冻结证据来源标识时使用的操作子键。
   */
  private final String sourceKey;
}
