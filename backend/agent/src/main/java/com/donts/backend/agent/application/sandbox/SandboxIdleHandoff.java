package com.donts.backend.agent.application.sandbox;

import com.donts.backend.agent.application.sandbox.dto.SandboxExecutionStatus;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailure;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailureCode;
import com.donts.backend.agent.application.sandbox.dto.SandboxRun;
import com.donts.backend.agent.application.sandbox.dto.SandboxRunStatus;
import com.donts.backend.agent.application.sandbox.port.SandboxAvailability;
import com.donts.backend.agent.application.sandbox.port.SandboxControl;
import com.donts.backend.agent.application.sandbox.port.SandboxStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import lombok.RequiredArgsConstructor;

/**
 * 同会话沙箱实例热保持、不兼容空闲槽位驱逐与无损移交协作者（非 Spring Bean，由 {@link SandboxRuns} 持有）。
 */
@RequiredArgsConstructor
final class SandboxIdleHandoff {
  /**
   * 沙箱生命周期门面，用于复用会话校验、绑定校验与乐观锁更新。
   */
  private final SandboxRuns runs;

  /**
   * 产品租约围栏事务端口。
   */
  private final TaskFence tasks;

  /**
   * 运行账本与 owner 槽位存储端口。
   */
  private final SandboxStore store;

  /**
   * 沙箱模板、凭据版本与出网配置查询端口。
   */
  private final SandboxAvailability availability;

  /**
   * 远端实例续期控制端口。
   */
  private final SandboxControl control;

  /**
   * 可信系统时钟。
   */
  private final Clock clock;

  /**
   * 终态关闭与远端回收协作者。
   */
  private final SandboxReconciler reconciler;

  /** 当当前 owner 槽位存在不兼容的 IDLE 实例时，先在围栏事务外请求关闭以释放槽位。 */
  void evictIncompatibleIdle(RunLease lease) {
    Optional<SandboxRun> occupied = store.activeOwner(lease.ownerId());
    if (occupied.isEmpty() || !SandboxRunStatus.IDLE.getCode().equals(occupied.get().status())) {
      return;
    }
    SandboxRun idle = occupied.get();
    String template =
        Optional.ofNullable(store.template(lease.ownerId(), lease.taskId()))
            .orElseGet(() -> availability.taskTemplate(lease.ownerId(), lease.taskId()));
    String credVersion = availability.credentialVersion(lease.ownerId(), lease.taskId());
    boolean allowInternet = availability.taskAllowInternet(lease.ownerId(), lease.taskId());
    if (!canReuseIdle(idle, lease, template, credVersion, allowInternet)) {
      reconciler.requestClose(idle.ownerId(), idle.id(), SandboxFailureCode.IDLE_EXPIRED.getCode());
    }
  }

  /** 判断既有 IDLE 沙箱实例是否满足同会话、同模板、同凭据版本、同网络策略及剩余窗口要求。 */
  boolean canReuseIdle(
      SandboxRun idle, RunLease lease, String template, String credVersion, boolean allowInternet) {
    Instant minAlive = clock.instant().plusSeconds(30);
    return SandboxRunStatus.IDLE.getCode().equals(idle.status())
        && !store.isTaskSuperseded(idle.ownerId(), idle.taskId())
        && Objects.equals(idle.conversationId(), lease.conversationId())
        && Objects.equals(idle.templateId(), template)
        && Objects.equals(idle.credentialVersion(), credVersion)
        && idle.allowInternet() == allowInternet
        && idle.remoteId() != null
        && idle.sealedState() != null
        && idle.idleUntil() != null
        && idle.idleUntil().isAfter(minAlive)
        && idle.deadline() != null
        && idle.deadline().isAfter(minAlive);
  }

