package com.donts.backend.agent.domain.task.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;

/**
 * 外部受控连接操作已生成待审批提案的证据。
 *
 * @param deliveryId 绑定的交付项标识
 * @param proposalId 审批提案标识
 * @param proposalKind 提案类型编码
 * @param targetId 外部资源目标标识
 */
public record PendingActionEvidence(
    String deliveryId, String proposalId, String proposalKind, String targetId)
    implements DeliveryEvidence {
  public PendingActionEvidence {
    if (deliveryId == null
        || deliveryId.isBlank()
        || proposalId == null
        || proposalId.isBlank()
        || proposalKind == null
        || proposalKind.isBlank()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }
}
