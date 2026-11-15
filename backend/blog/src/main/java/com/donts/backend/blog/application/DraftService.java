package com.donts.backend.blog.application;

import com.donts.backend.blog.application.dto.*;
import com.donts.backend.blog.domain.model.*;
import com.donts.backend.blog.domain.repository.PublishingRepository;
import com.donts.backend.blog.domain.repository.PublishingRepository.Page;
import com.donts.backend.common.dto.PageResult;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.KnowledgeApi.DocumentSnapshot;
import java.util.*;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
public class DraftService {
  /** 发布事务存储入口。 */
  private final PublishingRepository store;

  /** 读取可信归属的知识文档快照。 */
  private final KnowledgeApi knowledge;

  /** 在调用方事务中校验发布对象的归属和状态。 */
  private final PublishingAccess access;

  @Transactional(readOnly = true)
  public SourceView source(String owner, String sourceId) {
    DocumentSnapshot source = knowledge.readSnapshot(owner, sourceId);
    PostRecord post = store.postForSource(owner, sourceId).orElse(null);
    Long publishedRevision =
        post != null && post.currentVersionId() != null
            ? store
                .version(owner, post.currentVersionId())
                .map(version -> version.source().revision())
                .orElse(null)
            : null;
    return new SourceView(post, source.revision(), source.title(), publishedRevision);
  }

  @Transactional
  public PostRecord saveDraft(
      String owner, String sourceId, long baseRevision, PostMetadata metadata) {
    store.lockOwner(owner);
    SiteRecord site = access.requiredSite(owner);
    knowledge.readSnapshot(owner, sourceId);
    PostRecord previous = store.postForSource(owner, sourceId).orElse(null);
    if ((previous == null ? 0 : previous.revision()) != baseRevision) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    if (previous != null
        && previous.fixedSlug() != null
        && !previous.fixedSlug().equals(metadata.slug())) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    PostRecord post =
        new PostRecord(
            previous == null ? UUID.randomUUID().toString() : previous.id(),
            owner,
            site.id(),
            sourceId,
            baseRevision + 1,
            metadata,
            previous == null ? null : previous.currentVersionId(),
            previous == null ? null : previous.fixedSlug(),
            previous == null ? null : previous.publishedAt());
    store.savePost(post);
    return post;
  }

  @Transactional(readOnly = true)
  public PageResult<PostRecord> posts(
      String owner, String q, String status, String tag, int page, int size) {
    PublishingRules.page(page, size);
    PublishingRules.text(q, 100, true);
    if (!status.isEmpty()) {
      PublicationStatus.fromCode(status);
    }
    if (!tag.isEmpty()) {
      PublishingRules.slug(tag);
    }
    Page<PostRecord> result = store.managementPosts(owner, q, status, tag, page, size);
    return new PageResult<>(result.items(), result.total(), page, size);
  }
}
