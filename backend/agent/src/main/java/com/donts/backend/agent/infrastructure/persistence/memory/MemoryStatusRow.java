package com.donts.backend.agent.infrastructure.persistence.memory;

import java.time.Instant;

/**
 * 个人记忆当前生效状态投影行，用于会话快照回填记忆变更回执的实时 {@code revoked} 状态。
 *
 * @param id 个人记忆 UUID
 * @param status 当前状态编码（active / pending / revoked）
 * @param revokedAt 撤销时间戳，未撤销时为空
 */
record MemoryStatusRow(String id, String status, Instant revokedAt) {
  /** 判断该条个人记忆当前是否仍处于生效状态。 */
  boolean isActive() {
    return "active".equals(status) && revokedAt == null;
  }
}
