package com.donts.backend.agent.infrastructure.sandbox.e2b;

import com.donts.backend.agent.application.sandbox.dto.SandboxFailure;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailureCode;
import com.donts.backend.agent.infrastructure.sandbox.shared.SandboxProperties;
import com.donts.backend.agent.infrastructure.sandbox.shared.SandboxSessionSpec;
import com.donts.backend.agent.infrastructure.sandbox.shared.WorkspacePaths;
import io.agentscope.extensions.sandbox.e2b.*;
import io.agentscope.harness.agent.sandbox.*;
import io.agentscope.harness.agent.sandbox.snapshot.NoopSnapshotSpec;
import java.net.Proxy;
import java.time.*;
import lombok.RequiredArgsConstructor;
import okhttp3.OkHttpClient;
import org.springframework.stereotype.Component;

/**
 * 所有远端程序共用一个SDK会话工厂和私有环境，无内容类型分支。
 */
@Component
@RequiredArgsConstructor
public class E2bRuntime {
  /**
   * 唯一部署环境与凭据配置。
   */
  private final SandboxProperties properties;

  /**
   * 原操作回收和GET404核实。
   */
  private final E2bControlClient control;

  public E2bExecutionSession prepare(SandboxSessionSpec spec) {
    if (!configured()) {
      throw new SandboxFailure(SandboxFailureCode.SANDBOX_UNAVAILABLE);
    }
    int remaining =
        (int) Math.min(600, Duration.between(Instant.now(), spec.deadline()).toSeconds());
    if (remaining < 1) {
      throw new SandboxFailure(SandboxFailureCode.BUDGET_EXHAUSTED_BEFORE_DISPATCH);
    }
    E2bCreatePolicy policy =
        new E2bCreatePolicy(spec.operationId(), spec.mayCreate(), spec.deadline());
    OkHttpClient http =
        new OkHttpClient.Builder()
            .proxy(Proxy.NO_PROXY)
            .followRedirects(false)
            .followSslRedirects(false)
            .retryOnConnectionFailure(false)
            .connectTimeout(Duration.ofSeconds(10))
            .readTimeout(spec.readTimeout())
            .callTimeout(spec.callTimeout())
            .addInterceptor(policy)
            .build();
    try {
      E2bSandboxClientOptions options = new E2bSandboxClientOptions();
      options.setApiKey(properties.getE2bApiKey());
      options.setTemplateId(
          spec.templateId() == null ? properties.getTemplateId() : spec.templateId());
      options.setHttpClient(http);
      options.setMaxRetries(0);
      options.setRunUser(E2bFiles.USER);
      options.setSandboxTimeoutSeconds(remaining);
      options.setWorkspaceRoot(WorkspacePaths.ROOT);
      E2bSandboxClient client = new E2bSandboxClient(options, null);
      Sandbox sandbox;
      if (spec.mayCreate()) {
        WorkspaceSpec workspace = new WorkspaceSpec();
        workspace.setRoot(WorkspacePaths.ROOT);
        NoopSnapshotSpec snapshot = new NoopSnapshotSpec();
        sandbox = client.create(workspace, snapshot, options);
      } else {
        sandbox = client.resume(client.deserializeState(spec.serializedState()));
      }
      return new E2bExecutionSession(
          sandbox, client, http, control, properties.getE2bApiKey(), spec);
    } catch (RuntimeException invalid) {
      http.dispatcher().executorService().shutdown();
      http.connectionPool().evictAll();
      throw invalid;
    }
  }

  public boolean configured() {
    return properties.getE2bApiKey() != null
        && !properties.getE2bApiKey().isBlank()
        && properties.getTemplateId() != null
        && properties.getTemplateId().matches("[a-zA-Z0-9_-]{1,100}");
  }
}
