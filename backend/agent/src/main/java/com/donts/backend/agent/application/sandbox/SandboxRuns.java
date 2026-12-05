package com.donts.backend.agent.application.sandbox;

import com.donts.backend.agent.application.sandbox.dto.SandboxExecutionStatus;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailure;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailureCode;
import com.donts.backend.agent.application.sandbox.dto.SandboxRun;
import com.donts.backend.agent.application.sandbox.dto.SandboxRunStatus;
import com.donts.backend.agent.application.sandbox.dto.SandboxTaskView;
import com.donts.backend.agent.application.sandbox.port.SandboxAvailability;
import com.donts.backend.agent.application.sandbox.port.SandboxControl;
import com.donts.backend.agent.application.sandbox.port.SandboxStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.identity.api.ExecutionIdentity;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

/**
 * 权威运行授权、owner槽、未知结果与回收；外部I/O始终位于fenced事务之外。
 */
@Service
public class SandboxRuns {
  /**
   * 创建结果未知后等待远端可查与核实的最长核实窗口（45 秒）。
   */
  private static final Duration CREATION_SETTLE_WINDOW = Duration.ofSeconds(45);

  /**
   * 产品租约事务。
   */
  private final TaskFence tasks;

  /**
   * 运行账本与 owner 槽。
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

  /**
   * 未知状态标记、关闭与远端回收协作者。
   */
  private final SandboxReconciler reconciler;

  /**
   * 同会话热保持与空闲移交协作者。
   */
  private final SandboxIdleHandoff idleHandoff;

  @Autowired
  public SandboxRuns(
      TaskFence tasks,
      SandboxStore store,
      ExecutionIdentity identity,
      SandboxAvailability availability,
      SandboxControl control,
      Clock clock) {
    this.tasks = tasks;
    this.store = store;
    this.identity = identity;
    this.availability = availability;
    this.control = control;
    this.clock = clock;
    this.reconciler = new SandboxReconciler(store, control, clock);
    this.idleHandoff =
        new SandboxIdleHandoff(this, tasks, store, availability, control, clock, this.reconciler);
  }

  public SandboxRun begin(RunLease lease) {
    active(lease);
    if (!availability.available(lease.ownerId())) {
      throw new SandboxFailure(SandboxFailureCode.SANDBOX_UNAVAILABLE);
    }
    idleHandoff.evictIncompatibleIdle(lease);
    return tasks.fenced(lease, () -> beginLocked(lease));
  }

  private SandboxRun beginLocked(RunLease lease) {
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
      if (idleHandoff.canReuseIdle(current, lease, targetTemplate, credVersion, allowInternet)) {
        return idleHandoff.handoffIdleLocked(lease, current, template, credVersion, allowInternet);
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

  /** 将干净收尾的活跃实例转为会话热保持态，不跨 DB 事务调用远端续期。 */
  public boolean parkIdle(RunLease lease, String id, Duration idleTtl) {
    return idleHandoff.parkIdle(lease, id, idleTtl);
  }

  public boolean dispatching(RunLease lease, String id) {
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
      RunLease lease, String id, String remote, String sealed, Instant verifiedEnd) {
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

  public void running(RunLease lease, String id) {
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

  public void authorize(RunLease lease, String id) {
    active(lease);
    tasks.fenced(
        lease,
        () -> {
          SandboxRun run = require(lease.ownerId(), id);
          bound(lease, run);
          if (!SandboxRunStatus.RUNNING.getCode().equals(run.status())) {
            throw new SandboxFailure(
                Objects.requireNonNullElse(
                    run.outcome(), SandboxFailureCode.SANDBOX_NOT_RUNNING.getCode()));
          }
          return null;
        });
  }

  /** 在任务仍有额度时核验并续期原实例；网络请求不跨持久事务。 */
  public SandboxRun renewIfNeeded(RunLease lease, String id) {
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

  public void execution(RunLease lease, String id, String outcome) {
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
    reconciler.unknown(owner, id, reason);
  }

  public SandboxRun require(String owner, String id) {
    return store.find(owner, id).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
  }

  public SandboxTaskView state(RunLease lease) {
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
    reconciler.checkpointFailed(owner, id);
  }

  /** 创建请求尚未发出且确定无远端实例时，直接原子推进至终态并释放 owner 槽位。 */
  public boolean closeBeforeDispatch(String owner, String id, String reason) {
    return reconciler.closeBeforeDispatch(owner, id, reason);
  }

  /** 请求关闭并在未立即确认时做一次短暂核实，用于桥接层的安全有限重试前确认槽位已清空。 */
  public boolean settleAndClose(String owner, String id, String reason) {
    return reconciler.settleAndClose(owner, id, reason);
  }

  public void requestClose(String owner, String id, String reason) {
    reconciler.requestClose(owner, id, reason);
  }

  public void reconcile(SandboxRun original) {
    reconciler.reconcile(original);
  }

  public void recoverExpired() {
    reconciler.recoverExpired();
  }

  void active(RunLease lease) {
    if (!identity.isActive(
        new ExecutionIdentity.SessionReference(lease.ownerId(), lease.sessionDigest()))) {
      throw new BusinessException(ErrorCode.UNAUTHENTICATED);
    }
  }

  void bound(RunLease lease, SandboxRun run) {
    boundIdentity(lease, run);
    if (!clock.instant().isBefore(run.deadline())) {
      throw new SandboxFailure(SandboxFailureCode.SANDBOX_DEADLINE);
    }
  }

  void boundIdentity(RunLease lease, SandboxRun run) {
    if (!run.taskId().equals(lease.taskId())
        || !run.agentRunId().equals(lease.runId())
        || run.fencing() != lease.fencing()
        || run.goalRevision() != lease.goalRevision()) {
      throw new BusinessException(ErrorCode.AGENT_LEASE_LOST);
    }
  }

  void update(SandboxRun previous, SandboxRun next) {
    SandboxRun saved = next.toBuilder().revision(previous.revision() + 1).build();
    if (!store.save(saved, previous.revision())) {
      throw new SandboxFailure(SandboxFailureCode.SANDBOX_STATE_CONFLICT);
    }
  }
}
