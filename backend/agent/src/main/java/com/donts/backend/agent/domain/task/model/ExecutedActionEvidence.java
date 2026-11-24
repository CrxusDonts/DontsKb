package com.donts.backend.agent.domain.task.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;

/**
 * 外部受控连接操作已确认执行完成的权威回执证据。
 *
 * @param deliveryId 绑定的交付项标识
 * @param ref 对应提案的引用
 * @param operationId 正式确认与核实的操作标识
 */
public record ExecutedActionEvidence(String deliveryId, ProposalRef ref, String operationId)
    implements DeliveryEvidence {
  public ExecutedActionEvidence {
    if (deliveryId == null
        || deliveryId.isBlank()
        || ref == null
        || operationId == null
        || operationId.isBlank()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }
}
