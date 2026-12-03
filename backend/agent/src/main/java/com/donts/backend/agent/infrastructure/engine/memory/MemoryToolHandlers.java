package com.donts.backend.agent.infrastructure.engine.memory;

import static com.donts.backend.agent.application.execution.tool.ToolSchemas.described;
import static com.donts.backend.agent.application.execution.tool.ToolSchemas.integerMin;
import static com.donts.backend.agent.application.execution.tool.ToolSchemas.object;
import static com.donts.backend.agent.application.execution.tool.ToolSchemas.stringRange;

import com.donts.backend.agent.application.execution.dto.ToolAccessMode;
import com.donts.backend.agent.application.execution.dto.ToolCall;
import com.donts.backend.agent.application.execution.dto.ToolOutcome;
import com.donts.backend.agent.application.execution.tool.ToolHandler;
import com.donts.backend.agent.application.execution.tool.ToolInputSchema;
import com.donts.backend.agent.application.memory.EpisodeMemorySearch;
import com.donts.backend.agent.application.memory.dto.EpisodeMemoryHit;
import com.donts.backend.agent.application.memory.dto.PreferenceEvidence;
import com.donts.backend.agent.application.memory.dto.PreferenceOutcome;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CancellationException;
import java.util.function.BiFunction;
import java.util.function.Function;
import lombok.RequiredArgsConstructor;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/** Registers memory tools behind the normal dispatcher, with account and task authorization. */
@Configuration(proxyBeanMethods = false)
@RequiredArgsConstructor
public class MemoryToolHandlers {
  /** 工具参数 topic。 */
  private static final String TOPIC = "topic";

  /** 工具参数 scope。 */
  private static final String SCOPE = "scope";

  /** 工具参数 assertion。 */
  private static final String ASSERTION = "assertion";

  /** 工具参数 quote。 */
  private static final String QUOTE = "quote";

  /** 工具参数 id。 */
  private static final String ID = "id";

  /** 工具参数 revision。 */
  private static final String REVISION = "revision";

  /** 工具参数 query。 */
  private static final String QUERY = "query";

  /** 主题词最少字数，与偏好校验一致。 */
  private static final int MIN_TOPIC_LENGTH = 2;

  /** 主题词长度上限。 */
  private static final int TOPIC_LIMIT = 80;

  /** 可复用范围长度上限。 */
  private static final int SCOPE_LIMIT = 100;

  /** 偏好方向或值长度上限。 */
  private static final int ASSERTION_LIMIT = 180;

  /** 证据原句长度上限。 */
  private static final int QUOTE_LIMIT = 1024;

  /** 情景查询长度上限。 */
  private static final int QUERY_LIMIT = 256;

  /** 保存与更正共用的偏好证据字段。 */
  private static final Map<String, Object> TOPIC_FIELD =
      described(stringRange(MIN_TOPIC_LENGTH, TOPIC_LIMIT), "用户原话中稳定的主题词");

  /** 保留偏好的适用范围，避免将局部偏好扩为全局。 */
  private static final Map<String, Object> SCOPE_FIELD =
      described(stringRange(1, SCOPE_LIMIT), "原话中的适用范围，如「周报」。仅在明确适用于所有任务时省略");

  /** 同一主题下可比较的具体偏好。 */
  private static final Map<String, Object> ASSERTION_FIELD =
      described(stringRange(1, ASSERTION_LIMIT), "该主题下偏好的方向或具体值");

  /** 三个变更工具均需核验的用户原话。 */
  private static final Map<String, Object> QUOTE_FIELD =
      described(stringRange(1, QUOTE_LIMIT), "本轮用户本人发送的一句完整原话，保留原有标点");

  /** 负责验证用户原话与提交偏好。 */
  private final PersonalMemoryStore preferences;

  /** 将原生记忆保存调用映射到受控产品存储。 */
  private final NativePreferenceSave nativeSave;

  /** 负责按可信会话和查询词召回历史。 */
  private final EpisodeMemorySearch episodes;

  @Bean
  public ToolHandler<?, ?> observePersonalPreference() {
    return new Handler<>(
        AgentToolNames.MEMORY_SAVE,
        "用户提出新的长期要求或表达一般偏好时，提交一条偏好证据。",
        ToolAccessMode.MEMORY_MUTATION,
        new Input<>(
            object(
                Map.of(
                    TOPIC, TOPIC_FIELD,
                    SCOPE, SCOPE_FIELD,
                    ASSERTION, ASSERTION_FIELD,
                    QUOTE, QUOTE_FIELD),
                List.of(TOPIC, ASSERTION, QUOTE)),
            MemoryToolHandlers::evidence),
        (input, call) -> preference(nativeSave.observe(call.lease(), input)));
  }

  @Bean
  public ToolHandler<?, ?> correctPersonalPreference() {
    return new Handler<>(
        AgentToolNames.MEMORY_CORRECT,
        "按用户本轮更正更新既有偏好。",
        ToolAccessMode.MEMORY_MUTATION,
        new Input<>(
            object(
                Map.of(
                    ID, stringRange(36, 36),
                    REVISION, integerMin(1),
                    TOPIC, TOPIC_FIELD,
                    SCOPE, SCOPE_FIELD,
                    ASSERTION, ASSERTION_FIELD,
                    QUOTE, QUOTE_FIELD),
                List.of(ID, REVISION, TOPIC, ASSERTION, QUOTE)),
            raw -> new Correction(target(raw), evidence(raw))),
        (input, call) ->
            preference(
                preferences.correct(
                    call.lease(),
                    input.target().id(),
                    input.target().revision(),
                    input.evidence())));
  }

