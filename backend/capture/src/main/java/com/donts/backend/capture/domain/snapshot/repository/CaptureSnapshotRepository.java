package com.donts.backend.capture.domain.snapshot.repository;

import com.donts.backend.capture.domain.snapshot.model.CaptureSnapshot;
import com.donts.backend.capture.domain.snapshot.model.SnapshotJob;
import java.time.Instant;
import java.util.List;
import java.util.Optional;

/**
 * 网页正文快照与封面图任务的持久化边界。
 */
public interface CaptureSnapshotRepository {
  /**
   * 写入初始快照记录（pending 或扩展直传 ready）。
   */
  void upsertInitial(CaptureSnapshot snapshot);

  /**
   * 显式重排为服务端抓取 pending；当存在未过期活动租约时返回 false。
   */
  boolean scheduleRefresh(String ownerId, String captureId, Instant now);

  /**
   * 批量读取归属卡片的快照记录。
   */
  List<CaptureSnapshot> listOwned(String ownerId, List<String> captureIds);

  /**
   * 读取单张归属卡片的快照记录。
   */
  Optional<CaptureSnapshot> findOwned(String ownerId, String captureId);

  /**
   * 使用 SKIP LOCKED 认领一条待处理的快照任务。
   */
  Optional<SnapshotJob> claim(String leaseOwner, Instant now, Instant leaseExpiresAt);

  /**
   * 携带租约完成快照任务（ready / failed）。
   */
  boolean complete(SnapshotJob job, CaptureSnapshot result);

  /**
   * 遇到可重试的瞬时错误时释放租约并安排退避重试。
   */
  boolean scheduleRetry(SnapshotJob job, String errorCode, Instant nextAttemptAt, Instant now);

  /**
   * 停机中断时优雅释放当前租约回退到 pending 状态，并撤销本次认领递增的 attempts 计数。
   */
  default boolean releaseLease(SnapshotJob job, Instant now) {
    return false;
  }
}
