package com.donts.backend.agent.infrastructure.engine.model;

import com.donts.backend.agent.application.model.ModelContextWindowPolicy;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;

/**
 * 引擎层模型上下文窗口与 L2 主动压缩触发阈值门面，所有规则委托给 {@link ModelContextWindowPolicy} 保持单一真源。
 */
public final class ModelContextWindows {
  /** Gemini / GPT-4.1 系列默认硬窗口（tokens）。 */
  public static final int MILLION_WINDOW = ModelContextWindowPolicy.MILLION_WINDOW;

  /** GPT-5 / o3 / o4 系列默认硬窗口（tokens）。 */
  public static final int HIGH_CONTEXT_WINDOW = ModelContextWindowPolicy.HIGH_CONTEXT_WINDOW;

  /** Claude 系列默认硬窗口（tokens）。 */
  public static final int CLAUDE_WINDOW = ModelContextWindowPolicy.CLAUDE_WINDOW;

  /** GPT-4o / o1 及未知模型默认硬窗口（tokens）。 */
  public static final int DEFAULT_WINDOW = ModelContextWindowPolicy.DEFAULT_WINDOW;

  /** 自动推断模式下的超大窗口主动压缩软护栏（tokens）。 */
  public static final int AUTO_SOFT_CAP = ModelContextWindowPolicy.AUTO_SOFT_CAP;

  /** 主动压缩尾部保留的最大 token 预算上限。 */
  public static final int MAX_TAIL_TOKENS = ModelContextWindowPolicy.MAX_TAIL_TOKENS;

  private ModelContextWindows() {}

  /**
   * 解析生效硬上下文窗口上限（不考虑 SDK 上报值）。
   *
   * @param modelName 模型名称，可为空
   * @param options 模型执行选项，可为空
   * @return 硬上下文窗口上限（tokens）
   */
  public static int hardWindow(String modelName, ModelExecutionOptions options) {
    return ModelContextWindowPolicy.hardWindow(modelName, options);
  }

  /**
   * 解析生效硬上下文窗口上限：显式配置优先，其次 SDK 有效正数上报值，最后按模型族自动推断。
   *
   * @param modelName 模型名称，可为空
   * @param options 模型执行选项，可为空
   * @param sdkReportedWindow SDK {@code getContextWindowSize()} 返回值，0 表示未知
   * @return 硬上下文窗口上限（tokens）
   */
  public static int hardWindow(
      String modelName, ModelExecutionOptions options, int sdkReportedWindow) {
    return ModelContextWindowPolicy.hardWindow(modelName, options, sdkReportedWindow);
  }

  /**
   * 计算扣除预留输出与工具 schema 估算后的有效输入窗口（tokens）。
   *
   * @param modelName 模型名称，可为空
   * @param options 模型执行选项，可为空
   * @param schemaTokens 工具定义估算占用 token 数
   * @return 有效输入窗口（至少为 1）
   */
  public static int effectiveWindow(
      String modelName, ModelExecutionOptions options, int schemaTokens) {
    return ModelContextWindowPolicy.effectiveWindow(modelName, options, schemaTokens);
  }

  /**
   * 计算 L2 前置主动压缩触发阈值（tokens）。
   *
   * @param modelName 模型名称，可为空
   * @param options 模型执行选项，可为空
   * @param schemaTokens 工具定义估算占用 token 数
   * @return 主动触发阈值（tokens，至少为 1）
   */
  public static int proactiveTrigger(
      String modelName, ModelExecutionOptions options, int schemaTokens) {
    return ModelContextWindowPolicy.proactiveTrigger(modelName, options, schemaTokens);
  }

  /**
   * 计算主动压缩保留尾部活跃上下文的 token 预算上限（有效窗口约 20%，封顶 24,000 tokens）。
   *
   * @param modelName 模型名称，可为空
   * @param options 模型执行选项，可为空
   * @param schemaTokens 工具定义估算占用 token 数
   * @return 尾部保留 token 预算
   */
  public static int tailTokenBudget(
      String modelName, ModelExecutionOptions options, int schemaTokens) {
    return ModelContextWindowPolicy.tailTokenBudget(modelName, options, schemaTokens);
  }
}
