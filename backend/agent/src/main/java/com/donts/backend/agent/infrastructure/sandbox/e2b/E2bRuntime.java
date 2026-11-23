package com.donts.backend.agent.infrastructure.sandbox.e2b;

import com.donts.backend.agent.application.sandbox.dto.SandboxFailure;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailureCode;
import com.donts.backend.agent.application.serviceconfig.dto.ToolServiceProvider;
import com.donts.backend.agent.application.serviceconfig.port.ToolServiceConnection;
import com.donts.backend.agent.application.serviceconfig.port.ToolServiceConnections;
import com.donts.backend.agent.infrastructure.sandbox.shared.SandboxSessionSpec;
import com.donts.backend.agent.infrastructure.sandbox.shared.WorkspacePaths;
import com.donts.backend.agent.infrastructure.serviceconfig.ToolServiceOutboundProxyResolver;
import com.donts.backend.common.net.OutboundProxyConfig;
import com.donts.backend.common.net.OutboundProxyResolver;
import io.agentscope.extensions.sandbox.e2b.*;
import io.agentscope.harness.agent.sandbox.*;
import io.agentscope.harness.agent.sandbox.snapshot.NoopSnapshotSpec;
import java.net.Proxy;
import java.time.*;
import java.util.Optional;
import okhttp3.OkHttpClient;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

/**
 * 所有远端程序共用一个SDK会话工厂和私有环境，无内容类型分支。
 */
@Component
public class E2bRuntime {
  /**
   * 按可信账号读取任务冻结的凭据和模板。
   */
  private final ToolServiceConnections connections;

  /**
   * 原操作回收和GET404核实。
   */
  private final E2bControlClient control;

  /**
   * 可选按账号解析 Cloudflare 出站代理配置。
   */
  private final OutboundProxyResolver proxyResolver;

  public E2bRuntime(ToolServiceConnections connections, E2bControlClient control) {
    this(
        connections,
        control,
        owner -> ToolServiceOutboundProxyResolver.resolveFrom(connections, owner, false));
  }

  @Autowired
  public E2bRuntime(
      ToolServiceConnections connections,
      E2bControlClient control,
      OutboundProxyResolver proxyResolver) {
    this.connections = connections;
    this.control = control;
    this.proxyResolver = proxyResolver;
  }

  public E2bExecutionSession prepare(SandboxSessionSpec spec) {
    ToolServiceConnection connection =
        connections.pinned(spec.ownerId(), ToolServiceProvider.E2B, spec.credentialVersion());
    if (spec.templateId() != null && !spec.templateId().equals(connection.templateId())) {
      throw new SandboxFailure(SandboxFailureCode.SANDBOX_UNAVAILABLE);
    }
    int remaining =
        (int) Math.min(600, Duration.between(Instant.now(), spec.deadline()).toSeconds());
    if (remaining < 1) {
      throw new SandboxFailure(SandboxFailureCode.BUDGET_EXHAUSTED_BEFORE_DISPATCH);
    }
    Optional<OutboundProxyConfig> proxy =
        proxyResolver == null ? Optional.empty() : proxyResolver.resolve(spec.ownerId());
    E2bCreatePolicy policy =
        new E2bCreatePolicy(
            spec.operationId(), spec.mayCreate(), spec.deadline(), spec.allowInternet());
    E2bTransportTracker tracker = new E2bTransportTracker();
    OkHttpClient.Builder httpBuilder =
        new OkHttpClient.Builder()
            .proxy(Proxy.NO_PROXY)
            .followRedirects(false)
            .followSslRedirects(false)
            .retryOnConnectionFailure(false)
            .pingInterval(Duration.ofSeconds(15))
            .connectTimeout(Duration.ofSeconds(15))
            .readTimeout(spec.readTimeout())
            .callTimeout(spec.callTimeout())
            .eventListener(tracker)
            .addInterceptor(
                chain -> {
                  connections.pinned(
                      spec.ownerId(), ToolServiceProvider.E2B, spec.credentialVersion());
                  return chain.proceed(chain.request());
                })
            .addInterceptor(policy);
    if (proxy.isPresent()) {
      OutboundProxyConfig relay = proxy.get();
      if (!relay.isLoopbackHttp()) {
        httpBuilder.dns(E2bProxyRelayInterceptor.safeDns(false));
      }
      httpBuilder.addInterceptor(new E2bProxyRelayInterceptor(relay));
    }
    OkHttpClient http = httpBuilder.build();
    try {
      E2bSandboxClientOptions options = new E2bSandboxClientOptions();
      options.setApiKey(connection.apiKey());
      options.setTemplateId(connection.templateId());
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
          sandbox, client, http, control, connection.apiKey(), spec, tracker);
    } catch (RuntimeException invalid) {
      http.dispatcher().executorService().shutdown();
      http.connectionPool().evictAll();
      throw invalid;
    }
  }

  public String credentialVersion(String owner, String taskId) {
    return connections
        .forTask(owner, taskId, ToolServiceProvider.E2B)
        .orElseThrow(() -> new SandboxFailure(SandboxFailureCode.SANDBOX_UNAVAILABLE))
        .version();
  }
}
