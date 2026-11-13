package com.donts.backend.agent.application.tavily.dto;

import java.util.Locale;

/** 付费异步研究的产品状态，远端完成不自动完成本地任务。 */
public enum TavilyResearchState {
  /** 意图已提交本地数据库；崩溃后不得猜测远端尚未收到。 */
  PREPARED,
  /** 已绑定远端请求，可安全重查。 */
  SUBMITTED,
  /** 真实报告已保存为本人任务材料。 */
  COMPLETED,
  /** 收到明确拒绝或研究失败。 */
  FAILED,
  /** 请求可能已发送而未取得有效确认，禁止重复发起。 */
  UNKNOWN;

  public String code() {
    return name().toLowerCase(Locale.ROOT);
  }
}
