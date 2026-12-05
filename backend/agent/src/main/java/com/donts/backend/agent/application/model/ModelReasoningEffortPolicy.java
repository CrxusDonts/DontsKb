package com.donts.backend.agent.application.model;

import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.function.Predicate;
import java.util.regex.Pattern;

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

  /** 三档标准思考强度：low / medium / high。 */
  private static final List<String> LOW_MEDIUM_HIGH =
      List.of(EFFORT_LOW, EFFORT_MEDIUM, EFFORT_HIGH);

  /** OpenAI Pro 旗舰三档：medium / high / xhigh。 */
  private static final List<String> MEDIUM_HIGH_XHIGH =
      List.of(EFFORT_MEDIUM, EFFORT_HIGH, EFFORT_XHIGH);

  /** OpenAI 5.2+ / 6+ 四档：low / medium / high / xhigh。 */
  private static final List<String> LOW_MEDIUM_HIGH_XHIGH =
      List.of(EFFORT_LOW, EFFORT_MEDIUM, EFFORT_HIGH, EFFORT_XHIGH);

  /** Gemini 3.x Flash-Lite 四档：minimal / low / medium / high。 */
  private static final List<String> MINIMAL_TO_HIGH =
      List.of(EFFORT_MINIMAL, EFFORT_LOW, EFFORT_MEDIUM, EFFORT_HIGH);

  /** Gemini 2.5 Flash 四档：none / low / medium / high。 */
  private static final List<String> NONE_LOW_MEDIUM_HIGH =
      List.of(EFFORT_NONE, EFFORT_LOW, EFFORT_MEDIUM, EFFORT_HIGH);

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

  /** OpenRouter 等平台渠道变体后缀（如 :free、:batch）。 */
  private static final Pattern VARIANT_SUFFIX = Pattern.compile(":[a-z0-9_-]+$");

  /** 常见发布日期与渠道标签后缀。 */
  private static final Pattern RELEASE_SUFFIX =
      Pattern.compile(
          "(?:-20\\d{2}-\\d{2}-\\d{2}|-20\\d{6}|-(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\\d|3[01])|-latest|-preview|-exp)$");

  /** 数字之间的连字符，用于将 5-4 等版本写法归一化为 5.4。 */
  private static final Pattern HYPHEN_VERSION = Pattern.compile("(?<=\\d)-(?=\\d)");

  /** 专用模态与非思考后缀关键词。 */
  private static final List<String> EXCLUDED_CONTAINS =
      List.of(
          "-image",
          "-tts",
          "-audio",
          "-live",
          "-realtime",
          "-transcribe",
          "-embed",
          "-moderation",
          "-vl-ocr",
          "nano-banana",
          "-instruct");

  /** 非推理模型前缀排除列表。 */
  private static final List<String> EXCLUDED_PREFIXES =
      List.of(
          "gemini-omni-",
          "gpt-4o",
          "gpt-4.1",
          "gpt-4-",
          "gpt-3.5",
          "gpt-5.2-chat",
          "gpt-chat-latest",
          "o1-mini",
          "o1-preview",
          "gemini-1.",
          "gemini-2.0-",
          "claude-3-",
          "claude-3.5-",
          "deepseek-v2",
          "deepseek-coder",
          "qwen2",
          "qwen-2");

  /** 精确匹配的 DeepSeek 非推理模型名。 */
  private static final Set<String> EXCLUDED_EXACT_BARE =
      Set.of("deepseek-chat", "deepseek-chat-v3-0324", "deepseek-chat-v3.1");

  /** OpenAI Pro 旗舰：gpt-5.[2-9]*-pro* 与 gpt-[6-9]*-pro*。 */
  private static final Pattern OPENAI_PRO_PATTERN =
      Pattern.compile(
          "^gpt-(?:5\\.[2-9]\\d*|[6-9](?:\\.\\d+)?)(?:-[a-z0-9.]+)*-pro(?:$|[^a-z0-9])");

  /** OpenAI GPT-5.2+ / 6+。 */
  private static final Pattern OPENAI_GPT52_PLUS_PATTERN =
      Pattern.compile("^gpt-(?:5\\.[2-9]\\d*|[6-9])(?:$|[^0-9])");

  /** OpenAI 代号旗舰：gpt-{astra,luna,sol,terra,daybreak}-*。 */
  private static final Pattern OPENAI_CODENAME_PATTERN =
      Pattern.compile("^gpt-(?:astra|luna|sol|terra|daybreak)-");

  /** OpenAI GPT-5+ / o3 / o4 / o1。 */
  private static final Pattern OPENAI_STANDARD_PATTERN =
      Pattern.compile("^(?:gpt-[5-9]|o3|o4)(?:$|[^0-9])");

  /** Gemini 4+ / 5+ 与代号 latest。 */
  private static final Pattern GEMINI_4_PLUS_PATTERN =
      Pattern.compile(
          "^gemini-(?:[4-9](?:$|[^0-9])|(?:neon|carbon|hydrogen)-latest(?:$|[^a-z0-9]))");

  /** Gemini 3.x。 */
  private static final Pattern GEMINI_3_PATTERN = Pattern.compile("^gemini-3(?:$|[^0-9])");

  /** Gemini 2.5 Flash 前缀。 */
  private static final String GEMINI_25_FLASH_PREFIX = "gemini-2.5-flash";

  /** Gemini 2.5 Pro 前缀。 */
  private static final String GEMINI_25_PRO_PREFIX = "gemini-2.5-pro";

  /** Anthropic Claude 4+ / 5+ 推理模型。 */
  private static final Pattern CLAUDE_REASONING_PATTERN =
      Pattern.compile(
          "^claude-(?:(?:opus|sonnet|fable|mythos)-4(?:$|[^0-9])"
              + "|haiku-4\\.[5-9](?:$|[^0-9])"
              + "|[a-z0-9-]+-[5-9](?:$|[^0-9])"
              + "|(?:opus|sonnet|fable)-latest(?:$|[^a-z0-9]))");

  /** DeepSeek 推理模型前缀。 */
  private static final List<String> DEEPSEEK_REASONING_PREFIXES =
      List.of(
          "deepseek-r1",
          "deepseek-r2",
          "deepseek-reasoner",
          "deepseek-v3.2",
          "deepseek-v4",
          "deepseek-pro-latest",
          "deepseek-flash-latest");

  /** Qwen 推理模型前缀。 */
  private static final List<String> QWEN_REASONING_PREFIXES = List.of("qwen3", "qwen4", "qwq");

  /** 仅 Gemini 协议与 Responses 协议共用的 Gemini 家族规则表。 */
  private static final List<FamilyRule> GEMINI_FAMILY_RULES =
      List.of(
          new FamilyRule(
              m -> GEMINI_4_PLUS_PATTERN.matcher(m.dotted()).find(),
              LOW_MEDIUM_HIGH,
              GeminiThinkingMode.THINKING_LEVEL),
          new FamilyRule(
              ModelReasoningEffortPolicy::isGemini3FlashLite,
              MINIMAL_TO_HIGH,
              GeminiThinkingMode.THINKING_LEVEL),
          new FamilyRule(
              ModelReasoningEffortPolicy::isGemini3Standard,
              LOW_MEDIUM_HIGH,
              GeminiThinkingMode.THINKING_LEVEL),
          new FamilyRule(
              m -> m.dotted().startsWith(GEMINI_25_FLASH_PREFIX),
              NONE_LOW_MEDIUM_HIGH,
              GeminiThinkingMode.THINKING_BUDGET),
          new FamilyRule(
              m -> m.dotted().startsWith(GEMINI_25_PRO_PREFIX),
              LOW_MEDIUM_HIGH,
              GeminiThinkingMode.THINKING_BUDGET));

  /** 仅 Responses 协议生效的主流推理模型族有序规则表。 */
  private static final List<FamilyRule> RESPONSES_FAMILY_RULES =
      List.of(
          new FamilyRule(
              m -> OPENAI_PRO_PATTERN.matcher(m.dotted()).find(),
              MEDIUM_HIGH_XHIGH,
              GeminiThinkingMode.UNSUPPORTED),
          new FamilyRule(
              ModelReasoningEffortPolicy::isOpenAiXhighModel,
              LOW_MEDIUM_HIGH_XHIGH,
              GeminiThinkingMode.UNSUPPORTED),
          new FamilyRule(
              ModelReasoningEffortPolicy::isOpenAiStandardModel,
              LOW_MEDIUM_HIGH,
              GeminiThinkingMode.UNSUPPORTED),
          new FamilyRule(
              m -> CLAUDE_REASONING_PATTERN.matcher(m.dotted()).find(),
              LOW_MEDIUM_HIGH,
              GeminiThinkingMode.UNSUPPORTED),
          new FamilyRule(
              m -> startsWithAny(m.dotted(), DEEPSEEK_REASONING_PREFIXES),
              LOW_MEDIUM_HIGH,
              GeminiThinkingMode.UNSUPPORTED),
          new FamilyRule(
              m -> startsWithAny(m.dotted(), QWEN_REASONING_PREFIXES),
              LOW_MEDIUM_HIGH,
              GeminiThinkingMode.UNSUPPORTED));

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
    if (efforts == null || efforts.isEmpty()) {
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
    if (effort == null || effort.isBlank()) {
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
    NormalizedModel normalized = normalizeModelName(modelName);
    if (normalized.isEmpty() || isExcluded(normalized)) {
      return List.of();
    }
    GeminiThinkingMode mode = geminiThinkingMode(normalized);
    if (mode == GeminiThinkingMode.THINKING_LEVEL) {
      return GEMINI_LEVEL_ALLOWED;
    }
    if (mode == GeminiThinkingMode.THINKING_BUDGET) {
      return normalized.dotted().startsWith(GEMINI_25_FLASH_PREFIX)
          ? GEMINI_FLASH_BUDGET_ALLOWED
          : LOW_MEDIUM_HIGH;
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
    NormalizedModel normalized = normalizeModelName(modelName);
    if (normalized.isEmpty() || isExcluded(normalized)) {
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
    if (effort == null || effort.isBlank()) {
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
    NormalizedModel normalized = normalizeModelName(modelName);
    GeminiThinkingMode geminiMode =
        normalized.isEmpty() || isExcluded(normalized)
            ? GeminiThinkingMode.UNSUPPORTED
            : geminiThinkingMode(normalized);
    List<String> configured = canonicalizeEfforts(configuredSupportedEfforts);
    if (!configured.isEmpty()) {
      return new ResolvedEfforts(configured, SOURCE_CONFIGURED, geminiMode);
    }
    if (normalized.isEmpty() || isExcluded(normalized)) {
      return new ResolvedEfforts(List.of(), SOURCE_NONE, GeminiThinkingMode.UNSUPPORTED);
    }
    String style = normalizeStyle(apiStyle);
    if (API_STYLE_GEMINI.equals(style) || API_STYLE_RESPONSES.equals(style)) {
      for (FamilyRule rule : GEMINI_FAMILY_RULES) {
        if (rule.matcher().test(normalized)) {
          return new ResolvedEfforts(rule.efforts(), SOURCE_INFERRED, rule.geminiMode());
        }
      }
    }
    if (API_STYLE_RESPONSES.equals(style)) {
      for (FamilyRule rule : RESPONSES_FAMILY_RULES) {
        if (rule.matcher().test(normalized)) {
          return new ResolvedEfforts(rule.efforts(), SOURCE_INFERRED, rule.geminiMode());
        }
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
    for (FamilyRule rule : GEMINI_FAMILY_RULES) {
      if (rule.matcher().test(normalized)) {
        return rule.geminiMode();
      }
    }
    return GeminiThinkingMode.UNSUPPORTED;
  }

  private static boolean isExcluded(NormalizedModel model) {
    String bare = model.bare();
    String dotted = model.dotted();
    if (EXCLUDED_EXACT_BARE.contains(bare)
        || EXCLUDED_EXACT_BARE.contains(dotted)
        || EXCLUDED_EXACT_BARE.contains(model.strippedDotted())) {
      return true;
    }
    for (String keyword : EXCLUDED_CONTAINS) {
      if (dotted.contains(keyword)) {
        return true;
      }
    }
    return startsWithAny(dotted, EXCLUDED_PREFIXES);
  }

  private static boolean isOpenAiXhighModel(NormalizedModel model) {
    String dotted = model.dotted();
    if (dotted.contains("-mini")
        || dotted.contains("-nano")
        || dotted.contains("-chat")
        || dotted.contains("-image")) {
      return false;
    }
    return OPENAI_GPT52_PLUS_PATTERN.matcher(dotted).find()
        || dotted.startsWith("gpt-5.1-codex-max")
        || OPENAI_CODENAME_PATTERN.matcher(dotted).find();
  }

  private static boolean isOpenAiStandardModel(NormalizedModel model) {
    String dotted = model.dotted();
    return OPENAI_STANDARD_PATTERN.matcher(dotted).find()
        || "o1".equals(model.strippedDotted())
        || dotted.startsWith("o1-pro");
  }

  private static boolean isGemini3FlashLite(NormalizedModel model) {
    String dotted = model.dotted();
    return (GEMINI_3_PATTERN.matcher(dotted).find() && dotted.contains("-flash-lite"))
        || dotted.startsWith("gemini-flash-lite-latest");
  }

  private static boolean isGemini3Standard(NormalizedModel model) {
    String dotted = model.dotted();
    return GEMINI_3_PATTERN.matcher(dotted).find()
        || dotted.startsWith("gemini-flash-latest")
        || dotted.startsWith("gemini-pro-latest");
  }

  private static boolean startsWithAny(String value, List<String> prefixes) {
    for (String prefix : prefixes) {
      if (value.startsWith(prefix)) {
        return true;
      }
    }
    return false;
  }

  private static String normalizeStyle(String apiStyle) {
    return apiStyle == null ? "" : apiStyle.strip().toLowerCase(Locale.ROOT);
  }

  private static NormalizedModel normalizeModelName(String rawModelName) {
    if (rawModelName == null || rawModelName.isBlank()) {
      return NormalizedModel.EMPTY;
    }
    String trimmed = rawModelName.strip().toLowerCase(Locale.ROOT);
    String bare = stripVariant(stripProvider(trimmed));
    if (bare.isEmpty()) {
      return NormalizedModel.EMPTY;
    }
    String dotted = HYPHEN_VERSION.matcher(bare).replaceAll(".");
    String stripped = bare;
    for (int i = 0; i < 2; i++) {
      String next = RELEASE_SUFFIX.matcher(stripped).replaceFirst("");
      if (next.equals(stripped) || next.isEmpty()) {
        break;
      }
      stripped = next;
    }
    String strippedDotted = HYPHEN_VERSION.matcher(stripped).replaceAll(".");
    return new NormalizedModel(bare, dotted, strippedDotted);
  }

  private static String stripProvider(String raw) {
    int slash = raw.lastIndexOf('/');
    if (slash >= 0 && slash + 1 < raw.length()) {
      return raw.substring(slash + 1);
    }
    return raw;
  }

  private static String stripVariant(String raw) {
    return VARIANT_SUFFIX.matcher(raw).replaceFirst("");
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

  /**
   * 归一化后的模型名称三视图。
   *
   * @param bare 去除渠道前缀与变体后缀的裸小写模型名
   * @param dotted 将数字间连字符统一为点号的模型名
   * @param strippedDotted 再剥离发布日期/渠道标签后缀后的点号模型名
   */
  private record NormalizedModel(String bare, String dotted, String strippedDotted) {
    /** 空模型名哨兵实例。 */
    private static final NormalizedModel EMPTY = new NormalizedModel("", "", "");

    private boolean isEmpty() {
      return bare.isEmpty();
    }
  }

  /**
   * 模型族自动推断规则条目。
   *
   * @param matcher 匹配归一化模型名的谓词
   * @param efforts 命中后返回的有序默认档位列表
   * @param geminiMode 对应的 Gemini 原生思考协议模式
   */
  private record FamilyRule(
      Predicate<NormalizedModel> matcher, List<String> efforts, GeminiThinkingMode geminiMode) {}
}
