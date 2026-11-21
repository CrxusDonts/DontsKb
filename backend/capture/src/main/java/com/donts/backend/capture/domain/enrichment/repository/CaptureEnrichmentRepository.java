package com.donts.backend.capture.domain.enrichment.repository;

import com.donts.backend.capture.domain.enrichment.model.CaptureEnrichment;
import com.donts.backend.capture.domain.enrichment.model.EnrichmentJob;
import java.time.Instant;
import java.util.List;
import java.util.Optional;

/**
 * AI 理解任务与结果的持久化边界。
 */
public interface CaptureEnrichmentRepository {
  /**
   * 写入初始 pending 理解任务。
   */
  void scheduleInitial(String ownerId, String captureId, Instant now);

  /**
   * 重新触发卡片的 AI 理解任务；存在活动未过期租约时返回 false。
   */
  boolean scheduleReEnrich(String ownerId, String captureId, Instant now);

  /**
   * 批量读取归属卡片的 AI 理解结果。
   */
  List<CaptureEnrichment> listOwned(String ownerId, List<String> captureIds);

  /**
   * 读取单张归属卡片的 AI 理解结果。
   */
  Optional<CaptureEnrichment> findOwned(String ownerId, String captureId);

  /**
   * 使用 SKIP LOCKED 认领一条可执行的 AI 理解任务（跳过仍处于 pending 快照阶段的卡片）。
   */
  Optional<EnrichmentJob> claim(String leaseOwner, Instant now, Instant leaseExpiresAt);

  /**
   * 携带租约提交终态结果（ready / skipped / failed）。
   */
  boolean complete(EnrichmentJob job, CaptureEnrichment result);

  /**
   * 遇到可重试错误时释放租约并安排退避重试。
   */
  boolean scheduleRetry(EnrichmentJob job, String errorCode, Instant nextAttemptAt, Instant now);

  /**
   * 停机中断时优雅释放当前租约回退到 pending 状态，并撤销本次认领递增的 attempts 计数。
   */
  default boolean releaseLease(EnrichmentJob job, Instant now) {
    return false;
  }
}
