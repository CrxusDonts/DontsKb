package com.donts.backend.agent.application.model;

import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.function.Predicate;
import java.util.regex.Pattern;
import org.apache.commons.lang3.StringUtils;
import org.apache.commons.lang3.Strings;

/**
 * 纯应用层模型默认最大输出 token 上限策略。
 *
 * <p>当模型配置使用 {@code model_default} 时，按内嵌目录快照（{@value
 * ModelContextWindowPolicy#CATALOG_RESOURCE} 中的 {@code maxOutputTokens}）精确/归一化查表，
 * 未命中时按主流模型族兜底，最后回退 {@value #DEFAULT_FALLBACK_OUTPUT_TOKENS} tokens，并统一封顶于运行期自动上限
 * {@value #DEFAULT_AUTO_OUTPUT_CEILING} tokens。用户显式配置的 {@code explicit} 上限不受自动封顶限制。
 */
public final class ModelOutputLimitPolicy {
  /** 未知模型的保守默认输出上限（tokens），确保旧接口与自定义模型兼容。 */
  public static final int DEFAULT_FALLBACK_OUTPUT_TOKENS = 16_384;

  /** 自动 {@code model_default} 模式下的单次输出上限封顶（tokens），避免超大原厂上限耗尽预算或挤压有效上下文窗口。 */
  public static final int DEFAULT_AUTO_OUTPUT_CEILING = 65_536;

  /** 显式输出上限来源编码。 */
  private static final String SOURCE_EXPLICIT = "explicit";

  /** 中等规格模型族默认输出上限（tokens）。 */
  private static final int OUTPUT_32K = 32_768;

  /** Anthropic 现代模型族默认输出上限（tokens）。 */
  private static final int OUTPUT_64K = 64_000;

  /** 内嵌目录允许的最小有效输出上限（tokens）。 */
  private static final int MIN_CATALOG_OUTPUT_TOKENS = 1_024;

  /** 内嵌目录允许的最大有效输出上限（tokens）。 */
  private static final int MAX_CATALOG_OUTPUT_TOKENS = 1_048_576;

  /** 当显式上下文窗口较小时，按窗口一半夹紧输出上限的下限保护值（tokens）。 */
  private static final int MIN_CLAMPED_OUTPUT_TOKENS = 1_024;

  /** 匹配 Anthropic Claude 4/4.5+/5+/Mythos/Fable 系列高输出模型名。 */
  private static final Pattern CLAUDE_HIGH_OUTPUT_PATTERN =
      Pattern.compile(
          "^claude-(?:(?:[a-z]+-)?[5-9](?:[.-]|$)|(?:mythos|fable)(?:[.-]|$)"
              + "|(?:opus|sonnet)-4(?:$|[^0-9])|haiku-4\\.[5-9](?:$|[^0-9])"
              + "|(?:[a-z]+-)?4\\.[5-9](?:$|[^0-9]))");

  /** 匹配 Qwen 3.5+/4+ 系列高输出模型名。 */
  private static final Pattern QWEN_HIGH_OUTPUT_PATTERN =
      Pattern.compile("^qwen(?:[4-9]|3\\.[5-9])(?:$|[^0-9])");

