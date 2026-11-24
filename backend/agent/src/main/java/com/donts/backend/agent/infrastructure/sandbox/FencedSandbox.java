package com.donts.backend.agent.infrastructure.sandbox;

import com.donts.backend.agent.application.sandbox.SandboxCommands;
import com.donts.backend.agent.application.sandbox.SandboxRuns;
import com.donts.backend.agent.application.sandbox.WorkspaceCheckpoints;
import com.donts.backend.agent.application.sandbox.dto.*;
import com.donts.backend.agent.application.skill.dto.SkillMountTarget;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.agent.infrastructure.sandbox.shared.WorkspacePaths;
import com.donts.backend.common.error.*;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.extensions.sandbox.e2b.E2bSandboxState;
import io.agentscope.harness.agent.sandbox.*;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.time.*;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.CancellationException;
import java.util.concurrent.atomic.AtomicReference;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;

/**
 * SDK执行的任务围栏；秘密状态和原始archive永不交给框架持久化。
 */
@Slf4j
@RequiredArgsConstructor
public final class FencedSandbox implements ManagedSandbox {
  /**
   * 最后一个实际execute工具调用的上下文标记。
   */
  public static final String COMMAND = "dontskb.sandbox.command";

  /**
   * 文件编辑使上一次执行结果过期。
   */
  public static final String MUTATION = "dontskb.sandbox.mutation";

  /** 单次命令未显式指定 timeout 时的默认超时秒数（60 秒）。 */
  public static final int DEFAULT_COMMAND_TIMEOUT_SECONDS = 60;

  /** 单次命令允许的最大超时秒数（180 秒）。 */
  public static final int MAX_COMMAND_TIMEOUT_SECONDS = 180;

  /**
   * 正式SDK远端执行器。
   */
  private final Sandbox delegate;

  /**
   * 可信当前任务。
   */
  private final RunLease lease;

  /**
   * 本次绝对期限及产品身份。
   */
  private final SandboxRun run;

  /**
   * 每次I/O重验授权与围栏。
   */
  private final SandboxRuns runs;

  /**
   * 有界原生字节传输。
   */
  private final SandboxFileTransfer transfer;

  /**
   * 持久工具调用账本，不重派发未知命令。
   */
  private final SandboxCommands commands;

  /**
   * 工具框架可转换异常，本执行仍锁存第一项致命故障供状态提交和下一模型调用重验。
   */
  private final AtomicReference<FailureState> fatal = new AtomicReference<>();

  /**
   * 原始异常与其来源必须原子发布。
   *
   * @param error 首个错误
   * @param renewal 是否由续期失败产生
   */
  private record FailureState(RuntimeException error, boolean renewal) {}

  /** 沙箱 I/O 与续期共享可中断门控。 */
  private final java.util.concurrent.locks.ReentrantLock ioGate =
      new java.util.concurrent.locks.ReentrantLock();

  /** 命令后快照先于完成账本；恢复与投影结束后由产品装配绑定。 */
  private WorkspaceCheckpoints checkpoints;

  /** 命令后自动工作区产物同步回调（零额外远端扫描）。 */
  private java.util.function.Consumer<byte[]> afterArchiveListener;

  /** 命令执行完成后用于追加终端事件的可选回调。 */
  private java.util.function.Consumer<SandboxCommand> commandListener;

  /** 当前活跃沙箱最近一次已确认持久化检查点的工作区内容指纹。 */
  private volatile String lastSavedFingerprint;

  public void bindCheckpoints(WorkspaceCheckpoints checkpoints) {
    if (this.checkpoints != null) {
      throw new IllegalStateException("Checkpoints already bound");
    }
    this.checkpoints = Objects.requireNonNull(checkpoints);
  }

  public void bindOutputSync(
      java.util.function.Consumer<byte[]> afterArchive,
      java.util.function.Consumer<SandboxCommand> onCommand) {
    this.afterArchiveListener = afterArchive;
    this.commandListener = onCommand;
  }

  public FencedSandbox(
      Sandbox delegate,
      RunLease lease,
      SandboxRun run,
      SandboxRuns runs,
      SandboxFileTransfer transfer) {
    this(delegate, lease, run, runs, transfer, null);
  }

  public FencedSandbox materialize() {
    return this;
  }

