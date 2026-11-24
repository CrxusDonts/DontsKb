package com.donts.backend.agent.domain.task.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;

/**
 * 已准备但尚未提交的收集条目提案证据。
 *
 * @param deliveryId 绑定的交付项标识
 * @param proposalId 关联的审批提案标识
 * @param proposalStatus 提案当前状态编码
 */
public record PreparedCaptureEvidence(String deliveryId, String proposalId, String proposalStatus)
    implements DeliveryEvidence {
  public PreparedCaptureEvidence {
    if (deliveryId == null || deliveryId.isBlank()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }
}
