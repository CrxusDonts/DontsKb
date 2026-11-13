package com.donts.backend.agent.infrastructure.engine.contentedit;

import com.donts.backend.agent.application.content.DocumentCandidates;
import com.donts.backend.agent.application.content.dto.*;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.common.error.*;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.draft.DraftIssue;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import io.agentscope.core.message.*;
import io.agentscope.core.tool.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.CancellationException;
import java.util.function.BooleanSupplier;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Scheduler;

/**
 * 可执行候选工具将诊断真正交回模型；只有request注册为原生ASK/外部执行。
 */
@Component
@RequiredArgsConstructor
public class CandidateTools {
  /**
   * 简要能力发现。
   */
  private static final String FAMILY_SUMMARY = "summary";

  /**
   * JSON字符串类型。
   */
  private static final String JSON_STRING = "string";

  /**
   * 原生能力查询分组。
   */
  private static final String FAMILY = "family";

  /**
   * 稳定协议状态或诊断。
   */
  private static final String INVALID_CURSOR = "INVALID_CURSOR";

  /**
   * 稳定协议状态或诊断。
   */
  private static final String STATUS = "status";

  /**
   * 稳定协议字段或诊断类别：candidateId。
   */
  private static final String CANDIDATE_ID = "candidateId";

  /**
   * 稳定协议字段或诊断类别：candidateVersion。
   */
  private static final String CANDIDATE_VERSION = "candidateVersion";

  /**
   * 稳定协议字段或诊断类别：digest。
   */
  private static final String DIGEST = "digest";

  /**
   * 稳定协议字段或诊断类别：view。
   */
  private static final String VIEW = "view";

  /**
   * 稳定协议字段或诊断类别：documentId。
   */
  private static final String DOCUMENT_ID = "documentId";

  /**
   * 稳定协议字段或诊断类别：blockId。
   */
  private static final String BLOCK_ID = "blockId";

  /**
   * 稳定协议字段或诊断类别：cursor。
   */
  private static final String CURSOR = "cursor";

  /**
   * 稳定协议字段或诊断类别：INVALID_ARGUMENT。
   */
  private static final String INVALID_ARGUMENT = "INVALID_ARGUMENT";

  /**
   * 稳定协议字段或诊断类别：/cursor。
   */
  private static final String PATH_CURSOR = "/cursor";

  /**
   * 稳定协议字段或诊断类别：baseRevision。
   */
  private static final String BASE_REVISION = "baseRevision";

  /**
   * 稳定协议字段或诊断类别：title。
   */
  private static final String TITLE = "title";

  /**
   * 稳定协议字段或诊断类别：format。
   */
  private static final String FORMAT = "format";

  /**
   * 稳定协议字段或诊断类别：body。
   */
  private static final String BODY = "body";

  /**
   * 稳定协议字段或诊断类别：operations。
   */
  private static final String OPERATIONS = "operations";

  /**
   * 稳定协议字段或诊断类别：expectedVersion。
   */
  private static final String EXPECTED_VERSION = "expectedVersion";

  /**
   * 稳定协议字段或诊断类别：/。
   */
  private static final String PATH_ = "/";

  /**
   * 稳定协议字段或诊断类别：type。
   */
  private static final String TYPE = "type";

  /**
   * 稳定协议字段或诊断类别：object。
   */
  private static final String OBJECT = "object";

  /**
   * 当前目标修订下的候选和修复状态。
   */
  private final DocumentCandidates candidates;

  /**
   * 本人活动文档的公开快照入口。
   */
  private final KnowledgeApi knowledge;

  /**
   * 调用前后会话/租约隔离。
   */
  private final TaskStore tasks;

  /**
   * 阻塞数据库和正文处理离开事件/Servlet线程。
   */
  private final Scheduler agentBlockingScheduler;