  public void recordFatal(Throwable error) {
    if (error instanceof BusinessException business
        && switch (business.getCode()) {
          case UNAUTHENTICATED, AGENT_LEASE_LOST, AGENT_BUDGET_EXHAUSTED -> true;
          default -> false;
        }) {
      fatal.compareAndSet(null, new FailureState(business, false));
    } else if (error instanceof SandboxFailure failure
        && SandboxFailureCode.findByCode(failure.getCode())
            .filter(SandboxFailureCode::isFatal)
            .isPresent()) {
      fatal.compareAndSet(null, new FailureState(failure, false));
    } else if (error instanceof CancellationException cancelled) {
      fatal.compareAndSet(null, new FailureState(cancelled, false));
    }
  }

  /** 后台续期失败不可被模型工具包装吞掉。 */
  void renewalFailed(RuntimeException error) {
    enterIo();
    try {
      if (error instanceof SandboxFailure failure
          && SandboxFailureCode.SANDBOX_VERIFICATION_UNAVAILABLE
              .getCode()
              .equals(failure.getCode())) {
        SandboxFailure deadline = new SandboxFailure(SandboxFailureCode.SANDBOX_DEADLINE);
        fatal.compareAndSet(null, new FailureState(deadline, true));
      } else {
        fatal.compareAndSet(null, new FailureState(error, false));
      }

    } finally {
      ioGate.unlock();
    }
  }

  /** 当前首个致命错误是否由本实例实际续期失败产生。 */
  public boolean hasRenewalFailure() {
    FailureState failure = fatal.get();
    return failure != null && failure.renewal();
  }

  /** 当前实例是否已锁存致命故障（用于收尾跳过必败的额外检查点写入）。 */
  public boolean hasFatalFailure() {
    return fatal.get() != null;
  }

  /** 记录最近已持久化检查点的内容指纹，供后续条件快照复用。 */
  public void markSavedFingerprint(String fingerprint) {
    if (fingerprint != null && fingerprint.matches("[0-9a-f]{64}")) {
      this.lastSavedFingerprint = fingerprint;
    }
  }

  private void enterIo() {
    try {
      ioGate.lockInterruptibly();
    } catch (InterruptedException interrupted) {
      Thread.currentThread().interrupt();
      CancellationException cancelled = new CancellationException();
      recordFatal(cancelled);
      throw cancelled;
    }
  }

  /**
   * 续期失败在释放沙箱 I/O 门控前锁存。
   *
   * @param check 受围栏保护的续期检查
   */
  public void checkRenewal(Runnable check) {
    enterIo();
    try {
      check.run();
    } catch (RuntimeException failed) {
      renewalFailed(failed);
      throw failed;
    } finally {
      ioGate.unlock();
    }
  }

  public void throwIfFailed() {
    FailureState failure = fatal.get();
    if (failure != null) {
      throw failure.error();
    }
  }

  @Override
  public void start() {
    authorize();
  }

  @Override
  public void stop() {
    close();
  }

  @Override
  public void shutdown() {
    close();
  }

  @Override
  public void close() {
    runs.requestClose(lease.ownerId(), run.id(), SandboxFailureCode.SESSION_CLOSED.getCode());
  }

  @Override
  public boolean isRunning() {
    return delegate.isRunning();
  }

  @Override
  public SandboxState getState() {
    E2bSandboxState safe = new E2bSandboxState();
    safe.setSessionId(run.id());
    safe.setTemplateId(run.templateId());
    safe.setWorkspaceRoot(WorkspacePaths.ROOT);
    safe.setWorkspaceRootReady(true);
    WorkspaceSpec workspace = new WorkspaceSpec();
    workspace.setRoot(WorkspacePaths.ROOT);
    safe.setWorkspaceSpec(workspace);
    return safe;
  }

  @Override
  public ExecResult exec(RuntimeContext context, String command, Integer timeout) throws Exception {
    enterIo();
    try {
      try {
        return execute(context, command, timeout);
      } catch (RuntimeException failure) {
        recordFatal(failure);
        throw failure;
      }

    } finally {
      ioGate.unlock();
    }
  }

