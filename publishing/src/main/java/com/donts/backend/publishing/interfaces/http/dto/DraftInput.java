package com.donts.backend.publishing.interfaces.http.dto;

import com.donts.backend.core.BusinessException;
import com.donts.backend.core.ErrorCode;
import com.donts.backend.publishing.domain.model.PostMetadata;

/**
 * 发布资料草稿输入。
 *
 * @param sourceDocumentId 归属来源页面
 * @param baseRevision 当前资料修订，首次为0
 * @param metadata 完整公开资料
 */
public record DraftInput(String sourceDocumentId, Long baseRevision, PostMetadata metadata) {
  public DraftInput {
    PublishingInputRules.revision(baseRevision, true);
    if (sourceDocumentId == null || metadata == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }
}
