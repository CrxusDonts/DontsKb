package com.donts.backend.blog.application.share;

import com.donts.backend.blog.application.PublicationMedia;
import com.donts.backend.blog.application.dto.PublicMedia;
import com.donts.backend.blog.application.render.BlogHtmlEmbed;
import com.donts.backend.blog.application.render.BlogRenderer;
import com.donts.backend.blog.application.share.dto.DocumentShareItem;
import com.donts.backend.blog.application.share.dto.DocumentShareView;
import com.donts.backend.blog.application.share.dto.RenderedSharedDocument;
import com.donts.backend.blog.application.share.dto.ShareExpirationPolicy;
import com.donts.backend.blog.domain.model.ContentProjection;
import com.donts.backend.blog.domain.model.MediaBinding;
import com.donts.backend.blog.domain.model.PublishingRules;
import com.donts.backend.blog.domain.share.DocumentShare;
import com.donts.backend.blog.domain.share.DocumentShareRepository;
import com.donts.backend.blog.domain.share.DocumentShareRules;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.KnowledgeApi.DocumentReference;
import com.donts.backend.knowledge.api.KnowledgeApi.DocumentSnapshot;
import com.google.common.base.Utf8;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.apache.commons.lang3.StringUtils;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 单篇文章私密链接分享管理与实时只读渲染服务。 */
@Service
public class DocumentShareService {
  /** 单次查询归属文档的最大批量，遵循 KnowledgeApi 约束。 */
  private static final int DOCUMENT_BATCH_SIZE = 100;

  /** 进程内渲染结果缓存最大条目数。 */
  private static final int MAX_CACHE_ENTRIES = 32;

  /** 渲染缓存存活时间。 */
  private static final Duration CACHE_TTL = Duration.ofMinutes(5);

  /** 未命名文档的兜底展示标题。 */
  private static final String UNTITLED = "未命名页面";

  private final DocumentShareRepository repository;
  private final KnowledgeApi knowledge;
  private final PublicationMedia media;
  private final BlogRenderer renderer;
  private final Clock clock;
  private final String publicOrigin;

  private final Object cacheLock = new Object();
  private final Map<String, CachedPage> renderCache = new LinkedHashMap<>(16, 0.75f, true);

  public DocumentShareService(
      DocumentShareRepository repository,
      KnowledgeApi knowledge,
      PublicationMedia media,
      BlogRenderer renderer,
      Clock clock,
      @Value("${BACKEND_BLOG_PUBLIC_ORIGIN:${backend.identity.app-origin:http://localhost:5173}}")
          String publicOrigin) {
    this.repository = repository;
    this.knowledge = knowledge;
    this.media = media;
    this.renderer = renderer;
    this.clock = clock;
    this.publicOrigin = StringUtils.removeEnd(publicOrigin.trim(), "/");
  }

  /** 列出当前账号下全部文章分享记录，并补充对应源文档的标题与活动状态。 */
  public List<DocumentShareItem> list(String ownerId) {
    List<DocumentShare> shares = repository.listByOwner(ownerId);
    if (shares.isEmpty()) {
      return List.of();
    }
    Map<String, DocumentReference> references = resolveReferences(ownerId, shares);
    Instant now = clock.instant();
    List<DocumentShareItem> items = new ArrayList<>(shares.size());
    for (DocumentShare share : shares) {
      DocumentReference ref = references.get(share.documentId());
      String title = ref == null ? "" : ref.title();
      boolean active = ref != null && !ref.trashed();
      DocumentShareItem item =
          DocumentShareItem.builder()
              .id(share.id())
              .documentId(share.documentId())
              .documentTitle(title)
              .documentActive(active)
              .token(share.token())
              .url(shareUrl(share.token()))
              .enabled(share.enabled())
              .expired(share.isExpired(now))
              .expiresAt(share.expiresAt())
              .revision(share.revision())
              .createdAt(share.createdAt())
              .updatedAt(share.updatedAt())
              .build();
      items.add(item);
    }
    return List.copyOf(items);
  }

  /** 读取单篇归属文章的当前分享状态；从未创建分享记录时返回空。 */
  public Optional<DocumentShareView> get(String ownerId, String documentId) {
    String normalizedDocId = PublishingRules.uuid(documentId);
    requireOwnedDocument(ownerId, normalizedDocId);
    Instant now = clock.instant();
    return repository
        .findByOwnerAndDocument(ownerId, normalizedDocId)
        .map(share -> toView(share, now));
  }