  private ExecResult execute(RuntimeContext context, String command, Integer timeout)
      throws Exception {
    authorize();
    if (Thread.currentThread().isInterrupted()) {
      throw new CancellationException();
    }
    Instant deadline =
        run.taskDeadline() == null
            ? run.deadline()
            : runs.require(lease.ownerId(), run.id()).deadline();
    long remaining = Duration.between(Instant.now(), deadline).toSeconds();
    if (remaining < 1) {
      SandboxFailure exhausted =
          new SandboxFailure(SandboxFailureCode.BUDGET_EXHAUSTED_BEFORE_DISPATCH);
      recordFatal(exhausted);
      throw exhausted;
    }
    int requested =
        timeout == null || timeout <= 0
            ? DEFAULT_COMMAND_TIMEOUT_SECONDS
            : Math.min(timeout, MAX_COMMAND_TIMEOUT_SECONDS);
    int limit = (int) Math.min(remaining, requested);
    Instant startedAt = Instant.now();
    SandboxCommand tracked = track(context, command, requested, startedAt);
    if (tracked != null && tracked.exitCode() != null) {
      checkpoints.requireCommandCheckpoint(lease, tracked.callId());
      runs.execution(
          lease,
          run.id(),
          tracked.exitCode() == 0
              ? SandboxExecutionStatus.SUCCEEDED.getCode()
              : SandboxExecutionStatus.FAILED.getCode());
      return new ExecResult(
          tracked.exitCode(), tracked.stdout(), tracked.stderr(), tracked.truncated());
    }
    ExecResult result;
    try {
      result = bounded(delegate.exec(context, command, limit));
    } catch (SandboxException.ExecTimeoutException timedOut) {
      String message =
          timedOut.getMessage() != null && !timedOut.getMessage().isBlank()
              ? timedOut.getMessage()
              : "Command timed out after " + limit + "s";
      ExecResult failed = bounded(new ExecResult(124, "", message, false));
      record(tracked, failed, startedAt);
      runs.execution(lease, run.id(), SandboxExecutionStatus.FAILED.getCode());
      authorize();
      throw timedOut;
    } catch (SandboxException.ExecException exited) {
      ExecResult failed =
          bounded(
              new ExecResult(exited.getExitCode(), exited.getStdout(), exited.getStderr(), false));
      record(tracked, failed, startedAt);
      runs.execution(lease, run.id(), SandboxExecutionStatus.FAILED.getCode());
      throw exited;
    } catch (Exception lostResponse) {
      long elapsedMs = Math.max(0L, Duration.between(startedAt, Instant.now()).toMillis());
      log.warn(
          "Sandbox command execution unconfirmed: taskId={}, sandboxRunId={}, callId={}, elapsedMs={}, cause={}",
          lease.taskId(),
          run.id(),
          tracked == null ? null : tracked.callId(),
          elapsedMs,
          describeFailure(lostResponse));
      if (tracked != null) {
        Instant finishedAt = Instant.now();
        SandboxCommand unknown =
            tracked.toBuilder()
                .state(SandboxCommandState.UNKNOWN.getCode())
                .finishedAt(finishedAt)
                .durationMs(Math.max(0L, Duration.between(startedAt, finishedAt).toMillis()))
                .build();
        commands.finish(lease, run.id(), unknown);
        notifyCommand(unknown);
      }
      runs.unknown(lease.ownerId(), run.id(), SandboxFailureCode.SANDBOX_COMMAND_UNKNOWN.getCode());
      SandboxFailure unknown = new SandboxFailure(SandboxFailureCode.SANDBOX_COMMAND_UNKNOWN);
      recordFatal(unknown);
      throw unknown;
    }
    record(tracked, result, startedAt);
    authorize();
    if (tracked != null) {
      runs.execution(
          lease,
          run.id(),
          result.ok()
              ? SandboxExecutionStatus.SUCCEEDED.getCode()
              : SandboxExecutionStatus.FAILED.getCode());
    }
    if (context != null && Boolean.TRUE.equals(context.get(MUTATION))) {
      runs.execution(lease, run.id(), SandboxExecutionStatus.NOT_RUN.getCode());
    }
    return result;
  }

  private void authorize() {
    throwIfFailed();
    try {
      if (run.taskDeadline() != null) {
        runs.renewIfNeeded(lease, run.id());
      }
      runs.authorize(lease, run.id());
    } catch (RuntimeException denied) {
      recordFatal(denied);
      throw denied;
    }
  }

