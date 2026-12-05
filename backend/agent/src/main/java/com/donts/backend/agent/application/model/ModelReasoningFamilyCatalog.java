package com.donts.backend.agent.application.model;

import com.donts.backend.agent.application.model.ModelReasoningEffortPolicy.GeminiThinkingMode;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;
import java.util.function.Predicate;
import java.util.regex.Pattern;
import org.apache.commons.lang3.StringUtils;
import org.apache.commons.lang3.Strings;

/** 推理模型族名称归一化、非推理模型排除及默认思考强度规则目录。 */
final class ModelReasoningFamilyCatalog {
  /** 三档标准思考强度：low / medium / high。 */
  static final List<String> LOW_MEDIUM_HIGH =
      List.of(
          ModelReasoningEffortPolicy.EFFORT_LOW,
          ModelReasoningEffortPolicy.EFFORT_MEDIUM,
          ModelReasoningEffortPolicy.EFFORT_HIGH);

  /** Gemini 2.5 Flash 前缀。 */
  static final String GEMINI_25_FLASH_PREFIX = "gemini-2.5-flash";

  /** OpenAI Pro 旗舰三档：medium / high / xhigh。 */
  private static final List<String> MEDIUM_HIGH_XHIGH =
      List.of(
          ModelReasoningEffortPolicy.EFFORT_MEDIUM,
          ModelReasoningEffortPolicy.EFFORT_HIGH,
          ModelReasoningEffortPolicy.EFFORT_XHIGH);

  /** OpenAI 5.2+ / 6+ 四档：low / medium / high / xhigh。 */
  private static final List<String> LOW_MEDIUM_HIGH_XHIGH =
      List.of(
          ModelReasoningEffortPolicy.EFFORT_LOW,
          ModelReasoningEffortPolicy.EFFORT_MEDIUM,
          ModelReasoningEffortPolicy.EFFORT_HIGH,
          ModelReasoningEffortPolicy.EFFORT_XHIGH);

  /** Gemini 3.x Flash-Lite 四档：minimal / low / medium / high。 */
  private static final List<String> MINIMAL_TO_HIGH =
      List.of(
          ModelReasoningEffortPolicy.EFFORT_MINIMAL,
          ModelReasoningEffortPolicy.EFFORT_LOW,
          ModelReasoningEffortPolicy.EFFORT_MEDIUM,
          ModelReasoningEffortPolicy.EFFORT_HIGH);

  /** Gemini 2.5 Flash 四档：none / low / medium / high。 */
  private static final List<String> NONE_LOW_MEDIUM_HIGH =
      List.of(
          ModelReasoningEffortPolicy.EFFORT_NONE,
          ModelReasoningEffortPolicy.EFFORT_LOW,
          ModelReasoningEffortPolicy.EFFORT_MEDIUM,
          ModelReasoningEffortPolicy.EFFORT_HIGH);

  /** OpenRouter 等平台渠道变体后缀（如 :free、:batch）。 */
  private static final Pattern VARIANT_SUFFIX = Pattern.compile(":[a-z0-9_-]+$");

  /** 常见发布日期与渠道标签后缀。 */
  private static final Pattern RELEASE_SUFFIX =
      Pattern.compile(
          "(?:-20\\d{2}-\\d{2}-\\d{2}|-20\\d{6}|-(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\\d|3[01])|-latest|-preview|-exp)$");

  /** 数字之间的连字符，用于将 5-4 等版本写法归一化为 5.4。 */
  private static final Pattern HYPHEN_VERSION = Pattern.compile("(?<=\\d)-(?=\\d)");

  /** 专用模态与非思考后缀关键词。 */
  private static final String[] EXCLUDED_CONTAINS = {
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
    "-instruct"
  };

  /** 非推理模型前缀排除列表。 */
  private static final String[] EXCLUDED_PREFIXES = {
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
    "qwen-2"
  };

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
  private static final String[] DEEPSEEK_REASONING_PREFIXES = {
    "deepseek-r1",
    "deepseek-r2",
    "deepseek-reasoner",
    "deepseek-v3.2",
    "deepseek-v4",
    "deepseek-pro-latest",
    "deepseek-flash-latest"
  };

  /** Qwen 推理模型前缀。 */
  private static final String[] QWEN_REASONING_PREFIXES = {"qwen3", "qwen4", "qwq"};