  public Toolkit toolkit(ExecutionLease lease, BooleanSupplier active) {
    Toolkit toolkit = new Toolkit();
    for (DocumentTool tool : DocumentTool.values()) {
      if (tool == DocumentTool.REQUEST) {
        toolkit.registerTool(new SchemaOnlyTool(tool.getCode(), tool.getDesc(), schema(tool)));
        continue;
      }
      ToolBase.Builder definition =
          ToolBase.builder()
              .name(tool.getCode())
              .description(tool.getDesc())
              .readOnly(
                  tool == DocumentTool.READ
                      || tool == DocumentTool.CAPABILITIES
                      || tool == DocumentTool.INSPECT)
              .concurrencySafe(false)
              .inputSchema(schema(tool));
      toolkit.registerTool(
          new ToolBase(definition) {
            @Override
            public Mono<ToolResultBlock> callAsync(ToolCallParam parameter) {
              return Mono.fromCallable(() -> invoke(lease, tool, parameter, active))
                  .subscribeOn(agentBlockingScheduler);
            }
          });
    }
    return toolkit;
  }

  private ToolResultBlock invoke(
      ExecutionLease lease, DocumentTool tool, ToolCallParam call, BooleanSupplier active) {
    authorize(lease, active);
    Object result;
    try {
      Map<String, Object> input = checked(tool, call.getInput());
      result =
          switch (tool) {
            case CAPABILITIES -> {
              String family = text(input, FAMILY, false);
              if (family != null
                  && !Set.of(FAMILY_SUMMARY, "all", "text", "list", "table", "layout", "media")
                      .contains(family)) {
                throw failure(
                    "UNSUPPORTED_CONTENT_FAMILY",
                    "/family",
                    "请选择summary/all/text/list/table/layout/media。");
              }
              Map<String, Object> directory = new LinkedHashMap<>(candidates.capabilities(family));
              directory.put("candidateTools", DocumentTool.NAMES);
              directory.put(
                  "artifactPreparation",
                  Map.of(
                      "html",
                      "structure_only",
                      "graphics",
                      "requires_fixed_renderer_image",
                      "reference",
                      Map.of("type", "artifact", "artifactId", "READY identity")));
              yield directory;
            }
            case READ -> read(lease, input);
            case INSPECT -> inspect(lease, input);
            case CREATE, EDIT ->
                candidates.prepare(lease, call.getToolUseBlock().getId(), command(tool, input));
            case REQUEST -> throw new IllegalStateException("request requires native approval");
          };
    } catch (InputFailure failure) {
      result =
          failure.issue.code().equals("REVISION_CONFLICT")
              ? Map.of(
                  STATUS,
                  "conflict",
                  "issues",
                  List.of(failure.issue),
                  "nextAction",
                  "read_document_blocks_without_cursor")
              : tool == DocumentTool.CREATE || tool == DocumentTool.EDIT
                  ? candidates.invalidInput(
                      lease, call.getToolUseBlock().getId(), call.getInput(), failure.issue)
                  : Map.of(
                      STATUS,
                      "needs_correction",
                      "issues",
                      List.of(failure.issue),
                      "nextAction",
                      "correct_tool_arguments");
    }
    authorize(lease, active);
    String encoded = JsonUtils.toJson(result);
    ToolResultBlock output =
        (result instanceof CandidateView view && !view.status().equals("ready"))
                || (result instanceof Map<?, ?> map && map.containsKey(STATUS))
            ? ToolResultBlock.text(encoded).withState(ToolResultState.ERROR)
            : ToolResultBlock.text(encoded);
    return output.withIdAndName(call.getToolUseBlock().getId(), tool.getCode());
  }

  public CandidateDecision request(ExecutionLease lease, ToolUseBlock call) {
    if (!call.getName().equals(DocumentTool.REQUEST.getCode())) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    try {
      Map<String, Object> input = checked(DocumentTool.REQUEST, call.getInput());
      return candidates.request(
          lease,
          call.getId(),
          text(input, CANDIDATE_ID, true),
          integer(input, CANDIDATE_VERSION, true),
          text(input, DIGEST, true));
    } catch (InputFailure failure) {
      return candidates.rejectRequest(lease, call.getId(), call.getInput(), failure.issue);
    }
  }

  public Map<String, String> systemDecisions(ExecutionLease lease) {
    return candidates.systemDecisions(lease);
  }

  public void requireSettled(ExecutionLease lease) {
    candidates.requireSettled(lease);
  }

