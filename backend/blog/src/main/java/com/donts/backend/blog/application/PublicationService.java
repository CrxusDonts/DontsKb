package com.donts.backend.blog.application;

import com.donts.backend.blog.application.cache.port.BlogPageCache;
import com.donts.backend.blog.application.dto.*;
import com.donts.backend.blog.domain.model.*;
import com.donts.backend.blog.domain.repository.PublishingRepository;
import com.donts.backend.blog.domain.repository.PublishingRepository.Operation;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.KnowledgeApi.DocumentSnapshot;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Clock;
import java.time.Instant;
import java.util.*;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

@Service
@Slf4j
@RequiredArgsConstructor
public class PublicationService {
  /** 发布事务存储入口。 */
  private final PublishingRepository store;

  /** 读取可信归属的知识文档快照。 */
  private final KnowledgeApi knowledge;

  /** 用于预览有效期与发布时刻的可信时钟。 */
  private final Clock clock;

  /** 在调用方事务中校验发布对象的归属和状态。 */
  private final PublishingAccess access;

  /** 负责媒体清单、授权与完整性校验。 */
  private final PublicationMedia media;

  private final BlogPageCache pageCache;

  @Transactional
  public PublicationReceipt publish(String owner, String previewId, String operationId) {
    PublishingRules.uuid(operationId);
    store.lockOwner(owner);
    String hash = hash("publish", previewId);
    Optional<Operation> previous = store.operation(owner, operationId);
    if (previous.isPresent()) {
      if (!previous.get().requestHash().equals(hash)) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      return previous.get().receipt();
    }
    PublicationSnapshot preview = access.requiredPreview(owner, previewId);
    SiteRecord site = access.requiredSite(owner);
    PostRecord post = null;
    if (site.revision() != preview.siteRevision()) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    if (preview.kindEnum() == PublicationKind.POST) {
      post = access.requiredPost(owner, preview.postId());
      if (post.revision() != preview.baseRevision()) {
        throw new BusinessException(ErrorCode.REVISION_CONFLICT);
      }
      DocumentSnapshot source = knowledge.readSnapshot(owner, post.sourceDocumentId());
      if (source.revision() != preview.source().revision()) {
        throw new BusinessException(ErrorCode.REVISION_CONFLICT);
      }
    } else if (site.revision() != preview.baseRevision()) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    media.validateManifest(owner, preview.resources());
    if (!store.consumePreview(owner, previewId)) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    Instant now = clock.instant();
    store.saveVersion(preview, now);
    PublicationReceipt receipt;
    if (post != null) {
      PostRecord changed =
          new PostRecord(
              post.id(),
              owner,
              post.siteId(),
              post.sourceDocumentId(),
              post.revision() + 1,
              post.metadata(),
              preview.id(),
              preview.metadata().slug(),
              post.publishedAt() == null ? now : post.publishedAt());
      store.savePost(changed);
      receipt =
          PublicationReceipt.published(
              post.id(),
              changed.revision(),
              preview.id(),
              preview.version(),
              PublishingRules.PUBLIC_BLOG_PATH_PREFIX
                  + site.draft().siteKey()
                  + "/"
                  + changed.fixedSlug(),
              now);
    } else {
      SiteRecord changed =
          new SiteRecord(site.id(), owner, site.revision() + 1, site.draft(), preview.id());
      store.saveSite(changed);
      receipt =
          PublicationReceipt.published(
              site.id(),
              changed.revision(),
              preview.id(),
              preview.version(),
              PublishingRules.PUBLIC_BLOG_PATH_PREFIX + site.draft().siteKey(),
              now);
    }
    store.saveOperation(owner, operationId, hash, receipt);
    invalidateAfterCommit();
    return receipt;
  }

  @Transactional
  public PublicationReceipt withdraw(
      String owner, String postId, long baseRevision, String operationId) {
    PublishingRules.uuid(operationId);
    store.lockOwner(owner);
    String hash = hash("withdraw", postId, Long.toString(baseRevision));
    Optional<Operation> previous = store.operation(owner, operationId);
    if (previous.isPresent()) {
      if (!previous.get().requestHash().equals(hash)) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      return previous.get().receipt();
    }
    PostRecord post = access.requiredPost(owner, postId);
    if (post.revision() != baseRevision) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    PublicationSnapshot version =
        post.currentVersionId() == null
            ? null
            : store.version(owner, post.currentVersionId()).orElse(null);
    PostRecord changed =
        new PostRecord(
            post.id(),
            owner,
            post.siteId(),
            post.sourceDocumentId(),
            post.revision() + 1,
            post.metadata(),
            null,
            post.fixedSlug(),
            post.publishedAt());
    store.savePost(changed);
    SiteRecord site = access.requiredSite(owner);
    PublicationReceipt receipt =
        PublicationReceipt.withdrawn(
            post.id(),
            changed.revision(),
            version == null ? null : version.id(),
            version == null ? 0 : version.version());
    store.saveOperation(owner, operationId, hash, receipt);
    invalidateAfterCommit();
    return receipt;
  }

  @Transactional
  public PublicationReceipt withdrawSite(String owner, long baseRevision, String operationId) {
    PublishingRules.uuid(operationId);
    store.lockOwner(owner);
    SiteRecord site = access.requiredSite(owner);
    String hash = hash("site-withdraw", site.id(), Long.toString(baseRevision));
    Optional<Operation> previous = store.operation(owner, operationId);
    if (previous.isPresent()) {
      if (!previous.get().requestHash().equals(hash)) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      return previous.get().receipt();
    }
    if (site.revision() != baseRevision) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    PublicationSnapshot version =
        site.currentVersionId() == null
            ? null
            : store.version(owner, site.currentVersionId()).orElse(null);
    SiteRecord changed = new SiteRecord(site.id(), owner, site.revision() + 1, site.draft(), null);
    store.saveSite(changed);
    PublicationReceipt receipt =
        PublicationReceipt.withdrawn(
            site.id(),
            changed.revision(),
            version == null ? null : version.id(),
            version == null ? 0 : version.version());
    store.saveOperation(owner, operationId, hash, receipt);
    invalidateAfterCommit();
    return receipt;
  }

  private void invalidateAfterCommit() {
    Runnable invalidate =
        () -> {
          try {
            pageCache.invalidate();
          } catch (RuntimeException error) {
            log.warn("博客页面缓存失效失败：{}", error.getClass().getSimpleName());
          }
        };
    if (!TransactionSynchronizationManager.isSynchronizationActive()) {
      invalidate.run();
      return;
    }
    TransactionSynchronizationManager.registerSynchronization(
        new TransactionSynchronization() {
          @Override
          public void afterCommit() {
            invalidate.run();
          }
        });
  }

  private static String hash(String... values) {
    try {
      HexFormat hex = HexFormat.of();
      MessageDigest hasher = MessageDigest.getInstance("SHA-256");
      String json = JsonUtils.toJson(List.of(values));
      byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
      byte[] digest = hasher.digest(bytes);
      return hex.formatHex(digest);
    } catch (NoSuchAlgorithmException _) {
      throw new BusinessException(ErrorCode.INTERNAL_ERROR);
    }
  }
}
