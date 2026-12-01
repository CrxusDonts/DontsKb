package com.donts.backend.agent.infrastructure.persistence.memory;

import java.time.Instant;

/**
 * 单次历史回顾的固定时间上界与已扫账号游标。
 *
 * @param afterOwner 最后处理的账号（不包含）
 * @param cutoff 迁移时冻结的历史上界
 */
public record MemoryReviewBackfill(String afterOwner, Instant cutoff) {}
