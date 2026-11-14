package com.donts.backend.agent.infrastructure.engine.model;

import com.donts.backend.agent.application.model.ModelSettings;
import com.donts.backend.agent.application.model.dto.ModelConfiguration;
import com.donts.backend.agent.application.model.dto.ModelView;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.infrastructure.mcp.transport.McpEndpointPolicy;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import io.agentscope.core.model.*;
import io.agentscope.core.model.transport.HttpTransport;
import io.agentscope.core.model.transport.OkHttpTransport;
import jakarta.annotation.PreDestroy;
import java.net.InetAddress;
import java.net.URI;
import java.net.UnknownHostException;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import lombok.RequiredArgsConstructor;
import okhttp3.OkHttpClient;
import org.springframework.stereotype.Component;

/**
 * 只使用Responses的部署绑定工厂；模型始终由 Engine 装饰预算、记忆后传给判断器和 harness。
 */
@Component
@RequiredArgsConstructor
public class AgentModelFactory implements AutoCloseable {
  /**
   * 经地址及凭据校验的服务端绑定。
   */
  private final AgentModelProperties properties;

  /**
   * 禁用代理/重定向的共享传输。
   */
  private final HttpTransport agentModelTransport;

  /**
   * 账号当前配置与任务冻结版本的权威入口。
   */
  private final ModelSettings modelSettings;

  /**
   * 仅登记本工厂已启动的请求范围，应用关闭时取消，不共享任务间的取消状态。
   */
  private final Set<CancellableModelHttpClient> active = ConcurrentHashMap.newKeySet();

  /**
   * 应用关闭后拒绝迟到的订阅。
   */
  private boolean closed;

  public ModelView binding(String owner) {
    ModelSettings settings = modelSettings;
    return settings
        .current(owner)
        .map(value -> value.model(properties.isEnabled() && settings.storageAvailable()))
        .orElseGet(properties::binding);
  }

  public synchronized Model create(ExecutionLease lease) {
    ModelSettings settings = modelSettings;
    Optional<ModelConfiguration> pinned = settings.pinned(lease.ownerId(), lease.modelVersion());
    if (pinned.isPresent()) {
      ModelConfiguration config = pinned.get();
      if (closed
          || !properties.isEnabled()
          || !config.enabled()
          || !config.id().equals(lease.modelId())) {
        throw new BusinessException(ErrorCode.AGENT_MODEL_UNAVAILABLE);
      }
      return configured(
          config.baseUrl(),
          config.modelName(),
          settings.key(config),
          true,
          config.reasoningSummary());
    }
    if (!properties.binding().version().equals(lease.modelVersion())) {
      throw new BusinessException(ErrorCode.AGENT_MODEL_UNAVAILABLE);
    }
    return create();
  }

  public synchronized Model create() {
    if (closed || !properties.binding().available()) {
      throw new BusinessException(ErrorCode.AGENT_MODEL_UNAVAILABLE);
    }
    return configured(
        properties.getBaseUrl(),
        properties.getModelName(),
        properties.getApiKey(),
        false,
        properties.isReasoningSummary());
  }

  private Model configured(
      String endpoint, String name, String key, boolean personal, boolean reasoningSummary) {
    ExecutionConfig execution =
        ExecutionConfig.builder().maxAttempts(1).timeout(Duration.ofSeconds(180)).build();
    GenerateOptions options =
        GenerateOptions.builder()
            .maxTokens(16384)
            .reasoningEffort("low")
            .executionConfig(execution)
            .build();
    Map<String, Object> parameters =
        reasoningSummary
            ? Map.of("store", false, "reasoning.summary", "auto")
            : Map.of("store", false);
    GenerateOptions connection =
        GenerateOptions.builder().apiKey(key).baseUrl(endpoint).modelName(name).stream(true)
            .additionalBodyParams(parameters)
            .build();
    GenerateOptions configured = GenerateOptions.mergeOptions(connection, options);
    Model provider =
        new ResponsesProvider(configured, () -> openScope(endpoint, personal), active::remove);
    return new StatelessResponsesModel(provider);
  }

  private synchronized CancellableModelHttpClient openScope(String endpoint, boolean personal) {
    if (closed) {
      throw new IllegalStateException("Agent model factory is closed");
    }
    OkHttpTransport transport = (OkHttpTransport) agentModelTransport;
    OkHttpClient client = transport.getClient();
    if (personal) {
      // DNS结果直接交给OkHttp连接，禁止验证后再解析造成rebinding；重定向/代理仍关闭。
      String expectedHost = URI.create(endpoint).getHost();
      // OkHttp 对 IP 地址可能绕过 DNS 回调，构建携带凭据的请求前单独校验。
      if (expectedHost.contains(":") || expectedHost.matches("[0-9.]+")) {
        try {
          modelAddresses(endpoint);
        } catch (UnknownHostException invalid) {
          throw new BusinessException(ErrorCode.AGENT_MODEL_UNAVAILABLE);
        }
      }
      // 域名解析属于可取消的 HTTP 调用，并受总时限约束。
      client =
          client
              .newBuilder()
              .dns(
                  host -> {
                    if (!host.equalsIgnoreCase(expectedHost)) {
                      throw new UnknownHostException("Unexpected model host");
                    }
                    return List.of(modelAddresses(endpoint));
                  })
              .build();
    }
    CancellableModelHttpClient scope = new CancellableModelHttpClient(client);
    active.add(scope);
    return scope;
  }

  private InetAddress[] modelAddresses(String endpoint) throws UnknownHostException {
    URI uri = URI.create(endpoint);
    String path = uri.getRawPath();
    String policyEndpoint = path == null || path.isEmpty() ? endpoint + "/" : endpoint;
    return McpEndpointPolicy.addresses(policyEndpoint, properties.isAllowLoopbackHttp());
  }

  @Override
  @PreDestroy
  public synchronized void close() {
    closed = true;
    active.forEach(CancellableModelHttpClient::close);
    active.clear();
  }
}
