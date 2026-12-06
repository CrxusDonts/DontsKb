package com.donts.backend.agent.infrastructure.engine.memory;

import static com.donts.backend.agent.application.execution.tool.ToolSchemas.described;
import static com.donts.backend.agent.application.execution.tool.ToolSchemas.integerMin;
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
import com.donts.backend.agent.application.memory.dto.PreferenceOutcome;
import com.donts.backend.agent.application.memory.dto.PreferenceReceipt;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.service.UuidStrings;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CancellationException;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.springframework.stereotype.Component;

/** 统一长期记忆与跨会话情景召回工具（{@code memory}）：合并 {@code save}/{@code correct}/{@code forget}/{@code recall} 四动作。 */
@Component
@RequiredArgsConstructor
public class MemoryToolHandler implements ToolHandler<MemoryToolHandler.Input, Object> {
  /** 参数名：动作类型。 */
  private static final String FIELD_ACTION = "action";

  /** 参数名：偏好主题词。 */
  private static final String FIELD_TOPIC = "topic";

  /** 参数名：偏好适用范围。 */
  private static final String FIELD_SCOPE = "scope";

  /** 参数名：偏好方向或取值。 */
  private static final String FIELD_ASSERTION = "assertion";

  /** 参数名：本轮用户原话引用。 */
  private static final String FIELD_QUOTE = "quote";

  /** 参数名：偏好 ID。 */
  private static final String FIELD_ID = "id";

  /** 参数名：偏好修订号。 */
  private static final String FIELD_REVISION = "revision";

  /** 参数名：情景检索关键词。 */
  private static final String FIELD_QUERY = "query";

  /** 动作编码：保存新偏好。 */
  private static final String ACTION_SAVE = "save";

  /** 动作编码：修正已有偏好。 */
  private static final String ACTION_CORRECT = "correct";

  /** 动作编码：撤回已有偏好。 */
  private static final String ACTION_FORGET = "forget";

  /** 动作编码：跨会话情景召回。 */
  private static final String ACTION_RECALL = "recall";

  /** 主题词长度上限。 */
  private static final int TOPIC_LIMIT = 80;

  /** 适用范围长度上限。 */
  private static final int SCOPE_LIMIT = 100;

  /** 偏好断言长度上限。 */
  private static final int ASSERTION_LIMIT = 500;

  /** 用户原话长度上限。 */
  private static final int QUOTE_LIMIT = 1024;

  /** 情景查询长度上限。 */
  private static final int QUERY_LIMIT = 256;

  /** 统一记忆工具入参模式。 */
  private static final ToolInputSchema<Input> SCHEMA = buildSchema();

  /** 个人长期偏好存储端口。 */
  private final PersonalMemoryStore preferences;

  /** 跨会话情景记忆检索服务。 */
  private final EpisodeMemorySearch episodes;

  @Override
  public String name() {
    return AgentToolNames.MEMORY;
  }

