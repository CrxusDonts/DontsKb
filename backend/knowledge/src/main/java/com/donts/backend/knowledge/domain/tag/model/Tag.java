package com.donts.backend.knowledge.domain.tag.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.time.Instant;
import java.util.UUID;

/**
 * 个人账号的标签，名称归一化和字符规则不依赖存储或 JSON 框架。
 *
 * @param id        标签标识
 * @param ownerId   所属账号标识，由可信身份提供
 * @param name      去除首尾空白后的名称，1–50 个 Unicode 码点
 * @param createdAt 服务端创建时刻，改名后保持不变
 */
public record Tag(String id, String ownerId, String name, Instant createdAt) {
  public Tag {
    if (id == null || ownerId == null || createdAt == null || name == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    name = normalizeName(name);
  }

  public static String normalizeName(String name) {
    if (name == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String normalized = name.strip();
    if (normalized.isEmpty()
        || normalized.codePointCount(0, normalized.length()) > 50
        || normalized
            .codePoints()
            .anyMatch(
                codePoint ->
                    Character.isISOControl(codePoint)
                        || (codePoint >= Character.MIN_SURROGATE
                            && codePoint <= Character.MAX_SURROGATE))) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return normalized;
  }

  public static Tag create(String ownerId, String name, Instant now) {
    return new Tag(UUID.randomUUID().toString(), ownerId, name, now);
  }

  public Tag rename(String name) {
    return new Tag(id, ownerId, name, createdAt);
  }
}
