package com.donts.backend.agent.infrastructure.engine.model;

import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import java.util.Locale;

/**
 * 模型上下文窗口与 L2 主动压缩触发阈值计算器。
 *
 * <p>优先采用用户显式配置的 {@code contextWindowTokens}；留空时按模型族推断默认硬窗口， 并为超大窗口模型施加主动压缩软护栏，避免在长任务中无限堆积低效上下文。
 */
public final class ModelContextWindows {
  /** Gemini / GPT-4.1 系列默认硬窗口（tokens）。 */
  public static final int MILLION_WINDOW = 1_000_000;

  /** GPT-5 / o3 / o4 系列默认硬窗口（tokens）。 */
  public static final int HIGH_CONTEXT_WINDOW = 272_000;

  /** Claude 系列默认硬窗口（tokens）。 */
  public static final int CLAUDE_WINDOW = 200_000;

  /** GPT-4o / o1 及未知模型默认硬窗口（tokens）。 */
  public static final int DEFAULT_WINDOW = 128_000;

  /** 自动推断模式下的超大窗口主动压缩软护栏（tokens）。 */
  public static final int AUTO_SOFT_CAP = 160_000;

  /** 显式配置窗口时的主动压缩触发比例。 */
  private static final double EXPLICIT_TRIGGER_RATIO = 0.80;

  /** 留空自动推断时的主动压缩触发比例。 */
  private static final double INFERRED_TRIGGER_RATIO = 0.78;

  /** 主动压缩尾部保留窗口占有效窗口的比例。 */
  private static final double TAIL_RETENTION_RATIO = 0.20;

  /** 主动压缩尾部保留的最大 token 预算上限。 */
  public static final int MAX_TAIL_TOKENS = 24_000;

  private ModelContextWindows() {}

  /**
   * 解析生效硬上下文窗口上限（不考虑 SDK 上报值）。
   *
   * @param modelName 模型名称，可为空
   * @param options 模型执行选项，可为空
   * @return 硬上下文窗口上限（tokens）
   */
  public static int hardWindow(String modelName, ModelExecutionOptions options) {
    return hardWindow(modelName, options, 0);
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
    if (options != null && options.contextWindowTokens() != null) {
      return options.contextWindowTokens();
    }
    if (sdkReportedWindow > 0) {
      return sdkReportedWindow;
    }
    return inferFamily(modelName).hardWindow();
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
    int window = hardWindow(modelName, options);
    int reservedOutput =
        options == null
            ? ModelExecutionOptions.defaults().maxOutputTokens()
            : options.maxOutputTokens();
    int available = window - Math.max(0, reservedOutput) - Math.max(0, schemaTokens);
    return Math.max(1, available);
  }

  /**
   * 计算 L2 前置主动压缩触发阈值（tokens）。
   *
   * <p>显式配置窗口按 {@code floor((W - reservedOutput - schemaTokens) * 0.80)}； 留空自动推断按 {@code
   * min(floor((W - reservedOutput - schemaTokens) * 0.78), softCap)}。
   *
   * @param modelName 模型名称，可为空
   * @param options 模型执行选项，可为空
   * @param schemaTokens 工具定义估算占用 token 数
   * @return 主动触发阈值（tokens，至少为 1）
   */
  public static int proactiveTrigger(
      String modelName, ModelExecutionOptions options, int schemaTokens) {
    int available = effectiveWindow(modelName, options, schemaTokens);
    if (options != null && options.contextWindowTokens() != null) {
      return Math.max(1, (int) Math.floor(available * EXPLICIT_TRIGGER_RATIO));
    }
    WindowProfile profile = inferFamily(modelName);
    int raw = Math.max(1, (int) Math.floor(available * INFERRED_TRIGGER_RATIO));
    if (profile.softCap() > 0) {
      return Math.min(raw, profile.softCap());
    }
    return raw;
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
    int available = effectiveWindow(modelName, options, schemaTokens);
    return Math.min(
        MAX_TAIL_TOKENS, Math.max(1, (int) Math.floor(available * TAIL_RETENTION_RATIO)));
  }

  private static WindowProfile inferFamily(String modelName) {
    String normalized = normalizeModelName(modelName);
    if (normalized.isEmpty()) {
      return new WindowProfile(DEFAULT_WINDOW, 0);
    }
    if (normalized.startsWith("gemini-") || normalized.startsWith("gpt-4.1")) {
      return new WindowProfile(MILLION_WINDOW, AUTO_SOFT_CAP);
    }
    if (normalized.startsWith("gpt-5")
        || normalized.startsWith("o3")
        || normalized.startsWith("o4")) {
      return new WindowProfile(HIGH_CONTEXT_WINDOW, AUTO_SOFT_CAP);
    }
    if (normalized.startsWith("claude-")) {
      return new WindowProfile(CLAUDE_WINDOW, 0);
    }
    return new WindowProfile(DEFAULT_WINDOW, 0);
  }

  private static String normalizeModelName(String raw) {
    if (raw == null || raw.isBlank()) {
      return "";
    }
    String lower = raw.strip().toLowerCase(Locale.ROOT);
    int slash = lower.lastIndexOf('/');
    if (slash >= 0 && slash + 1 < lower.length()) {
      return lower.substring(slash + 1);
    }
    return lower;
  }

  /**
   * 按模型族推断出的默认硬窗口与可选软护栏。
   *
   * @param hardWindow 默认硬上下文窗口上限（tokens）
   * @param softCap 主动压缩软护栏（tokens），0 表示不额外截顶
   */
  private record WindowProfile(int hardWindow, int softCap) {}
}
