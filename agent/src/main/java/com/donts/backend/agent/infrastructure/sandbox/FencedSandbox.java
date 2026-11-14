package com.donts.backend.agent.infrastructure.sandbox;

import com.donts.backend.agent.application.codeartifact.CodeArtifacts;
import com.donts.backend.agent.application.sandbox.SandboxCommands;
import com.donts.backend.agent.application.sandbox.SandboxRuns;
import com.donts.backend.agent.application.sandbox.WorkspaceCheckpoints;
import com.donts.backend.agent.application.sandbox.dto.*;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.infrastructure.sandbox.shared.WorkspacePaths;
import com.donts.backend.common.error.*;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.extensions.sandbox.e2b.E2bSandboxState;
import io.agentscope.harness.agent.sandbox.*;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.time.*;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.CancellationException;
import java.util.concurrent.atomic.AtomicReference;
import lombok.RequiredArgsConstructor;

/**
 * SDK执行的任务围栏；秘密状态和原始archive永不交给框架持久化。
 */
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

  /**
   * 正式SDK远端执行器。
   */
  private final Sandbox delegate;

  /**
   * 可信当前任务。
   */
  private final ExecutionLease lease;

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
  private final AtomicReference<RuntimeException> fatal = new AtomicReference<>();

  /** 命令后快照先于完成账本；恢复与投影结束后由产品装配绑定。 */
  private WorkspaceCheckpoints checkpoints;

  public void bindCheckpoints(WorkspaceCheckpoints checkpoints) {
    if (this.checkpoints != null) {
      throw new IllegalStateException("Checkpoints already bound");
    }
    this.checkpoints = Objects.requireNonNull(checkpoints);
  }

  public FencedSandbox(
      Sandbox delegate,
      ExecutionLease lease,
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
      fatal.compareAndSet(null, business);
    } else if (error instanceof SandboxFailure failure
        && SandboxFailureCode.findByCode(failure.getCode())
            .filter(SandboxFailureCode::isFatal)
            .isPresent()) {
      fatal.compareAndSet(null, failure);
    } else if (error instanceof CancellationException cancelled) {
      fatal.compareAndSet(null, cancelled);
    }
  }

  public void throwIfFailed() {
    RuntimeException failure = fatal.get();
    if (failure != null) {
      throw failure;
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
    try {
      return execute(context, command, timeout);
    } catch (RuntimeException failure) {
      recordFatal(failure);
      throw failure;
    }
  }

  private ExecResult execute(RuntimeContext context, String command, Integer timeout)
      throws Exception {
    authorize();
    if (Thread.currentThread().isInterrupted()) {
      throw new CancellationException();
    }
    long remaining = Duration.between(Instant.now(), run.deadline()).toSeconds();
    if (remaining < 1) {
      SandboxFailure exhausted =
          new SandboxFailure(SandboxFailureCode.BUDGET_EXHAUSTED_BEFORE_DISPATCH);
      recordFatal(exhausted);
      throw exhausted;
    }
    int requested = timeout == null || timeout <= 0 ? 30 : Math.min(timeout, 60);
    int limit = (int) Math.min(remaining, requested);
    SandboxCommand tracked = track(context, command, requested);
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
    } catch (SandboxException.ExecException exited) {
      ExecResult failed =
          bounded(
              new ExecResult(exited.getExitCode(), exited.getStdout(), exited.getStderr(), false));
      record(tracked, failed);
      runs.execution(lease, run.id(), SandboxExecutionStatus.FAILED.getCode());
      throw exited;
    } catch (Exception lostResponse) {
      if (tracked != null) {
        SandboxCommand unknown =
            tracked.toBuilder().state(SandboxCommandState.UNKNOWN.getCode()).build();
        commands.finish(lease, run.id(), unknown);
      }
      runs.unknown(lease.ownerId(), run.id(), SandboxFailureCode.SANDBOX_COMMAND_UNKNOWN.getCode());
      SandboxFailure unknown = new SandboxFailure(SandboxFailureCode.SANDBOX_COMMAND_UNKNOWN);
      recordFatal(unknown);
      throw unknown;
    }
    record(tracked, result);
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
      runs.authorize(lease, run.id());
    } catch (RuntimeException denied) {
      recordFatal(denied);
      throw denied;
    }
  }

  private SandboxCommand track(RuntimeContext context, String command, int requested) {
    if (context == null || context.get(COMMAND) == null) {
      return null;
    }
    if (commands == null || !(context.get(COMMAND) instanceof String call)) {
      throw new SandboxFailure(SandboxFailureCode.SANDBOX_COMMAND_TRACKING_UNAVAILABLE);
    }
    runs.execution(lease, run.id(), SandboxExecutionStatus.DISPATCHING.getCode());
    String hash =
        CodeArtifacts.hash(
            JsonUtils.toJson(List.of(command, requested)).getBytes(StandardCharsets.UTF_8));
    if (checkpoints == null) {
      throw new SandboxFailure(SandboxFailureCode.WORKSPACE_CHECKPOINT_FAILED);
    }
    return commands.begin(lease, run.id(), call, hash, () -> saveCheckpoint("before:" + call));
  }

  private void record(SandboxCommand tracked, ExecResult result) {
    if (tracked == null) {
      return;
    }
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
            .build();
    saveCheckpoint("after:" + tracked.callId());
    commands.finish(lease, run.id(), received);
  }

  private void saveCheckpoint(String operation) {
    try {
      checkpoints.save(lease, run.id(), operation, checkpoint());
    } catch (BusinessException denied) {
      if (Set.of(
              ErrorCode.AGENT_LEASE_LOST,
              ErrorCode.UNAUTHENTICATED,
              ErrorCode.AGENT_BUDGET_EXHAUSTED)
          .contains(denied.getCode())) {
        throw denied;
      }
      throw checkpointFailure();
    } catch (Exception failure) {
      throw checkpointFailure();
    }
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
    String normalized = WorkspacePaths.relative(path);
    authorize();
    if (bytes == null || bytes.length > 6291456) {
      throw new SandboxFailure(SandboxFailureCode.WORKSPACE_FILE_LIMIT);
    }
    transfer.uploadFile(normalized, bytes);
    authorize();
    runs.execution(lease, run.id(), SandboxExecutionStatus.NOT_RUN.getCode());
  }

  @Override
  public byte[] downloadFile(String path) throws Exception {
    String normalized = WorkspacePaths.relative(path);
    authorize();
    byte[] bytes = transfer.downloadFile(normalized);
    authorize();
    return bytes;
  }

  public byte[] checkpoint() throws Exception {
    authorize();
    if (!(transfer instanceof WorkspaceFileChannel channel)) {
      throw new SandboxFailure(SandboxFailureCode.WORKSPACE_PROJECTION_UNAVAILABLE);
    }
    byte[] archive = channel.snapshot();
    authorize();
    return archive;
  }

  public void projectReadOnly(String path, byte[] bytes) throws Exception {
    String normalized = WorkspacePaths.relative(path);
    authorize();
    if (!(transfer instanceof WorkspaceFileChannel channel)) {
      throw new SandboxFailure(SandboxFailureCode.WORKSPACE_PROJECTION_UNAVAILABLE);
    }
    channel.projectReadOnly(normalized, bytes);
    authorize();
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
