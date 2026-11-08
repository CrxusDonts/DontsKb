package com.donts.backend.knowledge.domain.attachment.model;

import java.time.Instant;

/**
 * 文档与已上传私有附件的独立关联，不改变正文或历史。
 *
 * @param ownerId    同时拥有文档与附件的可信账号
 * @param documentId 文档标识
 * @param assetId    附件标识
 * @param createdAt  首次绑定时刻，重复绑定不改变排序
 */
public record DocumentAttachment(
    String ownerId, String documentId, String assetId, Instant createdAt) {
  /**
   * 每篇文档允许的唯一附件数量上限。
   */
  public static final int MAX_ATTACHMENTS = 100;
}
