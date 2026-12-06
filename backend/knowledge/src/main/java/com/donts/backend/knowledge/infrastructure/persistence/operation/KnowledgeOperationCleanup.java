package com.donts.backend.knowledge.infrastructure.persistence.operation;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * 模块内定时清理超过 30 天的知识库已完成幂等操作记录（跳过仍处于 uploading 状态的导入作业）。
 */
@Component
@Slf4j
@EnableScheduling
@RequiredArgsConstructor
@ConditionalOnProperty(
    name = "backend.knowledge.cleanup-enabled",
    havingValue = "true",
    matchIfMissing = true)
public class KnowledgeOperationCleanup {
  /**
   * 幂等操作记录保留窗口，统一为 30 天。
   */
  public static final Duration RETENTION = Duration.ofDays(30);

  /**
   * 知识库幂等操作维护映射，仅访问本模块物理表。
   */
  private final KnowledgeOperationMapper mapper;

  /**
   * 统一业务时钟，便于按确定时间窗口执行过期清理。
   */
  private final Clock clock;

  /**
   * 低频周期触发清理；异常仅记安全摘要日志，避免中断调度线程。
   */
  @Scheduled(fixedDelay = 3_600_000L, initialDelay = 300_000L)
  public void cleanExpired() {
    try {
      int deleted = pruneExpired();
      if (deleted > 0) {
        log.info("知识库过期幂等操作清理完成，删除 {} 条记录", deleted);
      }
    } catch (RuntimeException failure) {
      log.warn("知识库幂等操作定时清理暂未完成 ({})", failure.getClass().getSimpleName());
    }
  }

  /**
   * 立即清理超过 30 天且非 uploading 状态的知识库幂等操作记录。
   *
   * @return 实际删除的记录数
   */
  public int pruneExpired() {
    Instant cutoff = clock.instant().minus(RETENTION);
    return mapper.pruneExpiredBefore(cutoff);
  }
}