  private Object inspect(ExecutionLease lease, Map<String, Object> input) {
    CandidateInspection inspection =
        candidates.inspect(
            lease, text(input, CANDIDATE_ID, true), integer(input, CANDIDATE_VERSION, true));
    String view = text(input, VIEW, false);
    if ("native".equals(view)) {
      if (JsonUtils.toJson(inspection).getBytes(StandardCharsets.UTF_8).length <= 65536) {
        return inspection;
      }
      return Map.of(
          STATUS,
          "scope_required",
          "message",
          "候选原生内容超限；可先查看summary，不返回截断JSON。",
          "candidate",
          inspection.candidate());
    }
    if (view != null && !view.equals(FAMILY_SUMMARY)) {
      throw failure("UNSUPPORTED_VIEW", "/view", "候选视图只能是summary或native。");
    }
    Map<String, Object> result = new LinkedHashMap<>();
    result.put("state", inspection.state());
    result.put("candidate", inspection.candidate());
    result.put("proposalId", inspection.proposalId());
    if (inspection.content() != null) {
      Map<String, Integer> counts = new TreeMap<>();
      for (EditorNode node : flatten(inspection.content().editor())) {
        counts.merge(node.type().getCode(), 1, Integer::sum);
      }
      String text = inspection.content().plainText();
      result.put("nodeCounts", counts);
      result.put("textExcerpt", cut(text, 2000));
      result.put("textTruncated", text.length() > 2000);
    }
    return result;
  }

  private Object read(ExecutionLease lease, Map<String, Object> input) {
    String document = text(input, DOCUMENT_ID, true);
    KnowledgeApi.DocumentSnapshot snapshot = knowledge.readSnapshot(lease.ownerId(), document);
    String block = text(input, BLOCK_ID, false);
    EditorNode root = snapshot.content().editor();
    if (block != null) {
      root =
          flatten(root).stream()
              .filter(n -> block.equals(n.blockId()))
              .findFirst()
              .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    }
    String view = text(input, VIEW, false);
    Map<String, Object> result = new LinkedHashMap<>();
    result.put(DOCUMENT_ID, document);
    result.put("revision", snapshot.revision());
    result.put(BLOCK_ID, block);
    if ("native".equals(view)) {
      if (input.get(CURSOR) != null) {
        throw failure(INVALID_ARGUMENT, PATH_CURSOR, "native读取不接受分页游标。");
      }
      result.put("node", root);
      if (JsonUtils.toJson(result).getBytes(StandardCharsets.UTF_8).length > 65536) {
        result.remove("node");
        result.put(STATUS, "scope_required");
        result.put("message", "子树超限；请用outline定位更小子块，禁止把节选当原生编辑基准。");
      }
      return result;
    }
    if (view != null && !view.equals("outline")) {
      throw failure("UNSUPPORTED_VIEW", "/view", "文档视图只能是outline或native。");
    }
    int offset = offset(lease, input, snapshot.revision(), block);
    List<EditorNode> nodes = flatten(root).stream().filter(n -> n.blockId() != null).toList();
    if (offset > nodes.size()) {
      throw failure(INVALID_CURSOR, PATH_CURSOR, "游标偏移不在该修订范围。");
    }
    int end = Math.min(offset + 64, nodes.size());
    List<BlockSummary> rows =
        nodes.subList(offset, end).stream()
            .map(n -> new BlockSummary(n.blockId(), n.type().getCode(), excerpt(n)))
            .toList();
    result.put("blocks", rows);
    result.put(
        CURSOR,
        end < nodes.size()
            ? cursor(new ReadCursor(lease.ownerId(), document, snapshot.revision(), end, block))
            : null);
    return result;
  }

