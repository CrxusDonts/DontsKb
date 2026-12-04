package com.donts.backend.agent.infrastructure.engine.model;

import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;

/**
 * 不可变的模型上下文窗口解析输入快照。
 *
 * @param modelName 模型名称（如 gemini-2.5-pro、gpt-5 等），未知时可为 null
 * @param options 生效的模型执行选项（含 maxOutputTokens 与可选显式 contextWindowTokens），不可为 null
 */
public record ModelWindowSpec(String modelName, ModelExecutionOptions options) {
  public ModelWindowSpec {
    options = options == null ? ModelExecutionOptions.defaults() : options;
  }
}
