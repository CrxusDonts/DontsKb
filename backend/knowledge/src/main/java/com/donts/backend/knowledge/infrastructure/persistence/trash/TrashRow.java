package com.donts.backend.knowledge.infrastructure.persistence.trash;

import java.time.Instant;
import lombok.Builder;

/**
 * 回收站状态转换所需的完整文档存储快照。
 *
 * @param id          文档标识
 * @param ownerId     已验证的账号归属
 * @param title       当前标题
 * @param contentJson JSONB输出的正文字符串
 * @param revision    当前修订号
 * @param createdAt   文档初次创建时刻
 * @param updatedAt   最近成功修改时刻
 */
@Builder
public record TrashRow(
    String id,
    String ownerId,
    String title,
    String contentJson,
    long revision,
    Instant createdAt,
    Instant updatedAt) {}
