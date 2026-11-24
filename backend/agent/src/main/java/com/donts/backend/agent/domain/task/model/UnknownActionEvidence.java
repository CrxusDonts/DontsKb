package com.donts.backend.agent.domain.task.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;

/**
 * 外部受控操作已派发但远端结果尚未确认的证据，禁止自动重放，须先核实原操作。
 *
 * @param deliveryId 绑定的交付项标识
 * @param proposalId 审批提案标识
 * @param operationId 已派发的操作标识
 * @param diagnostic 诊断说明，可为空
 */
public record UnknownActionEvidence(
    String deliveryId, String proposalId, String operationId, String diagnostic)
    implements DeliveryEvidence {
  public UnknownActionEvidence {
    if (deliveryId == null || deliveryId.isBlank() || proposalId == null || proposalId.isBlank()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }
}
