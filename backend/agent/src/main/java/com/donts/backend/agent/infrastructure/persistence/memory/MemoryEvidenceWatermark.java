package com.donts.backend.agent.infrastructure.persistence.memory;

import java.time.Instant;

/**
 * 账号内限制旧消息重放的水位。
 *
 * @param evidenceAfter 变更发生时间
 * @param evidenceMessageId 同一已验证原话的多项操作许可
 */
public record MemoryEvidenceWatermark(Instant evidenceAfter, String evidenceMessageId) {}
