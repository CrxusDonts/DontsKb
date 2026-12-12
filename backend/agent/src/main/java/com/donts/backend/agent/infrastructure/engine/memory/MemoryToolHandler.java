package com.donts.backend.agent.infrastructure.engine.memory;

import static com.donts.backend.agent.application.execution.tool.ToolSchemas.arrayRange;
import static com.donts.backend.agent.application.execution.tool.ToolSchemas.described;
import static com.donts.backend.agent.application.execution.tool.ToolSchemas.integerMin;
import static com.donts.backend.agent.application.execution.tool.ToolSchemas.integerRange;
import static com.donts.backend.agent.application.execution.tool.ToolSchemas.stringRange;

import com.donts.backend.agent.application.execution.dto.ToolAccessMode;
import com.donts.backend.agent.application.execution.dto.ToolCall;
import com.donts.backend.agent.application.execution.dto.ToolFailureCategory;
import com.donts.backend.agent.application.execution.dto.ToolOutcome;
import com.donts.backend.agent.application.execution.tool.ToolActionSchema;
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
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CancellationException;
import lombok.Builder;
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

  /** 个人记忆列表最大偏移。 */
  private static final int MAX_LIST_OFFSET = 10_000;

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
    return "list 查长期记忆，recall 查其他会话的任务。仅保存稳定事实和长期偏好，写入立即生效。不要保存一次性指令或凭据。";
  }

  @Override
  public ToolInputSchema<Input> inputSchema(boolean readOnly) {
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
    properties.put(FIELD_TOPIC, stringRange(2, TOPIC_LIMIT));
    properties.put(FIELD_SCOPE, described(stringRange(1, SCOPE_LIMIT), "适用场景，全局偏好省略"));
    properties.put(FIELD_ASSERTION, described(stringRange(1, ASSERTION_LIMIT), "向用户展示的完整规则或事实"));
    properties.put(FIELD_ID, stringRange(36, 36));
    properties.put(FIELD_REVISION, integerMin(1));
    properties.put(
        FIELD_QUERY,
        described(stringRange(1, QUERY_LIMIT), "recall 至少传 query、queries、recentDays 之一"));
    properties.put(
        FIELD_QUERIES,
        described(
            arrayRange(stringRange(1, QUERY_LIMIT), 1, MAX_RECALL_QUERIES),
            "与 query 合并去重后取前 " + MAX_RECALL_QUERIES + " 组"));
    properties.put(FIELD_RECENT_DAYS, integerRange(MIN_RECENT_DAYS, MAX_RECENT_DAYS));
    properties.put(FIELD_OFFSET, integerRange(0, MAX_LIST_OFFSET));
    properties.put(
        FIELD_LIMIT, described(integerRange(1, MAX_LIST_LIMIT), "默认 " + DEFAULT_LIST_LIMIT));
    return new ToolActionSchema()
        .action(ACTION_SAVE, List.of(FIELD_TOPIC, FIELD_ASSERTION), FIELD_SCOPE)
        .action(
            ACTION_CORRECT,
            List.of(FIELD_ID, FIELD_REVISION, FIELD_ASSERTION),
            FIELD_TOPIC,
            FIELD_SCOPE)
        .action(ACTION_FORGET, List.of(FIELD_ID, FIELD_REVISION))
        .action(ACTION_LIST, List.of(), FIELD_QUERY, FIELD_OFFSET, FIELD_LIMIT)
        .action(ACTION_RECALL, List.of(), FIELD_QUERY, FIELD_QUERIES, FIELD_RECENT_DAYS)
        .compile(properties, Set.of(ACTION_LIST, ACTION_RECALL), MemoryToolHandler::decodeInput);
  }

  private static Input decodeInput(Map<String, Object> raw) {
    String action = ToolInputSchema.text(raw, FIELD_ACTION);
    String id = ToolInputSchema.text(raw, FIELD_ID);
    String assertion = ToolInputSchema.text(raw, FIELD_ASSERTION);
    PreferenceEvidence evidence =
        assertion == null
            ? null
            : new PreferenceEvidence(
                ToolInputSchema.text(raw, FIELD_TOPIC),
                ToolInputSchema.text(raw, FIELD_SCOPE),
                assertion,
                null);
    String query = ToolInputSchema.text(raw, FIELD_QUERY);
    List<String> queries = List.of();
    Number days = (Number) raw.get(FIELD_RECENT_DAYS);
    if (ACTION_RECALL.equals(action)) {
      queries = recallQueries(query, raw.get(FIELD_QUERIES));
      if (queries.isEmpty() && days == null) {
        throw new IllegalArgumentException("recall 至少需提供 query、queries 或 recentDays 之一");
      }
      query = queries.isEmpty() ? null : queries.getFirst();
    }
    return Input.builder()
        .action(action)
        .id(id == null ? null : UuidStrings.require(id))
        .revision(((Number) raw.getOrDefault(FIELD_REVISION, 0L)).longValue())
        .evidence(evidence)
        .query(query)
        .queries(queries)
        .recentDays(days == null ? null : days.intValue())
        .offset(((Number) raw.getOrDefault(FIELD_OFFSET, 0)).intValue())
        .limit(((Number) raw.getOrDefault(FIELD_LIMIT, DEFAULT_LIST_LIMIT)).intValue())
        .build();
  }

  private static List<String> recallQueries(String query, Object extra) {
    Set<String> merged = new LinkedHashSet<>();
    if (query != null) {
      merged.add(query);
    }
    if (extra instanceof List<?> queries) {
      for (Object item : queries) {
        if (merged.size() >= MAX_RECALL_QUERIES) {
          break;
        }
        merged.add(((String) item).strip());
      }
    }
    return List.copyOf(merged);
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
  @Builder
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
