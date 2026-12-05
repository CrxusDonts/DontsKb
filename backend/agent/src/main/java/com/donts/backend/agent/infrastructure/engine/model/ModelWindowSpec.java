package com.donts.backend.agent.infrastructure.engine.model;

import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import java.util.List;

/**
 * 不可变的模型上下文窗口与思考强度解析输入快照。
 *
 * @param modelName 模型名称（如 gemini-2.5-pro、gpt-5 等），未知时可为 null
 * @param options 生效的模型执行选项（含 maxOutputTokens 与可选显式 contextWindowTokens），不可为 null
 * @param effectiveSupportedEfforts 当前模型生效支持的思考强度列表，未知时为空列表
 */
public record ModelWindowSpec(
    String modelName, ModelExecutionOptions options, List<String> effectiveSupportedEfforts) {
  public ModelWindowSpec {
    options = options == null ? ModelExecutionOptions.defaults() : options;
    effectiveSupportedEfforts =
        effectiveSupportedEfforts == null ? List.of() : List.copyOf(effectiveSupportedEfforts);
  }

  public ModelWindowSpec(String modelName, ModelExecutionOptions options) {
    this(modelName, options, List.of());
  }
}
