package com.donts.backend.agent.application.model;

import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.common.json.JsonUtils;
import java.io.IOException;
import java.io.InputStream;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.function.Predicate;
import java.util.regex.Pattern;
import org.apache.commons.lang3.StringUtils;
import org.apache.commons.lang3.Strings;

/**
 * 纯应用层模型上下文窗口与压缩触发阈值策略，供 L2 任务内压缩与会话上下文计量共享同一真源。
 *
 * <p>窗口解析顺序：用户显式配置的 {@code contextWindowTokens} 优先，其次（仅发送前预检）采用 SDK 上报的正数窗口，
 * 再次精确/归一化查询内嵌模型目录快照（{@value #CATALOG_RESOURCE}），然后按主流模型族前缀兜底，
 * 仍无法识别时回退默认窗口 {@value #DEFAULT_WINDOW} tokens。主动压缩触发线统一按有效输入窗口的 80% 计算。
 */
public final class ModelContextWindowPolicy {
  /** 内嵌模型上下文窗口目录快照类路径资源。 */
  public static final String CATALOG_RESOURCE = "/agent-models/context-windows.json";

  /** OpenAI 新一代 1.05M 模型族默认硬窗口（tokens）。 */
  public static final int OPENAI_MILLION_WINDOW = 1_050_000;

  /** Google Gemini / DeepSeek V4 / GLM 5.2+ / Kimi K3 等 1MiB 级模型族默认硬窗口（tokens）。 */
  public static final int BINARY_MILLION_WINDOW = 1_048_576;

  /** GPT-4.1 系列默认硬窗口（tokens）。 */
  public static final int GPT_4_1_WINDOW = 1_047_576;

  /** Claude 5 / Claude 4.5+ / Qwen 4 / MiniMax M3+ 等 1M 级模型族默认硬窗口（tokens）。 */
  public static final int MILLION_WINDOW = 1_000_000;

  /** 未知或未选择模型时的默认硬窗口（tokens）。 */
  public static final int DEFAULT_WINDOW = 500_000;

  /** GPT-5.0–5.3 / mini / nano 等 400k 级模型族默认硬窗口（tokens）。 */
  public static final int OPENAI_400K_WINDOW = 400_000;

  /** 256KiB 级模型族默认硬窗口（tokens），覆盖 Qwen3 开源尺寸、Kimi K2、Seed 2、Gemma 4、Hunyuan 3 等。 */
  public static final int MEDIUM_HIGH_WINDOW = 262_144;

  /** 200k 级模型族默认硬窗口（tokens），覆盖早期 Claude、o3/o4、GLM-4.6–5.1、MiniMax M2 等。 */
  public static final int LEGACY_200K_WINDOW = 200_000;

  /** DeepSeek V3 / R1 系列默认硬窗口（tokens）。 */
  public static final int DEEPSEEK_V3_WINDOW = 163_840;

  /** Gemini Omni / 视觉生成 / GLM-4 / Llama 3 等 128KiB 级模型族默认硬窗口（tokens）。 */
  public static final int LEGACY_131K_WINDOW = 131_072;

  /** GPT-4o / o1 / GPT-5.2-chat 等 128k 级模型族默认硬窗口（tokens）。 */
  public static final int LEGACY_128K_WINDOW = 128_000;

  /** 主动压缩触发比例（显式配置与自动推断统一按有效输入窗口的 80% 触发）。 */
  public static final double TRIGGER_RATIO = 0.80;

  /** 主动压缩尾部保留的最大 token 预算上限。 */
  public static final int MAX_TAIL_TOKENS = 24_000;

  /** 窗口来源编码：用户显式配置。 */
  public static final String SOURCE_CONFIGURED = "configured";

  /** 窗口来源编码：命中内嵌模型目录或已知模型族推断。 */
  public static final String SOURCE_INFERRED = "inferred";

  /** 窗口来源编码：未知或未配置模型回退默认值。 */
  public static final String SOURCE_DEFAULT = "default";

  /** 主动压缩尾部保留窗口占有效窗口的比例。 */
  private static final double TAIL_RETENTION_RATIO = 0.20;

  /** 内嵌目录允许的最小有效上下文窗口（tokens）。 */
  private static final int MIN_CATALOG_WINDOW = 8_192;

  /** 内嵌目录允许的最大有效上下文窗口（tokens）。 */
  private static final int MAX_CATALOG_WINDOW = 4_000_000;

  /** Google Gemini 模型名前缀。 */
  private static final String GEMINI_PREFIX = "gemini-";