  /** 创建或更新单篇文章的分享状态与有效期。 */
  @Transactional
  public DocumentShareView upsert(
      String ownerId,
      String documentId,
      boolean enabled,
      ShareExpirationPolicy policy,
      Instant expiresAt,
      Long baseRevision) {
    String normalizedDocId = PublishingRules.uuid(documentId);
    repository.lockOwner(ownerId);
    Instant now = clock.instant();
    Optional<DocumentShare> existingOpt =
        repository.findByOwnerAndDocument(ownerId, normalizedDocId);
    if (existingOpt.isEmpty()) {
      return createShare(ownerId, normalizedDocId, enabled, policy, expiresAt, baseRevision, now);
    }
    return updateShare(ownerId, existingOpt.get(), enabled, policy, expiresAt, baseRevision, now);
  }

  /** 轮换单篇文章的随机分享令牌，旧链接与旧媒体路径即刻失效。 */
  @Transactional
  public DocumentShareView rotate(String ownerId, String documentId, long baseRevision) {
    String normalizedDocId = PublishingRules.uuid(documentId);
    if (baseRevision < 1) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    repository.lockOwner(ownerId);
    DocumentShare existing =
        repository
            .findByOwnerAndDocument(ownerId, normalizedDocId)
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    if (existing.revision() != baseRevision) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    Instant now = clock.instant();
    DocumentShare rotated =
        existing.toBuilder()
            .token(DocumentShareRules.generateToken())
            .revision(existing.revision() + 1)
            .updatedAt(now)
            .build();
    if (!repository.update(rotated, baseRevision)) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    return toView(rotated, now);
  }

