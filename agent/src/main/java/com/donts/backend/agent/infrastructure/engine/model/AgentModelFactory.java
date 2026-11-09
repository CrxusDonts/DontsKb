package com.donts.backend.agent.infrastructure.engine.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import io.agentscope.core.model.*;
import io.agentscope.core.model.transport.HttpTransport;
import io.agentscope.core.model.transport.OkHttpTransport;
import io.agentscope.extensions.model.openai.OpenAIChatModel;
import jakarta.annotation.PreDestroy;
import java.time.Duration;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/** 两种协议共用的部署绑定工厂；模型始终由 Engine 装饰预算、记忆后传给判断器和 harness。 */
@Component
@RequiredArgsConstructor
public class AgentModelFactory implements AutoCloseable {
  /** 经地址及凭据校验的服务端绑定。 */
  private final AgentModelProperties properties;

  /** Chat 的受控共享传输。 */
  private final HttpTransport agentModelTransport;

  /** 仅登记本工厂已启动的请求范围，应用关闭时取消，不共享任务间的取消状态。 */
  private final Set<CancellableModelHttpClient> active = ConcurrentHashMap.newKeySet();

  /** 应用关闭后拒绝迟到的订阅。 */
  private boolean closed;

  public synchronized Model create() {
    if (closed || !properties.binding().available()) {
      throw new BusinessException(ErrorCode.AGENT_MODEL_UNAVAILABLE);
    }
    ExecutionConfig execution =
        ExecutionConfig.builder().maxAttempts(1).timeout(Duration.ofSeconds(90)).build();
    GenerateOptions options =
        GenerateOptions.builder().maxTokens(8192).executionConfig(execution).build();
    if ("chat".equals(properties.getApiStyle())) {
      return OpenAIChatModel.builder()
          .apiKey(properties.getApiKey())
          .baseUrl(properties.getBaseUrl())
          .httpTransport(agentModelTransport)
          .modelName(properties.getModelName())
          .stream(true)
          .generateOptions(options)
          .build();
    }
    GenerateOptions connection =
        GenerateOptions.builder()
            .apiKey(properties.getApiKey())
            .baseUrl(properties.getBaseUrl())
            .modelName(properties.getModelName())
            .stream(true)
            .additionalBodyParams(Map.of("store", false))
            .build();
    GenerateOptions configured = GenerateOptions.mergeOptions(connection, options);
    Model provider = new ResponsesProvider(configured, this::openScope, active::remove);
    return new StatelessResponsesModel(provider);
  }

  private synchronized CancellableModelHttpClient openScope() {
    if (closed) {
      throw new IllegalStateException("Agent model factory is closed");
    }
    OkHttpTransport transport = (OkHttpTransport) agentModelTransport;
    CancellableModelHttpClient scope = new CancellableModelHttpClient(transport.getClient());
    active.add(scope);
    return scope;
  }

  @Override
  @PreDestroy
  public synchronized void close() {
    closed = true;
    active.forEach(CancellableModelHttpClient::close);
    active.clear();
  }
}
