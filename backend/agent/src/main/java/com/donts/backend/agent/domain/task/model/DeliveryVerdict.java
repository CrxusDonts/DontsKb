package com.donts.backend.agent.domain.task.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 任务在当前目标修订下的整体交付裁决，用于驱动执行循环补做、暂停、部分交付或完成。
 */
@Getter
@RequiredArgsConstructor
public enum DeliveryVerdict {
  /**
   * 所有必选交付项均已被权威证据满足。
   */
  COMPLETE("complete", "全部达成"),

  /**
   * 存在等待用户审批或澄清的必选交付项，任务应进入等待确认状态。
   */
  AWAITING_DECISION("awaiting_decision", "等待用户决定"),

  /**
   * 仍有未满足项且未进入不可恢复终态，执行循环可继续补做。
   */
  NEEDS_WORK("needs_work", "需要继续补做"),

  /**
   * 已有至少一项交付成功落地，但其余必选项未能完成，需要向用户展示已交付成果与缺口。
   */
  PARTIAL_DELIVERED("partial_delivered", "部分已交付"),

  /**
   * 尚未取得有效交付且任务已受阻。
   */
  BLOCKED("blocked", "执行受阻");

  /**
   * 内部与日志沿用的稳定小写裁决编码。
   */
  private final String code;

  /**
   * 裁决结论的中文说明。
   */
  private final String desc;

  /**
   * 按稳定编码解析交付裁决；未知编码按非法输入拒绝。
   *
   * @param code 裁决编码
   * @return 对应的交付裁决枚举
   */
  public static DeliveryVerdict fromCode(String code) {
    for (DeliveryVerdict verdict : values()) {
      if (verdict.code.equals(code)) {
        return verdict;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
