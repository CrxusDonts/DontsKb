package com.donts.backend.agent.infrastructure.engine.memory;

import static com.donts.backend.agent.application.execution.tool.ToolSchemas.arrayRange;
import static com.donts.backend.agent.application.execution.tool.ToolSchemas.described;
import static com.donts.backend.agent.application.execution.tool.ToolSchemas.integerMin;
import static com.donts.backend.agent.application.execution.tool.ToolSchemas.integerRange;
import static com.donts.backend.agent.application.execution.tool.ToolSchemas.object;
import static com.donts.backend.agent.application.execution.tool.ToolSchemas.stringEnum;
import static com.donts.backend.agent.application.execution.tool.ToolSchemas.stringRange;

import com.donts.backend.agent.application.execution.dto.ToolAccessMode;
import com.donts.backend.agent.application.execution.dto.ToolCall;
import com.donts.backend.agent.application.execution.dto.ToolFailureCategory;
import com.donts.backend.agent.application.execution.dto.ToolOutcome;
import com.donts.backend.agent.application.execution.tool.ToolHandler;
import com.donts.backend.agent.application.execution.tool.ToolInputSchema;
import com.donts.backend.agent.application.memory.EpisodeMemorySearch;
import com.donts.backend.agent.application.memory.dto.EpisodeMemoryHit;
import com.donts.backend.agent.application.memory.dto.PreferenceEvidence;
import com.donts.backend.agent.application.memory.dto.PreferenceListPage;
import com.donts.backend.agent.application.memory.dto.PreferenceOutcome;
import com.donts.backend.agent.application.memory.dto.PreferenceReceipt;
import com.donts.backend.agent.application.memory.dto.SemanticDuplicateMatch;
import com.donts.backend.agent.application.memory.port.PersonalMemorySemanticGuard;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.service.UuidStrings;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CancellationException;
import org.apache.commons.lang3.StringUtils;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

/** 统一长期记忆与跨会话情景召回工具（{@code memory}）：合并 {@code save}/{@code correct}/{@code forget}/{@code list}/{@code recall} 五动作。 */
@Component
public class MemoryToolHandler implements ToolHandler<MemoryToolHandler.Input, Object> {
  /** 参数名：动作类型。 */
  private static final String FIELD_ACTION = "action";

  /** 参数名：偏好主题词。 */
  private static final String FIELD_TOPIC = "topic";

  /** 参数名：偏好适用范围。 */
  private static final String FIELD_SCOPE = "scope";

  /** 参数名：偏好规则正文。 */
  private static final String FIELD_ASSERTION = "assertion";

  /** 参数名：偏好 ID。 */
  private static final String FIELD_ID = "id";

  /** 参数名：偏好修订号。 */
  private static final String FIELD_REVISION = "revision";

  /** 参数名：单组检索关键词。 */
  private static final String FIELD_QUERY = "query";

  /** 参数名：多组近义/多角度检索关键词数组。 */
  private static final String FIELD_QUERIES = "queries";

  /** 参数名：近况时间窗口天数。 */
  private static final String FIELD_RECENT_DAYS = "recentDays";

  /** 参数名：分页偏移量。 */
  private static final String FIELD_OFFSET = "offset";

  /** 参数名：单页返回条数上限。 */
  private static final String FIELD_LIMIT = "limit";

  /** 动作编码：保存新偏好。 */
  private static final String ACTION_SAVE = "save";

  /** 动作编码：修正已有偏好。 */
  private static final String ACTION_CORRECT = "correct";

  /** 动作编码：撤回已有偏好。 */
  private static final String ACTION_FORGET = "forget";

  /** 动作编码：查阅/搜索全部生效个人记忆。 */
  private static final String ACTION_LIST = "list";

  /** 动作编码：跨会话情景召回。 */
  private static final String ACTION_RECALL = "recall";

  /** 主题词长度上限。 */
  private static final int TOPIC_LIMIT = 80;

  /** 适用范围长度上限。 */
  private static final int SCOPE_LIMIT = 100;

  /** 偏好规则正文长度上限。 */
  private static final int ASSERTION_LIMIT = 1000;

  /** 单条检索关键词长度上限。 */
  private static final int QUERY_LIMIT = EpisodeMemorySearch.MAX_QUERY_LENGTH;

  /** recall 最多允许合并的检索词条数。 */
  private static final int MAX_RECALL_QUERIES = EpisodeMemorySearch.MAX_QUERIES;

