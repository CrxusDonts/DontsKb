package com.donts.backend.agent.infrastructure.engine.model;

import com.donts.backend.agent.application.model.ModelSettings;
import com.donts.backend.agent.application.model.dto.ModelConfiguration;
import com.donts.backend.agent.application.model.dto.ModelView;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import io.agentscope.core.model.*;
import io.agentscope.extensions.model.openaiofficial.OpenAIResponsesChatModel;
import java.time.Duration;
import java.util.Map;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/**
 * 只使用官方Responses公开Builder；预算和临时记忆由原生模型钩子接入。
 */
@Component
@RequiredArgsConstructor
public class AgentModelFactory {
  /**
   * 经地址及凭据校验的服务端绑定。
   */
  private final AgentModelProperties properties;

  /**
   * 账号当前配置与任务冻结版本的权威入口。
   */
  private final ModelSettings modelSettings;

  public ModelView binding(String owner) {
    ModelSettings settings = modelSettings;
    return settings
        .current(owner)
        .map(value -> value.model(properties.isEnabled() && settings.storageAvailable()))
        .orElseGet(properties::binding);
  }

  public Model create(ExecutionLease lease) {
    ModelSettings settings = modelSettings;
    Optional<ModelConfiguration> pinned = settings.pinned(lease.ownerId(), lease.modelVersion());
    if (pinned.isPresent()) {
      ModelConfiguration config = pinned.get();
      if (!properties.isEnabled() || !config.enabled() || !config.id().equals(lease.modelId())) {
        throw new BusinessException(ErrorCode.AGENT_MODEL_UNAVAILABLE);
      }
      return configured(
          config.baseUrl(), config.modelName(), settings.key(config), config.reasoningSummary());
    }
    if (!properties.binding().version().equals(lease.modelVersion())) {
      throw new BusinessException(ErrorCode.AGENT_MODEL_UNAVAILABLE);
    }
    return create();
  }

  public Model create() {
    if (!properties.binding().available()) {
      throw new BusinessException(ErrorCode.AGENT_MODEL_UNAVAILABLE);
    }
    return configured(
        properties.getBaseUrl(),
        properties.getModelName(),
        properties.getApiKey(),
        properties.isReasoningSummary());
  }

  private Model configured(String endpoint, String name, String key, boolean reasoningSummary) {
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
    return OpenAIResponsesChatModel.builder().generateOptions(configured).modelName(name).build();
  }
}
