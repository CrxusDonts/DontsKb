package com.donts.backend.agent.infrastructure.sandbox.e2b;

import com.donts.backend.agent.application.sandbox.dto.SandboxFailure;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailureCode;
import com.donts.backend.agent.infrastructure.sandbox.shared.SandboxExecutionTemplate;
import com.donts.backend.agent.infrastructure.sandbox.shared.SandboxSessionSpec;
import com.donts.backend.agent.infrastructure.sandbox.shared.WorkspacePaths;
import com.donts.backend.common.security.SecretRedactor;
import io.agentscope.extensions.sandbox.e2b.*;
import io.agentscope.harness.agent.sandbox.*;
import java.time.*;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CancellationException;
import lombok.Getter;
import lombok.RequiredArgsConstructor;
import okhttp3.OkHttpClient;

/**
 * 通用执行会话；业务适配只借用SDK，不复制生命周期与传输协议。
 */
@RequiredArgsConstructor
public class E2bExecutionSession implements AutoCloseable {
  /** 远端预置程序失败时每路输出保留的最大脱敏诊断字符数。 */
  private static final int MAX_DIAGNOSTIC_CHARS = 400;

  /** 清理热沙箱临时文件时允许的最大命令超时秒数。 */
  private static final int TEMP_CLEANUP_TIMEOUT_SECONDS = 5;

  /** 命令输出发生截断时的诊断后缀标记。 */
  private static final String TRUNCATED_MARKER = "[output truncated]";

  /**
   * 仅在受控基础设施内借用的SDK。
   */
  @Getter private final Sandbox sandbox;

  /**
   * 正式2.0.4编解码器。
   */
  private final E2bSandboxClient client;

  /**
   * 本次I/O与取消范围。
   */
  private final OkHttpClient http;

  /**
   * 所有执行共享的控制面。
   */
  private final E2bControlClient control;

  /**
   * 仅内存中的控制面凭据，root投影连接仍受统一HTTP域限制。
   */
  private final String apiKey;

  /**
   * 冻结的操作与绝对期限。
   */
  private final SandboxSessionSpec spec;

  /**
   * 本次会话 HTTP 传输阶段追踪器（可空，测试替身缺省按保守路径处理）。
   */
  private final E2bTransportTracker transportTracker;

  public E2bExecutionSession(
      Sandbox sandbox,
      E2bSandboxClient client,
      OkHttpClient http,
      E2bControlClient control,
      String apiKey,
      SandboxSessionSpec spec) {
    this(sandbox, client, http, control, apiKey, spec, null);
  }

  /** 创建请求头是否已实际发出；无追踪器时保守返回 true，避免重复创建远端实例。 */
  public boolean creationRequestSent() {
    return transportTracker == null || transportTracker.isCreationRequestSent();
  }

  /** 返回当前或失败时的网络传输阶段标签。 */
  public String transportPhase() {
    return transportTracker == null ? "unknown" : transportTracker.lastPhase();
  }

  public void start() throws Exception {
    remaining();
    sandbox.start();
  }

  public String remoteId() {
    return sandbox.getState() instanceof E2bSandboxState state ? state.getSandboxId() : null;
  }

  /** SDK 连接可能续期，必须核实原实例的实际到期。 */
  public Instant verifiedEndAt() {
    return control.inspect(spec.ownerId(), spec.credentialVersion(), remoteId());
  }

  public String serializeState() {
    return client.serializeState(sandbox.getState());
  }

  /** 返回复用已就绪状态与共享 HTTP 客户端的 root 投影句柄，避免重复 connect 握手。 */
  public Sandbox projector() {
    E2bSandboxClientOptions options = new E2bSandboxClientOptions();
    options.setApiKey(apiKey);
    options.setHttpClient(http);
    options.setMaxRetries(0);
    options.setRunUser(E2bFiles.ROOT_USER);
    options.setSandboxTimeoutSeconds(remaining());
    options.setWorkspaceRoot(WorkspacePaths.ROOT);
    return new E2bSandbox((E2bSandboxState) sandbox.getState(), options);
  }

  public E2bFiles files(int maximumBytes) {
    if (maximumBytes < 1 || maximumBytes > 32 * 1024 * 1024) {
      throw new IllegalArgumentException("Invalid file budget");
    }
    return new E2bFiles((E2bSandboxState) sandbox.getState(), http, maximumBytes);
  }