  /** recall 时间窗口最小天数。 */
  private static final int MIN_RECENT_DAYS = EpisodeMemorySearch.MIN_RECENT_DAYS;

  /** recall 时间窗口最大天数。 */
  private static final int MAX_RECENT_DAYS = EpisodeMemorySearch.MAX_RECENT_DAYS;

  /** list 动作默认单页条数。 */
  private static final int DEFAULT_LIST_LIMIT = 50;

  /** list 动作单页最大条数。 */
  private static final int MAX_LIST_LIMIT = 100;

  /** 统一记忆工具入参模式。 */
  private static final ToolInputSchema<Input> SCHEMA = buildSchema();

  /** 个人长期偏好存储端口。 */
  private final PersonalMemoryStore preferences;

  /** 跨会话情景记忆检索服务。 */
  private final EpisodeMemorySearch episodes;

  /** 可选写时语义去重门控，在保存前拦截语义高度重复的新增记忆并引导合并更正。 */
  private final PersonalMemorySemanticGuard semanticGuard;

  /** Spring 自动装配构造器。 */
  @Autowired
  public MemoryToolHandler(
      PersonalMemoryStore preferences,
      EpisodeMemorySearch episodes,
      ObjectProvider<PersonalMemorySemanticGuard> semanticGuardProvider) {
    this(
        preferences,
        episodes,
        semanticGuardProvider == null ? null : semanticGuardProvider.getIfAvailable());
  }

  /** 兼容既有测试的二参数构造器（不启用写时语义去重门控）。 */
  public MemoryToolHandler(PersonalMemoryStore preferences, EpisodeMemorySearch episodes) {
    this(preferences, episodes, (PersonalMemorySemanticGuard) null);
  }

  MemoryToolHandler(
      PersonalMemoryStore preferences,
      EpisodeMemorySearch episodes,
      PersonalMemorySemanticGuard semanticGuard) {
    this.preferences = preferences;
    this.episodes = episodes;
    this.semanticGuard = semanticGuard;
  }

  @Override
  public String name() {
    return AgentToolNames.MEMORY;
  }

  @Override
  public String description() {
    return "管理用户长期个人记忆与跨会话任务召回：action=save（保存长期偏好或稳定事实并立即生效，不存一次性指令或密码密钥）、correct（按 id+revision 修正）、forget（按 id+revision 撤回）、list（按需语义/关键词检索或分页查阅全部生效个人记忆）、recall（按 query / queries[1..4] / recentDays[1..365] 混合检索或按时间窗口浏览其他会话历史任务，最多返回 8 条）。";
  }

  @Override
  public ToolInputSchema<Input> schema(boolean sandboxEnabled) {
    return SCHEMA;
  }

  @Override
  public ToolAccessMode accessMode() {
    return ToolAccessMode.MEMORY_MUTATION;
  }

  @Override
  public boolean traceArguments() {
    return false;
  }

  @Override
  public ToolOutcome<Object> invoke(Input input, ToolCall call) {
    if (!call.isActive()) {
      throw new CancellationException();
    }
    RunLease lease = call.lease();
    return switch (input.action()) {
      case ACTION_SAVE -> saveOutcome(lease, input.evidence());
      case ACTION_CORRECT ->
          preferenceOutcome(
              preferences.correctReceipt(lease, input.id(), input.revision(), input.evidence()));
      case ACTION_FORGET ->
          preferenceOutcome(preferences.forgetReceipt(lease, input.id(), input.revision()));
      case ACTION_LIST ->
          listOutcome(preferences.listActive(lease, input.query(), input.offset(), input.limit()));
      case ACTION_RECALL -> {
        List<EpisodeMemoryHit> hits =
            episodes.search(
                UUID.fromString(lease.ownerId()),
                UUID.fromString(lease.conversationId()),
                input.queries(),
                input.recentDays());
        yield new ToolOutcome.Succeeded<>(hits, "已完成以往任务检索。", List.of(), Map.of());
      }
      default -> throw new IllegalArgumentException("不支持的 memory action: " + input.action());
    };
  }

  private ToolOutcome<Object> saveOutcome(RunLease lease, PreferenceEvidence evidence) {
    if (semanticGuard != null) {
      Optional<SemanticDuplicateMatch> duplicate =
          semanticGuard.findNearDuplicate(lease.ownerId(), evidence);
      if (duplicate.isPresent()) {
        return semanticDuplicateOutcome(duplicate.get());
      }
    }
    return preferenceOutcome(preferences.observeReceipt(lease, evidence));
  }

