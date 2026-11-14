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
    if (!availability.available()) {
      throw new SandboxFailure(SandboxFailureCode.SANDBOX_UNAVAILABLE);
    }
    return tasks.fenced(lease, () -> beginLocked(lease));
  }

  private SandboxRun beginLocked(ExecutionLease lease) {
    Optional<SandboxRun> occupied = store.activeOwner(lease.ownerId());
    if (occupied.isPresent()) {
      SandboxRun current = occupied.get();
      if (current.agentRunId().equals(lease.runId())
          && current.goalRevision() == lease.goalRevision()) {
        return current;
      }
      throw new SandboxFailure(SandboxFailureCode.SANDBOX_OWNER_BUSY);
    }
    store.activate(lease.ownerId(), lease.taskId(), availability.templateId());
    long remaining = store.remainingMillis(lease.ownerId(), lease.taskId());
    if (remaining < 1000) {
      throw new SandboxFailure(SandboxFailureCode.BUDGET_EXHAUSTED_BEFORE_DISPATCH);
    }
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
            .operationId(UUID.randomUUID().toString())
            .status(SandboxRunStatus.CREATING.getCode())
            .deadline(clock.instant().plusMillis(Math.min(600000, remaining)))
            .executionStatus(SandboxExecutionStatus.NOT_RUN.getCode())
            .revision(1)
            .build();
    store.insert(run);
    return run;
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

  public void requestClose(String owner, String id, String reason) {
    SandboxRun run = require(owner, id);
    if (TERMINAL_STATUSES.contains(run.status())) {
      return;
    }
    SandboxRun closing =
        run.toBuilder()
            .status(SandboxRunStatus.CLOSING.getCode())
            .outcome(
                SandboxFailureCode.SESSION_CLOSED.getCode().equals(reason) && run.outcome() != null
                    ? run.outcome()
                    : reason)
            .executionStatus(
                SandboxExecutionStatus.DISPATCHING.getCode().equals(run.executionStatus())
                    ? SandboxExecutionStatus.UNKNOWN.getCode()
                    : run.executionStatus())
            .revision(run.revision() + 1)
            .build();
    if (store.save(closing, run.revision())) {
      reconcile(closing);
    }
  }

  public void reconcile(SandboxRun original) {
    SandboxRun run = require(original.ownerId(), original.id());
    if (TERMINAL_STATUSES.contains(run.status())) {
      return;
    }
    try {
      if (run.remoteId() != null) {
        control.kill(run.remoteId());
      } else {
        List<RemoteSandboxRef> remote = control.findCreation(run.operationId());
        for (RemoteSandboxRef ref : remote) {
          control.kill(ref.id());
        }
        if (clock.instant().isBefore(run.deadline().plusSeconds(5))) {
          return;
        }
        if (!control.findCreation(run.operationId()).isEmpty()) {
          return;
        }
      }
      SandboxRun current = require(run.ownerId(), run.id());
      SandboxRun closed = current.toBuilder().status(SandboxRunStatus.CLOSED.getCode()).build();
      update(current, closed);
    } catch (RuntimeException unavailable) {
      /* 保留原ID/操作与owner槽，下一轮重试同一回收。 */
    }
  }

  public void recoverExpired() {
    for (SandboxRun run : store.cleanupCandidates()) {
      if (store.claimCleanup(run.id()).isEmpty()) {
        continue;
      }
      requestClose(
          run.ownerId(),
          run.id(),
          run.outcome() == null
              ? SandboxFailureCode.EXECUTION_INTERRUPTED.getCode()
              : run.outcome());
    }
  }

  private void active(ExecutionLease lease) {
    if (!identity.isActive(
        new ExecutionIdentity.SessionReference(lease.ownerId(), lease.sessionDigest()))) {
      throw new BusinessException(ErrorCode.UNAUTHENTICATED);
    }
  }

  private void bound(ExecutionLease lease, SandboxRun run) {
    if (!run.taskId().equals(lease.taskId())
        || !run.agentRunId().equals(lease.runId())
        || run.fencing() != lease.fencing()
        || run.goalRevision() != lease.goalRevision()) {
      throw new BusinessException(ErrorCode.AGENT_LEASE_LOST);
    }
    if (!clock.instant().isBefore(run.deadline())) {
      throw new SandboxFailure(SandboxFailureCode.SANDBOX_DEADLINE);
    }
  }

  private void update(SandboxRun previous, SandboxRun next) {
    SandboxRun saved = next.toBuilder().revision(previous.revision() + 1).build();
    if (!store.save(saved, previous.revision())) {
      throw new SandboxFailure(SandboxFailureCode.SANDBOX_STATE_CONFLICT);
    }
  }
}
