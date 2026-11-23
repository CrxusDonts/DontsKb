package com.donts.backend.agent.application.sandbox;

import com.donts.backend.agent.application.sandbox.dto.*;
import com.donts.backend.agent.application.sandbox.port.*;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.common.error.*;
import com.donts.backend.identity.api.ExecutionIdentity;
import java.time.*;
import java.util.*;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

/**
 * 权威运行授权、owner槽、未知结果与回收；外部I/O始终位于fenced事务之外。
 */
@Service
@RequiredArgsConstructor
public class SandboxRuns {
  /**
   * 沙箱运行实例生命周期终态编码集合。
   */
  private static final Set<String> TERMINAL_STATUSES =
      Set.of(SandboxRunStatus.CLOSED.getCode(), SandboxRunStatus.FAILED.getCode());

  /** 创建结果未知后等待远端可查与核实的最长核实窗口（45 秒）。 */
  private static final Duration CREATION_SETTLE_WINDOW = Duration.ofSeconds(45);

  /** 主动核实未知创建前的短暂等待间隔（1.5 秒）。 */
  private static final Duration SETTLE_RETRY_DELAY = Duration.ofMillis(1500);

  /**
   * 产品租约事务。
   */
  private final TaskFence tasks;

  /**
   * 运行账本与owner槽。
   */
  private final SandboxStore store;

  /**
   * 原设备会话的实时有效性。
   */
  private final ExecutionIdentity identity;

  /**
   * 后端运行配置。
   */
  private final SandboxAvailability availability;

  /**
   * 单次创建的核实和远端终止。
   */
  private final SandboxControl control;

  /**
   * 绝对时间。
   */
  private final Clock clock;

  public SandboxRun begin(ExecutionLease lease) {
    active(lease);
    if (!availability.available(lease.ownerId())) {
      throw new SandboxFailure(SandboxFailureCode.SANDBOX_UNAVAILABLE);
    }
    evictIncompatibleIdle(lease);
    return tasks.fenced(lease, () -> beginLocked(lease));
  }