  private static int offset(
      ExecutionLease lease, Map<String, Object> input, long revision, String block) {
    String encoded = text(input, CURSOR, false);
    if (encoded == null) {
      return 0;
    }
    ReadCursor cursor;
    try {
      if (encoded.length() > 2048) {
        throw new IllegalArgumentException();
      }
      cursor =
          JsonUtils.fromJson(
              new String(Base64.getUrlDecoder().decode(encoded), StandardCharsets.UTF_8),
              ReadCursor.class);
    } catch (RuntimeException invalid) {
      throw failure(INVALID_CURSOR, PATH_CURSOR, "游标必须是合法的有界分页数据。");
    }
    if (cursor == null
        || !Objects.equals(cursor.owner(), lease.ownerId())
        || !Objects.equals(cursor.document(), input.get(DOCUMENT_ID))
        || !Objects.equals(cursor.block(), block)
        || cursor.offset() < 0
        || cursor.revision() < 1) {
      throw failure(INVALID_CURSOR, PATH_CURSOR, "游标必须绑定同一文档、子树和修订。");
    }
    if (cursor.revision() != revision) {
      throw failure("REVISION_CONFLICT", PATH_CURSOR, "文章已更新，请去掉旧游标重新读取。");
    }
    return cursor.offset();
  }

  private static String cut(String value, int maximum) {
    int end = Math.min(value.length(), maximum);
    if (end > 0 && Character.isHighSurrogate(value.charAt(end - 1))) {
      end--;
    }
    return value.substring(0, end);
  }

  private static String cursor(ReadCursor cursor) {
    return Base64.getUrlEncoder()
        .withoutPadding()
        .encodeToString(JsonUtils.toJson(cursor).getBytes(StandardCharsets.UTF_8));
  }

  private static String excerpt(EditorNode node) {
    StringBuilder text = new StringBuilder();
    node.appendPlainText(text);
    return cut(text.toString(), 96);
  }

  private static List<EditorNode> flatten(EditorNode root) {
    ArrayDeque<EditorNode> pending = new ArrayDeque<>();
    List<EditorNode> nodes = new ArrayList<>();
    pending.push(root);
    while (!pending.isEmpty()) {
      EditorNode node = pending.pop();
      nodes.add(node);
      for (int i = node.children().size() - 1; i >= 0; i--) {
        pending.push(node.children().get(i));
      }
    }
    return nodes;
  }

  private static CandidateCommand command(DocumentTool tool, Map<String, Object> input) {
    Long revision = positiveLong(input, BASE_REVISION, false);
    return CandidateCommand.builder()
        .mode(tool == DocumentTool.CREATE ? "create" : "edit")
        .documentId(text(input, DOCUMENT_ID, tool == DocumentTool.EDIT))
        .baseRevision(revision)
        .title(text(input, TITLE, tool == DocumentTool.CREATE))
        .format(text(input, FORMAT, tool == DocumentTool.CREATE))
        .body(input.get(BODY))
        .operations(input.get(OPERATIONS))
        .candidateId(text(input, CANDIDATE_ID, false))
        .expectedVersion(integer(input, EXPECTED_VERSION, false))
        .build();
  }

  private static Map<String, Object> checked(DocumentTool tool, Map<String, Object> input) {
    if (input == null) {
      throw failure(INVALID_ARGUMENT, PATH_, "工具参数必须是对象。");
    }
    Set<String> allowed = fields(tool);
    for (String name : input.keySet()) {
      if (!allowed.contains(name)) {
        throw failure(
            "UNKNOWN_FIELD",
            PATH_ + name.replace("~", "~0").replace(PATH_, "~1"),
            "工具参数包含未知字段；请按工具schema修正。");
      }
    }
    if (JsonUtils.toJson(input).getBytes(StandardCharsets.UTF_8).length > 65536) {
      throw failure("PAYLOAD_TOO_LARGE", PATH_, "单次工具输入最多64KiB。");
    }
    return input;
  }

  private static String text(Map<String, Object> input, String key, boolean required) {
    Object value = input.get(key);
    if (value == null && !required) {
      return null;
    }
    if (!(value instanceof String text) || required && text.isBlank()) {
      throw failure(INVALID_ARGUMENT, PATH_ + key, "字段必须为有效字符串。");
    }
    return (String) value;
  }

  private static Integer integer(Map<String, Object> input, String key, boolean required) {
    Long value = positiveLong(input, key, required);
    if (value == null) {
      return null;
    }
    if (value > Integer.MAX_VALUE) {
      throw failure(INVALID_ARGUMENT, "/" + key, "候选版本超出整数范围。");
    }
    return value.intValue();
  }

