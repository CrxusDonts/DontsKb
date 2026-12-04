package com.donts.backend.agent.domain.task.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.fasterxml.jackson.annotation.JsonIgnore;
import java.util.List;
import lombok.Builder;

/**
 * 一次交付核验的汇总结果，聚合整体裁决、逐项交付状态、生效交付要求、可选答复与补做指示。
 *
 * @param verdict 本次核验的整体裁决
 * @param items 按顺序排列的逐项交付结果列表
 * @param requirements 本次评估使用的生效交付要求列表
 * @param answer 经过核验的可展示答复正文，无答复或未通过校验时可为 null
 * @param retryInstruction 当裁决为 NEEDS_WORK 时回注给模型的精确补做指令，否则为 null
 * @param blockerCode 当任务无法自动完成时的稳定阻塞原因编码，可为 null
 */
@Builder
public record DeliveryAssessment(
    DeliveryVerdict verdict,
    List<DeliveryItem> items,
    List<DeliveryRequirement> requirements,
    String answer,
    String retryInstruction,
    String blockerCode) {
  public DeliveryAssessment {
    if (verdict == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    items = items == null ? List.of() : List.copyOf(items);
    requirements = requirements == null ? List.of() : List.copyOf(requirements);
  }

  public DeliveryAssessment(
      DeliveryVerdict verdict,
      List<DeliveryItem> items,
      String answer,
      String retryInstruction,
      String blockerCode) {
    this(verdict, items, List.of(), answer, retryInstruction, blockerCode);
  }

  /**
   * 判断本轮是否已产生至少一项正式交付成果（即使整体仅部分完成）。
   *
   * @return 若存在已交付项则返回 true
   */
  public boolean hasDeliveredItems() {
    return items.stream().anyMatch(DeliveryItem::isDelivered);
  }

  /**
   * 判断整体裁决是否已全部达成。
   *
   * @return 若为 COMPLETE 则返回 true
   */
  @JsonIgnore
  public boolean isComplete() {
    return verdict == DeliveryVerdict.COMPLETE;
  }

  /**
   * 判断整体裁决是否正在等待用户决策。
   *
   * @return 若为 AWAITING_DECISION 则返回 true
   */
  @JsonIgnore
  public boolean isAwaitingDecision() {
    return verdict == DeliveryVerdict.AWAITING_DECISION;
  }
}
