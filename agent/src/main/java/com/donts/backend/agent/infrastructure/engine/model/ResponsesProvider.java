package com.donts.backend.agent.infrastructure.engine.model;

import com.openai.client.OpenAIClient;
import com.openai.client.OpenAIClientImpl;
import com.openai.core.ClientOptions;
import com.openai.core.LogLevel;
import com.openai.core.Timeout;
import io.agentscope.core.message.Msg;
import io.agentscope.core.model.*;
import io.agentscope.extensions.model.openaiofficial.ControlledResponsesModel;
import java.time.Duration;
import java.util.List;
import java.util.function.Consumer;
import java.util.function.Supplier;
import lombok.RequiredArgsConstructor;
import reactor.core.publisher.Flux;

/**
 * 为每次订阅独立装配官方模型与可取消 HTTP 范围，不共享任务取消状态。
 */
@RequiredArgsConstructor
public class ResponsesProvider implements Model {
  /**
   * 固定的连接和生成选项，不接受用户覆盖。
   */
  private final GenerateOptions configured;

  /**
   * 受工厂生命周期管理的请求范围创建器。
   */
  private final Supplier<CancellableModelHttpClient> openScope;

  /**
   * 完成或取消后注销范围的动作。
   */
  private final Consumer<CancellableModelHttpClient> releaseScope;

  @Override
  public String getModelName() {
    return configured.getModelName();
  }

  /** 固定 2.0.4 ControlledResponsesModel 保留官方原生 JSON Schema 能力，不为能力查询打开 HTTP。 */
  @Override
  public boolean supportsNativeStructuredOutput() {
    return true;
  }

  @Override
  public boolean supportsNativeStructuredOutputWithTools() {
    return true;
  }

  @Override
  public Flux<ChatResponse> stream(
      List<Msg> messages, List<ToolSchema> tools, GenerateOptions options) {
    return Flux.using(
        openScope::get,
        scope -> {
          Timeout timeout =
              Timeout.builder()
                  .connect(Duration.ofSeconds(5))
                  .read(Duration.ofSeconds(90))
                  .write(Duration.ofSeconds(90))
                  .request(Duration.ofSeconds(180))
                  .build();
          ClientOptions clientOptions =
              ClientOptions.builder()
                  .apiKey(configured.getApiKey())
                  .baseUrl(configured.getBaseUrl())
                  .httpClient(scope)
                  .maxRetries(0)
                  .logLevel(LogLevel.OFF)
                  .timeout(timeout)
                  .build();
          OpenAIClient client = new OpenAIClientImpl(clientOptions);
          Model provider = new ControlledResponsesModel(client, configured);
          return provider.stream(messages, tools, options);
        },
        scope -> {
          scope.close();
          releaseScope.accept(scope);
        });
  }
}