  /** Gemini 协议与 Responses 协议共用的 Gemini 家族规则表。 */
  private static final List<FamilyRule> GEMINI_FAMILY_RULES =
      List.of(
          new FamilyRule(
              m -> GEMINI_4_PLUS_PATTERN.matcher(m.dotted()).find(),
              LOW_MEDIUM_HIGH,
              GeminiThinkingMode.THINKING_LEVEL),
          new FamilyRule(
              ModelReasoningFamilyCatalog::isGemini3FlashLite,
              MINIMAL_TO_HIGH,
              GeminiThinkingMode.THINKING_LEVEL),
          new FamilyRule(
              ModelReasoningFamilyCatalog::isGemini3Standard,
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
              ModelReasoningFamilyCatalog::isOpenAiXhighModel,
              LOW_MEDIUM_HIGH_XHIGH,
              GeminiThinkingMode.UNSUPPORTED),
          new FamilyRule(
              ModelReasoningFamilyCatalog::isOpenAiStandardModel,
              LOW_MEDIUM_HIGH,
              GeminiThinkingMode.UNSUPPORTED),
          new FamilyRule(
              m -> CLAUDE_REASONING_PATTERN.matcher(m.dotted()).find(),
              LOW_MEDIUM_HIGH,
              GeminiThinkingMode.UNSUPPORTED),
          new FamilyRule(
              m -> Strings.CS.startsWithAny(m.dotted(), DEEPSEEK_REASONING_PREFIXES),
              LOW_MEDIUM_HIGH,
              GeminiThinkingMode.UNSUPPORTED),
          new FamilyRule(
              m -> Strings.CS.startsWithAny(m.dotted(), QWEN_REASONING_PREFIXES),
              LOW_MEDIUM_HIGH,
              GeminiThinkingMode.UNSUPPORTED));

  private ModelReasoningFamilyCatalog() {}

  /**
   * 归一化原始模型名称（剥离渠道前缀、变体后缀、发布日期标签并统一连字符版本号）。
   *
   * @param rawModelName 原始模型名，可为空
   * @return 归一化后的模型名三视图
   */
  static NormalizedModel normalizeModelName(String rawModelName) {
    if (StringUtils.isBlank(rawModelName)) {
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

  /**
   * 判断归一化后的模型是否命中非推理或专用模态排除列表。
   *
   * @param model 归一化后的模型名
   * @return 命中排除条件返回 true
   */
  static boolean isExcluded(NormalizedModel model) {
    String bare = model.bare();
    String dotted = model.dotted();
    if (EXCLUDED_EXACT_BARE.contains(bare)
        || EXCLUDED_EXACT_BARE.contains(dotted)
        || EXCLUDED_EXACT_BARE.contains(model.strippedDotted())) {
      return true;
    }
    return Strings.CS.containsAny(dotted, EXCLUDED_CONTAINS)
        || Strings.CS.startsWithAny(dotted, EXCLUDED_PREFIXES);
  }

  /**
   * 匹配 Gemini 模型族规则。
   *
   * @param model 归一化模型名
   * @return 命中的规则条目
   */
  static Optional<FamilyRule> matchGemini(NormalizedModel model) {
    for (FamilyRule rule : GEMINI_FAMILY_RULES) {
      if (rule.matcher().test(model)) {
        return Optional.of(rule);
      }
    }
    return Optional.empty();
  }

  /**
   * 匹配 Responses 协议专属主流推理模型族规则。
   *
   * @param model 归一化模型名
   * @return 命中的规则条目
   */
  static Optional<FamilyRule> matchResponses(NormalizedModel model) {
    for (FamilyRule rule : RESPONSES_FAMILY_RULES) {
      if (rule.matcher().test(model)) {
        return Optional.of(rule);
      }
    }
    return Optional.empty();
  }

  private static boolean isOpenAiXhighModel(NormalizedModel model) {
    String dotted = model.dotted();
    if (Strings.CS.containsAny(dotted, "-mini", "-nano", "-chat", "-image")) {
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

  /**
   * 归一化后的模型名称三视图。
   *
   * @param bare 去除渠道前缀与变体后缀的裸小写模型名
   * @param dotted 将数字间连字符统一为点号的模型名
   * @param strippedDotted 再剥离发布日期/渠道标签后缀后的点号模型名
   */
  record NormalizedModel(String bare, String dotted, String strippedDotted) {
    /** 空模型名哨兵实例。 */
    static final NormalizedModel EMPTY = new NormalizedModel("", "", "");

    boolean isEmpty() {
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
  record FamilyRule(
      Predicate<NormalizedModel> matcher, List<String> efforts, GeminiThinkingMode geminiMode) {}
}
