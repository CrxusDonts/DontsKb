package com.donts.backend.agent.application.model;

import com.donts.backend.agent.application.model.ModelReasoningFamilyCatalog.FamilyRule;
import com.donts.backend.agent.application.model.ModelReasoningFamilyCatalog.NormalizedModel;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.apache.commons.lang3.StringUtils;
import org.springframework.util.CollectionUtils;

/**
 * 纯应用层模型思考强度（Thinking Effort）三级推断、协议白名单校验、Gemini 线协议映射与压缩降档策略。
 *
 * <p>零框架与 SDK 依赖，严格镜像 {@link ModelContextWindowPolicy} 的模型名归一化管线（剥离渠道前缀、变体后缀、
 * 发布日期标签并统一连字符版本号），确保模型配置校验、派发选项解析、Gemini 原生 {@code ThinkingConfig}
 * 适配以及手动/自动上下文压缩共用同一权威真源。
 */
public final class ModelReasoningEffortPolicy {
  /** 规范思考强度编码：无（关闭扩展思考）。 */
  public static final String EFFORT_NONE = "none";

  /** 规范思考强度编码：极低。 */
  public static final String EFFORT_MINIMAL = "minimal";

  /** 规范思考强度编码：低。 */
  public static final String EFFORT_LOW = "low";

  /** 规范思考强度编码：中。 */
  public static final String EFFORT_MEDIUM = "medium";

  /** 规范思考强度编码：高。 */
  public static final String EFFORT_HIGH = "high";

  /** 规范思考强度编码：极高。 */
  public static final String EFFORT_XHIGH = "xhigh";

  /** 规范思考强度编码：极限。 */
  public static final String EFFORT_MAX = "max";

  /** 全局唯一有序思考强度词表（由低到高）。 */
  public static final List<String> CANONICAL_ORDER =
      List.of(
          EFFORT_NONE,
          EFFORT_MINIMAL,
          EFFORT_LOW,
          EFFORT_MEDIUM,
          EFFORT_HIGH,
          EFFORT_XHIGH,
          EFFORT_MAX);

  /** 生效档位来源编码：用户显式自定义配置。 */
  public static final String SOURCE_CONFIGURED = "configured";

  /** 生效档位来源编码：命中已知推理模型族自动推断。 */
  public static final String SOURCE_INFERRED = "inferred";

  /** 生效档位来源编码：非推理模型或未知模型（无自动档位）。 */
  public static final String SOURCE_NONE = "none";

  /** OpenAI Responses 协议编码。 */
  public static final String API_STYLE_RESPONSES = "responses";

  /** Google Gemini 原生协议编码。 */
  public static final String API_STYLE_GEMINI = "gemini";

  /** Gemini THINKING_LEVEL 允许显式配置的合法档位白名单。 */
  private static final List<String> GEMINI_LEVEL_ALLOWED =
      List.of(EFFORT_MINIMAL, EFFORT_LOW, EFFORT_MEDIUM, EFFORT_HIGH, EFFORT_XHIGH);

  /** Gemini 2.5 Flash 允许显式配置的合法档位白名单。 */
  private static final List<String> GEMINI_FLASH_BUDGET_ALLOWED =
      List.of(EFFORT_NONE, EFFORT_MINIMAL, EFFORT_LOW, EFFORT_MEDIUM, EFFORT_HIGH);

  /** 摘要压缩时需要向下降档的思考强度集合。 */
  private static final Set<String> DOWNGRADE_TARGETS =
      Set.of(EFFORT_MEDIUM, EFFORT_HIGH, EFFORT_XHIGH, EFFORT_MAX);

  /** 摘要压缩时原样保留的低开销思考强度集合。 */
  private static final Set<String> KEEP_AS_IS_EFFORTS =
      Set.of(EFFORT_NONE, EFFORT_MINIMAL, EFFORT_LOW);

  /** Gemini 2.5 系列思考强度到整数 token 预算的映射表。 */
  private static final Map<String, Integer> GEMINI_25_BUDGETS =
      Map.of(
          EFFORT_NONE, 0,
          EFFORT_MINIMAL, 1_024,
          EFFORT_LOW, 2_048,
          EFFORT_MEDIUM, 8_192,
          EFFORT_HIGH, 24_576);

  private ModelReasoningEffortPolicy() {}

  /**
   * 规范化单个思考强度字符串（去除首尾空白并转小写）；输入为 null 时返回 null。
   *
   * @param raw 原始思考强度字符串
   * @return 规范化后的小写编码，null 时返回 null
   */
  public static String normalizeEffort(String raw) {
    if (raw == null) {
      return null;
    }
    return raw.strip().toLowerCase(Locale.ROOT);
  }

