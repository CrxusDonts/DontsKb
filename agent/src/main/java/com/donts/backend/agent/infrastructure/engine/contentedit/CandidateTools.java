package com.donts.backend.agent.infrastructure.engine.contentedit;

import com.donts.backend.agent.application.content.DocumentCandidates;
import com.donts.backend.agent.application.content.dto.*;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.infrastructure.engine.ToolSchemas;
import com.donts.backend.common.error.*;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.draft.CapabilityFamily;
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
   * 原生能力查询的分组字段名。
   */
  private static final String FIELD_FAMILY = "family";

  /**
   * 候选或工具结果状态字段名。
   */
  private static final String FIELD_STATUS = "status";

  /**
   * 需要缩小阅读范围的响应状态编码。
   */
  private static final String STATUS_SCOPE_REQUIRED = "scope_required";

  /**
   * 修订冲突时的响应状态编码。
   */
  private static final String STATUS_CONFLICT = "conflict";

  /**
   * 诊断根路径指针。
   */
  private static final String POINTER_ROOT = "/";

  /**
   * 候选标识字段名。
   */
  private static final String FIELD_CANDIDATE_ID = "candidateId";

  /**
   * 候选版本字段名。
   */
  private static final String FIELD_CANDIDATE_VERSION = "candidateVersion";

  /**
   * 候选内容摘要字段名。
   */
  private static final String FIELD_DIGEST = "digest";

  /**
   * 视图模式字段名。
   */
  private static final String FIELD_VIEW = "view";

  /**
   * 目标文档标识字段名。
   */
  private static final String FIELD_DOCUMENT_ID = "documentId";

  /**
   * 目标块标识字段名。
   */
  private static final String FIELD_BLOCK_ID = "blockId";

  /**
   * 分页游标字段名。
   */
  private static final String FIELD_CURSOR = "cursor";

  /**
   * 游标字段诊断指针。
   */
  private static final String POINTER_CURSOR = pointer(FIELD_CURSOR);

  /**
   * 基准修订号字段名。
   */
  private static final String FIELD_BASE_REVISION = "baseRevision";

  /**
   * 候选标题字段名。
   */
  private static final String FIELD_TITLE = "title";

  /**
   * 新建正文格式字段名。
   */
  private static final String FIELD_FORMAT = "format";

  /**
   * 新建正文内容字段名。
   */
  private static final String FIELD_BODY = "body";

  /**
   * 结构化原生编辑操作数组字段名。
   */
  private static final String FIELD_OPERATIONS = "operations";

  /**
   * 候选期望版本字段名。
   */
  private static final String FIELD_EXPECTED_VERSION = "expectedVersion";

  /**
   * 全部受支持的文档能力族编码列表。
   */
  private static final List<String> FAMILY_CODES =
      Arrays.stream(CapabilityFamily.values()).map(CapabilityFamily::getCode).toList();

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

  private static String pointer(String field) {
    return POINTER_ROOT + field;
  }

  private static int offset(
      ExecutionLease lease, Map<String, Object> input, long revision, String block) {
    String encoded = text(input, FIELD_CURSOR, false);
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
      throw failure(CandidateIssueCode.INVALID_CURSOR, POINTER_CURSOR, "游标必须是合法的有界分页数据。");
    }
    if (cursor == null
        || !Objects.equals(cursor.owner(), lease.ownerId())
        || !Objects.equals(cursor.document(), input.get(FIELD_DOCUMENT_ID))
        || !Objects.equals(cursor.block(), block)
        || cursor.offset() < 0
        || cursor.revision() < 1) {
      throw failure(CandidateIssueCode.INVALID_CURSOR, POINTER_CURSOR, "游标必须绑定同一文档、子树和修订。");
    }
    if (cursor.revision() != revision) {
      throw failure(CandidateIssueCode.REVISION_CONFLICT, POINTER_CURSOR, "文章已更新，请去掉旧游标重新读取。");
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
    Long revision = positiveLong(input, FIELD_BASE_REVISION, false);
    return CandidateCommand.builder()
        .mode(tool == DocumentTool.CREATE ? CandidateMode.CREATE : CandidateMode.EDIT)
        .documentId(text(input, FIELD_DOCUMENT_ID, tool == DocumentTool.EDIT))
        .baseRevision(revision)
        .title(text(input, FIELD_TITLE, tool == DocumentTool.CREATE))
        .format(text(input, FIELD_FORMAT, tool == DocumentTool.CREATE))
        .body(input.get(FIELD_BODY))
        .operations(input.get(FIELD_OPERATIONS))
        .candidateId(text(input, FIELD_CANDIDATE_ID, false))
        .expectedVersion(integer(input, FIELD_EXPECTED_VERSION, false))
        .build();
  }

  private static Map<String, Object> checked(DocumentTool tool, Map<String, Object> input) {
    if (input == null) {
      throw failure(CandidateIssueCode.INVALID_ARGUMENT, POINTER_ROOT, "工具参数必须是对象。");
    }
    Set<String> allowed = fields(tool);
    for (String name : input.keySet()) {
      if (!allowed.contains(name)) {
        throw failure(
            CandidateIssueCode.UNKNOWN_FIELD,
            pointer(name.replace("~", "~0").replace(POINTER_ROOT, "~1")),
            "工具参数包含未知字段；请按工具schema修正。");
      }
    }
    if (JsonUtils.toJson(input).getBytes(StandardCharsets.UTF_8).length > 65536) {
      throw failure(CandidateIssueCode.PAYLOAD_TOO_LARGE, POINTER_ROOT, "单次工具输入最多64KiB。");
    }
    return input;
  }

  private static String text(Map<String, Object> input, String key, boolean required) {
    Object value = input.get(key);
    if (value == null && !required) {
      return null;
    }
    if (!(value instanceof String text) || required && text.isBlank()) {
      throw failure(CandidateIssueCode.INVALID_ARGUMENT, pointer(key), "字段必须为有效字符串。");
    }
    return (String) value;
  }

  private static Integer integer(Map<String, Object> input, String key, boolean required) {
    Long value = positiveLong(input, key, required);
    if (value == null) {
      return null;
    }
    if (value > Integer.MAX_VALUE) {
      throw failure(CandidateIssueCode.INVALID_ARGUMENT, pointer(key), "候选版本超出整数范围。");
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
      throw failure(CandidateIssueCode.INVALID_ARGUMENT, pointer(key), "字段必须为正整数。");
    }
    return ((Number) value).longValue();
  }

  private static InputFailure failure(CandidateIssueCode code, String path, String message) {
    return new InputFailure(new DraftIssue(code.getCode(), path, message, null, Map.of()));
  }

  private static Set<String> fields(DocumentTool tool) {
    return switch (tool) {
      case CAPABILITIES -> Set.of(FIELD_FAMILY);
      case READ -> Set.of(FIELD_DOCUMENT_ID, FIELD_BLOCK_ID, FIELD_VIEW, FIELD_CURSOR);
      case CREATE ->
          Set.of(FIELD_TITLE, FIELD_FORMAT, FIELD_BODY, FIELD_CANDIDATE_ID, FIELD_EXPECTED_VERSION);
      case EDIT ->
          Set.of(
              FIELD_DOCUMENT_ID,
              FIELD_BASE_REVISION,
              FIELD_OPERATIONS,
              FIELD_TITLE,
              FIELD_CANDIDATE_ID,
              FIELD_EXPECTED_VERSION);
      case INSPECT -> Set.of(FIELD_CANDIDATE_ID, FIELD_CANDIDATE_VERSION, FIELD_VIEW);
      case REQUEST -> Set.of(FIELD_CANDIDATE_ID, FIELD_CANDIDATE_VERSION, FIELD_DIGEST);
    };
  }

  private static Map<String, Object> schema(DocumentTool tool) {
    Map<String, Object> properties = new LinkedHashMap<>();
    for (String field : fields(tool)) {
      Object description =
          switch (field) {
            case FIELD_FAMILY -> ToolSchemas.stringEnum(FAMILY_CODES);
            case FIELD_CANDIDATE_VERSION, FIELD_EXPECTED_VERSION, FIELD_BASE_REVISION ->
                ToolSchemas.integerMin(1);
            case FIELD_OPERATIONS -> ToolSchemas.array(ToolSchemas.openObject(), 100);
            case FIELD_BODY ->
                Map.of(
                    ToolSchemas.PROP_TYPE,
                    List.of("string", "object"),
                    "description",
                    "format=markdown对应字符串；native对应type=doc的原生对象，不能放schemaVersion/editor封装。");
            default -> ToolSchemas.string();
          };
      properties.put(field, description);
    }
    List<String> required =
        switch (tool) {
          case CAPABILITIES -> List.of();
          case READ -> List.of(FIELD_DOCUMENT_ID);
          case CREATE -> List.of(FIELD_TITLE, FIELD_FORMAT, FIELD_BODY);
          case EDIT -> List.of(FIELD_DOCUMENT_ID, FIELD_BASE_REVISION, FIELD_OPERATIONS);
          case INSPECT -> List.of(FIELD_CANDIDATE_ID, FIELD_CANDIDATE_VERSION);
          case REQUEST -> List.of(FIELD_CANDIDATE_ID, FIELD_CANDIDATE_VERSION, FIELD_DIGEST);
        };
    return ToolSchemas.object(properties, required);
  }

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
              String family = text(input, FIELD_FAMILY, false);
              if (family != null && CapabilityFamily.findByCode(family).isEmpty()) {
                throw failure(
                    CandidateIssueCode.UNSUPPORTED_CONTENT_FAMILY,
                    pointer(FIELD_FAMILY),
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
                      Map.of(ToolSchemas.PROP_TYPE, "artifact", "artifactId", "READY identity")));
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
          CandidateIssueCode.REVISION_CONFLICT.getCode().equals(failure.issue.code())
              ? Map.of(
                  FIELD_STATUS,
                  STATUS_CONFLICT,
                  "issues",
                  List.of(failure.issue),
                  "nextAction",
                  "read_document_blocks_without_cursor")
              : tool == DocumentTool.CREATE || tool == DocumentTool.EDIT
                  ? candidates.invalidInput(
                      lease, call.getToolUseBlock().getId(), call.getInput(), failure.issue)
                  : Map.of(
                      FIELD_STATUS,
                      CandidateState.INVALID.getCode(),
                      "issues",
                      List.of(failure.issue),
                      "nextAction",
                      "correct_tool_arguments");
    }
    authorize(lease, active);
    String encoded = JsonUtils.toJson(result);
    ToolResultBlock output =
        (result instanceof CandidateView view
                    && !CandidateState.READY.getCode().equals(view.status()))
                || (result instanceof Map<?, ?> map && map.containsKey(FIELD_STATUS))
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
          text(input, FIELD_CANDIDATE_ID, true),
          integer(input, FIELD_CANDIDATE_VERSION, true),
          text(input, FIELD_DIGEST, true));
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
            lease,
            text(input, FIELD_CANDIDATE_ID, true),
            integer(input, FIELD_CANDIDATE_VERSION, true));
    String rawView = text(input, FIELD_VIEW, false);
    InspectionView requestedView = null;
    if (rawView != null) {
      requestedView =
          InspectionView.findByCode(rawView)
              .filter(v -> v == InspectionView.SUMMARY || v == InspectionView.NATIVE)
              .orElseThrow(
                  () ->
                      failure(
                          CandidateIssueCode.UNSUPPORTED_VIEW,
                          pointer(FIELD_VIEW),
                          "候选视图只能是summary或native。"));
    }
    if (requestedView == InspectionView.NATIVE) {
      if (JsonUtils.toJson(inspection).getBytes(StandardCharsets.UTF_8).length <= 65536) {
        return inspection;
      }
      return Map.of(
          FIELD_STATUS,
          STATUS_SCOPE_REQUIRED,
          "message",
          "候选原生内容超限；可先查看summary，不返回截断JSON。",
          "candidate",
          inspection.candidate());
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
    String document = text(input, FIELD_DOCUMENT_ID, true);
    KnowledgeApi.DocumentSnapshot snapshot = knowledge.readSnapshot(lease.ownerId(), document);
    String block = text(input, FIELD_BLOCK_ID, false);
    EditorNode root = snapshot.content().editor();
    if (block != null) {
      root =
          flatten(root).stream()
              .filter(n -> block.equals(n.blockId()))
              .findFirst()
              .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    }
    String rawView = text(input, FIELD_VIEW, false);
    InspectionView requestedView = null;
    if (rawView != null) {
      requestedView =
          InspectionView.findByCode(rawView)
              .filter(v -> v == InspectionView.OUTLINE || v == InspectionView.NATIVE)
              .orElseThrow(
                  () ->
                      failure(
                          CandidateIssueCode.UNSUPPORTED_VIEW,
                          pointer(FIELD_VIEW),
                          "文档视图只能是outline或native。"));
    }
    Map<String, Object> result = new LinkedHashMap<>();
    result.put(FIELD_DOCUMENT_ID, document);
    result.put("revision", snapshot.revision());
    result.put(FIELD_BLOCK_ID, block);
    if (requestedView == InspectionView.NATIVE) {
      if (input.get(FIELD_CURSOR) != null) {
        throw failure(CandidateIssueCode.INVALID_ARGUMENT, POINTER_CURSOR, "native读取不接受分页游标。");
      }
      result.put("node", root);
      if (JsonUtils.toJson(result).getBytes(StandardCharsets.UTF_8).length > 65536) {
        result.remove("node");
        result.put(FIELD_STATUS, STATUS_SCOPE_REQUIRED);
        result.put("message", "子树超限；请用outline定位更小子块，禁止把节选当原生编辑基准。");
      }
      return result;
    }
    int offset = offset(lease, input, snapshot.revision(), block);
    List<EditorNode> nodes = flatten(root).stream().filter(n -> n.blockId() != null).toList();
    if (offset > nodes.size()) {
      throw failure(CandidateIssueCode.INVALID_CURSOR, POINTER_CURSOR, "游标偏移不在该修订范围。");
    }
    int end = Math.min(offset + 64, nodes.size());
    List<BlockSummary> rows =
        nodes.subList(offset, end).stream()
            .map(n -> new BlockSummary(n.blockId(), n.type().getCode(), excerpt(n)))
            .toList();
    result.put("blocks", rows);
    result.put(
        FIELD_CURSOR,
        end < nodes.size()
            ? cursor(new ReadCursor(lease.ownerId(), document, snapshot.revision(), end, block))
            : null);
    return result;
  }

  private void authorize(ExecutionLease lease, BooleanSupplier active) {
    if (!active.getAsBoolean()) {
      throw new CancellationException();
    }
    tasks.fenced(lease, () -> true);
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

  /**
   * 有界outline投影。
   *
   * @param blockId     稳定块身份
   * @param type        原生节点code
   * @param textExcerpt 有界文字摘要
   */
  private record BlockSummary(String blockId, String type, String textExcerpt) {}

  /**
   * 读取游标只绑定范围，每次仍重新鉴权。
   *
   * @param owner    可信账号
   * @param document 文档身份
   * @param revision 读取修订
   * @param offset   下一位置
   * @param block    限定子树
   */
  private record ReadCursor(
      String owner, String document, long revision, int offset, String block) {}
}
