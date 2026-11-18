package com.donts.backend.agent.infrastructure.engine.contentedit;

import com.donts.backend.agent.application.content.DocumentCandidates;
import com.donts.backend.agent.application.content.dto.CandidateIssueCode;
import com.donts.backend.agent.application.content.dto.CandidateState;
import com.donts.backend.agent.application.content.dto.InspectionView;
import com.donts.backend.agent.application.conversation.ConversationDocumentReads;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.infrastructure.engine.ToolSchemas;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.draft.CapabilityFamily;
import com.donts.backend.knowledge.api.draft.DraftIssue;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolResultState;
import io.agentscope.core.tool.ToolBase;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.Toolkit;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeSet;
import java.util.concurrent.CancellationException;
import java.util.function.BooleanSupplier;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Scheduler;

/** 装配文章能力查询与有界块读取工具，并在真实读取后登记会话工作集事实。 */
@Component
@RequiredArgsConstructor
public class DocumentReadTools {
  /** 原生能力查询的分组字段名。 */
  private static final String FIELD_FAMILY = "family";

  /** 工具结果状态字段名。 */
  private static final String FIELD_STATUS = "status";

  /** 诊断数组字段名。 */
  private static final String FIELD_ISSUES = "issues";

  /** 下一步动作建议字段名。 */
  private static final String FIELD_NEXT_ACTION = "nextAction";

  /** 需要缩小阅读范围的状态编码。 */
  private static final String STATUS_SCOPE_REQUIRED = "scope_required";

  /** 修订冲突状态编码。 */
  private static final String STATUS_CONFLICT = "conflict";

  /** 诊断根路径指针。 */
  private static final String POINTER_ROOT = "/";

  /** 目标文档标识字段名。 */
  private static final String FIELD_DOCUMENT_ID = "documentId";

  /** 目标块标识字段名。 */
  private static final String FIELD_BLOCK_ID = "blockId";

  /** 视图模式字段名。 */
  private static final String FIELD_VIEW = "view";

  /** 分页游标字段名。 */
  private static final String FIELD_CURSOR = "cursor";

  /** 游标字段诊断指针。 */
  private static final String POINTER_CURSOR = pointer(FIELD_CURSOR);

  /** 原生根节点类型编码。 */
  private static final String TYPE_DOC = "doc";

  /** 原生作品节点类型编码。 */
  private static final String TYPE_ARTIFACT = "artifact";

  /** 作品引用字段名。 */
  private static final String FIELD_ARTIFACT_REF = "artifactRef";

  /** 节点子内容字段名。 */
  private static final String FIELD_CONTENT = "content";

  /** 原生节点载体字段名。 */
  private static final String FIELD_NODE = "node";

  /** 全部受支持的文档能力族编码列表。 */
  private static final List<String> FAMILY_CODES =
      Arrays.stream(CapabilityFamily.values()).map(CapabilityFamily::getCode).toList();

  /** 能力查询允许的入参字段。 */
  private static final Set<String> CAPABILITY_FIELDS = Set.of(FIELD_FAMILY);

  /** 文档读取允许的入参字段。 */
  private static final Set<String> READ_FIELDS =
      Set.of(FIELD_DOCUMENT_ID, FIELD_BLOCK_ID, FIELD_VIEW, FIELD_CURSOR);

  /** 读取文档能力目录来源。 */
  private final DocumentCandidates candidates;

  /** 本人活动文档公开快照入口。 */
  private final KnowledgeApi knowledge;

  /** 调用前后会话与租约隔离。 */
  private final TaskFence tasks;

  /** 隔离阻塞数据库和正文处理离开事件/Servlet 线程。 */
  private final Scheduler agentBlockingScheduler;

  /** 文档真实读取后的工作集事实入口。 */
  private final ConversationDocumentReads documentReads;