  private SandboxCommand track(
      RuntimeContext context, String command, int requested, Instant startedAt) {
    if (context == null || context.get(COMMAND) == null) {
      return null;
    }
    if (commands == null || !(context.get(COMMAND) instanceof String call)) {
      throw new SandboxFailure(SandboxFailureCode.SANDBOX_COMMAND_TRACKING_UNAVAILABLE);
    }
    runs.execution(lease, run.id(), SandboxExecutionStatus.DISPATCHING.getCode());
    String hash =
        ContentDigests.sha256(
            JsonUtils.toJson(List.of(command, requested)).getBytes(StandardCharsets.UTF_8));
    if (checkpoints == null) {
      throw new SandboxFailure(SandboxFailureCode.WORKSPACE_CHECKPOINT_FAILED);
    }
    String boundedCommand = boundedCommand(command);
    Runnable before = () -> saveCheckpoint("before:" + call);
    SandboxCommand started =
        commands.begin(lease, run.id(), call, hash, boundedCommand, startedAt, before);
    if (started == null) {
      started = commands.begin(lease, run.id(), call, hash, before);
    }
    return started;
  }

  private void record(SandboxCommand tracked, ExecResult result, Instant startedAt) {
    if (tracked == null) {
      return;
    }
    Instant finishedAt = Instant.now();
    Instant start = tracked.startedAt() != null ? tracked.startedAt() : startedAt;
    long durationMs = Math.max(0L, Duration.between(start, finishedAt).toMillis());
    SandboxCommand received =
        tracked.toBuilder()
            .state(
                result.ok()
                    ? SandboxCommandState.SUCCEEDED.getCode()
                    : SandboxCommandState.FAILED.getCode())
            .exitCode(result.exitCode())
            .stdout(result.stdout())
            .stderr(result.stderr())
            .truncated(result.truncated())
            .durationMs(durationMs)
            .finishedAt(finishedAt)
            .build();
    byte[] archive = saveCheckpoint("after:" + tracked.callId());
    commands.finish(lease, run.id(), received);
    notifyCommand(received);
    if (archive != null && afterArchiveListener != null) {
      try {
        afterArchiveListener.accept(archive);
      } catch (RuntimeException ignored) {
        /* 产物自动采集失败不阻断已确认的命令结果。 */
      }
    }
  }

  private void notifyCommand(SandboxCommand command) {
    if (commandListener != null) {
      try {
        commandListener.accept(command);
      } catch (RuntimeException ignored) {
        /* 事件推送异常不破坏已提交的命令账本。 */
      }
    }
  }

  private static String boundedCommand(String command) {
    if (command == null) {
      return null;
    }
    if (command.length() <= 4096) {
      return command;
    }
    int end = 4096;
    if (Character.isHighSurrogate(command.charAt(end - 1))) {
      end--;
    }
    return command.substring(0, end);
  }

  private byte[] saveCheckpoint(String operation) {
    try {
      boolean isBefore = operation.startsWith("before:");
      String known = lastSavedFingerprint;
      if (known != null && transfer instanceof WorkspaceFileChannel channel) {
        WorkspaceSnapshotOutcome outcome = channel.snapshotIfChanged(known, isBefore);
        if (outcome != null) {
          if (outcome.archive() == null) {
            CheckpointView saved = saveReusedCheckpoint(operation, isBefore, outcome.fingerprint());
            if (saved != null) {
              markSavedFingerprint(saved.contentFingerprint());
            }
            return null;
          }
          CheckpointView saved = checkpoints.save(lease, run.id(), operation, outcome.archive());
          if (saved != null) {
            markSavedFingerprint(saved.contentFingerprint());
          }
          return outcome.archive();
        }
      }
      if (isBefore) {
        String fingerprint = fingerprint();
        if (fingerprint != null) {
          CheckpointView saved = saveReusedCheckpoint(operation, true, fingerprint);
          if (saved != null) {
            markSavedFingerprint(saved.contentFingerprint());
          }
          return null;
        }
      }
      byte[] archive = checkpoint();
      CheckpointView saved = checkpoints.save(lease, run.id(), operation, archive);
      if (saved != null) {
        markSavedFingerprint(saved.contentFingerprint());
      }
      return archive;
    } catch (BusinessException denied) {
      if (Set.of(
              ErrorCode.AGENT_LEASE_LOST,
              ErrorCode.UNAUTHENTICATED,
              ErrorCode.AGENT_BUDGET_EXHAUSTED)
          .contains(denied.getCode())) {
        throw denied;
      }
      log.warn(
          "Workspace checkpoint failed: taskId={}, runId={}, operation={}, errorCode={}",
          lease.taskId(),
          run.id(),
          operation,
          denied.getCode().getCode());
      throw checkpointFailure();
    } catch (Exception failure) {
      log.warn(
          "Workspace checkpoint failed: taskId={}, runId={}, operation={}, cause={}",
          lease.taskId(),
          run.id(),
          operation,
          describeFailure(failure));
      throw checkpointFailure();
    }
  }

