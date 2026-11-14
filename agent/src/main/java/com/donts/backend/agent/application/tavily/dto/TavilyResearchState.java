package com.donts.backend.agent.application.tavily.dto;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 付费异步研究的产品状态，远端完成不自动完成本地任务。
 */
@Getter
@RequiredArgsConstructor
public enum TavilyResearchState {
  /**
   * 意图已提交本地数据库；崩溃后不得猜测远端尚未收到。
   */
  PREPARED("prepared", "研究意图已提交本地数据库"),
  /**
   * 已绑定远端请求，可安全重查。
   */
  SUBMITTED("submitted", "已绑定远端研究请求"),
  /**
   * 真实报告已保存为本人任务材料。
   */
  COMPLETED("completed", "研究报告已保存为任务材料"),
  /**
   * 收到明确拒绝或研究失败。
   */
  FAILED("failed", "远端拒绝或研究失败"),
  /**
   * 请求可能已发送而未取得有效确认，禁止重复发起。
   */
  UNKNOWN("unknown", "研究请求结果未知");

  /**
   * 协议与内部流转使用的稳定状态编码。
   */
  private final String code;

  /**
   * 状态的中文说明。
   */
  private final String desc;

  /**
   * 将稳定状态编码解析为研究状态枚举。
   *
   * @param code 状态编码
   * @return 对应的异步研究状态
   */
  public static TavilyResearchState fromCode(String code) {
    for (TavilyResearchState state : values()) {
      if (state.code.equals(code)) {
        return state;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