  private static Long positiveLong(Map<String, Object> input, String key, boolean required) {
    Object value = input.get(key);
    if (value == null && !required) {
      return null;
    }
    if (!(value instanceof Number number)
        || number.doubleValue() != number.longValue()
        || number.longValue() < 1) {
      throw failure(INVALID_ARGUMENT, "/" + key, "字段必须为正整数。");
    }
    return ((Number) value).longValue();
  }

  private void authorize(ExecutionLease lease, BooleanSupplier active) {
    if (!active.getAsBoolean()) {
      throw new CancellationException();
    }
    tasks.fenced(lease, () -> true);
  }

  private static InputFailure failure(String code, String path, String message) {
    return new InputFailure(new DraftIssue(code, path, message, null, Map.of()));
  }

  private static Set<String> fields(DocumentTool tool) {
    return switch (tool) {
      case CAPABILITIES -> Set.of(FAMILY);
      case READ -> Set.of(DOCUMENT_ID, BLOCK_ID, VIEW, CURSOR);
      case CREATE -> Set.of(TITLE, FORMAT, BODY, CANDIDATE_ID, EXPECTED_VERSION);
      case EDIT ->
          Set.of(DOCUMENT_ID, BASE_REVISION, OPERATIONS, TITLE, CANDIDATE_ID, EXPECTED_VERSION);
      case INSPECT -> Set.of(CANDIDATE_ID, CANDIDATE_VERSION, VIEW);
      case REQUEST -> Set.of(CANDIDATE_ID, CANDIDATE_VERSION, DIGEST);
    };
  }

  private static Map<String, Object> schema(DocumentTool tool) {
    Map<String, Object> properties = new LinkedHashMap<>();
    for (String field : fields(tool)) {
      Object description =
          switch (field) {
            case FAMILY ->
                Map.of(
                    TYPE,
                    JSON_STRING,
                    "enum",
                    List.of(FAMILY_SUMMARY, "all", "text", "list", "table", "layout", "media"));
            case CANDIDATE_VERSION, EXPECTED_VERSION, BASE_REVISION ->
                Map.of(TYPE, "integer", "minimum", 1);
            case OPERATIONS ->
                Map.of(TYPE, "array", "maxItems", 100, "items", Map.of(TYPE, OBJECT));
            case BODY ->
                Map.of(
                    TYPE,
                    List.of(JSON_STRING, OBJECT),
                    "description",
                    "format=markdown对应字符串；native对应type=doc的原生对象，不能放schemaVersion/editor封装。");
            default -> Map.of(TYPE, JSON_STRING);
          };
      properties.put(field, description);
    }
    List<String> required =
        switch (tool) {
          case CAPABILITIES -> List.of();
          case READ -> List.of(DOCUMENT_ID);
          case CREATE -> List.of(TITLE, FORMAT, BODY);
          case EDIT -> List.of(DOCUMENT_ID, BASE_REVISION, OPERATIONS);
          case INSPECT -> List.of(CANDIDATE_ID, CANDIDATE_VERSION);
          case REQUEST -> List.of(CANDIDATE_ID, CANDIDATE_VERSION, DIGEST);
        };
    return Map.of(
        TYPE,
        OBJECT,
        "properties",
        properties,
        "required",
        required,
        "additionalProperties",
        false);
  }

  /**
   * 内部安全诊断，不承载底层异常正文。
   */
  private static final class InputFailure extends RuntimeException {
    /**
     * 只含固定模板与位置的错误。
     */
    private final DraftIssue issue;

    private InputFailure(DraftIssue issue) {
      this.issue = issue;
    }
  }

  /** 有界outline投影。
   * @param blockId 稳定块身份
   * @param type 原生节点code
   * @param textExcerpt 有界文字摘要
   */
  private record BlockSummary(String blockId, String type, String textExcerpt) {}

  /** 读取游标只绑定范围，每次仍重新鉴权。
   * @param owner 可信账号
   * @param document 文档身份
   * @param revision 读取修订
   * @param offset 下一位置
   * @param block 限定子树
   */
  private record ReadCursor(
      String owner, String document, long revision, int offset, String block) {}
}