  private static String describeFailure(Throwable failure) {
    if (failure instanceof SandboxFailure sandboxFailure) {
      return sandboxFailure.getCode();
    }
    Throwable root = failure;
    while (root.getCause() != null && root.getCause() != root) {
      root = root.getCause();
      if (root instanceof SandboxFailure sandboxFailure) {
        return failure.getClass().getSimpleName() + ":" + sandboxFailure.getCode();
      }
      if (root instanceof BusinessException business) {
        return failure.getClass().getSimpleName() + ":" + business.getCode().getCode();
      }
    }
    return root.getClass().getSimpleName();
  }

  private String fingerprint() throws Exception {
    authorize();
    String value = null;
    if (transfer instanceof WorkspaceFileChannel channel) {
      try {
        value = channel.fingerprint();
      } catch (Exception unavailable) {
        if (Thread.currentThread().isInterrupted()) {
          throw new CancellationException();
        }
      }
    }
    authorize();
    return value;
  }

  private SandboxFailure checkpointFailure() {
    SandboxFailure failure = new SandboxFailure(SandboxFailureCode.WORKSPACE_CHECKPOINT_FAILED);
    // 先锁存，再记失败事实；记账本身不可用也不能让工具错误被框架吞掉后继续。
    recordFatal(failure);
    runs.checkpointFailed(lease.ownerId(), run.id());
    return failure;
  }

  private ExecResult bounded(ExecResult result) {
    String out = result.stdout() == null ? "" : result.stdout(),
        err = result.stderr() == null ? "" : result.stderr();
    boolean truncated = result.truncated() || out.length() > 16384 || err.length() > 16384;
    return new ExecResult(
        result.exitCode(),
        out.substring(0, Math.min(out.length(), 16384)),
        err.substring(0, Math.min(err.length(), 16384)),
        truncated);
  }

  @Override
  public boolean supportsFileTransfer(String path) {
    return true;
  }

  @Override
  public void uploadFile(String path, byte[] bytes) throws Exception {
    enterIo();
    try {
      String normalized = WorkspacePaths.relative(path);
      authorize();
      if (bytes == null || bytes.length > 6291456) {
        throw new SandboxFailure(SandboxFailureCode.WORKSPACE_FILE_LIMIT);
      }
      transfer.uploadFile(normalized, bytes);
      authorize();
      runs.execution(lease, run.id(), SandboxExecutionStatus.NOT_RUN.getCode());

    } finally {
      ioGate.unlock();
    }
  }

  @Override
  public byte[] downloadFile(String path) throws Exception {
    enterIo();
    try {
      String normalized = WorkspacePaths.relative(path);
      authorize();
      byte[] bytes = transfer.downloadFile(normalized);
      authorize();
      return bytes;

    } finally {
      ioGate.unlock();
    }
  }

  /**
   * 续期失败后只在原实例受围栏保护且命令状态已核实时保存完整工作区。
   *
   * @param operation 本次原实例恢复的稳定操作标识
   * @throws Exception 保存或远端读取失败
   */
  public void checkpointForRecovery(String operation) throws Exception {
    enterIo();
    try {
      if (!hasRenewalFailure() || checkpoints == null) {
        throwIfFailed();
        throw new SandboxFailure(SandboxFailureCode.WORKSPACE_CHECKPOINT_UNAVAILABLE);
      }
      runs.authorize(lease, run.id());
      checkpoints.assertRecoverySafe(lease);
      if (!(transfer instanceof WorkspaceFileChannel channel)) {
        throw new SandboxFailure(SandboxFailureCode.WORKSPACE_PROJECTION_UNAVAILABLE);
      }
      String before = channel.fingerprint();
      byte[] archive = channel.snapshot();
      String archived = checkpoints.fingerprintArchive(archive);
      String after = channel.fingerprint();
      if (before == null
          || !before.matches("[0-9a-f]{64}")
          || !before.equals(archived)
          || !before.equals(after)) {
        throw new SandboxFailure(SandboxFailureCode.WORKSPACE_CHECKPOINT_UNAVAILABLE);
      }
      runs.authorize(lease, run.id());
      checkpoints.assertRecoverySafe(lease);
      checkpoints.save(lease, run.id(), operation, archive);
    } finally {
      ioGate.unlock();
    }
  }

