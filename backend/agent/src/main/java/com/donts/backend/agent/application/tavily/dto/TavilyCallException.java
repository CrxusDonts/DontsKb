package com.donts.backend.agent.application.tavily.dto;

import lombok.Getter;

/**
 * 供应商错误的安全分类，不保留原始响应和异常cause。
 */
@Getter
public class TavilyCallException extends RuntimeException {
  /**
   * 仅用于安全呈现和状态判定的固定原因。
   */
  private final String reason;

  /**
   * 请求已派发且不能证明远端研究未创建。
   */
  private final boolean outcomeUnknown;

  public TavilyCallException(String reason, boolean outcomeUnknown) {
    super("Tavily: " + reason);
    this.reason = reason;
    this.outcomeUnknown = outcomeUnknown;
  }
}
