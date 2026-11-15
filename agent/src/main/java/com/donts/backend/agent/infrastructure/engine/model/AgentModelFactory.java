package com.donts.backend.agent.infrastructure.engine.model;

import com.donts.backend.agent.application.model.ModelVersions;
import com.donts.backend.agent.application.model.dto.ModelConfiguration;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.model.dto.ModelRequestBinding;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import io.agentscope.core.model.*;
import io.agentscope.extensions.model.openaiofficial.OpenAIResponsesChatModel;
import java.time.Duration;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/**
 * 只使用官方Responses公开Builder；预算和临时记忆由原生模型钩子接入。
 */
@Component
@RequiredArgsConstructor
public class AgentModelFactory {
  /**
   * 账号当前配置与任务冻结版本的权威入口。
   */
  private final ModelVersions modelSettings;

  /** 根据已提交的不可变请求绑定创建本次模型。 */
  public Model createBound(ModelRequestBinding binding) {
    ModelExecutionOptions selected = binding.options();
    if (selected == null) {
      throw new BusinessException(ErrorCode.AGENT_MODEL_UNAVAILABLE);
    }
    ModelConfiguration config =
        modelSettings
            .pinned(binding.ownerId(), binding.model().version())
            .orElseThrow(() -> new BusinessException(ErrorCode.AGENT_MODEL_UNAVAILABLE));
    if (!config.enabled()) {
      throw new BusinessException(ErrorCode.AGENT_MODEL_UNAVAILABLE);
    }
    return configured(
        config.baseUrl(),
        config.modelName(),
        modelSettings.key(config),
        config.reasoningSummary(),
        selected,
        true);
  }

  private Model configured(
      String endpoint,
      String name,
      String key,
      boolean reasoningSummary,
      ModelExecutionOptions selected,
      boolean perCall) {
    ExecutionConfig execution =
        ExecutionConfig.builder()
            .maxAttempts(1)
            .timeout(Duration.ofSeconds(perCall ? 600 : selected.requestTimeoutSeconds()))
            .build();
    GenerateOptions.Builder optionBuilder =
        GenerateOptions.builder().maxTokens(selected.maxOutputTokens()).executionConfig(execution);
    if (selected.reasoningEffort() != null) {
      optionBuilder.reasoningEffort(selected.reasoningEffort());
    }
    GenerateOptions options = optionBuilder.build();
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
