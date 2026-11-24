package com.donts.backend.agent.domain.task.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;

/**
 * 新建知识文档已正式提交的权威回执证据。
 *
 * @param deliveryId 绑定的交付项标识
 * @param ref 新建文档的稳定引用及初始修订
 * @param operationId 正式创建操作标识
 */
public record CreatedDocumentEvidence(String deliveryId, DocumentRef ref, String operationId)
    implements DeliveryEvidence {
  public CreatedDocumentEvidence {
    if (deliveryId == null
        || deliveryId.isBlank()
        || ref == null
        || operationId == null
        || operationId.isBlank()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }
}
