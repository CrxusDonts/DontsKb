package com.donts.backend.agent.domain.task.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 单项交付的权威达成状态，区分正式交付、待批、草稿、未完成与结果未知。
 */
@Getter
@RequiredArgsConstructor
public enum DeliveryStatus {
  /**
   * 尚未产生有效证据或尚未开始处理。
   */
  PENDING("pending", "待交付"),

  /**
   * 已有权威证据确认正式交付完成。
   */
  DELIVERED("delivered", "已交付"),

  /**
   * 已生成不可变提案，正等待用户批准或回复。
   */
  PENDING_APPROVAL("pending_approval", "待审批"),

  /**
   * 仅存在未发布或未提交的草稿，不能冒充正式交付。
   */
  DRAFT("draft", "草稿"),

  /**
   * 尚缺少满足该项要求的必要证据，可继续补做。
   */
  INCOMPLETE("incomplete", "未完成"),

  /**
   * 已确认该项交付失败。
   */
  FAILED("failed", "失败"),

  /**
   * 外部或远端写入已派发但结果尚未核实，禁止盲目重放。
   */
  UNKNOWN("unknown", "结果待核实");

  /**
   * 数据库、事件与公开协议沿用的稳定小写状态编码。
   */
  private final String code;

  /**
   * 交付状态的中文说明。
   */
  private final String desc;

  /**
   * 按稳定编码解析交付状态；未知编码按非法输入拒绝。
   *
   * @param code 交付状态编码
   * @return 对应的交付状态枚举
   */
  public static DeliveryStatus fromCode(String code) {
    for (DeliveryStatus status : values()) {
      if (status.code.equals(code)) {
        return status;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
