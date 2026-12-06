package com.donts.backend.agent.infrastructure.persistence.memory;

import java.util.function.Supplier;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/** 在单次只读数据库事务内执行混合检索（保证 {@code SET LOCAL hnsw.iterative_scan} 生效并隔离事务边界）。 */
@Component
class HybridReadExecutor {
  /** 在只读事务内执行检索操作并返回结果。 */
  @Transactional(readOnly = true)
  <T> T runReadOnly(Supplier<T> action) {
    return action.get();
  }
}
