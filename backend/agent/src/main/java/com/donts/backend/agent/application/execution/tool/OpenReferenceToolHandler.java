package com.donts.backend.agent.application.execution.tool;

import com.donts.backend.agent.application.conversation.OpenReference;
import com.donts.backend.agent.application.conversation.dto.OpenReferenceResult;
import com.donts.backend.agent.application.conversation.dto.VisibleWorkRef;
import com.donts.backend.agent.application.execution.dto.ToolAccessMode;
import com.donts.backend.agent.application.execution.dto.ToolCall;
import com.donts.backend.agent.application.execution.dto.ToolFailureCategory;
import com.donts.backend.agent.application.execution.dto.ToolOutcome;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.WorkRef;
import com.donts.backend.agent.domain.task.model.WorkRefType;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import lombok.Builder;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/**
 * 统一只读引用打开与会话内检索工具处理器；支持按服务端短句柄分页打开对象（open）与检索本会话历史对象（search）。
 */
@Component
@RequiredArgsConstructor
public class OpenReferenceToolHandler
    implements ToolHandler<OpenReferenceToolHandler.Input, Object> {
  /** 操作模式：打开单个引用。 */
  private static final String ACTION_OPEN = "open";

  /** 操作模式：检索当前会话历史引用。 */
  private static final String ACTION_SEARCH = "search";

  /** 对象不可访问时的状态编码。 */
  private static final String STATUS_UNAVAILABLE = "unavailable";

  /** JSON Schema 属性字段名：类型。 */
  private static final String SCHEMA_TYPE = "type";

  /** JSON Schema 属性字段名：说明。 */
  private static final String SCHEMA_DESCRIPTION = "description";

  /** JSON Schema 字符串类型名。 */
  private static final String TYPE_STRING = "string";

  /** JSON Schema 整数类型名。 */
  private static final String TYPE_INTEGER = "integer";

  /** 入参键：操作类型。 */
  private static final String PARAM_ACTION = "action";

  /** 入参键：短句柄。 */
  private static final String PARAM_HANDLE = "handle";

  /** 入参键：检索关键词。 */
  private static final String PARAM_QUERY = "query";

  /** 入参键：引用类型过滤。 */
  private static final String PARAM_REF_TYPE = "refType";

  /** 入参键：分页偏移。 */
  private static final String PARAM_OFFSET = "offset";

  /** 入参键：分页大小或检索条数上限。 */
  private static final String PARAM_LIMIT = "limit";

  /** 默认检索条数上限。 */
  private static final int DEFAULT_SEARCH_LIMIT = 10;

  /** 静态参数模式单例。 */
  private final ToolInputSchema<Input> inputSchema = new InputSchema();

  /** 统一引用打开与会话内检索应用用例。 */
  private final OpenReference openReference;

  @Override
  public String name() {
    return AgentToolNames.OPEN_REFERENCE;
  }

  @Override
  public String description() {
    return "按服务端签发的短句柄只读打开本会话中的材料、文档、收集、产物、提案或历史任务（支持 offset/limit 分页），"
        + "或使用 action=search 在本会话授权范围内检索更早的对象并获取可打开句柄。";
  }

  @Override
  public ToolInputSchema<Input> schema(boolean sandboxEnabled) {
    return inputSchema;
  }

  @Override
  public ToolAccessMode accessMode() {
    return ToolAccessMode.READ_ONLY;
  }

  @Override
  public ToolOutcome<Object> invoke(Input input, ToolCall call) {
    // 1. 按解析后的动作分流：search 走本会话历史引用检索，open 按短句柄实时核权读取正文。
    if (ACTION_SEARCH.equals(input.action())) {
      return executeSearch(input, call);
    }
    return executeOpen(input, call);
  }

  private ToolOutcome<Object> executeSearch(Input input, ToolCall call) {
    WorkRefType typeFilter = parseRefType(input.refType());
    int limit = input.limit() == null ? DEFAULT_SEARCH_LIMIT : input.limit();
    // 1. 仅在当前会话已登记的历史引用中检索，并由服务端签发可回传给 open 的安全短句柄。
    List<VisibleWorkRef> matched =
        openReference.search(call.lease(), input.query(), typeFilter, limit);
    List<WorkRef> refs = new ArrayList<>(matched.size());
    for (VisibleWorkRef visible : matched) {
      if (visible.ref() != null) {
        refs.add(visible.ref());
      }
    }
    Map<String, Object> payload = new LinkedHashMap<>();
    payload.put(PARAM_ACTION, ACTION_SEARCH);
    payload.put("count", matched.size());
    payload.put("references", matched);
    String summary =
        matched.isEmpty() ? "当前会话中未检索到匹配的历史工作引用。" : "在当前会话中检索到 " + matched.size() + " 条可打开的工作引用。";
    return new ToolOutcome.Succeeded<>(payload, summary, refs, Map.of("count", matched.size()));
  }

  private ToolOutcome<Object> executeOpen(Input input, ToolCall call) {
    if (input.handle() == null || input.handle().isBlank()) {
      return new ToolOutcome.Failed<>(
          ToolFailureCategory.INVALID_ARGUMENTS,
          "missing_handle",
          "打开对象时必须提供服务端签发的短句柄 handle，或改用 action=search 检索会话引用。",
          true,
          "请传入会话工作集中的短句柄（如 m1/d1/o1），或调用 open_reference(action='search')。");
    }
    try {
      // 1. 委托应用层 OpenReference 按短句柄解析并执行归属、版本和分页读取。
      OpenReferenceResult result =
          openReference.open(call.lease(), input.handle(), input.offset(), input.limit());
      if (STATUS_UNAVAILABLE.equals(result.status())) {
        String note = result.diagnostic() != null ? result.diagnostic() : "目标对象不可访问或已被删除。";
        return new ToolOutcome.Failed<>(
            ToolFailureCategory.NOT_FOUND,
            "reference_unavailable",
            note,
            false,
            "请使用 open_reference(action='search') 确认会话中其他可用对象。");
      }
      // 2. 将版本标签、分页游标与过期提示放入结构化元数据，方便模型继续翻页或基于最新版本操作。
      Map<String, Object> metadata = new LinkedHashMap<>();
      metadata.put(PARAM_HANDLE, result.handle());
      metadata.put("title", result.title());
      if (result.versionLabel() != null) {
        metadata.put("versionLabel", result.versionLabel());
      }
      if (result.status() != null) {
        metadata.put("status", result.status());
      }
      metadata.put(PARAM_OFFSET, result.offset());
      metadata.put("nextOffset", result.nextOffset());
      metadata.put("hasMore", result.hasMore());
      metadata.put("stale", result.stale());
      if (result.diagnostic() != null) {
        metadata.put("diagnostic", result.diagnostic());
      }
      String summary =
          "已打开 "
              + result.handle()
              + "（"
              + result.title()
              + (result.versionLabel() != null ? " · " + result.versionLabel() : "")
              + "）";
      List<WorkRef> refs = result.ref() == null ? List.of() : List.of(result.ref());
      return new ToolOutcome.Succeeded<>(result, summary, refs, metadata);
    } catch (BusinessException failure) {
      if (failure.getCode() == ErrorCode.NOT_FOUND) {
        return new ToolOutcome.Failed<>(
            ToolFailureCategory.NOT_FOUND,
            "reference_not_found",
            "未在当前会话可见引用中找到句柄：" + input.handle() + "（裸 UUID 不授予读取权限）。",
            true,
            "请先调用 open_reference(action='search') 获取合法短句柄后再打开。");
      }
      if (failure.getCode() == ErrorCode.INVALID_INPUT) {
        return new ToolOutcome.Failed<>(
            ToolFailureCategory.INVALID_ARGUMENTS,
            "invalid_reference_arguments",
            "分页参数或句柄格式无效，请检查 offset >= 0 且 limit > 0。",
            true,
            "修正 offset 和 limit 后重试。");
      }
      throw failure;
    }
  }

  private static WorkRefType parseRefType(String raw) {
    if (raw == null || raw.isBlank()) {
      return null;
    }
    return WorkRefType.fromCode(raw.strip().toLowerCase(Locale.ROOT));
  }

  /**
   * open_reference 工具的结构化解码入参。
   *
   * @param action 操作类型（open 或 search）
   * @param handle 待打开对象的服务端短句柄
   * @param query 检索历史引用时的可选关键词
   * @param refType 检索时的可选引用类型过滤编码
   * @param offset 分页读取的起始 UTF-16 字符偏移
   * @param limit 单页字符数上限或检索返回条数上限
   */
  @Builder(toBuilder = true)
  public record Input(
      String action, String handle, String query, String refType, Integer offset, Integer limit) {}

  /** open_reference 工具的 JSON Schema 定义与强类型参数解码器。 */
  private static final class InputSchema implements ToolInputSchema<Input> {
    /** 预构建的只读 JSON Schema 定义。 */
    private static final Map<String, Object> SCHEMA = buildSchema();

    @Override
    public Map<String, Object> jsonSchema() {
      return SCHEMA;
    }

    @Override
    public Input decode(Map<String, Object> rawArguments) {
      Map<String, Object> args = rawArguments == null ? Map.of() : rawArguments;
      String rawAction = optionalString(args.get(PARAM_ACTION));
      String handle = optionalString(args.get(PARAM_HANDLE));
      String query = optionalString(args.get(PARAM_QUERY));
      String refType = optionalString(args.get(PARAM_REF_TYPE));
      Integer offset = optionalInt(args.get(PARAM_OFFSET), PARAM_OFFSET);
      Integer limit = optionalInt(args.get(PARAM_LIMIT), PARAM_LIMIT);
      // 未显式指定 action 时，若提供了 handle 则默认 open；否则按 search 检索当前会话引用。
      String resolvedAction;
      if (rawAction == null || rawAction.isBlank()) {
        resolvedAction = handle != null && !handle.isBlank() ? ACTION_OPEN : ACTION_SEARCH;
      } else {
        resolvedAction = rawAction.strip().toLowerCase(Locale.ROOT);
        if (!ACTION_OPEN.equals(resolvedAction) && !ACTION_SEARCH.equals(resolvedAction)) {
          throw new BusinessException(ErrorCode.INVALID_INPUT);
        }
      }
      if (refType != null && !refType.isBlank()) {
        WorkRefType.fromCode(refType.strip().toLowerCase(Locale.ROOT));
      }
      if (offset != null && offset < 0) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      if (limit != null && limit < 1) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      return Input.builder()
          .action(resolvedAction)
          .handle(handle)
          .query(query)
          .refType(refType)
          .offset(offset)
          .limit(limit)
          .build();
    }

    private static String optionalString(Object value) {
      if (value == null) {
        return null;
      }
      if (!(value instanceof String text)) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      return text.strip();
    }

    private static Integer optionalInt(Object value, String field) {
      if (value == null) {
        return null;
      }
      if (value instanceof Number number) {
        double raw = number.doubleValue();
        if (Math.floor(raw) != raw || raw < Integer.MIN_VALUE || raw > Integer.MAX_VALUE) {
          throw new BusinessException(ErrorCode.INVALID_INPUT);
        }
        return number.intValue();
      }
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }

    private static Map<String, Object> buildSchema() {
      Map<String, Object> properties = new LinkedHashMap<>();
      properties.put(
          PARAM_ACTION,
          Map.of(
              SCHEMA_TYPE,
              TYPE_STRING,
              "enum",
              List.of(ACTION_OPEN, ACTION_SEARCH),
              SCHEMA_DESCRIPTION,
              "操作模式：open 打开单个短句柄；search 检索本会话历史工作引用。"));
      properties.put(
          PARAM_HANDLE,
          Map.of(
              SCHEMA_TYPE,
              TYPE_STRING,
              SCHEMA_DESCRIPTION,
              "服务端签发的可打开短句柄（如 m1/d1/o1 或 search 返回的历史句柄），open 模式必填。"));
      properties.put(
          PARAM_QUERY,
          Map.of(SCHEMA_TYPE, TYPE_STRING, SCHEMA_DESCRIPTION, "search 模式下的可选标题关键词过滤。"));
      properties.put(
          PARAM_REF_TYPE,
          Map.of(
              SCHEMA_TYPE,
              TYPE_STRING,
              "enum",
              List.of("material", "document", "capture", "output", "proposal", "task"),
              SCHEMA_DESCRIPTION,
              "search 模式下的可选引用类型过滤。"));
      properties.put(
          PARAM_OFFSET,
          Map.of(SCHEMA_TYPE, TYPE_INTEGER, SCHEMA_DESCRIPTION, "open 模式下的起始 UTF-16 字符偏移，默认 0。"));
      properties.put(
          PARAM_LIMIT,
          Map.of(
              SCHEMA_TYPE,
              TYPE_INTEGER,
              SCHEMA_DESCRIPTION,
              "open 模式下的单页最大字符数（默认 12000），或 search 模式的最多返回条数（1..20）。"));
      Map<String, Object> schema = new LinkedHashMap<>();
      schema.put(SCHEMA_TYPE, "object");
      schema.put("properties", Map.copyOf(properties));
      schema.put("additionalProperties", false);
      return Map.copyOf(schema);
    }
  }
}
