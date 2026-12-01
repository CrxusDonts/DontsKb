package com.donts.backend.agent.application.memory.port;

import com.donts.backend.agent.application.memory.dto.MemoryReviewSource;

/** 在事务外分析一次原话，返回仅在来源及租约复核通过的事务内同步执行的本地记忆变更。 */
public interface MemoryReviewProcessor {
  Runnable prepare(MemoryReviewSource source);
}