  /**
   * 判断字符串是否为全局 7 个规范思考强度编码之一。
   *
   * @param raw 待校验字符串
   * @return 属于规范词表时返回 true
   */
  public static boolean isCanonicalEffort(String raw) {
    if (raw == null) {
      return false;
    }
    return CANONICAL_ORDER.contains(normalizeEffort(raw));
  }

  /**
   * 规范化并按全局固定顺序去重排序用户声明的思考强度列表。
   *
   * @param efforts 原始思考强度集合，可为空
   * @return 按规范序排列的不可变小写列表
   */
  public static List<String> canonicalizeEfforts(Collection<String> efforts) {
    if (CollectionUtils.isEmpty(efforts)) {
      return List.of();
    }
    Set<String> normalized = new LinkedHashSet<>();
    for (String item : efforts) {
      if (item == null) {
        continue;
      }
      String value = normalizeEffort(item);
      if (!value.isEmpty()) {
        normalized.add(value);
      }
    }
    List<String> ordered = new ArrayList<>(normalized.size());
    for (String canonical : CANONICAL_ORDER) {
      if (normalized.contains(canonical)) {
        ordered.add(canonical);
      }
    }
    for (String extra : normalized) {
      if (!CANONICAL_ORDER.contains(extra)) {
        ordered.add(extra);
      }
    }
    return List.copyOf(ordered);
  }

  /**
   * 判断指定协议与模型是否允许显式配置或发送给定的单个思考强度档位。
   *
   * @param apiStyle 服务商协议风格（responses | gemini）
   * @param modelName 模型名称
   * @param effort 待校验思考强度
   * @return 允许时返回 true
   */
  public static boolean isAllowedEffort(String apiStyle, String modelName, String effort) {
    if (StringUtils.isBlank(effort)) {
      return false;
    }
    String normalized = normalizeEffort(effort);
    return allowedEfforts(apiStyle, modelName).contains(normalized);
  }

  /**
   * 返回指定协议与模型允许显式配置的合法思考强度白名单（按规范序）。
   *
   * @param apiStyle 服务商协议风格（responses | gemini）
   * @param modelName 模型名称
   * @return 允许配置的思考强度列表，不支持时为空列表
   */
  public static List<String> allowedEfforts(String apiStyle, String modelName) {
    String style = normalizeStyle(apiStyle);
    if (API_STYLE_RESPONSES.equals(style)) {
      return CANONICAL_ORDER;
    }
    if (!API_STYLE_GEMINI.equals(style)) {
      return List.of();
    }
    NormalizedModel normalized = ModelReasoningFamilyCatalog.normalizeModelName(modelName);
    if (normalized.isEmpty() || ModelReasoningFamilyCatalog.isExcluded(normalized)) {
      return List.of();
    }
    GeminiThinkingMode mode = geminiThinkingMode(normalized);
    if (mode == GeminiThinkingMode.THINKING_LEVEL) {
      return GEMINI_LEVEL_ALLOWED;
    }
    if (mode == GeminiThinkingMode.THINKING_BUDGET) {
      return normalized.dotted().startsWith(ModelReasoningFamilyCatalog.GEMINI_25_FLASH_PREFIX)
          ? GEMINI_FLASH_BUDGET_ALLOWED
          : ModelReasoningFamilyCatalog.LOW_MEDIUM_HIGH;
    }
    return List.of();
  }

  /**
   * 解析 Gemini 模型的原生思考协议模式。
   *
   * @param modelName 模型名称
   * @return {@link GeminiThinkingMode#THINKING_LEVEL}、{@link GeminiThinkingMode#THINKING_BUDGET}
   *     或 {@link GeminiThinkingMode#UNSUPPORTED}
   */
  public static GeminiThinkingMode geminiThinkingMode(String modelName) {
    NormalizedModel normalized = ModelReasoningFamilyCatalog.normalizeModelName(modelName);
    if (normalized.isEmpty() || ModelReasoningFamilyCatalog.isExcluded(normalized)) {
      return GeminiThinkingMode.UNSUPPORTED;
    }
    return geminiThinkingMode(normalized);
  }

  /**
   * 将规范思考强度映射为 Gemini 2.5 {@code thinkingBudget} 整数预算；无对应映射时返回 null。
   *
   * @param effort 规范思考强度编码
   * @return 对应整数预算，未映射时返回 null
   */
  public static Integer geminiThinkingBudget(String effort) {
    if (StringUtils.isBlank(effort)) {
      return null;
    }
    return GEMINI_25_BUDGETS.get(normalizeEffort(effort));
  }

