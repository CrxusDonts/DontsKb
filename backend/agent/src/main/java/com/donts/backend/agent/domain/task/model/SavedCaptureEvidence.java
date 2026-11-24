package com.donts.backend.agent.domain.task.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;

/**
 * 收集条目已正式写入收集箱的权威回执证据。
 *
 * @param deliveryId 绑定的交付项标识
 * @param ref 新建收集条目的引用及修订
 * @param operationId 正式写入操作标识
 */
public record SavedCaptureEvidence(String deliveryId, CaptureRef ref, String operationId)
    implements DeliveryEvidence {
  public SavedCaptureEvidence {
    if (deliveryId == null
        || deliveryId.isBlank()
        || ref == null
        || operationId == null
        || operationId.isBlank()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }
}