  /** 装配统一文章读取工具箱（能力查询与正文块读取）。 */
  public Toolkit toolkit(ExecutionLease lease, BooleanSupplier active) {
    Toolkit toolkit = new Toolkit();
    for (DocumentTool tool : List.of(DocumentTool.CAPABILITIES, DocumentTool.READ)) {
      ToolBase.Builder definition =
          ToolBase.builder()
              .name(tool.getCode())
              .description(tool.getDesc())
              .readOnly(true)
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
    boolean failed = false;
    try {
      Map<String, Object> input = checked(tool, call.getInput());
      result =
          switch (tool) {
            case CAPABILITIES -> capabilitiesPayload(input);
            case READ -> read(lease, input);
            default -> throw new IllegalStateException("Unsupported document read tool");
          };
      if (result instanceof Map<?, ?> map && map.containsKey(FIELD_STATUS)) {
        failed = true;
      }
    } catch (InputFailure failure) {
      failed = true;
      boolean conflict =
          CandidateIssueCode.REVISION_CONFLICT.getCode().equals(failure.issue.code());
      result =
          Map.of(
              FIELD_STATUS,
              conflict ? STATUS_CONFLICT : CandidateState.INVALID.getCode(),
              FIELD_ISSUES,
              List.of(failure.issue),
              FIELD_NEXT_ACTION,
              conflict ? "read_document_blocks_without_cursor" : "correct_tool_arguments");
    }
    authorize(lease, active);
    String encoded = JsonUtils.toJson(result);
    ToolResultBlock output =
        failed
            ? ToolResultBlock.text(encoded).withState(ToolResultState.ERROR)
            : ToolResultBlock.text(encoded);
    return output.withIdAndName(call.getToolUseBlock().getId(), tool.getCode());
  }

  private Map<String, Object> capabilitiesPayload(Map<String, Object> input) {
    String family = text(input, FIELD_FAMILY, false);
    if (family != null && CapabilityFamily.findByCode(family).isEmpty()) {
      throw failure(
          CandidateIssueCode.UNSUPPORTED_CONTENT_FAMILY,
          pointer(FIELD_FAMILY),
          "请选择summary/all/text/list/table/layout/media。");
    }
    Map<String, Object> directory = new LinkedHashMap<>(candidates.capabilities(family));
    Set<String> names = new TreeSet<>(DocumentTool.NAMES);
    names.add(AgentToolNames.REVISE_DOCUMENT_CANDIDATE);
    directory.put("candidateTools", names);
    directory.put(
        "nativeBodyExample",
        Map.of(
            ToolSchemas.PROP_TYPE,
            TYPE_DOC,
            FIELD_CONTENT,
            List.of(
                Map.of(
                    ToolSchemas.PROP_TYPE,
                    TYPE_ARTIFACT,
                    FIELD_ARTIFACT_REF,
                    "<READY artifactRef>"))));
    directory.put(
        "artifactPreparation",
        Map.of(
            "html",
            "structure_only",
            "graphics",
            "requires_fixed_renderer_image",
            "reference",
            Map.of(
                ToolSchemas.PROP_TYPE,
                TYPE_ARTIFACT,
                FIELD_ARTIFACT_REF,
                "READY version reference")));
    return directory;
  }

  private Object read(ExecutionLease lease, Map<String, Object> input) {
    String document = text(input, FIELD_DOCUMENT_ID, true);
    KnowledgeApi.DocumentSnapshot snapshot = knowledge.readSnapshot(lease.ownerId(), document);
    String block = text(input, FIELD_BLOCK_ID, false);
    EditorNode root = resolveSubtree(snapshot.content().editor(), block);
    InspectionView requestedView = parseView(text(input, FIELD_VIEW, false));
    Map<String, Object> result = new LinkedHashMap<>();
    result.put(FIELD_DOCUMENT_ID, document);
    result.put("revision", snapshot.revision());
    result.put(FIELD_BLOCK_ID, block);
    if (requestedView == InspectionView.NATIVE) {
      return readNative(lease, snapshot, root, input, result);
    }
    return readOutline(lease, snapshot, root, block, input, result);
  }

  private EditorNode resolveSubtree(EditorNode root, String block) {
    if (block == null) {
      return root;
    }
    return flatten(root).stream()
        .filter(node -> block.equals(node.blockId()))
        .findFirst()
        .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
  }

  private InspectionView parseView(String rawView) {
    if (rawView == null) {
      return null;
    }
    return InspectionView.findByCode(rawView)
        .filter(v -> v == InspectionView.OUTLINE || v == InspectionView.NATIVE)
        .orElseThrow(
            () ->
                failure(
                    CandidateIssueCode.UNSUPPORTED_VIEW,
                    pointer(FIELD_VIEW),
                    "文档视图只能是outline或native。"));
  }

  private Object readNative(
      ExecutionLease lease,
      KnowledgeApi.DocumentSnapshot snapshot,
      EditorNode root,
      Map<String, Object> input,
      Map<String, Object> result) {
    if (input.get(FIELD_CURSOR) != null) {
      throw failure(CandidateIssueCode.INVALID_ARGUMENT, POINTER_CURSOR, "native读取不接受分页游标。");
    }
    result.put(FIELD_NODE, root);
    if (JsonUtils.toJson(result).getBytes(StandardCharsets.UTF_8).length > 65536) {
      result.remove(FIELD_NODE);
      result.put(FIELD_STATUS, STATUS_SCOPE_REQUIRED);
      result.put("message", "子树超限；请用outline定位更小子块，禁止把节选当原生编辑基准。");
      return result;
    }
    rememberRead(lease, snapshot);
    return result;
  }

  private Object readOutline(
      ExecutionLease lease,
      KnowledgeApi.DocumentSnapshot snapshot,
      EditorNode root,
      String block,
      Map<String, Object> input,
      Map<String, Object> result) {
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
            ? encodeCursor(
                new ReadCursor(lease.ownerId(), snapshot.id(), snapshot.revision(), end, block))
            : null);
    rememberRead(lease, snapshot);
    return result;
  }