  /** OpenRouter 等平台渠道变体后缀（如 :free、:batch）。 */
  private static final Pattern VARIANT_SUFFIX = Pattern.compile(":[a-z0-9_-]+$");

  /** 常见发布日期与渠道标签后缀，用于在目录查表时剥离匹配。 */
  private static final Pattern RELEASE_SUFFIX =
      Pattern.compile(
          "(?:-20\\d{2}-\\d{2}-\\d{2}|-20\\d{6}|-(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\\d|3[01])|-latest|-preview|-exp)$");

  /** 数字之间的连字符，用于将 5-5 等版本写法归一化为 5.5。 */
  private static final Pattern HYPHEN_VERSION = Pattern.compile("(?<=\\d)-(?=\\d)");

  /** 数字之间的点号，用于将 5.5 等版本写法转换为 5-5 查表。 */
  private static final Pattern DOT_VERSION = Pattern.compile("(?<=\\d)\\.(?=\\d)");

  /** 匹配 1M 上下文窗口的 Claude 4.5+/5+ 系列模型名。 */
  private static final Pattern CLAUDE_MILLION_PATTERN =
      Pattern.compile(
          "^claude-(?:(?:[a-z]+-)?[5-9](?:[.-]|$)|opus-4\\.[6-9](?:$|[^0-9])|sonnet-4\\.[5-9](?:$|[^0-9]))");

  /** 匹配 1.05M 上下文窗口的 GPT-5.4+/5.5+ 系列模型名。 */
  private static final Pattern OPENAI_GPT5_MILLION_PATTERN =
      Pattern.compile("^gpt-5\\.(?:[5-9](?:$|[^0-9])|4(?:-pro)?(?:$|[^a-z0-9]))");

  /** 匹配 1MiB 上下文窗口的 GLM-5.2+/6+ 系列模型名。 */
  private static final Pattern GLM_MILLION_PATTERN =
      Pattern.compile("^glm-(?:5\\.[2-9](?:$|[^0-9])|[6-9](?:$|[^0-9]))");

  /** 匹配 1M 上下文窗口的 Qwen 3.5+/4+ 系列模型名。 */
  private static final Pattern QWEN_MILLION_PATTERN =
      Pattern.compile(
          "^qwen(?:[4-9]|3\\.[7-9]|3\\.[56]-(?:plus|flash|max)|-(?:plus|max|flash))(?:$|[^0-9])");

  /** 当内嵌目录未命中时使用的有序模型族前缀兜底规则表。 */
  private static final List<FamilyRule> FAMILY_RULES =
      List.of(
          // OpenAI
          FamilyRule.prefix(LEGACY_128K_WINDOW, "gpt-5.2-chat"),
          FamilyRule.prefix(272_000, "gpt-5.4-image"),
          new FamilyRule(ModelContextWindowPolicy::isOpenAiMillionModel, OPENAI_MILLION_WINDOW),
          FamilyRule.prefix(OPENAI_400K_WINDOW, "gpt-5"),
          FamilyRule.prefix(GPT_4_1_WINDOW, "gpt-4.1"),
          FamilyRule.prefix(LEGACY_200K_WINDOW, "o3", "o4"),
          FamilyRule.prefix(LEGACY_128K_WINDOW, "gpt-4o", "o1"),
          // Anthropic
          FamilyRule.pattern(CLAUDE_MILLION_PATTERN, MILLION_WINDOW),
          FamilyRule.prefix(LEGACY_200K_WINDOW, "claude-"),
          // Google
          new FamilyRule(
              name ->
                  name.startsWith(GEMINI_PREFIX)
                      && (name.contains("nano-banana") || name.contains("-lite-image")),
              65_536),
          new FamilyRule(
              name ->
                  name.startsWith("gemini-omni-")
                      || (name.startsWith(GEMINI_PREFIX) && name.contains("-image")),
              LEGACY_131K_WINDOW),
          FamilyRule.prefix(BINARY_MILLION_WINDOW, GEMINI_PREFIX),
          FamilyRule.prefix(MEDIUM_HIGH_WINDOW, "gemma-4"),
          // DeepSeek
          FamilyRule.prefix(BINARY_MILLION_WINDOW, "deepseek-v4", "deepseek-v5", "deepseek-r2"),
          FamilyRule.prefix(DEEPSEEK_V3_WINDOW, "deepseek-"),
          // Qwen
          FamilyRule.pattern(QWEN_MILLION_PATTERN, MILLION_WINDOW),
          FamilyRule.prefix(MEDIUM_HIGH_WINDOW, "qwen3"),
          // GLM (Zhipu / Z-AI)
          FamilyRule.pattern(GLM_MILLION_PATTERN, BINARY_MILLION_WINDOW),
          FamilyRule.prefix(LEGACY_200K_WINDOW, "glm-5", "glm-4.6", "glm-4.7"),
          FamilyRule.prefix(LEGACY_131K_WINDOW, "glm-4"),
          // Kimi (Moonshot)
          FamilyRule.prefix(BINARY_MILLION_WINDOW, "kimi-k3", "kimi-k4"),
          FamilyRule.prefix(MEDIUM_HIGH_WINDOW, "kimi-k2"),
          // MiniMax
          FamilyRule.prefix(MILLION_WINDOW, "minimax-m3", "minimax-m4"),
          FamilyRule.prefix(LEGACY_200K_WINDOW, "minimax-m2"),
          // Tencent Hunyuan
          FamilyRule.prefix(BINARY_MILLION_WINDOW, "hy4", "hunyuan-4"),
          FamilyRule.prefix(MEDIUM_HIGH_WINDOW, "hy3", "hunyuan-3"),
          // ByteDance Seed / Doubao
          FamilyRule.prefix(MEDIUM_HIGH_WINDOW, "seed-2", "doubao-seed-2"),
          // Xiaomi MiMo
          FamilyRule.prefix(BINARY_MILLION_WINDOW, "mimo-v2", "mimo-v3"),
          // xAI Grok
          FamilyRule.prefix(2_000_000, "grok-4.20"),
          FamilyRule.prefix(MILLION_WINDOW, "grok-4.3"),
          FamilyRule.prefix(DEFAULT_WINDOW, "grok-4"),
          // Mistral
          FamilyRule.prefix(BINARY_MILLION_WINDOW, "mistral-large-4"),
          FamilyRule.prefix(
              MEDIUM_HIGH_WINDOW, "mistral-medium-3", "mistral-small-26", "devstral", "ministral"),
          // Meta Llama
          FamilyRule.prefix(1_310_720, "llama-4-scout"),
          FamilyRule.prefix(524_288, "llama-4-maverick"),
          FamilyRule.prefix(LEGACY_131K_WINDOW, "llama-3"));

