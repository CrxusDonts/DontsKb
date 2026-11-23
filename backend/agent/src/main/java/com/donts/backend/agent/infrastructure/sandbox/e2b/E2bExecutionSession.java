package com.donts.backend.agent.infrastructure.sandbox.e2b;

import com.donts.backend.agent.application.sandbox.dto.SandboxFailure;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailureCode;
import com.donts.backend.agent.infrastructure.sandbox.shared.SandboxExecutionTemplate;
import com.donts.backend.agent.infrastructure.sandbox.shared.SandboxSessionSpec;
import com.donts.backend.agent.infrastructure.sandbox.shared.WorkspacePaths;
import io.agentscope.extensions.sandbox.e2b.*;
import io.agentscope.harness.agent.sandbox.*;
import java.time.*;
import java.util.concurrent.CancellationException;
import lombok.Getter;
import lombok.RequiredArgsConstructor;
import okhttp3.OkHttpClient;

/**
 * 通用执行会话；业务适配只借用SDK，不复制生命周期与传输协议。
 */
@RequiredArgsConstructor
public class E2bExecutionSession implements AutoCloseable {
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
    ExecResult result = sandbox.exec(null, program.command(), timeout);
    if (!result.ok() || result.truncated()) {
      throw new SandboxFailure(SandboxFailureCode.SANDBOX_PROGRAM_FAILED);
    }
    remaining();
    return files.read(program.outputFile(), E2bFiles.USER);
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
