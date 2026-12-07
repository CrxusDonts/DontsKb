package com.donts.backend.blog.infrastructure.persistence.share;

import com.donts.backend.blog.domain.share.DocumentShare;
import com.donts.backend.blog.domain.share.DocumentShareRepository;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.OwnerLockApi;
import java.util.List;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Repository;

/** 基于 MyBatis 的文章分享持久化适配器。 */
@Repository
@RequiredArgsConstructor
public class MybatisDocumentShareRepository implements DocumentShareRepository {
  /** 账号级串行化咨询锁作用域。 */
  private static final String LOCK_SCOPE = "share";

  /** SQL 映射器。 */
  private final DocumentShareMapper mapper;

  /** 跨模块账号存在性与事务级咨询锁契约。 */
  private final OwnerLockApi ownerLocks;

  @Override
  public void lockOwner(String ownerId) {
    if (!ownerLocks.lockOwner(LOCK_SCOPE, ownerId)) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
  }

  @Override
  public Optional<DocumentShare> findByOwnerAndDocument(String ownerId, String documentId) {
    return Optional.ofNullable(mapper.findByOwnerAndDocument(ownerId, documentId))
        .map(DocumentShareRow::toDomain);
  }

  @Override
  public Optional<DocumentShare> findByToken(String token) {
    return Optional.ofNullable(mapper.findByToken(token)).map(DocumentShareRow::toDomain);
  }

  @Override
  public List<DocumentShare> listByOwner(String ownerId) {
    return mapper.listByOwner(ownerId).stream().map(DocumentShareRow::toDomain).toList();
  }

  @Override
  public void insert(DocumentShare share) {
    DocumentShareRow row =
        DocumentShareRow.builder()
            .id(share.id())
            .ownerId(share.ownerId())
            .documentId(share.documentId())
            .token(share.token())
            .enabled(share.enabled())
            .expiresAt(share.expiresAt())
            .revision(share.revision())
            .createdAt(share.createdAt())
            .updatedAt(share.updatedAt())
            .build();
    try {
      mapper.insert(row);
    } catch (DataIntegrityViolationException _) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
  }

  @Override
  public boolean update(DocumentShare share, long expectedRevision) {
    try {
      int updated =
          mapper.update(
              share.ownerId(),
              share.documentId(),
              share.token(),
              share.enabled(),
              share.expiresAt(),
              share.revision(),
              expectedRevision,
              share.updatedAt());
      return updated == 1;
    } catch (DataIntegrityViolationException _) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
  }

  @Override
  public boolean deleteByOwnerAndDocument(String ownerId, String documentId) {
    return mapper.deleteByOwnerAndDocument(ownerId, documentId) == 1;
  }
}