  /** 内嵌目录未命中时使用的有序模型族兜底规则表（按从具体到通用排序）。 */
  private static final List<FamilyRule> FAMILY_RULES =
      List.of(
          // OpenAI
          FamilyRule.prefix(DEFAULT_AUTO_OUTPUT_CEILING, "gpt-6", "gpt-7", "gpt-5", "o3", "o4"),
          FamilyRule.prefix(OUTPUT_32K, "gpt-4.1"),
          FamilyRule.prefix(DEFAULT_FALLBACK_OUTPUT_TOKENS, "gpt-4o"),
          // Anthropic
          FamilyRule.pattern(CLAUDE_HIGH_OUTPUT_PATTERN, OUTPUT_64K),
          // Google
          FamilyRule.prefix(OUTPUT_32K, "gemini-4-carbon", "gemini-4-argon"),
          FamilyRule.prefix(
              DEFAULT_AUTO_OUTPUT_CEILING, "gemini-2.5", "gemini-3", "gemini-4", "gemini-flash"),
          // DeepSeek
          FamilyRule.prefix(
              DEFAULT_AUTO_OUTPUT_CEILING, "deepseek-v4", "deepseek-v5", "deepseek-r2"),
          FamilyRule.prefix(OUTPUT_32K, "deepseek-reasoner", "deepseek-v3.2"),
          FamilyRule.prefix(DEFAULT_FALLBACK_OUTPUT_TOKENS, "deepseek-"),
          // Qwen
          FamilyRule.pattern(QWEN_HIGH_OUTPUT_PATTERN, DEFAULT_AUTO_OUTPUT_CEILING),
          FamilyRule.prefix(OUTPUT_32K, "qwen3"),
          // MiniMax
          FamilyRule.prefix(DEFAULT_AUTO_OUTPUT_CEILING, "minimax-m3", "minimax-m4"),
          FamilyRule.prefix(OUTPUT_32K, "minimax-m2"),
          // Tencent Hunyuan
          FamilyRule.prefix(DEFAULT_AUTO_OUTPUT_CEILING, "hy4", "hunyuan-4"),
          // GLM (Zhipu / Z-AI)
          FamilyRule.prefix(DEFAULT_AUTO_OUTPUT_CEILING, "glm-5", "glm-6"),
          FamilyRule.prefix(OUTPUT_32K, "glm-4.6", "glm-4.7"),
          // Kimi (Moonshot)
          FamilyRule.prefix(DEFAULT_AUTO_OUTPUT_CEILING, "kimi-k3", "kimi-k2.5"),
          FamilyRule.prefix(OUTPUT_32K, "kimi-k2"),
          // xAI Grok
          FamilyRule.prefix(DEFAULT_AUTO_OUTPUT_CEILING, "grok-4"));

  /** 从内嵌 JSON 快照加载并归一化的不可变模型输出上限索引。 */
  private static final Map<String, Integer> CATALOG = loadCatalog();

  private ModelOutputLimitPolicy() {}

  /**
   * 返回内嵌目录快照收录的 {@code maxOutputTokens} 条目总数（供诊断与测试核验）。
   *
   * @return 内嵌输出上限条目数
   */
  public static int catalogSize() {
    return CATALOG.size();
  }

  /**
   * 解析指定模型在自动 {@code model_default} 模式下的默认最大输出 token 上限。
   *
   * <p>优先查询内嵌目录快照，其次按主流模型族前缀兜底，仍无法识别时回退 {@value #DEFAULT_FALLBACK_OUTPUT_TOKENS}，
   * 并统一封顶于 {@value #DEFAULT_AUTO_OUTPUT_CEILING}。
   *
   * @param modelName 模型名称，可为空
   * @return 自动模式默认最大输出上限（tokens）
   */
  public static int defaultMaxOutputTokens(String modelName) {
    if (StringUtils.isBlank(modelName)) {
      return DEFAULT_FALLBACK_OUTPUT_TOKENS;
    }
    Integer catalogLimit = ModelContextWindowPolicy.lookupCatalogEntry(CATALOG, modelName);
    int raw = catalogLimit != null ? catalogLimit : inferFamily(modelName);
    return Math.min(raw, DEFAULT_AUTO_OUTPUT_CEILING);
  }

  /**
   * 解析生效的单次最大输出 token 上限。
   *
   * <p>若 {@code options} 为 {@code explicit} 来源，原样返回显式配置值；否则按模型动态推断默认值，
   * 并在配置了较小显式 {@code contextWindowTokens} 时夹紧至不高于窗口一半（且不低于 {@value #MIN_CLAMPED_OUTPUT_TOKENS}）。
   *
   * @param modelName 模型名称，可为空
   * @param options 模型执行选项，可为空
   * @return 生效的最大输出上限（tokens）
   */
  public static int resolveMaxOutputTokens(String modelName, ModelExecutionOptions options) {
    if (options != null && SOURCE_EXPLICIT.equals(options.outputCapSource())) {
      return options.maxOutputTokens();
    }
    int defaultLimit = defaultMaxOutputTokens(modelName);
    Integer contextWindow = options == null ? null : options.contextWindowTokens();
    return clampToContextWindow(defaultLimit, contextWindow);
  }

