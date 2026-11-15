package com.donts.backend.blog.interfaces.http.dto;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;

/**
 * 明确撤回当前文章。
 *
 * @param baseRevision 当前发布管理修订
 * @param operationId  客户端幂等UUID
 */
public record WithdrawInput(Long baseRevision, String operationId) {
  public WithdrawInput {
    PublishingInputRules.revision(baseRevision, false);
    if (operationId == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }
}