  private static ToolOutcome<Object> semanticDuplicateOutcome(SemanticDuplicateMatch match) {
    String diagnostic =
        "已存在语义高度相近的个人记忆（id="
            + match.id()
            + "，revision="
            + match.revision()
            + "，topic="
            + match.topic()
            + "，摘要："
            + match.contentExcerpt()
            + "），已阻止重复新增。";
    String suggestedAction =
        "请改用 memory(action=\"correct\", id=\""
            + match.id()
            + "\", revision="
            + match.revision()
            + ", assertion=...) 将新规则合并到既有记忆中，切勿重复创建。";
    return new ToolOutcome.Failed<>(
        ToolFailureCategory.INVALID_ARGUMENTS,
        "memory_semantic_duplicate",
        diagnostic,
        true,
        suggestedAction);
  }

  private static ToolOutcome<Object> listOutcome(PreferenceListPage page) {
    if (page == null) {
      return new ToolOutcome.Failed<>(
          ToolFailureCategory.PERMISSION_DENIED, "memory_disabled", "账号当前已关闭个人记忆功能。", false, null);
    }
    Map<String, Object> payload = new LinkedHashMap<>();
    payload.put("total", page.total());
    payload.put("offset", page.offset());
    payload.put("items", page.items());
    return new ToolOutcome.Succeeded<>(
        payload,
        "共检索到 " + page.total() + " 条个人记忆（本次返回 " + page.items().size() + " 条）。",
        List.of(),
        Map.of());
  }

  private static ToolOutcome<Object> preferenceOutcome(PreferenceReceipt receipt) {
    PreferenceReceipt safe =
        receipt == null ? PreferenceReceipt.of(PreferenceOutcome.REJECTED) : receipt;
    if (safe.outcome() == PreferenceOutcome.DISABLED) {
      return new ToolOutcome.Failed<>(
          ToolFailureCategory.PERMISSION_DENIED,
          "memory_disabled",
          StringUtils.defaultIfBlank(safe.reason(), "账号当前已关闭个人记忆功能。"),
          false,
          safe.hint());
    }
    if (safe.outcome() == PreferenceOutcome.REJECTED) {
      return new ToolOutcome.Failed<>(
          ToolFailureCategory.INVALID_ARGUMENTS,
          "memory_rejected",
          StringUtils.defaultIfBlank(safe.reason(), "当前记忆操作未满足校验要求。"),
          true,
          safe.hint());
    }
    Map<String, Object> payload = new LinkedHashMap<>();
    payload.put("outcome", safe.outcome().name());
    if (safe.memoryId() != null) {
      payload.put("memoryId", safe.memoryId());
    }
    if (safe.revision() != null) {
      payload.put("revision", safe.revision());
    }
    if (StringUtils.isNotBlank(safe.reason())) {
      payload.put("reason", safe.reason());
    }
    if (StringUtils.isNotBlank(safe.hint())) {
      payload.put("hint", safe.hint());
    }
    return new ToolOutcome.Succeeded<>(payload, safe.reason(), List.of(), Map.of());
  }