  public byte[] execute(SandboxExecutionTemplate program, byte[] input) throws Exception {
    if (Thread.currentThread().isInterrupted()) {
      throw new CancellationException();
    }
    int timeout = Math.min(program.commandTimeoutSeconds(), remaining());
    E2bFiles files = files(program.maximumBytes());
    files.write(program.inputFile(), E2bFiles.USER, input);
    ExecResult result;
    try {
      result = sandbox.exec(null, program.command(), timeout);
    } catch (SandboxException.ExecException exited) {
      throw programFailure(exited.getExitCode(), exited.getStdout(), exited.getStderr(), false);
    }
    if (!result.ok() || result.truncated()) {
      throw programFailure(result.exitCode(), result.stdout(), result.stderr(), result.truncated());
    }
    remaining();
    return files.read(program.outputFile(), E2bFiles.USER);
  }

  /**
   * 尽力清理预置程序产生的临时输入/输出文件（用于热复用沙箱，防止 `/tmp` 堆积）；
   * 清理失败时静默忽略，不覆盖主执行结果，也不标记沙箱致命故障。
   *
   * @param program 已执行的固定程序模板
   */
  public void cleanupFilesQuietly(SandboxExecutionTemplate program) {
    if (program == null
        || spec == null
        || spec.deadline() == null
        || Thread.currentThread().isInterrupted()) {
      return;
    }
    long remainingSeconds = Duration.between(Instant.now(), spec.deadline()).toSeconds();
    if (remainingSeconds < 1) {
      return;
    }
    int timeout = (int) Math.min(TEMP_CLEANUP_TIMEOUT_SECONDS, remainingSeconds);
    try {
      sandbox.exec(null, "rm -f " + program.inputFile() + " " + program.outputFile(), timeout);
    } catch (InterruptedException interrupted) {
      Thread.currentThread().interrupt();
    } catch (Exception ignored) {
      /* 临时文件清理为尽力而为，不覆盖主执行结果或触发致命状态。 */
    }
  }

  private SandboxFailure programFailure(
      int exitCode, String stdout, String stderr, boolean truncated) {
    List<String> secrets = knownSecrets();
    String safeStdout = sanitizeExcerpt(stdout, secrets);
    String safeStderr = sanitizeExcerpt(stderr, secrets);
    if (truncated) {
      safeStderr = safeStderr.isEmpty() ? TRUNCATED_MARKER : safeStderr + " " + TRUNCATED_MARKER;
    }
    SandboxException.ExecException detail =
        new SandboxException.ExecException(exitCode, safeStdout, safeStderr);
    return new SandboxFailure(SandboxFailureCode.SANDBOX_PROGRAM_FAILED, detail);
  }

  private List<String> knownSecrets() {
    List<String> secrets = new ArrayList<>(2);
    if (apiKey != null && !apiKey.isBlank()) {
      secrets.add(apiKey);
    }
    if (sandbox != null
        && sandbox.getState() instanceof E2bSandboxState state
        && state.getEnvdAccessToken() != null
        && !state.getEnvdAccessToken().isBlank()) {
      secrets.add(state.getEnvdAccessToken());
    }
    return secrets;
  }

  private static String sanitizeExcerpt(String raw, List<String> secrets) {
    if (raw == null || raw.isBlank()) {
      return "";
    }
    String collapsed = raw.replace('\r', ' ').replace('\n', ' ').replaceAll("\\s+", " ").strip();
    String scrubbed = SecretRedactor.redact(collapsed, secrets);
    if (scrubbed.length() <= MAX_DIAGNOSTIC_CHARS) {
      return scrubbed;
    }
    int end = MAX_DIAGNOSTIC_CHARS;
    if (Character.isHighSurrogate(scrubbed.charAt(end - 1))) {
      end--;
    }
    return scrubbed.substring(0, end);
  }

  private int remaining() {
    long remaining = Duration.between(Instant.now(), spec.deadline()).toSeconds();
    if (remaining < 1) {
      throw new SandboxFailure(SandboxFailureCode.SANDBOX_DEADLINE);
    }
    return (int) Math.min(600, remaining);
  }

  public void close(Runnable release) {
    try {
      http.dispatcher().cancelAll();
      release.run();
    } finally {
      http.dispatcher().executorService().shutdown();
      http.connectionPool().evictAll();
    }
  }

  @Override
  public void close() {
    close(
        () ->
            control.cleanup(
                spec.ownerId(), spec.credentialVersion(), spec.operationId(), remoteId()));
  }
}
