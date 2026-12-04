package com.donts.backend.agent.infrastructure.sandbox;

import com.donts.backend.agent.application.sandbox.SandboxCommands;
import com.donts.backend.agent.application.sandbox.SandboxRuns;
import com.donts.backend.agent.application.sandbox.dto.*;
import com.donts.backend.agent.application.sandbox.port.SandboxStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.infrastructure.sandbox.e2b.E2bExecutionSession;
import com.donts.backend.agent.infrastructure.sandbox.e2b.E2bRuntime;
import com.donts.backend.agent.infrastructure.sandbox.shared.SandboxSessionSpec;
import com.donts.backend.common.error.BusinessException;
import io.agentscope.harness.agent.sandbox.*;
import java.io.IOException;
import java.time.Duration;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

/**
 * 只接正式2.0.5 SDK，创建单次派发，connect严禁SDK重建。
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class E2bSessionBridge {
  /** 沙箱自由执行单次命令 HTTP 读取超时，覆盖 180 秒受控命令及输出回传余量。 */
  private static final Duration SANDBOX_READ_TIMEOUT = Duration.ofSeconds(195);

  /** 沙箱自由执行单次命令 HTTP 总调用超时，大于读取超时并受 210 秒总上限约束。 */
  private static final Duration SANDBOX_CALL_TIMEOUT = Duration.ofSeconds(200);

  /** 沙箱启动最多尝试次数（首试 + 1 次安全有限重试）。 */
  private static final int MAX_OPEN_ATTEMPTS = 2;

  /** 安全重试前的短暂退避毫秒数。 */
  private static final long RETRY_BACKOFF_MS = 500L;

  /** 脱敏根因摘要最大字符数。 */
  private static final int MAX_CAUSE_LENGTH = 120;

  /** 脱敏日志中的 URL、Bearer 令牌、常见密钥及查询参数。 */
  private static final Pattern SENSITIVE_TEXT_PATTERN =
      Pattern.compile(
          "(?i)(https?://\\S+|bearer\\s+\\S+|(?:sk|e2b|tok|key|secret|token)[_-]?[A-Za-z0-9._-]{8,}|[?&][^=\\s]+=\\S+)");

  /**
   * 后端固定配置。
   */
  private final E2bRuntime runtime;

  /**
   * 产品授权与运行账本。
   */
  private final SandboxRuns runs;

  /**
   * 任务冻结上下文。
   */
  private final SandboxStore store;

  /**
   * 加密和解密完整 SDK 状态。
   */
  private final SandboxStateVault vault;

  /**
   * 执行派发与精确回放。
   */
  private final SandboxCommands commands;

  public E2bRunSession open(RunLease lease) {
    for (int attempt = 0; attempt < MAX_OPEN_ATTEMPTS; attempt++) {
      long startedNanos = System.nanoTime();
      SandboxRun run = runs.begin(lease);
      boolean create = SandboxRunStatus.CREATING.getCode().equals(run.status());
      if (create && !runs.dispatching(lease, run.id())) {
        throw new SandboxFailure(SandboxFailureCode.SANDBOX_CREATION_UNKNOWN);
      }
      if (!create && !SandboxRunStatus.RUNNING.getCode().equals(run.status())) {
        throw new SandboxFailure(SandboxFailureCode.SANDBOX_CREATION_UNKNOWN);
      }
      boolean firstHandoff = run.reusedFromRunId() != null;
      String decryptRunId = firstHandoff ? run.reusedFromRunId() : run.id();
      E2bExecutionSession session = null;
      String stage = "decrypt";
      try {
        String state = create ? null : vault.open(run.ownerId(), decryptRunId, run.sealedState());
        SandboxSessionSpec spec =
            SandboxSessionSpec.builder()
                .ownerId(run.ownerId())
                .credentialVersion(run.credentialVersion())
                .operationId(run.operationId())
                .templateId(run.templateId())
                .deadline(run.taskDeadline() == null ? run.deadline() : run.taskDeadline())
                .mayCreate(create)
                .serializedState(state)
                .readTimeout(SANDBOX_READ_TIMEOUT)
                .callTimeout(SANDBOX_CALL_TIMEOUT)
                .allowInternet(run.allowInternet())
                .build();
        stage = "prepare";
        session = runtime.prepare(spec);
        stage = "start";
        session.start();
        stage = "serialize";
        String sealed = vault.seal(run.ownerId(), run.id(), session.serializeState());
        stage = "confirm";
        SandboxRun confirmed =
            runs.confirmedConnection(
                lease, run.id(), session.remoteId(), sealed, session.verifiedEndAt());
        runs.running(lease, run.id());
        stage = "projector";
        Sandbox admin = session.projector();
        if (firstHandoff) {
          stage = "handoff_reset";
          ExecResult reset =
              admin.exec(
                  null,
                  "rm -rf /home/user/workspace/inputs && install -d -o root -g root -m 0555 /home/user/workspace/inputs",
                  15);
          if (!reset.ok()) {
            throw new SandboxFailure(SandboxFailureCode.WORKSPACE_PROJECTION_INVALID);
          }
        }
        SandboxRun saved =
            confirmed.toBuilder().status(SandboxRunStatus.RUNNING.getCode()).outcome(null).build();
        E2bWorkspaceFiles files =
            new E2bWorkspaceFiles(session.getSandbox(), session.files(6291456), admin);
        FencedSandbox fenced =
            new FencedSandbox(session.getSandbox(), lease, saved, runs, files, commands);
        E2bRunSession result = new E2bRunSession(fenced, saved, runs, session, firstHandoff);
        result.startRenewal(lease);
        return result;
      } catch (Exception failed) {
        boolean shouldRetry =
            handleOpenFailure(
                lease, run, session, failed, attempt, stage, create, firstHandoff, startedNanos);
        if (shouldRetry && pauseBeforeRetry()) {
          continue;
        }
        throw new SandboxFailure(SandboxFailureCode.SANDBOX_START_UNCONFIRMED);
      }
    }
    throw new SandboxFailure(SandboxFailureCode.SANDBOX_START_UNCONFIRMED);
  }

  private boolean handleOpenFailure(
      RunLease lease,
      SandboxRun run,
      E2bExecutionSession session,
      Exception failed,
      int attempt,
      String stage,
      boolean create,
      boolean firstHandoff,
      long startedNanos) {
    long elapsedMs = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - startedNanos);
    boolean requestSent = session != null && session.creationRequestSent();
    String transportPhase = session == null ? "none" : session.transportPhase();
    boolean remoteIdPresent = session != null && session.remoteId() != null;
    log.warn(
        "E2B session open failed: taskId={}, sandboxRunId={}, attempt={}, stage={}, create={}, requestSent={}, transportPhase={}, remoteIdPresent={}, elapsedMs={}, cause={}",
        lease.taskId(),
        run.id(),
        attempt + 1,
        stage,
        create,
        requestSent,
        transportPhase,
        remoteIdPresent,
        elapsedMs,
        sanitizeCause(failed));

    boolean preSendCreateFailure = create && !remoteIdPresent && !requestSent;
    boolean retryable = isRetryableOpenFailure(attempt, failed, firstHandoff);
    String reason = SandboxFailureCode.SANDBOX_START_UNCONFIRMED.getCode();
    if (preSendCreateFailure) {
      if (session != null) {
        session.close(() -> {});
      }
      return runs.closeBeforeDispatch(run.ownerId(), run.id(), reason) && retryable;
    }

    boolean settledClosed = false;
    try {
      if (remoteIdPresent && (create || run.remoteId() == null)) {
        runs.created(run, session.remoteId(), null);
      }
    } finally {
      settledClosed = closeUnconfirmedSession(run, session, retryable, reason);
    }
    return retryable && settledClosed;
  }

  private boolean closeUnconfirmedSession(
      SandboxRun run, E2bExecutionSession session, boolean retryable, String reason) {
    if (retryable) {
      if (session != null) {
        session.close(() -> {});
      }
      return runs.settleAndClose(run.ownerId(), run.id(), reason);
    }
    if (session != null) {
      session.close(() -> runs.requestClose(run.ownerId(), run.id(), reason));
    } else {
      runs.requestClose(run.ownerId(), run.id(), reason);
    }
    return false;
  }

  private static boolean isRetryableOpenFailure(
      int attempt, Exception failed, boolean firstHandoff) {
    return attempt == 0
        && !Thread.currentThread().isInterrupted()
        && !hasCause(failed, BusinessException.class)
        && (isTransientOpenFailure(failed) || firstHandoff);
  }

  private static boolean pauseBeforeRetry() {
    try {
      Thread.sleep(RETRY_BACKOFF_MS);
      return true;
    } catch (InterruptedException interrupted) {
      Thread.currentThread().interrupt();
      return false;
    }
  }

  private static boolean hasCause(Throwable error, Class<? extends Throwable> type) {
    Throwable current = error;
    for (int depth = 0; current != null && depth < 32; depth++) {
      if (type.isInstance(current)) {
        return true;
      }
      Throwable next = current.getCause();
      if (next == current) {
        break;
      }
      current = next;
    }
    return false;
  }

  private static boolean isTransientOpenFailure(Throwable error) {
    Throwable current = error;
    for (int depth = 0; current != null && depth < 32; depth++) {
      if (current instanceof IOException) {
        return true;
      }
      if (current instanceof SandboxFailure sandboxFailure
          && SandboxFailureCode.SANDBOX_VERIFICATION_UNAVAILABLE
              .getCode()
              .equals(sandboxFailure.getCode())) {
        return true;
      }
      Throwable next = current.getCause();
      if (next == current) {
        break;
      }
      current = next;
    }
    return false;
  }

  private static String sanitizeCause(Throwable failed) {
    Throwable root = failed;
    for (int depth = 0; root.getCause() != null && root.getCause() != root && depth < 32; depth++) {
      root = root.getCause();
    }
    String className = root.getClass().getSimpleName();
    if (root instanceof SandboxFailure sandboxFailure) {
      return className + ":" + sandboxFailure.getCode();
    }
    if (root instanceof BusinessException business) {
      return className + ":" + business.getCode().getCode();
    }
    String message = root.getMessage();
    if (message == null || message.isBlank()) {
      return className;
    }
    String collapsed = message.replace('\r', ' ').replace('\n', ' ').strip();
    String redacted = SENSITIVE_TEXT_PATTERN.matcher(collapsed).replaceAll("[redacted]");
    if (redacted.length() > MAX_CAUSE_LENGTH) {
      redacted = redacted.substring(0, MAX_CAUSE_LENGTH);
    }
    return className + ":" + redacted;
  }
}
