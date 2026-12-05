package com.donts.backend.agent.infrastructure.sandbox;

import com.donts.backend.agent.application.sandbox.SandboxCommands;
import com.donts.backend.agent.application.sandbox.SandboxRuns;
import com.donts.backend.agent.application.sandbox.dto.SandboxCommand;
import com.donts.backend.agent.application.sandbox.dto.SandboxCommandState;
import com.donts.backend.agent.application.sandbox.dto.SandboxExecutionStatus;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailure;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailureCode;
import com.donts.backend.agent.application.sandbox.dto.SandboxRun;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.agent.infrastructure.engine.context.BoundedToolOutput;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.json.JsonUtils;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.harness.agent.sandbox.ExecResult;
import io.agentscope.harness.agent.sandbox.Sandbox;
import io.agentscope.harness.agent.sandbox.SandboxException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Objects;
import java.util.concurrent.CancellationException;
import java.util.function.Consumer;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.apache.commons.lang3.exception.ExceptionUtils;

/** 受围栏保护的沙箱命令调度、账本登记、输出裁剪与未知结果收口协作者。 */
@Slf4j
@RequiredArgsConstructor
final class FencedCommandExecutor {
  /** 正式 SDK 远端执行器。 */
  private final Sandbox delegate;

  /** 可信当前任务租约。 */
  private final RunLease lease;

  /** 本次沙箱绝对期限及产品身份。 */
  private final SandboxRun run;

  /** 沙箱运行授权与状态记录服务。 */
  private final SandboxRuns runs;

  /** 持久工具调用账本，不重派发未知命令。 */
  private final SandboxCommands commands;

  /** 命令执行完成后用于追加终端事件的可选回调。 */
  private final Consumer<SandboxCommand> commandListener;

  /** 执行前后的围栏授权检查回调。 */
  private final Runnable authorize;

  /** 锁存致命异常的回调。 */
  private final Consumer<Throwable> recordFatal;

  ExecResult execute(RuntimeContext context, String command, Integer timeout) throws Exception {
    authorize.run();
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
      recordFatal.accept(exhausted);
      throw exhausted;
    }
    int requested =
        timeout == null || timeout <= 0
            ? FencedSandbox.DEFAULT_COMMAND_TIMEOUT_SECONDS
            : Math.min(timeout, FencedSandbox.MAX_COMMAND_TIMEOUT_SECONDS);
    int limit = (int) Math.min(remaining, requested);
    Instant startedAt = Instant.now();
    SandboxCommand tracked = track(context, command, requested, startedAt);
    if (tracked != null && tracked.exitCode() != null) {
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
          StringUtils.isNotBlank(timedOut.getMessage())
              ? timedOut.getMessage()
              : "Command timed out after " + limit + "s";
      ExecResult failed = bounded(new ExecResult(124, "", message, false));
      record(tracked, failed, startedAt);
      runs.execution(lease, run.id(), SandboxExecutionStatus.FAILED.getCode());
      authorize.run();
      throw timedOut;
    } catch (SandboxException.ExecException exited) {
      ExecResult failed =
          bounded(
              new ExecResult(exited.getExitCode(), exited.getStdout(), exited.getStderr(), false));
      record(tracked, failed, startedAt);
      runs.execution(lease, run.id(), SandboxExecutionStatus.FAILED.getCode());
      throw exited;
    } catch (Exception lostResponse) {
      handleLostResponse(tracked, startedAt, lostResponse);
      throw new IllegalStateException("Unreachable");
    }
    record(tracked, result, startedAt);
    authorize.run();
    if (tracked != null) {
      runs.execution(
          lease,
          run.id(),
          result.ok()
              ? SandboxExecutionStatus.SUCCEEDED.getCode()
              : SandboxExecutionStatus.FAILED.getCode());
    }
    if (context != null && Boolean.TRUE.equals(context.get(FencedSandbox.MUTATION))) {
      runs.execution(lease, run.id(), SandboxExecutionStatus.NOT_RUN.getCode());
    }
    return result;
  }

  private void handleLostResponse(
      SandboxCommand tracked, Instant startedAt, Exception lostResponse) {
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
    recordFatal.accept(unknown);
    throw unknown;
  }

  private SandboxCommand track(
      RuntimeContext context, String command, int requested, Instant startedAt) {
    if (context == null || context.get(FencedSandbox.COMMAND) == null) {
      return null;
    }
    if (commands == null || !(context.get(FencedSandbox.COMMAND) instanceof String call)) {
      throw new SandboxFailure(SandboxFailureCode.SANDBOX_COMMAND_TRACKING_UNAVAILABLE);
    }
    runs.execution(lease, run.id(), SandboxExecutionStatus.DISPATCHING.getCode());
    String hash =
        ContentDigests.sha256(
            JsonUtils.toJson(List.of(command, requested)).getBytes(StandardCharsets.UTF_8));
    String boundedCommand = boundedCommand(command);
    Runnable noopBefore = () -> {};
    SandboxCommand started =
        commands.begin(lease, run.id(), call, hash, boundedCommand, startedAt, noopBefore);
    if (started == null) {
      started = commands.begin(lease, run.id(), call, hash, noopBefore);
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
    commands.finish(lease, run.id(), received);
    notifyCommand(received);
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

  private static String describeFailure(Throwable failure) {
    if (failure instanceof SandboxFailure sandboxFailure) {
      return sandboxFailure.getCode();
    }
    List<Throwable> chain = ExceptionUtils.getThrowableList(failure);
    for (int i = 1; i < chain.size(); i++) {
      Throwable cause = chain.get(i);
      if (cause instanceof SandboxFailure sandboxFailure) {
        return failure.getClass().getSimpleName() + ":" + sandboxFailure.getCode();
      }
      if (cause instanceof BusinessException business) {
        return failure.getClass().getSimpleName() + ":" + business.getCode().getCode();
      }
    }
    return chain.getLast().getClass().getSimpleName();
  }

  private static ExecResult bounded(ExecResult result) {
    String out = Objects.requireNonNullElse(result.stdout(), "");
    String err = Objects.requireNonNullElse(result.stderr(), "");
    String boundedOut = BoundedToolOutput.commandOutput(out);
    String boundedErr = BoundedToolOutput.commandOutput(err);
    boolean truncated = result.truncated() || !boundedOut.equals(out) || !boundedErr.equals(err);
    return new ExecResult(result.exitCode(), boundedOut, boundedErr, truncated);
  }
}
