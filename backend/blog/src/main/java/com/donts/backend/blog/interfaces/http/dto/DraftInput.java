package com.donts.backend.blog.interfaces.http.dto;

import com.donts.backend.blog.domain.model.PostMetadata;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;

/**
 * 发布资料草稿输入。
 *
 * @param sourceDocumentId 归属来源页面
 * @param baseRevision     当前资料修订，首次为0
 * @param metadata         完整公开资料
 */
public record DraftInput(String sourceDocumentId, Long baseRevision, PostMetadata metadata) {
  public DraftInput {
    PublishingInputRules.revision(baseRevision, true);
    if (sourceDocumentId == null || metadata == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }
}
