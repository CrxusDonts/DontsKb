package com.donts.backend.publishing.interfaces.http.dto;

import com.donts.backend.core.BusinessException;
import com.donts.backend.core.ErrorCode;
import com.donts.backend.publishing.domain.model.SiteConfig;

/**
 * 站点草稿保存输入。
 *
 * @param baseRevision 当前修订，首次为0
 * @param draft 完整站点资料
 */
public record SiteInput(Long baseRevision, SiteConfig draft) {
  public SiteInput {
    PublishingInputRules.revision(baseRevision, true);
    if (draft == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }
}