  private static ToolInputSchema<Input> buildSchema() {
    Map<String, Object> properties = new LinkedHashMap<>();
    properties.put(
        FIELD_ACTION,
        described(
            stringEnum(
                List.of(ACTION_SAVE, ACTION_CORRECT, ACTION_FORGET, ACTION_LIST, ACTION_RECALL)),
            "记忆操作类型：save | correct | forget | list | recall"));
    properties.put(
        FIELD_TOPIC,
        described(stringRange(2, TOPIC_LIMIT), "简洁主题标签（2–80 字，save 必填，correct 可选、省略则沿用原主题）"));
    properties.put(
        FIELD_SCOPE,
        described(stringRange(1, SCOPE_LIMIT), "可选适用场景标签（如‘周报’‘技术博客’，仅作提示给后续对话参考；全局偏好直接省略）"));
    properties.put(
        FIELD_ASSERTION,
        described(
            stringRange(1, ASSERTION_LIMIT),
            "实际写入长期记忆并展示给用户的清晰规则正文（1–1000 字，须完整陈述可复用的规则或事实；save/correct 必填）"));
    properties.put(FIELD_ID, described(stringRange(36, 36), "既有记忆 UUID（correct/forget 必填）"));
    properties.put(FIELD_REVISION, described(integerMin(1), "既有记忆修订号（correct/forget 必填）"));
    properties.put(
        FIELD_QUERY,
        described(
            stringRange(1, QUERY_LIMIT),
            "单组检索关键词（1–256 字；recall 与 queries/recentDays 至少提供其一；list 可选，省略则按最近更新时间分页列出）"));
    properties.put(
        FIELD_QUERIES,
        described(
            arrayRange(stringRange(1, QUERY_LIMIT), 1, MAX_RECALL_QUERIES),
            "recall 多角度或近义检索词数组（1–4 条，每条 1–256 字，可与 query 合并去重最多 4 组，可选）"));
    properties.put(
        FIELD_RECENT_DAYS,
        described(
            integerRange(MIN_RECENT_DAYS, MAX_RECENT_DAYS),
            "recall 时间窗口天数（1–365，可选；仅传 recentDays 可按最近结束时间浏览其他会话近况）"));
    properties.put(FIELD_OFFSET, described(integerMin(0), "list 分页偏移量（可选，默认 0）"));
    properties.put(FIELD_LIMIT, described(integerMin(1), "list 单页返回条数（可选，默认 50，最大 100）"));
    Map<String, Object> jsonSchema = object(properties, List.of(FIELD_ACTION));
    return new ToolInputSchema<>() {
      @Override
      public Map<String, Object> jsonSchema() {
        return jsonSchema;
      }

      @Override
      public Input decode(Map<String, Object> arguments) {
        Map<String, Object> safe = arguments == null ? Map.of() : arguments;
        if (!properties.keySet().containsAll(safe.keySet())) {
          throw new IllegalArgumentException("存在未声明的工具参数");
        }
        return decodeInput(safe);
      }
    };
  }

  private static Input decodeInput(Map<String, Object> raw) {
    String action = requiredText(raw, FIELD_ACTION, 20);
    return switch (action) {
      case ACTION_SAVE ->
          new Input(
              action,
              null,
              0L,
              parseSaveEvidence(raw),
              null,
              List.of(),
              null,
              0,
              DEFAULT_LIST_LIMIT);
      case ACTION_CORRECT ->
          new Input(
              action,
              parseUuid(raw),
              parseRevision(raw),
              parseCorrectEvidence(raw),
              null,
              List.of(),
              null,
              0,
              DEFAULT_LIST_LIMIT);
      case ACTION_FORGET ->
          new Input(
              action,
              parseUuid(raw),
              parseRevision(raw),
              null,
              null,
              List.of(),
              null,
              0,
              DEFAULT_LIST_LIMIT);
      case ACTION_LIST ->
          new Input(
              action,
              null,
              0L,
              null,
              optionalText(raw, FIELD_QUERY, QUERY_LIMIT),
              List.of(),
              null,
              optionalInt(raw, FIELD_OFFSET, 0, 0, 10_000),
              optionalInt(raw, FIELD_LIMIT, DEFAULT_LIST_LIMIT, 1, MAX_LIST_LIMIT));
      case ACTION_RECALL -> decodeRecallInput(raw);
      default -> throw new IllegalArgumentException("action 仅支持 save/correct/forget/list/recall");
    };
  }

  private static Input decodeRecallInput(Map<String, Object> raw) {
    String singleQuery = optionalText(raw, FIELD_QUERY, QUERY_LIMIT);
    List<String> extraQueries = parseRecallQueries(raw);
    Set<String> merged = new LinkedHashSet<>();
    if (singleQuery != null) {
      merged.add(singleQuery);
    }
    for (String item : extraQueries) {
      if (merged.size() >= MAX_RECALL_QUERIES) {
        break;
      }
      merged.add(item);
    }
    List<String> queries = List.copyOf(merged);
    Integer recentDays =
        optionalNullableInt(raw, FIELD_RECENT_DAYS, MIN_RECENT_DAYS, MAX_RECENT_DAYS);
    if (queries.isEmpty() && recentDays == null) {
      throw new IllegalArgumentException("recall 至少需提供 query、queries 或 recentDays 之一");
    }
    return new Input(
        ACTION_RECALL,
        null,
        0L,
        null,
        queries.isEmpty() ? null : queries.getFirst(),
        queries,
        recentDays,
        0,
        DEFAULT_LIST_LIMIT);
  }

