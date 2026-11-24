package com.donts.backend.agent.domain.task.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;

/**
 * 已正式发布至工作台产物视图的文件交付证据。
 *
 * @param deliveryId 绑定的交付项标识，可为空表示按路径或顺序匹配
 * @param ref 已发布产物的精确版本引用
 * @param label 产物可读标题或文件名
 */
public record PublishedOutputEvidence(String deliveryId, OutputRef ref, String label)
    implements DeliveryEvidence {
  public PublishedOutputEvidence {
    if (ref == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }
}
