package com.donts.backend.agent.infrastructure.persistence.idempotency;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/** 定时按分作用域 TTL 清理已过期的 Agent 幂等操作回执。 */
@Repository
@RequiredArgsConstructor
@Slf4j
public class AgentIdempotencyMaintenance {
  /** 统一幂等操作表 Mapper。 */
  private final AgentIdempotencyMapper mapper;

  /**
   * 执行一次分作用域过期幂等回执清理。
   *
   * @return 本轮删除的过期记录条数
   */
  @Transactional
  public int pruneExpired() {
    int removed = mapper.pruneExpired();
    if (removed > 0) {
      log.debug("已清理过期 Agent 幂等回执 {} 条", removed);
    }
    return removed;
  }
}