  private CheckpointView saveReusedCheckpoint(
      String operation, boolean isBefore, String fingerprint) {
    java.util.function.Supplier<byte[]> snapshotSupplier =
        () -> {
          try {
            return checkpoint();
          } catch (Exception failure) {
            throw new IllegalStateException("Workspace checkpoint unavailable", failure);
          }
        };
    return isBefore
        ? checkpoints.saveBeforeWithFingerprint(
            lease, run.id(), operation, fingerprint, snapshotSupplier)
        : checkpoints.saveWithFingerprint(
            lease, run.id(), operation, fingerprint, snapshotSupplier);
  }

  public WorkspaceSnapshotOutcome checkpointIfChanged(boolean stableDoubleScan) throws Exception {
    enterIo();
    try {
      authorize();
      String known = lastSavedFingerprint;
      if (known != null && transfer instanceof WorkspaceFileChannel channel) {
        WorkspaceSnapshotOutcome outcome = channel.snapshotIfChanged(known, stableDoubleScan);
        if (outcome != null) {
          authorize();
          return outcome;
        }
      }
      byte[] archive = checkpoint();
      return new WorkspaceSnapshotOutcome(null, archive);
    } finally {
      ioGate.unlock();
    }
  }

  public byte[] checkpoint() throws Exception {
    enterIo();
    try {
      authorize();
      if (!(transfer instanceof WorkspaceFileChannel channel)) {
        throw new SandboxFailure(SandboxFailureCode.WORKSPACE_PROJECTION_UNAVAILABLE);
      }
      byte[] archive = channel.snapshot();
      authorize();
      return archive;

    } finally {
      ioGate.unlock();
    }
  }

  public boolean allowInternet() {
    return run != null && Boolean.TRUE.equals(run.allowInternet());
  }

  public void projectReadOnly(String path, byte[] bytes) throws Exception {
    enterIo();
    try {
      String normalized = WorkspacePaths.relative(path);
      authorize();
      if (!(transfer instanceof WorkspaceFileChannel channel)) {
        throw new SandboxFailure(SandboxFailureCode.WORKSPACE_PROJECTION_UNAVAILABLE);
      }
      channel.projectReadOnly(normalized, bytes);
      authorize();

    } finally {
      ioGate.unlock();
    }
  }

  public void projectReadOnlyBatch(List<WorkspaceFile> files) throws Exception {
    enterIo();
    try {
      List<WorkspaceFile> normalized = new ArrayList<>();
      if (files != null) {
        for (WorkspaceFile file : files) {
          if (file == null) {
            throw new SandboxFailure(SandboxFailureCode.WORKSPACE_PROJECTION_INVALID);
          }
          normalized.add(
              new WorkspaceFile(WorkspacePaths.relative(file.relativePath()), file.bytes()));
        }
      }
      authorize();
      if (!(transfer instanceof WorkspaceFileChannel channel)) {
        throw new SandboxFailure(SandboxFailureCode.WORKSPACE_PROJECTION_UNAVAILABLE);
      }
      channel.projectReadOnlyBatch(List.copyOf(normalized));
      authorize();
    } finally {
      ioGate.unlock();
    }
  }

  public void mountSkills(List<SkillMountTarget> targets, Set<String> keepNames, boolean pruneStale)
      throws Exception {
    enterIo();
    try {
      authorize();
      if (!(transfer instanceof WorkspaceFileChannel channel)) {
        throw new SandboxFailure(SandboxFailureCode.WORKSPACE_PROJECTION_UNAVAILABLE);
      }
      channel.mountSkills(targets, keepNames, pruneStale);
      authorize();
    } finally {
      ioGate.unlock();
    }
  }

  public void restoreArchive(ArchiveRestoreTarget target) throws Exception {
    Objects.requireNonNull(target);
    enterIo();
    try {
      authorize();
      if (!(transfer instanceof WorkspaceFileChannel channel)) {
        throw new SandboxFailure(SandboxFailureCode.WORKSPACE_PROJECTION_UNAVAILABLE);
      }
      channel.restoreArchive(target);
      authorize();
    } finally {
      ioGate.unlock();
    }
  }

  @Override
  public InputStream persistWorkspace() {
    throw new UnsupportedOperationException("Use product checkpoints");
  }

  @Override
  public void hydrateWorkspace(InputStream archive) {
    throw new UnsupportedOperationException("Use validated product checkpoints");
  }
}
