package com.donts.backend.blog.interfaces.http.dto;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;

/**
 * 明确确认已检查的预览。
 *
 * @param previewId   预览标识
 * @param operationId 客户端幂等UUID
 */
public record PublishInput(String previewId, String operationId) {
  public PublishInput {
    if (previewId == null || operationId == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }
}
