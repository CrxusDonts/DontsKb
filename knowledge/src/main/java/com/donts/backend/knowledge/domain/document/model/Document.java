package com.donts.backend.knowledge.domain.document.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.UUID;

/**
 * 不可变文档状态，变更产生新状态，旧状态仍可用于生成历史。
 *
 * @param id        文档唯一标识
 * @param ownerId   文档所属账号，来自可信认证上下文
 * @param title     归一化后的标题，允许空字符串但不接受 null，最多 200 个码点
 * @param content   已校验的结构化正文
 * @param revision  当前修订，从 1 开始，每次成功保存增加 1
 * @param createdAt 创建时间
 * @param updatedAt 最近成功修改时间
 */
public record Document(
    String id,
    String ownerId,
    String title,
    DocumentContent content,
    long revision,
    Instant createdAt,
    Instant updatedAt) {
  public Document {
    if (id == null
        || ownerId == null
        || content == null
        || revision < 1
        || createdAt == null
        || updatedAt == null
        || title == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    title = normalizeTitle(title);
  }

  public static Document create(
      String ownerId, String title, DocumentContent content, Instant now) {
    return new Document(
        UUID.randomUUID().toString(), ownerId, title == null ? "" : title, content, 1, now, now);
  }

  /**
   * 新建批量导入的受控标识，始终修订1，不提供覆盖既有记录的语义。
   */
  public static Document createWithId(
      String id, String ownerId, String title, DocumentContent content, Instant now) {
    try {
      if (id == null || !UUID.fromString(id).toString().equalsIgnoreCase(id)) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
    } catch (IllegalArgumentException failure) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return new Document(id, ownerId, title == null ? "" : title, content, 1, now, now);
  }

  private static String normalizeTitle(String title) {
    String normalized = title.strip();
    if (normalized.codePointCount(0, normalized.length()) > 200
        || !StandardCharsets.UTF_8.newEncoder().canEncode(normalized)
        || normalized.codePoints().anyMatch(Character::isISOControl)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return normalized;
  }

  public Document save(long expectedRevision, String title, DocumentContent content, Instant now) {
    if (expectedRevision != revision) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    return new Document(
        id,
        ownerId,
        title == null ? "" : title,
        content,
        Math.addExact(revision, 1),
        createdAt,
        now);
  }
}
