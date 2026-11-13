package com.donts.backend.agent.application.tavily.dto;

/** 阻止把未取得真实报告的异步作业误判为已完成任务。 */
public final class TavilyResearchIncompleteException extends RuntimeException {
  /** 可直接给任务快照使用的固定阻塞原因，不包含供应商正文。 */
  private final String code;

  public TavilyResearchIncompleteException(TavilyResearchState state) {
    super("Tavily research has not produced a persisted report");
    code =
        switch (state) {
          case SUBMITTED -> "tavily_research_pending";
          case PREPARED, UNKNOWN -> "tavily_research_unknown";
          default -> "tavily_research_failed";
        };
  }

  public String code() {
    return code;
  }
}
