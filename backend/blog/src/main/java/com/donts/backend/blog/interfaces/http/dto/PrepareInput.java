package com.donts.backend.blog.interfaces.http.dto;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;

/**
 * 绑定确认时需要的两个独立修订。
 *
 * @param postId         发布文章标识
 * @param baseRevision   发布资料修订
 * @param sourceRevision 来源正文修订
 */
public record PrepareInput(String postId, Long baseRevision, Long sourceRevision) {
  public PrepareInput {
    PublishingInputRules.revision(baseRevision, false);
    PublishingInputRules.revision(sourceRevision, false);
    if (postId == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }
}
