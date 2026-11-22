package com.donts.backend.agent.application.approval.dto;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 用户对不可变审批提案执行的权威动作类型。
 */
@Getter
@RequiredArgsConstructor
public enum ApprovalAction {
  /**
   * 确认执行提案。
   */
  CONFIRM("confirm", "确认执行提案"),
  /**
   * 拒绝提案。
   */
  REJECT("reject", "拒绝提案"),
  /**
   * 核实未知外部操作。
   */
  RECONCILE("reconcile", "核实未知外部操作"),

  /**
   * 提交确认回复。
   */
  RESPOND("respond", "提交确认回复");

  /**
   * 持久化审计记录使用的稳定编码。
   */
  private final String code;

  /**
   * 审批动作的中文说明。
   */
  private final String desc;

  /**
   * 将稳定编码解析为审批动作枚举。
   *
   * @param code 审批动作编码
   * @return 对应的审批动作
   */
  public static ApprovalAction fromCode(String code) {
    for (ApprovalAction action : values()) {
      if (action.code.equals(code)) {
        return action;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