  /**
   * 将模型执行选项中的 {@code model_default} 输出上限解析为当前生效值，同时保留 {@code outputCapSource}。
   *
   * @param modelName 模型名称，可为空
   * @param options 原始模型执行选项，可为空
   * @return 解析后的模型执行选项；入参为空或为 {@code explicit} 时原样返回
   */
  public static ModelExecutionOptions resolveEffectiveOptions(
      String modelName, ModelExecutionOptions options) {
    if (options == null || SOURCE_EXPLICIT.equals(options.outputCapSource())) {
      return options;
    }
    int resolved = resolveMaxOutputTokens(modelName, options);
    if (resolved == options.maxOutputTokens()) {
      return options;
    }
    return new ModelExecutionOptions(
        options.reasoningEffort(),
        resolved,
        options.requestTimeoutSeconds(),
        options.outputCapSource(),
        options.contextWindowTokens());
  }

  /**
   * 当显式上下文窗口合法时，将自动推断的输出上限夹紧至不超过窗口一半（至少 {@value #MIN_CLAMPED_OUTPUT_TOKENS}）。
   *
   * @param maxOutputTokens 自动推断的输出上限（tokens）
   * @param contextWindowTokens 可选显式上下文窗口上限（tokens）
   * @return 夹紧后的输出上限（tokens）
   */
  static int clampToContextWindow(int maxOutputTokens, Integer contextWindowTokens) {
    if (contextWindowTokens == null
        || contextWindowTokens < ModelExecutionOptions.MIN_CONTEXT_WINDOW_TOKENS) {
      return maxOutputTokens;
    }
    int maxAllowed = Math.max(MIN_CLAMPED_OUTPUT_TOKENS, contextWindowTokens / 2);
    return Math.min(maxOutputTokens, maxAllowed);
  }

  private static int inferFamily(String rawModelName) {
    String dotted = ModelContextWindowPolicy.normalizeDottedBare(rawModelName);
    if (dotted.isEmpty()) {
      return DEFAULT_FALLBACK_OUTPUT_TOKENS;
    }
    for (FamilyRule rule : FAMILY_RULES) {
      if (rule.matcher().test(dotted)) {
        return rule.maxOutputTokens();
      }
    }
    return DEFAULT_FALLBACK_OUTPUT_TOKENS;
  }

  private static Map<String, Integer> loadCatalog() {
    ModelContextWindowPolicy.CatalogSnapshot snapshot =
        ModelContextWindowPolicy.loadCatalogSnapshot();
    if (snapshot.maxOutputTokens() == null || snapshot.maxOutputTokens().isEmpty()) {
      throw new IllegalStateException(
          "Embedded model output limit catalog is empty: "
              + ModelContextWindowPolicy.CATALOG_RESOURCE);
    }
    Map<String, Integer> normalized = new LinkedHashMap<>();
    for (Map.Entry<String, Integer> entry : snapshot.maxOutputTokens().entrySet()) {
      String key = entry.getKey();
      Integer value = entry.getValue();
      if (StringUtils.isBlank(key) || value == null) {
        continue;
      }
      if (value < MIN_CATALOG_OUTPUT_TOKENS || value > MAX_CATALOG_OUTPUT_TOKENS) {
        continue;
      }
      normalized.put(key.strip().toLowerCase(Locale.ROOT), value);
    }
    return Map.copyOf(normalized);
  }

  /**
   * 模型族输出上限兜底匹配规则条目。
   *
   * @param matcher 匹配归一化裸模型名的谓词
   * @param maxOutputTokens 命中后返回的默认最大输出上限（tokens）
   */
  private record FamilyRule(Predicate<String> matcher, int maxOutputTokens) {
    private static FamilyRule prefix(int maxOutputTokens, String... prefixes) {
      return new FamilyRule(name -> Strings.CS.startsWithAny(name, prefixes), maxOutputTokens);
    }

    private static FamilyRule pattern(Pattern pattern, int maxOutputTokens) {
      return new FamilyRule(name -> pattern.matcher(name).find(), maxOutputTokens);
    }
  }
}
