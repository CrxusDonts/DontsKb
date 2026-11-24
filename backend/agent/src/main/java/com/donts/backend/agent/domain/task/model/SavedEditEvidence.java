package com.donts.backend.agent.domain.task.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;

/**
 * 正式文章编辑已提交并产生新修订的权威回执证据。
 *
 * @param appliedTo 该回执精确对应的文档编辑交付要求
 * @param savedRevision 知识模块提交后返回的新文档修订号，必须严格大于基准修订
 * @param operationId 正式保存确认对应的幂等操作标识
 */
public record SavedEditEvidence(EditRequirement appliedTo, long savedRevision, String operationId)
    implements DeliveryEvidence {
  public SavedEditEvidence {
    if (appliedTo == null
        || operationId == null
        || operationId.isBlank()
        || savedRevision <= appliedTo.baseRevision()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    operationId = operationId.strip();
  }

  @Override
  public String deliveryId() {
    return appliedTo.deliveryId();
  }
}
