package com.donts.backend.blog.infrastructure.persistence.share;

import com.donts.backend.blog.domain.share.DocumentShare;
import java.time.Instant;
import lombok.Builder;

/**
 * {@code document_shares} 表持久化投影行。
 *
 * @param id 分享记录主键
 * @param ownerId 归属账号主键
 * @param documentId 关联文档主键
 * @param token 分享令牌
 * @param enabled 是否开启
 * @param expiresAt 过期时刻
 * @param revision 乐观锁修订号
 * @param createdAt 创建时刻
 * @param updatedAt 更新时刻
 */
@Builder
public record DocumentShareRow(
    String id,
    String ownerId,
    String documentId,
    String token,
    boolean enabled,
    Instant expiresAt,
    long revision,
    Instant createdAt,
    Instant updatedAt) {

  /** 转换为领域对象。 */
  DocumentShare toDomain() {
    return DocumentShare.builder()
        .id(id)
        .ownerId(ownerId)
        .documentId(documentId)
        .token(token)
        .enabled(enabled)
        .expiresAt(expiresAt)
        .revision(revision)
        .createdAt(createdAt)
        .updatedAt(updatedAt)
        .build();
  }
}
