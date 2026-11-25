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
    return create(binding.ownerId(), binding.model().version(), binding.options());
  }

  /** 按会话或任务已确认的模型版本及输出限额构造无状态模型。 */
  public Model create(String ownerId, String version, ModelExecutionOptions selected) {
    if (selected == null) {
      throw new BusinessException(ErrorCode.AGENT_MODEL_UNAVAILABLE);
    }
    ModelConfiguration config =
        modelSettings
            .pinned(ownerId, version)
            .orElseThrow(() -> new BusinessException(ErrorCode.AGENT_MODEL_UNAVAILABLE));
    if (!config.enabled()) {
      throw new BusinessException(ErrorCode.AGENT_MODEL_UNAVAILABLE);
    }
    return buildResponsesModel(
        config.baseUrl(),
        config.modelName(),
        modelSettings.key(config),
        config.reasoningSummary(),
        selected.maxOutputTokens(),
        selected.reasoningEffort(),
        null,
        Duration.ofSeconds(600));
  }

  /**
   * 构建使用官方 Responses 公开 Builder 的无状态流式模型。
   *
   * @param baseUrl 服务端 API 基础地址
   * @param modelName 模型名称
   * @param apiKey 鉴权密钥
   * @param reasoningSummary 是否请求服务端返回推理摘要
   * @param maxOutputTokens 单次生成最大输出 token 数
   * @param reasoningEffort 可选推理强度
   * @param temperature 可选采样温度，为 null 时不下发
   * @param timeout 单次请求超时时长
   * @return 官方 Responses 流式模型实例
   */
  public static OpenAIResponsesChatModel buildResponsesModel(
      String baseUrl,
      String modelName,
      String apiKey,
      boolean reasoningSummary,
      int maxOutputTokens,
      String reasoningEffort,
      Double temperature,
      Duration timeout) {
    ExecutionConfig execution = ExecutionConfig.builder().maxAttempts(1).timeout(timeout).build();
    GenerateOptions.Builder optionBuilder =
        GenerateOptions.builder().maxTokens(maxOutputTokens).executionConfig(execution);
    if (reasoningEffort != null) {
      optionBuilder.reasoningEffort(reasoningEffort);
    }
    if (temperature != null) {
      optionBuilder.temperature(temperature);
    }
    GenerateOptions options = optionBuilder.build();
    Map<String, Object> parameters =
        reasoningSummary
            ? Map.of("store", false, "reasoning.summary", "auto")
            : Map.of("store", false);
    GenerateOptions connection =
        GenerateOptions.builder().apiKey(apiKey).baseUrl(baseUrl).modelName(modelName).stream(true)
            .additionalBodyParams(parameters)
            .build();
    GenerateOptions configured = GenerateOptions.mergeOptions(connection, options);
    OpenAIResponsesChatModel.Builder modelBuilder =
        OpenAIResponsesChatModel.builder().generateOptions(configured).modelName(modelName);
    return modelBuilder.build();
  }
}
