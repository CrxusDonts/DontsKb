package com.donts.backend.agent.domain.task.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/** 会话与任务冻结使用的审批模式。 */
@Getter
@RequiredArgsConstructor
public enum ApprovalMode {
  /** 默认审批：所有正式写入、收集创建与外部操作均需用户确认后执行。 */
  DEFAULT("default", "默认审批"),
  /** Bypass 免审批：通过校验的站内写入与已授权外部操作自动执行，仍保留提问澄清与连接授权。 */
  BYPASS("bypass", "Bypass 免审批");

  /** 持久化与公开协议沿用的稳定编码。 */
  private final String code;

  /** 审批模式的中文说明。 */
  private final String desc;

  /**
   * 严格解析公开协议中的审批模式编码；非法取值拒绝。
   *
   * @param code 审批模式编码
   * @return 对应审批模式枚举
   */
  public static ApprovalMode fromCode(String code) {
    if (code != null) {
      for (ApprovalMode mode : values()) {
        if (mode.code.equals(code)) {
          return mode;
        }
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }

  /**
   * 解析持久化快照中的审批模式编码；缺失或为空时向后兼容归并为默认审批。
   *
   * @param code 可空审批模式编码
   * @return 对应审批模式枚举，缺失时返回 {@link #DEFAULT}
   */
  public static ApprovalMode fromCodeOrDefault(String code) {
    if (code == null || code.isBlank()) {
      return DEFAULT;
    }
    return fromCode(code);
  }
}