  /** 在围栏锁内将兼容的 IDLE 实例原子移交给新任务运行，关闭旧记录并插入继承远端句柄的新 RUNNING 记录。 */
  SandboxRun handoffIdleLocked(
      RunLease lease, SandboxRun idle, String template, String credVersion, boolean allowInternet) {
    store.activate(lease.ownerId(), lease.taskId(), template);
    long remaining = store.remainingMillis(lease.ownerId(), lease.taskId());
    if (remaining < 1000) {
      throw new SandboxFailure(SandboxFailureCode.BUDGET_EXHAUSTED_BEFORE_DISPATCH);
    }
    SandboxRun handedOff =
        idle.toBuilder()
            .status(SandboxRunStatus.CLOSED.getCode())
            .outcome(SandboxFailureCode.REUSED_BY_NEXT_TASK.getCode())
            .idleUntil(null)
            .build();
    runs.update(idle, handedOff);
    Instant now = clock.instant();
    Instant cap = now.plusMillis(Math.min(600000, remaining));
    Instant deadline = idle.deadline().isBefore(cap) ? idle.deadline() : cap;
    SandboxRun reused =
        SandboxRun.builder()
            .id(UUID.randomUUID().toString())
            .ownerId(lease.ownerId())
            .taskId(lease.taskId())
            .agentRunId(lease.runId())
            .goalRevision(lease.goalRevision())
            .fencing(lease.fencing())
            .epoch(store.epoch(lease.ownerId(), lease.taskId()))
            .templateId(store.template(lease.ownerId(), lease.taskId()))
            .credentialVersion(credVersion)
            .operationId(UUID.randomUUID().toString())
            .status(SandboxRunStatus.RUNNING.getCode())
            .remoteId(idle.remoteId())
            .sealedState(idle.sealedState())
            .deadline(deadline)
            .taskDeadline(now.plusMillis(remaining))
            .executionStatus(SandboxExecutionStatus.NOT_RUN.getCode())
            .revision(1)
            .conversationId(lease.conversationId())
            .allowInternet(allowInternet)
            .reusedFromRunId(idle.id())
            .build();
    store.insert(reused);
    return reused;
  }

  /** 将干净收尾的活跃实例转为会话热保持态，不跨 DB 事务调用远端续期。 */
  boolean parkIdle(RunLease lease, String id, Duration idleTtl) {
    if (idleTtl == null || idleTtl.isNegative() || idleTtl.isZero()) {
      return false;
    }
    try {
      // 1. 核验会话与当前实例处于干净 RUNNING 状态。
      runs.active(lease);
      SandboxRun current =
          tasks.fenced(
              lease,
              () -> {
                runs.active(lease);
                SandboxRun run = runs.require(lease.ownerId(), id);
                runs.boundIdentity(lease, run);
                if (!SandboxRunStatus.RUNNING.getCode().equals(run.status())
                    || run.remoteId() == null
                    || run.sealedState() == null
                    || SandboxExecutionStatus.DISPATCHING.getCode().equals(run.executionStatus())
                    || SandboxExecutionStatus.UNKNOWN.getCode().equals(run.executionStatus())) {
                  return null;
                }
                return run;
              });
      if (current == null) {
        return false;
      }

      // 2. 在数据库事务外向远端续期，再回到围栏事务提交 IDLE 状态与热保持截止时刻。
      int ttlSeconds = Math.clamp(idleTtl.toSeconds(), 30, 300);
      Instant verified =
          control.renew(
              current.ownerId(), current.credentialVersion(), current.remoteId(), ttlSeconds);
      runs.active(lease);
      return Boolean.TRUE.equals(
          tasks.fenced(
              lease,
              () -> {
                runs.active(lease);
                SandboxRun live = runs.require(lease.ownerId(), id);
                runs.boundIdentity(lease, live);
                if (!SandboxRunStatus.RUNNING.getCode().equals(live.status())
                    || !Objects.equals(live.remoteId(), current.remoteId())) {
                  return false;
                }
                Instant desired = clock.instant().plusSeconds(ttlSeconds);
                Instant idleUntil = verified.isBefore(desired) ? verified : desired;
                if (!idleUntil.isAfter(clock.instant().plusSeconds(10))) {
                  return false;
                }
                SandboxRun parked =
                    live.toBuilder()
                        .status(SandboxRunStatus.IDLE.getCode())
                        .deadline(verified)
                        .idleUntil(idleUntil)
                        .outcome(null)
                        .build();
                runs.update(live, parked);
                return true;
              }));
    } catch (RuntimeException unavailable) {
      return false;
    }
  }
}