  @Override
  public String description() {
    return "管理用户长期个人偏好与跨会话任务召回：action=save（保存新偏好）、correct（按 id+revision 修正）、forget（按 id+revision 撤回）、recall（按 query 回查其他会话已完成任务）。";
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
      case ACTION_SAVE -> preferenceOutcome(preferences.observeReceipt(lease, input.evidence()));
      case ACTION_CORRECT ->
          preferenceOutcome(
              preferences.correctReceipt(lease, input.id(), input.revision(), input.evidence()));
      case ACTION_FORGET ->
          preferenceOutcome(
              preferences.forgetReceipt(lease, input.id(), input.revision(), input.quote()));
      case ACTION_RECALL -> {
        List<EpisodeMemoryHit> hits =
            episodes.search(
                UUID.fromString(lease.ownerId()),
                UUID.fromString(lease.conversationId()),
                input.query());
        yield new ToolOutcome.Succeeded<>(hits, "已完成以往任务检索。", List.of(), Map.of());
      }
      default -> throw new IllegalArgumentException("不支持的 memory action: " + input.action());
    };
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
            stringEnum(List.of(ACTION_SAVE, ACTION_CORRECT, ACTION_FORGET, ACTION_RECALL)),
            "记忆操作类型：save | correct | forget | recall"));
    properties.put(
        FIELD_TOPIC,
        described(stringRange(2, TOPIC_LIMIT), "简洁主题标签（2–80 字，由你归纳即可，无需与原话逐字一致；save/correct 必填）"));
    properties.put(
        FIELD_SCOPE,
        described(
            stringRange(1, SCOPE_LIMIT),
            "可选召回触发词（仅当规则严格限定于特定场景时填单个短词如‘周报’‘博客’；通用写作、表达或回复规范建议省略以全局生效）"));
    properties.put(
        FIELD_ASSERTION,
        described(
            stringRange(1, ASSERTION_LIMIT),
            "实际写入长期记忆并展示给用户的清晰规则正文（1–500 字，须完整陈述规则而非‘记下来’；save/correct 必填）"));
    properties.put(
        FIELD_QUOTE,
        described(
            stringRange(1, QUOTE_LIMIT), "本轮用户原话（save/correct/forget 必填，从本轮用户消息原文摘取，保留原有标点）"));
    properties.put(FIELD_ID, described(stringRange(36, 36), "既有偏好 UUID（correct/forget 必填）"));
    properties.put(FIELD_REVISION, described(integerMin(1), "既有偏好修订号（correct/forget 必填）"));
    properties.put(FIELD_QUERY, described(stringRange(1, QUERY_LIMIT), "检索主题或专名关键词（recall 必填）"));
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
      case ACTION_SAVE -> new Input(action, null, 0L, parseEvidence(raw), null, null);
      case ACTION_CORRECT ->
          new Input(action, parseUuid(raw), parseRevision(raw), parseEvidence(raw), null, null);
      case ACTION_FORGET ->
          new Input(
              action,
              parseUuid(raw),
              parseRevision(raw),
              null,
              requiredText(raw, FIELD_QUOTE, QUOTE_LIMIT),
              null);
      case ACTION_RECALL ->
          new Input(action, null, 0L, null, null, requiredText(raw, FIELD_QUERY, QUERY_LIMIT));
      default -> throw new IllegalArgumentException("action 仅支持 save/correct/forget/recall");
    };
  }

  private static PreferenceEvidence parseEvidence(Map<String, Object> raw) {
    String topic = requiredText(raw, FIELD_TOPIC, TOPIC_LIMIT);
    if (topic.length() < 2) {
      throw new IllegalArgumentException("topic 至少需要 2 个字符");
    }
    String scope =
        raw.get(FIELD_SCOPE) == null ? null : requiredText(raw, FIELD_SCOPE, SCOPE_LIMIT);
    String assertion = requiredText(raw, FIELD_ASSERTION, ASSERTION_LIMIT);
    String quote = requiredText(raw, FIELD_QUOTE, QUOTE_LIMIT);
    return new PreferenceEvidence(topic, scope, assertion, quote);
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

  private static String requiredText(Map<String, Object> raw, String key, int limit) {
    if (!(raw.get(key) instanceof String value)
        || StringUtils.isBlank(value)
        || value.length() > limit) {
      throw new IllegalArgumentException(key + " 缺失或超出允许长度");
    }
    return value.strip();
  }

  /**
   * 统一记忆工具解码入参。
   *
   * @param action 操作类型（save/correct/forget/recall）
   * @param id 目标偏好 UUID（correct/forget）
   * @param revision 目标偏好修订号（correct/forget）
   * @param evidence 偏好证据（save/correct）
   * @param quote 用户原话（forget）
   * @param query 情景召回关键词（recall）
   */
  public record Input(
      String action,
      String id,
      long revision,
      PreferenceEvidence evidence,
      String quote,
      String query) {}
}
