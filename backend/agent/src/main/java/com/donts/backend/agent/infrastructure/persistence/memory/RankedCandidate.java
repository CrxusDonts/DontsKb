package com.donts.backend.agent.infrastructure.persistence.memory;

import java.time.Instant;

/**
 * 稀疏路或稠密路召回的轻量候选排序项。
 *
 * @param id 候选记忆或任务标识
 * @param updatedAt 候选最后更新时间（用于时间衰减或同分排序）
 */
public record RankedCandidate(String id, Instant updatedAt) {}
