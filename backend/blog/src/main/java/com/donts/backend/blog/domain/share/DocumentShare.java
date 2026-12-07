package com.donts.backend.blog.domain.share;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.time.Instant;
import lombok.Builder;

/**
 * 单篇文章的私密链接分享聚合记录。
 *
 * @param id 分享记录主键
 * @param ownerId 归属账号主键
 * @param documentId 关联知识文档主键
 * @param token URL 安全随机分享令牌
 * @param enabled 是否开启对外只读访问
 * @param expiresAt 可选过期时刻，null 表示永久有效
 * @param revision 乐观锁修订号
 * @param createdAt 首次创建时间
 * @param updatedAt 最近更新时间
 */
@Builder(toBuilder = true)
public record DocumentShare(
    String id,
    String ownerId,
    String documentId,
    String token,
    boolean enabled,
    Instant expiresAt,
    long revision,
    Instant createdAt,
    Instant updatedAt) {

  public DocumentShare {
    if (id == null
        || id.isBlank()
        || ownerId == null
        || ownerId.isBlank()
        || documentId == null
        || documentId.isBlank()
        || !DocumentShareRules.isValidToken(token)
        || revision < 1
        || createdAt == null
        || updatedAt == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  /** 当前时刻该分享链接是否已过期。 */
  public boolean isExpired(Instant now) {
    return expiresAt != null && !expiresAt.isAfter(now);
  }

  /** 当前时刻该分享链接是否允许匿名访问。 */
  public boolean isAccessible(Instant now) {
    return enabled && !isExpired(now);
  }
}
