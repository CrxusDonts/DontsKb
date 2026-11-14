package com.donts.backend.blog.application;

import com.donts.backend.blog.application.dto.*;
import com.donts.backend.blog.domain.model.*;
import com.donts.backend.blog.domain.repository.PublishingRepository;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.*;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
public class SiteService {
  /** 发布事务存储入口。 */
  private final PublishingRepository store;

  @Transactional(readOnly = true)
  public SiteRecord site(String owner) {
    return store.site(owner).orElse(null);
  }

  @Transactional
  public SiteRecord saveSite(String owner, long baseRevision, SiteConfig draft) {
    store.lockOwner(owner);
    SiteRecord previous = store.site(owner).orElse(null);
    if ((previous == null ? 0 : previous.revision()) != baseRevision) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    if (previous != null && !previous.draft().siteKey().equals(draft.siteKey())) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    SiteRecord changed =
        new SiteRecord(
            previous == null ? UUID.randomUUID().toString() : previous.id(),
            owner,
            baseRevision + 1,
            draft,
            previous == null ? null : previous.currentVersionId());
    store.saveSite(changed);
    return changed;
  }
}