  /** 从内嵌 JSON 快照加载并归一化的不可变模型上下文窗口索引。 */
  private static final Map<String, Integer> CATALOG = loadCatalog();

  private ModelContextWindowPolicy() {}

  /**
   * 返回内嵌模型目录快照收录的条目总数（仅供诊断与测试核验）。
   *
   * @return 内嵌目录条目数
   */
  public static int catalogSize() {
    return CATALOG.size();
  }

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
   * 解析生效硬上下文窗口上限：显式配置优先，其次 SDK 有效正数上报值，最后按内嵌目录与模型族自动推断。
   *
   * @param modelName 模型名称，可为空
   * @param options 模型执行选项，可为空
   * @param sdkReportedWindow SDK 上报的上下文窗口大小，0 表示未知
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
    return inferWindow(modelName).hardWindow();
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
    int reservedOutput = reservedOutputTokens(modelName, options);
    int available = window - Math.max(0, reservedOutput) - Math.max(0, schemaTokens);
    return Math.max(1, available);
  }

  /**
   * 计算 L2 前置主动压缩触发阈值（tokens）。
   *
   * <p>显式配置与自动推断统一按 {@code floor((W - reservedOutput - schemaTokens) * 0.80)} 计算，不再施加固定软护栏截顶。
   *
   * @param modelName 模型名称，可为空
   * @param options 模型执行选项，可为空
   * @param schemaTokens 工具定义估算占用 token 数
   * @return 主动触发阈值（tokens，至少为 1）
   */
  public static int proactiveTrigger(
      String modelName, ModelExecutionOptions options, int schemaTokens) {
    int available = effectiveWindow(modelName, options, schemaTokens);
    return Math.max(1, (int) Math.floor(available * TRIGGER_RATIO));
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

  /**
   * 解析供会话上下文计量表使用的窗口规格（含来源、触发线与真实模型硬窗口分母）。
   *
   * <p>{@code meterMaxTokens} 始终等于模型真实生效的 {@code hardWindowTokens}；{@code triggerTokens}
   * 统一为有效输入窗口的 80%。
   *
   * @param modelName 当前生效的模型名称，未知时可为空
   * @param options 模型执行选项，为空时使用系统默认值
   * @return 完整不可变的窗口计量参数
   */
  public static ResolvedWindow resolveForMeter(String modelName, ModelExecutionOptions options) {
    ModelExecutionOptions effective = options == null ? ModelExecutionOptions.defaults() : options;
    int reservedOutput = reservedOutputTokens(modelName, effective);
    boolean explicit = effective.contextWindowTokens() != null;
    WindowProfile inferred = inferWindow(modelName);
    int hardWindow = explicit ? effective.contextWindowTokens() : inferred.hardWindow();
    int triggerTokens = proactiveTrigger(modelName, effective, 0);
    int meterMaxTokens = hardWindow;
    String windowSource;
    if (explicit) {
      windowSource = SOURCE_CONFIGURED;
    } else if (inferred.known()) {
      windowSource = SOURCE_INFERRED;
    } else {
      windowSource = SOURCE_DEFAULT;
    }
    return new ResolvedWindow(
        hardWindow, meterMaxTokens, triggerTokens, reservedOutput, windowSource);
  }

  private static int reservedOutputTokens(String modelName, ModelExecutionOptions options) {
    return ModelOutputLimitPolicy.resolveMaxOutputTokens(modelName, options);
  }

  private static WindowProfile inferWindow(String rawModelName) {
    if (StringUtils.isBlank(rawModelName)) {
      return new WindowProfile(DEFAULT_WINDOW, false);
    }
    Integer exact = lookupCatalogEntry(CATALOG, rawModelName);
    if (exact != null) {
      return new WindowProfile(exact, true);
    }
    String bare = stripVariant(stripProvider(rawModelName.strip().toLowerCase(Locale.ROOT)));
    return inferFamily(bare);
  }

  /**
   * 按与上下文窗口一致的归一化顺序（完整键、剥离渠道变体、剥离 provider、版本点号/连字符互通及发布后缀剥离）在指定目录索引中查表。
   *
   * @param catalog 归一化后的目录索引
   * @param rawModelName 原始模型名，可为空
   * @return 命中的数值，未命中时返回 null
   */
  static Integer lookupCatalogEntry(Map<String, Integer> catalog, String rawModelName) {
    if (StringUtils.isBlank(rawModelName) || catalog == null || catalog.isEmpty()) {
      return null;
    }
    String normalizedFull = rawModelName.strip().toLowerCase(Locale.ROOT);
    Integer direct = catalog.get(normalizedFull);
    if (direct != null) {
      return direct;
    }
    String withoutVariant = stripVariant(normalizedFull);
    if (!withoutVariant.equals(normalizedFull)) {
      Integer match = catalog.get(withoutVariant);
      if (match != null) {
        return match;
      }
    }
    String bare = stripProvider(withoutVariant);
    Integer bareMatch = lookupBareVariants(catalog, bare);
    if (bareMatch != null) {
      return bareMatch;
    }
    String current = bare;
    for (int i = 0; i < 2; i++) {
      String stripped = RELEASE_SUFFIX.matcher(current).replaceFirst("");
      if (stripped.equals(current) || stripped.isEmpty()) {
        break;
      }
      Integer strippedMatch = lookupBareVariants(catalog, stripped);
      if (strippedMatch != null) {
        return strippedMatch;
      }
      current = stripped;
    }
    return null;
  }

  /**
   * 将模型名归一化为小写、去除 provider 前缀与渠道变体且版本号统一为点号形式的裸名，用于模型族规则匹配。
   *
   * @param rawModelName 原始模型名，可为空
   * @return 归一化后的裸模型名；入参为空白时返回空字符串
   */
  static String normalizeDottedBare(String rawModelName) {
    if (StringUtils.isBlank(rawModelName)) {
      return "";
    }
    String trimmed = rawModelName.strip().toLowerCase(Locale.ROOT);
    String bare = stripVariant(stripProvider(trimmed));
    return HYPHEN_VERSION.matcher(bare).replaceAll(".");
  }

  private static Integer lookupBareVariants(Map<String, Integer> catalog, String bare) {
    Integer direct = catalog.get(bare);
    if (direct != null) {
      return direct;
    }
    String dotted = HYPHEN_VERSION.matcher(bare).replaceAll(".");
    if (!dotted.equals(bare)) {
      Integer match = catalog.get(dotted);
      if (match != null) {
        return match;
      }
    }
    String hyphenated = DOT_VERSION.matcher(bare).replaceAll("-");
    if (!hyphenated.equals(bare)) {
      Integer match = catalog.get(hyphenated);
      if (match != null) {
        return match;
      }
    }
    return null;
  }

  private static boolean isOpenAiMillionModel(String dotted) {
    if (dotted.startsWith("gpt-6") || dotted.startsWith("gpt-7")) {
      return true;
    }
    return OPENAI_GPT5_MILLION_PATTERN.matcher(dotted).find()
        && !dotted.contains("-cyber")
        && !dotted.contains("-mini")
        && !dotted.contains("-nano")
        && !dotted.contains("-image")
        && !dotted.contains("-chat");
  }

  private static WindowProfile inferFamily(String bare) {
    if (bare.isEmpty()) {
      return new WindowProfile(DEFAULT_WINDOW, false);
    }
    String dotted = HYPHEN_VERSION.matcher(bare).replaceAll(".");
    for (FamilyRule rule : FAMILY_RULES) {
      if (rule.matcher().test(dotted)) {
        return new WindowProfile(rule.hardWindow(), true);
      }
    }
    return new WindowProfile(DEFAULT_WINDOW, false);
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
   * 读取并解析内嵌模型目录 JSON 快照。
   *
   * @return 内嵌目录快照对象
   */
  static CatalogSnapshot loadCatalogSnapshot() {
    try (InputStream stream =
        ModelContextWindowPolicy.class.getResourceAsStream(CATALOG_RESOURCE)) {
      if (stream == null) {
        throw new IllegalStateException(
            "Missing embedded model catalog resource: " + CATALOG_RESOURCE);
      }
      CatalogSnapshot snapshot = JsonUtils.fromJson(stream, CatalogSnapshot.class);
      if (snapshot == null) {
        throw new IllegalStateException("Embedded model catalog is empty: " + CATALOG_RESOURCE);
      }
      return snapshot;
    } catch (IOException e) {
      throw new IllegalStateException(
          "Failed to load embedded model catalog: " + CATALOG_RESOURCE, e);
    }
  }

  private static Map<String, Integer> loadCatalog() {
    CatalogSnapshot snapshot = loadCatalogSnapshot();
    if (snapshot.models() == null || snapshot.models().isEmpty()) {
      throw new IllegalStateException("Embedded model catalog is empty: " + CATALOG_RESOURCE);
    }
    Map<String, Integer> normalized = new LinkedHashMap<>();
    for (Map.Entry<String, Integer> entry : snapshot.models().entrySet()) {
      String key = entry.getKey();
      Integer value = entry.getValue();
      if (StringUtils.isBlank(key) || value == null) {
        continue;
      }
      if (value < MIN_CATALOG_WINDOW || value > MAX_CATALOG_WINDOW) {
        continue;
      }
      normalized.put(key.strip().toLowerCase(Locale.ROOT), value);
    }
    return Map.copyOf(normalized);
  }

  /**
   * 供上下文计量表使用的窗口解析结果。
   *
   * @param hardWindowTokens 生效硬上下文窗口上限（tokens）
   * @param meterMaxTokens 上下文环形计量表分母（tokens）
   * @param triggerTokens L2 主动压缩触发阈值（tokens）
   * @param reservedOutputTokens 预留输出 token 预算
   * @param windowSource 窗口来源编码（configured | inferred | default）
   */
  public record ResolvedWindow(
      int hardWindowTokens,
      int meterMaxTokens,
      int triggerTokens,
      int reservedOutputTokens,
      String windowSource) {}

  /**
   * 模型族前缀兜底匹配规则条目。
   *
   * @param matcher 匹配归一化裸模型名的谓词
   * @param hardWindow 命中后返回的默认硬上下文窗口（tokens）
   */
  private record FamilyRule(Predicate<String> matcher, int hardWindow) {
    private static FamilyRule prefix(int hardWindow, String... prefixes) {
      return new FamilyRule(name -> Strings.CS.startsWithAny(name, prefixes), hardWindow);
    }

    private static FamilyRule pattern(Pattern pattern, int hardWindow) {
      return new FamilyRule(name -> pattern.matcher(name).find(), hardWindow);
    }
  }

  /**
   * 模型窗口推断结果（区分是否命中目录或已知模型族）。
   *
   * @param hardWindow 推断得到的硬上下文窗口上限（tokens）
   * @param known 是否命中内嵌目录或已知模型族规则
   */
  private record WindowProfile(int hardWindow, boolean known) {}

  /**
   * 内嵌模型目录 JSON 快照结构（包含上下文窗口与最大输出上限映射）。
   *
   * @param updatedAt 快照生成日期（ISO YYYY-MM-DD）
   * @param sources 快照上游来源 URL 列表
   * @param models 模型标识到上下文窗口（tokens）的映射表
   * @param maxOutputTokens 模型标识到最大输出上限（tokens）的映射表
   */
  record CatalogSnapshot(
      String updatedAt,
      List<String> sources,
      Map<String, Integer> models,
      Map<String, Integer> maxOutputTokens) {}
}
