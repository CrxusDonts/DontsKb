package com.donts.backend.agent.domain.task.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;

/**
 * 已准备但尚未完成正式创建的新建文档提案或候选证据。
 *
 * @param deliveryId 绑定的交付项标识
 * @param proposalId 关联的审批提案标识，仅处于草稿候选态时可为空
 * @param proposalStatus 提案当前状态编码（如 pending / executing / unknown / draft）
 */
public record PreparedDocumentEvidence(String deliveryId, String proposalId, String proposalStatus)
    implements DeliveryEvidence {
  public PreparedDocumentEvidence {
    if (deliveryId == null || deliveryId.isBlank()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }
}
