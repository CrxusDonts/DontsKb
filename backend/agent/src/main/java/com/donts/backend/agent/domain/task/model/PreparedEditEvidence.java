package com.donts.backend.agent.domain.task.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;

/**
 * 已准备但尚未完成正式提交的文档编辑提案或候选证据。
 *
 * @param deliveryId 绑定的交付项标识
 * @param proposalId 关联的审批提案标识，仅停留在候选态时可为空
 * @param proposalStatus 提案当前状态编码（如 pending / executing / unknown / draft）
 * @param documentId 目标知识文档标识
 */
public record PreparedEditEvidence(
    String deliveryId, String proposalId, String proposalStatus, String documentId)
    implements DeliveryEvidence {
  public PreparedEditEvidence {
    if (deliveryId == null || deliveryId.isBlank() || documentId == null || documentId.isBlank()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }
}