  /**
   * 执行三级思考强度解析：Tier 1 显式自定义 → Tier 2 模型族自动推断 → Tier 3 未知/非推理返回空列表。
   *
   * @param apiStyle 服务商协议风格（responses | gemini），可为空
   * @param modelName 模型名称，可为空
   * @param configuredSupportedEfforts 用户显式声明的支持档位，null 或空集合均进入自动推断
   * @return 完整不可变的解析结果
   */
  public static ResolvedEfforts resolve(
      String apiStyle, String modelName, Collection<String> configuredSupportedEfforts) {
    NormalizedModel normalized = ModelReasoningFamilyCatalog.normalizeModelName(modelName);
    GeminiThinkingMode geminiMode =
        normalized.isEmpty() || ModelReasoningFamilyCatalog.isExcluded(normalized)
            ? GeminiThinkingMode.UNSUPPORTED
            : geminiThinkingMode(normalized);
    List<String> configured = canonicalizeEfforts(configuredSupportedEfforts);
    if (!configured.isEmpty()) {
      return new ResolvedEfforts(configured, SOURCE_CONFIGURED, geminiMode);
    }
    if (normalized.isEmpty() || ModelReasoningFamilyCatalog.isExcluded(normalized)) {
      return new ResolvedEfforts(List.of(), SOURCE_NONE, GeminiThinkingMode.UNSUPPORTED);
    }
    String style = normalizeStyle(apiStyle);
    if (API_STYLE_GEMINI.equals(style) || API_STYLE_RESPONSES.equals(style)) {
      Optional<FamilyRule> geminiMatch = ModelReasoningFamilyCatalog.matchGemini(normalized);
      if (geminiMatch.isPresent()) {
        FamilyRule rule = geminiMatch.get();
        return new ResolvedEfforts(rule.efforts(), SOURCE_INFERRED, rule.geminiMode());
      }
    }
    if (API_STYLE_RESPONSES.equals(style)) {
      Optional<FamilyRule> responsesMatch = ModelReasoningFamilyCatalog.matchResponses(normalized);
      if (responsesMatch.isPresent()) {
        FamilyRule rule = responsesMatch.get();
        return new ResolvedEfforts(rule.efforts(), SOURCE_INFERRED, rule.geminiMode());
      }
    }
    return new ResolvedEfforts(List.of(), SOURCE_NONE, geminiMode);
  }

  /**
   * 统一计算手动压缩与任务内 L2 自动压缩使用的降档思考强度。
   *
   * <ul>
   *   <li>{@code null} → 保持 {@code null}；
   *   <li>{@code none} / {@code minimal} / {@code low} → 原样保留；
   *   <li>{@code medium} / {@code high} / {@code xhigh} / {@code max} → 优先降档至 {@code low}
   *       （当 {@code effectiveSupportedEfforts} 为空或包含 {@code low}），否则保底返回生效列表中的最低档位
   *       （例如 {@code gpt-5.4-pro} 返回 {@code medium}）。
   * </ul>
   *
   * @param configuredEffort 当前会话或模型生效的原始思考强度，可为空
   * @param effectiveSupportedEfforts 当前模型生效支持的思考强度列表，可为空
   * @return 适用于单次上下文摘要压缩的思考强度
   */
  public static String compactionEffort(
      String configuredEffort, List<String> effectiveSupportedEfforts) {
    if (configuredEffort == null) {
      return null;
    }
    String normalized = normalizeEffort(configuredEffort);
    if (KEEP_AS_IS_EFFORTS.contains(normalized)) {
      return normalized;
    }
    if (!DOWNGRADE_TARGETS.contains(normalized)) {
      return configuredEffort;
    }
    List<String> supported = canonicalizeEfforts(effectiveSupportedEfforts);
    if (supported.isEmpty() || supported.contains(EFFORT_LOW)) {
      return EFFORT_LOW;
    }
    return supported.getFirst();
  }

  private static GeminiThinkingMode geminiThinkingMode(NormalizedModel normalized) {
    return ModelReasoningFamilyCatalog.matchGemini(normalized)
        .map(FamilyRule::geminiMode)
        .orElse(GeminiThinkingMode.UNSUPPORTED);
  }

  private static String normalizeStyle(String apiStyle) {
    return apiStyle == null ? "" : apiStyle.strip().toLowerCase(Locale.ROOT);
  }

  /** Google Gemini 原生 ThinkingConfig 协议模式。 */
  public enum GeminiThinkingMode {
    /** Gemini 3+ / 4+ 使用字符串/枚举 thinkingLevel。 */
    THINKING_LEVEL,

    /** Gemini 2.5 系列使用整数 token 上限 thinkingBudget。 */
    THINKING_BUDGET,

    /** 非推理模型或不支持思考配置的模型。 */
    UNSUPPORTED
  }

  /**
   * 思考强度三级解析结果。
   *
   * @param efforts 按规范顺序排列的生效思考强度列表，永不为 null
   * @param source 来源编码（configured | inferred | none）
   * @param geminiMode Gemini 原生协议模式
   */
  public record ResolvedEfforts(
      List<String> efforts, String source, GeminiThinkingMode geminiMode) {
    public ResolvedEfforts {
      efforts = efforts == null ? List.of() : List.copyOf(efforts);
    }
  }
}