  private void rememberRead(ExecutionLease lease, KnowledgeApi.DocumentSnapshot snapshot) {
    if (documentReads != null) {
      documentReads.record(lease, snapshot.id(), snapshot.title(), snapshot.revision());
    }
  }

  private void authorize(ExecutionLease lease, BooleanSupplier active) {
    if (!active.getAsBoolean()) {
      throw new CancellationException();
    }
    tasks.fenced(lease, () -> true);
  }

  private static Set<String> fields(DocumentTool tool) {
    return switch (tool) {
      case CAPABILITIES -> CAPABILITY_FIELDS;
      case READ -> READ_FIELDS;
      default -> throw new IllegalArgumentException("Unsupported document read tool");
    };
  }

  private static Map<String, Object> schema(DocumentTool tool) {
    Map<String, Object> properties = new LinkedHashMap<>();
    for (String field : fields(tool)) {
      properties.put(
          field,
          field.equals(FIELD_FAMILY) ? ToolSchemas.stringEnum(FAMILY_CODES) : ToolSchemas.string());
    }
    return ToolSchemas.object(
        properties, tool == DocumentTool.READ ? List.of(FIELD_DOCUMENT_ID) : List.of());
  }

  private static String pointer(String field) {
    return POINTER_ROOT + field;
  }

  private static int offset(
      ExecutionLease lease, Map<String, Object> input, long revision, String block) {
    String encoded = text(input, FIELD_CURSOR, false);
    if (encoded == null) {
      return 0;
    }
    ReadCursor cursor = decodeCursor(encoded);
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

  private static ReadCursor decodeCursor(String encoded) {
    try {
      if (encoded.length() > 2048) {
        throw new IllegalArgumentException();
      }
      byte[] decoded = Base64.getUrlDecoder().decode(encoded);
      return JsonUtils.fromJson(new String(decoded, StandardCharsets.UTF_8), ReadCursor.class);
    } catch (RuntimeException invalid) {
      throw failure(CandidateIssueCode.INVALID_CURSOR, POINTER_CURSOR, "游标必须是合法的有界分页数据。");
    }
  }

  private static String cut(String value, int maximum) {
    int end = Math.min(value.length(), maximum);
    if (end > 0 && Character.isHighSurrogate(value.charAt(end - 1))) {
      end--;
    }
    return value.substring(0, end);
  }

  private static String encodeCursor(ReadCursor cursor) {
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

  private static InputFailure failure(CandidateIssueCode code, String path, String message) {
    return new InputFailure(new DraftIssue(code.getCode(), path, message, null, Map.of()));
  }

  /** 内部安全诊断，不承载底层异常正文。 */
  private static final class InputFailure extends RuntimeException {
    /** 只含固定模板与位置的错误。 */
    private final DraftIssue issue;

    private InputFailure(DraftIssue issue) {
      this.issue = issue;
    }
  }

  /**
   * 有界 outline 投影。
   *
   * @param blockId 稳定块身份
   * @param type 原生节点 code
   * @param textExcerpt 有界文字摘要
   */
  private record BlockSummary(String blockId, String type, String textExcerpt) {}

  /**
   * 读取游标只绑定范围，每次仍重新鉴权。
   *
   * @param owner 可信账号
   * @param document 文档身份
   * @param revision 读取修订
   * @param offset 下一位置
   * @param block 限定子树
   */
  private record ReadCursor(
      String owner, String document, long revision, int offset, String block) {}
}