  private void evictIncompatibleIdle(ExecutionLease lease) {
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
      requestClose(idle.ownerId(), idle.id(), SandboxFailureCode.IDLE_EXPIRED.getCode());
    }
  }

  private boolean canReuseIdle(
      SandboxRun idle,
      ExecutionLease lease,
      String template,
      String credVersion,
      boolean allowInternet) {
    Instant minAlive = clock.instant().plusSeconds(30);
    return SandboxRunStatus.IDLE.getCode().equals(idle.status())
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

  private SandboxRun beginLocked(ExecutionLease lease) {
    String template = availability.taskTemplate(lease.ownerId(), lease.taskId());
    String credVersion = availability.credentialVersion(lease.ownerId(), lease.taskId());
    boolean allowInternet = availability.taskAllowInternet(lease.ownerId(), lease.taskId());
    Optional<SandboxRun> occupied = store.activeOwner(lease.ownerId());
    if (occupied.isPresent()) {
      SandboxRun current = occupied.get();
      if (current.agentRunId().equals(lease.runId())
          && current.goalRevision() == lease.goalRevision()) {
        return current;
      }
      String targetTemplate =
          Optional.ofNullable(store.template(lease.ownerId(), lease.taskId())).orElse(template);
      if (canReuseIdle(current, lease, targetTemplate, credVersion, allowInternet)) {
        return handoffIdleLocked(lease, current, template, credVersion, allowInternet);
      }
      throw new SandboxFailure(SandboxFailureCode.SANDBOX_OWNER_BUSY);
    }
    store.activate(lease.ownerId(), lease.taskId(), template);
    long remaining = store.remainingMillis(lease.ownerId(), lease.taskId());
    if (remaining < 1000) {
      throw new SandboxFailure(SandboxFailureCode.BUDGET_EXHAUSTED_BEFORE_DISPATCH);
    }
    Instant now = clock.instant();
    Instant deadline = now.plusMillis(Math.min(600000, remaining));
    Instant settleCandidate = now.plus(CREATION_SETTLE_WINDOW);
    Instant maxSettle = deadline.plusSeconds(5);
    Instant creationSettleAt = settleCandidate.isBefore(maxSettle) ? settleCandidate : maxSettle;
    SandboxRun run =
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
            .status(SandboxRunStatus.CREATING.getCode())
            .deadline(deadline)
            .taskDeadline(now.plusMillis(remaining))
            .executionStatus(SandboxExecutionStatus.NOT_RUN.getCode())
            .revision(1)
            .conversationId(lease.conversationId())
            .allowInternet(allowInternet)
            .creationSettleAt(creationSettleAt)
            .build();
    store.insert(run);
    return run;
  }

  private SandboxRun handoffIdleLocked(
      ExecutionLease lease,
      SandboxRun idle,
      String template,
      String credVersion,
      boolean allowInternet) {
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
    update(idle, handedOff);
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
  public boolean parkIdle(ExecutionLease lease, String id, Duration idleTtl) {
    if (idleTtl == null || idleTtl.isNegative() || idleTtl.isZero()) {
      return false;
    }
    try {
      active(lease);
      SandboxRun current =
          tasks.fenced(
              lease,
              () -> {
                active(lease);
                SandboxRun run = require(lease.ownerId(), id);
                boundIdentity(lease, run);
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
      int ttlSeconds = (int) Math.min(300, Math.max(30, idleTtl.toSeconds()));
      Instant verified =
          control.renew(
              current.ownerId(), current.credentialVersion(), current.remoteId(), ttlSeconds);
      active(lease);
      return Boolean.TRUE.equals(
          tasks.fenced(
              lease,
              () -> {
                active(lease);
                SandboxRun live = require(lease.ownerId(), id);
                boundIdentity(lease, live);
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
                update(live, parked);
                return true;
              }));
    } catch (RuntimeException unavailable) {
      return false;
    }
  }

  public boolean dispatching(ExecutionLease lease, String id) {
    active(lease);
    return tasks.fenced(
        lease,
        () -> {
          SandboxRun run = require(lease.ownerId(), id);
          bound(lease, run);
          if (!SandboxRunStatus.CREATING.getCode().equals(run.status())) {
            return false;
          }
          SandboxRun next =
              run.toBuilder()
                  .status(SandboxRunStatus.UNKNOWN.getCode())
                  .outcome(SandboxFailureCode.CREATION_DISPATCHED.getCode())
                  .revision(run.revision() + 1)
                  .build();
          return store.save(next, run.revision());
        });
  }

  public SandboxRun created(SandboxRun run, String remote, String sealed) {
    SandboxRun current = require(run.ownerId(), run.id());
    SandboxRun next =
        current.toBuilder()
            .remoteId(remote)
            .sealedState(sealed)
            .revision(current.revision() + 1)
            .build();
    if (!store.save(next, current.revision())) {
      throw new SandboxFailure(SandboxFailureCode.SANDBOX_STATE_CONFLICT);
    }
    return next;
  }

  /** 在会话锁内确认连接仍属于原实例，并同步已验证的实例期限。 */
  public SandboxRun confirmedConnection(
      ExecutionLease lease, String id, String remote, String sealed, Instant verifiedEnd) {
    active(lease);
    return tasks.fenced(
        lease,
        () -> {
          active(lease);
          SandboxRun run = require(lease.ownerId(), id);
          boundIdentity(lease, run);
          if (!Set.of(SandboxRunStatus.UNKNOWN.getCode(), SandboxRunStatus.RUNNING.getCode())
                  .contains(run.status())
              || remote == null
              || (run.remoteId() != null && !run.remoteId().equals(remote))
              || verifiedEnd == null
              || !verifiedEnd.isAfter(clock.instant())
              || store.remainingMillis(lease.ownerId(), lease.taskId()) < 1000) {
            throw new SandboxFailure(SandboxFailureCode.SANDBOX_NOT_RUNNING);
          }
          Instant limit = run.taskDeadline() == null ? run.deadline() : run.taskDeadline();
          Instant end = verifiedEnd.isBefore(limit) ? verifiedEnd : limit;
          if (!end.isAfter(clock.instant())) {
            throw new SandboxFailure(SandboxFailureCode.SANDBOX_DEADLINE);
          }
          SandboxRun next =
              run.toBuilder()
                  .remoteId(remote)
                  .sealedState(sealed)
                  .deadline(end)
                  .reusedFromRunId(null)
                  .revision(run.revision() + 1)
                  .build();
          if (!store.save(next, run.revision())) {
            throw new SandboxFailure(SandboxFailureCode.SANDBOX_STATE_CONFLICT);
          }
          return next;
        });
  }

  public void running(ExecutionLease lease, String id) {
    active(lease);
    tasks.fenced(
        lease,
        () -> {
          SandboxRun run = require(lease.ownerId(), id);
          bound(lease, run);
          if (!Set.of(SandboxRunStatus.UNKNOWN.getCode(), SandboxRunStatus.RUNNING.getCode())
                  .contains(run.status())
              || run.remoteId() == null) {
            throw new SandboxFailure(SandboxFailureCode.SANDBOX_NOT_RUNNING);
          }
          SandboxRun next =
              run.toBuilder().status(SandboxRunStatus.RUNNING.getCode()).outcome(null).build();
          update(run, next);
          return null;
        });
  }

  public void authorize(ExecutionLease lease, String id) {
    active(lease);
    tasks.fenced(
        lease,
        () -> {
          SandboxRun run = require(lease.ownerId(), id);
          bound(lease, run);
          if (!SandboxRunStatus.RUNNING.getCode().equals(run.status())) {
            throw new SandboxFailure(
                run.outcome() == null
                    ? SandboxFailureCode.SANDBOX_NOT_RUNNING.getCode()
                    : run.outcome());
          }
          return null;
        });
  }

  /** 在任务仍有额度时核验并续期原实例；网络请求不跨持久事务。 */
  public SandboxRun renewIfNeeded(ExecutionLease lease, String id) {
    active(lease);
    SandboxRun current =
        tasks.fenced(
            lease,
            () -> {
              active(lease);
              SandboxRun run = require(lease.ownerId(), id);
              bound(lease, run);
              if (!SandboxRunStatus.RUNNING.getCode().equals(run.status())) {
                throw new SandboxFailure(SandboxFailureCode.SANDBOX_NOT_RUNNING);
              }
              return run;
            });
    if (current.taskDeadline() == null
        || current.remoteId() == null
        || Duration.between(clock.instant(), current.deadline()).toSeconds() >= 120) {
      return current;
    }
    long remaining =
        tasks.fenced(
            lease,
            () -> {
              active(lease);
              SandboxRun live = require(lease.ownerId(), id);
              bound(lease, live);
              return Math.min(
                  store.remainingMillis(lease.ownerId(), lease.taskId()),
                  Duration.between(clock.instant(), live.taskDeadline()).toMillis());
            });
    int seconds = (int) Math.min(600, remaining / 1000);
    if (seconds < 1) {
      throw new SandboxFailure(SandboxFailureCode.BUDGET_EXHAUSTED_BEFORE_DISPATCH);
    }
    if (!clock.instant().plusSeconds(seconds).isAfter(current.deadline())) {
      return current;
    }
    Instant verified =
        control.renew(current.ownerId(), current.credentialVersion(), current.remoteId(), seconds);
    active(lease);
    return tasks.fenced(
        lease,
        () -> {
          active(lease);
          SandboxRun live = require(lease.ownerId(), id);
          boundIdentity(lease, live);
          if (!SandboxRunStatus.RUNNING.getCode().equals(live.status())
              || !Objects.equals(live.remoteId(), current.remoteId())
              || live.taskDeadline() == null
              || !clock.instant().isBefore(live.taskDeadline())
              || store.remainingMillis(lease.ownerId(), lease.taskId()) < 1000) {
            throw new BusinessException(ErrorCode.AGENT_LEASE_LOST);
          }
          Instant deadline =
              verified.isBefore(live.taskDeadline()) ? verified : live.taskDeadline();
          if (!deadline.isAfter(clock.instant())) {
            throw new SandboxFailure(SandboxFailureCode.SANDBOX_DEADLINE);
          }
          SandboxRun next =
              live.toBuilder().deadline(deadline).revision(live.revision() + 1).build();
          if (!store.save(next, live.revision())) {
            throw new SandboxFailure(SandboxFailureCode.SANDBOX_STATE_CONFLICT);
          }
          return next;
        });
  }

  public void execution(ExecutionLease lease, String id, String outcome) {
    active(lease);
    tasks.fenced(
        lease,
        () -> {
          SandboxRun run = require(lease.ownerId(), id);
          bound(lease, run);
          SandboxRun next = run.toBuilder().executionStatus(outcome).build();
          update(run, next);
          return null;
        });
  }

  public void unknown(String owner, String id, String reason) {
    SandboxRun run = require(owner, id);
    if (TERMINAL_STATUSES.contains(run.status())) {
      return;
    }
    SandboxRun next =
        run.toBuilder()
            .status(SandboxRunStatus.UNKNOWN.getCode())
            .outcome(reason)
            .executionStatus(SandboxExecutionStatus.UNKNOWN.getCode())
            .build();
    update(run, next);
  }

  public SandboxRun require(String owner, String id) {
    return store.find(owner, id).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
  }

  public SandboxTaskView state(ExecutionLease lease) {
    SandboxRun run = store.latest(lease.ownerId(), lease.taskId()).orElse(null);
    return SandboxTaskView.builder()
        .status(run == null ? SandboxRunStatus.NOT_STARTED.getCode() : run.status())
        .outcome(run == null ? null : run.outcome())
        .resumable(run != null && run.checkpointId() != null)
        .deadline(run == null ? null : run.deadline())
        .executionStatus(
            run == null ? SandboxExecutionStatus.NOT_RUN.getCode() : run.executionStatus())
        .allowInternet(run != null && run.allowInternet())
        .idleUntil(run == null ? null : run.idleUntil())
        .build();
  }

  public void checkpointFailed(String owner, String id) {
    SandboxRun run = require(owner, id);
    if (TERMINAL_STATUSES.contains(run.status())) {
      return;
    }
    if (run.outcome() == null) {
      SandboxRun next =
          run.toBuilder().outcome(SandboxFailureCode.WORKSPACE_CHECKPOINT_FAILED.getCode()).build();
      update(run, next);
    }
  }

  /** 创建请求尚未发出且确定无远端实例时，直接原子推进至终态并释放 owner 槽位。 */
  public boolean closeBeforeDispatch(String owner, String id, String reason) {
    for (int attempt = 0; attempt < 3; attempt++) {
      SandboxRun run = require(owner, id);
      if (TERMINAL_STATUSES.contains(run.status())) {
        return true;
      }
      if (run.remoteId() != null) {
        requestClose(owner, id, reason);
        return SandboxRunStatus.CLOSED.getCode().equals(require(owner, id).status());
      }
      SandboxRun closed =
          run.toBuilder()
              .status(SandboxRunStatus.CLOSED.getCode())
              .outcome(resolvedCloseOutcome(run, reason))
              .executionStatus(closedExecutionStatus(run))
              .revision(run.revision() + 1)
              .build();
      if (store.save(closed, run.revision())) {
        return true;
      }
    }
    throw new SandboxFailure(SandboxFailureCode.SANDBOX_STATE_CONFLICT);
  }

  /** 请求关闭并在未立即确认时做一次短暂核实，用于桥接层的安全有限重试前确认槽位已清空。 */
  public boolean settleAndClose(String owner, String id, String reason) {
    requestClose(owner, id, reason);
    SandboxRun current = require(owner, id);
    if (SandboxRunStatus.CLOSED.getCode().equals(current.status())) {
      return true;
    }
    if (SandboxRunStatus.CLOSING.getCode().equals(current.status())
        && current.remoteId() == null
        && !Thread.currentThread().isInterrupted()) {
      try {
        Thread.sleep(SETTLE_RETRY_DELAY.toMillis());
      } catch (InterruptedException interrupted) {
        Thread.currentThread().interrupt();
        return false;
      }
      reconcile(current);
      return SandboxRunStatus.CLOSED.getCode().equals(require(owner, id).status());
    }
    return false;
  }

  public void requestClose(String owner, String id, String reason) {
    for (int attempt = 0; attempt < 3; attempt++) {
      SandboxRun run = require(owner, id);
      if (TERMINAL_STATUSES.contains(run.status())) {
        return;
      }
      SandboxRun closing =
          run.toBuilder()
              .status(SandboxRunStatus.CLOSING.getCode())
              .outcome(resolvedCloseOutcome(run, reason))
              .executionStatus(closedExecutionStatus(run))
              .revision(run.revision() + 1)
              .build();
      if (store.save(closing, run.revision())) {
        reconcile(closing);
        return;
      }
    }
    throw new SandboxFailure(SandboxFailureCode.SANDBOX_STATE_CONFLICT);
  }

  public void reconcile(SandboxRun original) {
    SandboxRun run = require(original.ownerId(), original.id());
    if (TERMINAL_STATUSES.contains(run.status())) {
      return;
    }
    try {
      if (run.remoteId() != null) {
        control.kill(run.ownerId(), run.credentialVersion(), run.remoteId());
      } else if (!reconcileUnconfirmedCreation(run)) {
        return;
      }
      SandboxRun current = require(run.ownerId(), run.id());
      SandboxRun closed = current.toBuilder().status(SandboxRunStatus.CLOSED.getCode()).build();
      update(current, closed);
    } catch (RuntimeException unavailable) {
      /* 保留原ID/操作与owner槽，下一轮重试同一回收。 */
    }
  }

  private boolean reconcileUnconfirmedCreation(SandboxRun run) {
    List<RemoteSandboxRef> remote =
        control.findCreation(run.ownerId(), run.credentialVersion(), run.operationId());
    for (RemoteSandboxRef ref : remote) {
      control.kill(run.ownerId(), run.credentialVersion(), ref.id());
    }
    if (remote.isEmpty() && clock.instant().isBefore(creationSettleDeadline(run))) {
      return false;
    }
    return control
        .findCreation(run.ownerId(), run.credentialVersion(), run.operationId())
        .isEmpty();
  }

  private Instant creationSettleDeadline(SandboxRun run) {
    Instant fallback = run.deadline().plusSeconds(5);
    if (run.creationSettleAt() == null) {
      return fallback;
    }
    return run.creationSettleAt().isBefore(fallback) ? run.creationSettleAt() : fallback;
  }

  private static String resolvedCloseOutcome(SandboxRun run, String reason) {
    return SandboxFailureCode.SESSION_CLOSED.getCode().equals(reason) && run.outcome() != null
        ? run.outcome()
        : reason;
  }

  private static String closedExecutionStatus(SandboxRun run) {
    return SandboxExecutionStatus.DISPATCHING.getCode().equals(run.executionStatus())
        ? SandboxExecutionStatus.UNKNOWN.getCode()
        : run.executionStatus();
  }

  public void recoverExpired() {
    for (SandboxRun run : store.cleanupCandidates()) {
      if (store.claimCleanup(run.id()).isEmpty()) {
        continue;
      }
      String reason =
          SandboxRunStatus.IDLE.getCode().equals(run.status())
              ? SandboxFailureCode.IDLE_EXPIRED.getCode()
              : (run.outcome() == null
                  ? SandboxFailureCode.EXECUTION_INTERRUPTED.getCode()
                  : run.outcome());
      requestClose(run.ownerId(), run.id(), reason);
    }
  }

  private void active(ExecutionLease lease) {
    if (!identity.isActive(
        new ExecutionIdentity.SessionReference(lease.ownerId(), lease.sessionDigest()))) {
      throw new BusinessException(ErrorCode.UNAUTHENTICATED);
    }
  }

  private void bound(ExecutionLease lease, SandboxRun run) {
    boundIdentity(lease, run);
    if (!clock.instant().isBefore(run.deadline())) {
      throw new SandboxFailure(SandboxFailureCode.SANDBOX_DEADLINE);
    }
  }

  private void boundIdentity(ExecutionLease lease, SandboxRun run) {
    if (!run.taskId().equals(lease.taskId())
        || !run.agentRunId().equals(lease.runId())
        || run.fencing() != lease.fencing()
        || run.goalRevision() != lease.goalRevision()) {
      throw new BusinessException(ErrorCode.AGENT_LEASE_LOST);
    }
  }

  private void update(SandboxRun previous, SandboxRun next) {
    SandboxRun saved = next.toBuilder().revision(previous.revision() + 1).build();
    if (!store.save(saved, previous.revision())) {
      throw new SandboxFailure(SandboxFailureCode.SANDBOX_STATE_CONFLICT);
    }
  }
}
