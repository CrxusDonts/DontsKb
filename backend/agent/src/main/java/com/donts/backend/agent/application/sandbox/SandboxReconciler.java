package com.donts.backend.agent.application.sandbox;

import com.donts.backend.agent.application.sandbox.dto.RemoteSandboxRef;
import com.donts.backend.agent.application.sandbox.dto.SandboxExecutionStatus;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailure;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailureCode;
import com.donts.backend.agent.application.sandbox.dto.SandboxRun;
import com.donts.backend.agent.application.sandbox.dto.SandboxRunStatus;
import com.donts.backend.agent.application.sandbox.port.SandboxControl;
import com.donts.backend.agent.application.sandbox.port.SandboxStore;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import lombok.RequiredArgsConstructor;

/**
 * 沙箱运行未知结果标记、终态关闭、远端实例核实回收与超时清理协作者（非 Spring Bean，由 {@link SandboxRuns} 持有）。
 */
@RequiredArgsConstructor
final class SandboxReconciler {
  /**
   * 沙箱运行实例生命周期终态编码集合。
   */
  private static final Set<String> TERMINAL_STATUSES =
      Set.of(SandboxRunStatus.CLOSED.getCode(), SandboxRunStatus.FAILED.getCode());

  /**
   * 主动核实未知创建前的短暂等待间隔（1.5 秒）。
   */
  private static final Duration SETTLE_RETRY_DELAY = Duration.ofMillis(1500);

  /**
   * 运行账本与 owner 槽位存储端口。
   */
  private final SandboxStore store;

  /**
   * 远端沙箱创建核实与终止控制端口。
   */
  private final SandboxControl control;

  /**
   * 可信系统时钟。
   */
  private final Clock clock;

  void unknown(String owner, String id, String reason) {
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

  void checkpointFailed(String owner, String id) {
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
  boolean closeBeforeDispatch(String owner, String id, String reason) {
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
  boolean settleAndClose(String owner, String id, String reason) {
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

  void requestClose(String owner, String id, String reason) {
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

  void reconcile(SandboxRun original) {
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

  void recoverExpired() {
    for (SandboxRun run : store.cleanupCandidates()) {
      if (store.claimCleanup(run.id()).isEmpty()) {
        continue;
      }
      String reason =
          SandboxRunStatus.IDLE.getCode().equals(run.status())
              ? SandboxFailureCode.IDLE_EXPIRED.getCode()
              : Objects.requireNonNullElse(
                  run.outcome(), SandboxFailureCode.EXECUTION_INTERRUPTED.getCode());
      requestClose(run.ownerId(), run.id(), reason);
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

  private SandboxRun require(String owner, String id) {
    return store.find(owner, id).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
  }

  private void update(SandboxRun previous, SandboxRun next) {
    SandboxRun saved = next.toBuilder().revision(previous.revision() + 1).build();
    if (!store.save(saved, previous.revision())) {
      throw new SandboxFailure(SandboxFailureCode.SANDBOX_STATE_CONFLICT);
    }
  }
}