  @Bean
  public ToolHandler<?, ?> forgetPersonalPreference() {
    return new Handler<>(
        AgentToolNames.MEMORY_FORGET,
        "用户明确撤回已存偏好时移除该条目。",
        ToolAccessMode.MEMORY_MUTATION,
        new Input<>(
            object(
                Map.of(
                    ID, stringRange(36, 36),
                    REVISION, integerMin(1),
                    QUOTE, QUOTE_FIELD),
                List.of(ID, REVISION, QUOTE)),
            raw -> new Withdrawal(target(raw), text(raw, QUOTE, QUOTE_LIMIT))),
        (input, call) ->
            preference(
                preferences.forget(
                    call.lease(), input.target().id(), input.target().revision(), input.quote())));
  }

  @Bean
  public ToolHandler<?, ?> recallAgentEpisodes() {
    return new Handler<>(
        AgentToolNames.RECALL_EPISODES,
        "用具体主题、专名或交付名称搜索本人其他会话的已结束任务，返回有出处的摘要。",
        ToolAccessMode.READ_ONLY,
        new Input<>(
            object(Map.of(QUERY, stringRange(1, QUERY_LIMIT)), List.of(QUERY)),
            raw -> text(raw, QUERY, QUERY_LIMIT)),
        (query, call) -> {
          RunLease lease = call.lease();
          List<EpisodeMemoryHit> hits =
              episodes.search(
                  UUID.fromString(lease.ownerId()), UUID.fromString(lease.conversationId()), query);
          return new ToolOutcome.Succeeded<>(hits, "已完成以往任务检索。", List.of(), Map.of());
        });
  }

  private static ToolOutcome<PreferenceOutcome> preference(PreferenceOutcome outcome) {
    return new ToolOutcome.Succeeded<>(outcome, null, List.of(), Map.of());
  }

  private static PreferenceEvidence evidence(Map<String, Object> raw) {
    String scope = raw.get(SCOPE) == null ? null : text(raw, SCOPE, SCOPE_LIMIT);
    return new PreferenceEvidence(
        text(raw, TOPIC, TOPIC_LIMIT),
        scope,
        text(raw, ASSERTION, ASSERTION_LIMIT),
        text(raw, QUOTE, QUOTE_LIMIT));
  }

  private static Target target(Map<String, Object> raw) {
    String id = UUID.fromString(text(raw, ID, 36)).toString();
    Object version = raw.get(REVISION);
    if (!(version instanceof Integer || version instanceof Long)
        || ((Number) version).longValue() < 1) {
      throw new IllegalArgumentException("revision 必须为正整数");
    }
    return new Target(id, ((Number) version).longValue());
  }

  private static String text(Map<String, Object> raw, String key, int limit) {
    if (!(raw.get(key) instanceof String value) || value.isBlank() || value.length() > limit) {
      throw new IllegalArgumentException(key + " 超出允许的长度或类型");
    }
    return value.strip();
  }

  /**
   * @param id 偏好 ID
   * @param revision 预期版本
   */
  private record Target(String id, long revision) {}

  /**
   * @param target 待更正偏好
   * @param evidence 支持更正的用户原话
   */
  private record Correction(Target target, PreferenceEvidence evidence) {}

  /**
   * @param target 待撤回偏好
   * @param quote 用户撤回要求原话
   */
  private record Withdrawal(Target target, String quote) {}

  /**
   * @param jsonSchema 对模型公开的参数模式
   * @param decoder 强类型参数解码器
   * @param <I> 参数类型
   */
  private record Input<I>(Map<String, Object> jsonSchema, Function<Map<String, Object>, I> decoder)
      implements ToolInputSchema<I> {
    @Override
    public I decode(Map<String, Object> arguments) {
      Map<?, ?> properties = (Map<?, ?>) jsonSchema.get("properties");
      if (!properties.keySet().containsAll(arguments.keySet())) {
        throw new IllegalArgumentException("存在未声明的工具参数");
      }
      return decoder.apply(arguments);
    }
  }

  /**
   * @param name 冻结目录中的工具名
   * @param description 模型调用说明
   * @param accessMode 工具权限类别
   * @param definition 工具参数定义
   * @param operation 受控工具操作
   * @param <I> 参数类型
   * @param <O> 结果类型
   */
  private record Handler<I, O>(
      String name,
      String description,
      ToolAccessMode accessMode,
      ToolInputSchema<I> definition,
      BiFunction<I, ToolCall, ToolOutcome<O>> operation)
      implements ToolHandler<I, O> {
    @Override
    public ToolInputSchema<I> schema(boolean sandboxEnabled) {
      return definition;
    }

    @Override
    public boolean traceArguments() {
      return false;
    }

    @Override
    public ToolOutcome<O> invoke(I input, ToolCall call) {
      if (!call.isActive()) {
        throw new CancellationException();
      }
      return operation.apply(input, call);
    }
  }
}
