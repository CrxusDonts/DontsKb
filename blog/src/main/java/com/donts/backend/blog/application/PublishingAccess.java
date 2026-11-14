package com.donts.backend.blog.application;

import com.donts.backend.blog.application.dto.*;
import com.donts.backend.blog.domain.model.*;
import com.donts.backend.blog.domain.repository.PublishingRepository;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.time.Clock;
import java.util.*;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

@Service
@RequiredArgsConstructor
public class PublishingAccess {
  /** 发布事务存储入口。 */
  private final PublishingRepository store;

  /** 用于预览有效期与发布时刻的可信时钟。 */
  private final Clock clock;

  public PublicationSnapshot requiredPreview(String owner, String id) {
    PublicationSnapshot preview =
        store.preview(owner, id).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    if (!preview.expiresAt().isAfter(clock.instant())) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    return preview;
  }

  public SiteRecord requiredSite(String owner) {
    return store.site(owner).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
  }

  public PostRecord requiredPost(String owner, String id) {
    return store.post(owner, id).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
  }

  public SiteRecord publicSiteRecord(String key) {
    PublishingRules.slug(key);
    SiteRecord site =
        store.siteByKey(key).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    if (site.currentVersionId() == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    return site;
  }
}