  private static List<String> parseRecallQueries(Map<String, Object> raw) {
    Object value = raw.get(FIELD_QUERIES);
    if (value == null) {
      return List.of();
    }
    if (!(value instanceof List<?> list)) {
      throw new IllegalArgumentException("queries 必须为字符串数组");
    }
    if (list.isEmpty() || list.size() > MAX_RECALL_QUERIES) {
      throw new IllegalArgumentException("queries 必须包含 1 至 4 条检索词");
    }
    List<String> parsed = new ArrayList<>(list.size());
    for (Object item : list) {
      if (!(item instanceof String text)
          || StringUtils.isBlank(text)
          || text.codePointCount(0, text.length()) > QUERY_LIMIT) {
        throw new IllegalArgumentException("queries 中存在空字符串或超长检索词");
      }
      parsed.add(text.strip());
    }
    return List.copyOf(parsed);
  }

  private static PreferenceEvidence parseSaveEvidence(Map<String, Object> raw) {
    String topic = requiredText(raw, FIELD_TOPIC, TOPIC_LIMIT);
    if (topic.codePointCount(0, topic.length()) < 2) {
      throw new IllegalArgumentException("topic 至少需要 2 个字符");
    }
    String scope = optionalText(raw, FIELD_SCOPE, SCOPE_LIMIT);
    String assertion = requiredText(raw, FIELD_ASSERTION, ASSERTION_LIMIT);
    return new PreferenceEvidence(topic, scope, assertion, null);
  }

  private static PreferenceEvidence parseCorrectEvidence(Map<String, Object> raw) {
    String topic = optionalText(raw, FIELD_TOPIC, TOPIC_LIMIT);
    if (topic != null && topic.codePointCount(0, topic.length()) < 2) {
      throw new IllegalArgumentException("topic 至少需要 2 个字符");
    }
    String scope = optionalText(raw, FIELD_SCOPE, SCOPE_LIMIT);
    String assertion = requiredText(raw, FIELD_ASSERTION, ASSERTION_LIMIT);
    return new PreferenceEvidence(topic, scope, assertion, null);
  }

  private static String parseUuid(Map<String, Object> raw) {
    return UuidStrings.require(requiredText(raw, FIELD_ID, 36));
  }

  private static long parseRevision(Map<String, Object> raw) {
    Object version = raw.get(FIELD_REVISION);
    if (!(version instanceof Integer || version instanceof Long)
        || ((Number) version).longValue() < 1) {
      throw new IllegalArgumentException("revision 必须为正整数");
    }
    return ((Number) version).longValue();
  }

  private static int optionalInt(
      Map<String, Object> raw, String key, int defaultValue, int min, int max) {
    Integer parsed = optionalNullableInt(raw, key, min, max);
    return parsed == null ? defaultValue : parsed;
  }

  private static Integer optionalNullableInt(
      Map<String, Object> raw, String key, int min, int max) {
    Object value = raw.get(key);
    if (value == null) {
      return null;
    }
    if (!(value instanceof Integer || value instanceof Long)) {
      throw new IllegalArgumentException(key + " 必须为整数");
    }
    long number = ((Number) value).longValue();
    if (number < min || number > max) {
      throw new IllegalArgumentException(key + " 超出允许范围");
    }
    return (int) number;
  }

  private static String optionalText(Map<String, Object> raw, String key, int limit) {
    Object value = raw.get(key);
    if (value == null) {
      return null;
    }
    if (!(value instanceof String text)) {
      throw new IllegalArgumentException(key + " 必须为字符串");
    }
    if (StringUtils.isBlank(text)) {
      return null;
    }
    if (text.codePointCount(0, text.length()) > limit) {
      throw new IllegalArgumentException(key + " 超出允许长度");
    }
    return text.strip();
  }

  private static String requiredText(Map<String, Object> raw, String key, int limit) {
    if (!(raw.get(key) instanceof String value)
        || StringUtils.isBlank(value)
        || value.codePointCount(0, value.length()) > limit) {
      throw new IllegalArgumentException(key + " 缺失或超出允许长度");
    }
    return value.strip();
  }

  /**
   * 统一记忆工具解码入参。
   *
   * @param action 操作类型（save/correct/forget/list/recall）
   * @param id 目标记忆 UUID（correct/forget）
   * @param revision 目标记忆修订号（correct/forget）
   * @param evidence 偏好内容（save/correct）
   * @param query 单组检索关键词（list 可选；recall 保留首个合并查询词）
   * @param queries recall 合并去重后的多组检索词列表（0..4 条）
   * @param recentDays recall 可选时间窗口天数（1..365）
   * @param offset list 分页偏移量
   * @param limit list 单页最大条数
   */
  public record Input(
      String action,
      String id,
      long revision,
      PreferenceEvidence evidence,
      String query,
      List<String> queries,
      Integer recentDays,
      int offset,
      int limit) {}
}