  /** 永久删除单篇文章的分享记录；记录不存在返回 404。 */
  @Transactional
  public void delete(String ownerId, String documentId) {
    String normalizedDocId = PublishingRules.uuid(documentId);
    repository.lockOwner(ownerId);
    if (!repository.deleteByOwnerAndDocument(ownerId, normalizedDocId)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
  }

  /** 匿名读取有效分享链接对应的实时文章渲染结果；无效、关闭、过期或文章在回收站统一返回 404。 */
  public RenderedSharedDocument readPage(String token) {
    DocumentShare share = requireAccessibleShare(token);
    DocumentSnapshot snapshot = readActiveDocument(share);
    String cacheKey = share.id() + ":" + share.token() + ":" + snapshot.revision();
    RenderedSharedDocument cached = getCached(cacheKey, clock.instant());
    if (cached != null) {
      return cached;
    }
    List<MediaBinding> bindings =
        media.shareManifest(share.ownerId(), share.id(), share.token(), snapshot.content());
    Map<String, BlogHtmlEmbed> inlineHtml =
        media.inlineHtml(share.ownerId(), snapshot.content(), bindings);
    String mediaPrefix = DocumentShareRules.SHARE_PATH_PREFIX + share.token() + "/media/";
    ContentProjection projection =
        renderer.render(snapshot.content(), mediaPrefix, bindings, List.of(), "", inlineHtml);
    String displayTitle = StringUtils.isBlank(snapshot.title()) ? UNTITLED : snapshot.title();
    int minutes = DocumentShareRules.readingMinutes(projection.text());
    RenderedSharedDocument rendered =
        new RenderedSharedDocument(
            displayTitle, projection.html(), projection.headings(), minutes, snapshot.updatedAt());
    if (Utf8.encodedLength(projection.html()) <= DocumentShareRules.MAX_CACHE_HTML_BYTES) {
      putCached(cacheKey, rendered, clock.instant());
    }
    return rendered;
  }

  /** 匿名读取有效分享链接正文引用的安全图片字节；无效、关闭、过期、未引用或非图片统一返回 404。 */
  public PublicMedia readMedia(String token, String mediaKey) {
    if (!DocumentShareRules.isValidMediaKey(mediaKey)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    DocumentShare share = requireAccessibleShare(token);
    DocumentSnapshot snapshot = readActiveDocument(share);
    return media.readShareMedia(
        share.ownerId(), share.id(), share.token(), snapshot.content(), mediaKey);
  }

  private DocumentShareView createShare(
      String ownerId,
      String documentId,
      boolean enabled,
      ShareExpirationPolicy policy,
      Instant expiresAt,
      Long baseRevision,
      Instant now) {
    if (enabled) {
      knowledge.requireActiveDocuments(ownerId, List.of(documentId));
    } else {
      requireOwnedDocument(ownerId, documentId);
    }
    if (baseRevision != null && baseRevision != 0L) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    ShareExpirationPolicy effectivePolicy = policy == null ? ShareExpirationPolicy.NEVER : policy;
    if (effectivePolicy == ShareExpirationPolicy.KEEP) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    Instant resolvedExpiry = resolveExpiry(effectivePolicy, expiresAt, null, now);
    DocumentShare created =
        DocumentShare.builder()
            .id(UUID.randomUUID().toString())
            .ownerId(ownerId)
            .documentId(documentId)
            .token(DocumentShareRules.generateToken())
            .enabled(enabled)
            .expiresAt(resolvedExpiry)
            .revision(1L)
            .createdAt(now)
            .updatedAt(now)
            .build();
    repository.insert(created);
    return toView(created, now);
  }

  private DocumentShareView updateShare(
      String ownerId,
      DocumentShare existing,
      boolean enabled,
      ShareExpirationPolicy policy,
      Instant expiresAt,
      Long baseRevision,
      Instant now) {
    if (baseRevision == null || baseRevision < 1) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (existing.revision() != baseRevision) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    ShareExpirationPolicy effectivePolicy = policy == null ? ShareExpirationPolicy.KEEP : policy;
    Instant resolvedExpiry = resolveExpiry(effectivePolicy, expiresAt, existing.expiresAt(), now);
    if (enabled) {
      if (resolvedExpiry != null && !resolvedExpiry.isAfter(now)) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      knowledge.requireActiveDocuments(ownerId, List.of(existing.documentId()));
    }
    DocumentShare updated =
        existing.toBuilder()
            .enabled(enabled)
            .expiresAt(resolvedExpiry)
            .revision(existing.revision() + 1)
            .updatedAt(now)
            .build();
    if (!repository.update(updated, baseRevision)) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    return toView(updated, now);
  }

  private static Instant resolveExpiry(
      ShareExpirationPolicy policy,
      Instant requestedExpiresAt,
      Instant currentExpiresAt,
      Instant now) {
    return switch (policy) {
      case KEEP -> {
        if (requestedExpiresAt != null) {
          throw new BusinessException(ErrorCode.INVALID_INPUT);
        }
        yield currentExpiresAt;
      }
      case NEVER -> {
        if (requestedExpiresAt != null) {
          throw new BusinessException(ErrorCode.INVALID_INPUT);
        }
        yield null;
      }
      case UNTIL -> {
        if (requestedExpiresAt == null || !requestedExpiresAt.isAfter(now)) {
          throw new BusinessException(ErrorCode.INVALID_INPUT);
        }
        yield requestedExpiresAt;
      }
    };
  }

  private DocumentShare requireAccessibleShare(String token) {
    if (!DocumentShareRules.isValidToken(token)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    DocumentShare share =
        repository.findByToken(token).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    if (!share.isAccessible(clock.instant())) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    return share;
  }

  private DocumentSnapshot readActiveDocument(DocumentShare share) {
    return knowledge.readSnapshot(share.ownerId(), share.documentId());
  }

  private void requireOwnedDocument(String ownerId, String documentId) {
    List<DocumentReference> owned = knowledge.listOwnedDocuments(ownerId, List.of(documentId));
    if (owned.isEmpty()) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
  }

  private Map<String, DocumentReference> resolveReferences(
      String ownerId, List<DocumentShare> shares) {
    List<String> ids = shares.stream().map(DocumentShare::documentId).distinct().toList();
    Map<String, DocumentReference> references = new LinkedHashMap<>();
    for (int start = 0; start < ids.size(); start += DOCUMENT_BATCH_SIZE) {
      List<String> batch = ids.subList(start, Math.min(ids.size(), start + DOCUMENT_BATCH_SIZE));
      for (DocumentReference ref : knowledge.listOwnedDocuments(ownerId, batch)) {
        references.put(ref.id(), ref);
      }
    }
    return references;
  }

  private DocumentShareView toView(DocumentShare share, Instant now) {
    return DocumentShareView.builder()
        .id(share.id())
        .documentId(share.documentId())
        .token(share.token())
        .url(shareUrl(share.token()))
        .enabled(share.enabled())
        .expired(share.isExpired(now))
        .expiresAt(share.expiresAt())
        .revision(share.revision())
        .createdAt(share.createdAt())
        .updatedAt(share.updatedAt())
        .build();
  }

  private String shareUrl(String token) {
    return publicOrigin + DocumentShareRules.SHARE_PATH_PREFIX + token;
  }

  private RenderedSharedDocument getCached(String key, Instant now) {
    synchronized (cacheLock) {
      CachedPage entry = renderCache.get(key);
      if (entry == null) {
        return null;
      }
      if (entry.expiresAt().isBefore(now)) {
        renderCache.remove(key);
        return null;
      }
      return entry.page();
    }
  }

  private void putCached(String key, RenderedSharedDocument page, Instant now) {
    synchronized (cacheLock) {
      renderCache.put(key, new CachedPage(page, now.plus(CACHE_TTL)));
      while (renderCache.size() > MAX_CACHE_ENTRIES) {
        String eldestKey = renderCache.keySet().iterator().next();
        renderCache.remove(eldestKey);
      }
    }
  }

  private record CachedPage(RenderedSharedDocument page, Instant expiresAt) {}
}
