package com.donts.backend.knowledge.api.dto;

import java.time.Instant;

/**
 * 文档状态变更回执（版本恢复、移入回收站、从回收站恢复）。
 *
 * @param id        文档标识
 * @param title     当前文档标题
 * @param revision  变更后的最新修订号
 * @param updatedAt 变更时刻
 */
public record DocumentMutationResult(String id, String title, long revision, Instant updatedAt) {}
