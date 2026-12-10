package com.donts.backend.agent.infrastructure.engine.contentedit;

import com.donts.backend.agent.application.content.DocumentAuthoringService;
import com.donts.backend.agent.application.content.dto.DocumentEditCommand;
import com.donts.backend.agent.application.content.dto.DocumentEditOp;
import com.donts.backend.agent.application.content.dto.DocumentWriteCommand;
import com.donts.backend.agent.application.content.dto.DocumentWriteResult;
import com.donts.backend.agent.application.conversation.ConversationDocumentReads;
import com.donts.backend.agent.application.conversation.MaterialCitationCanonicalizer;
import com.donts.backend.agent.application.conversation.dto.DocumentDraftRequest;
import com.donts.backend.agent.application.execution.tool.ToolSchemas;
import com.donts.backend.agent.application.sandbox.port.SandboxFiles;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.ApprovalMode;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.KnowledgeApi;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolResultState;
import io.agentscope.core.tool.ToolBase;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.ToolSuspendException;
import io.agentscope.core.tool.Toolkit;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CancellationException;
import java.util.function.BooleanSupplier;
import org.apache.commons.lang3.StringUtils;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Scheduler;

/**
 * 面向 AgentScope 的 3 个核心文档读写工具适配：{@code read_doc}、{@code write_doc}、{@code edit_doc}。
 * Bypass 模式下直写返回 {@code applied}；Default 模式冻结提案后抛出 {@link ToolSuspendException} 单跳挂起。
 */
@Component
public class DocumentAuthoringTools {
  /** Default 审批挂起原因编码。 */
  public static final String SUSPEND_REASON = "awaiting_approval";

  /** 字段常量：文档 ID。 */
  private static final String FIELD_DOCUMENT_ID = "documentId";

  /** 字段常量：基准修订号。 */
  private static final String FIELD_BASE_REVISION = "baseRevision";

  /** 字段常量：标题。 */
  private static final String FIELD_TITLE = "title";

  /** 字段常量：Markdown 正文。 */
  private static final String FIELD_MARKDOWN = "markdown";

  /** 字段常量：沙箱文件路径。 */
  private static final String FIELD_SANDBOX_PATH = "sandboxPath";

  /** 字段常量：局部编辑操作列表。 */
  private static final String FIELD_OPERATIONS = "operations";

  /** 字段常量：目标块 ID。 */
  private static final String FIELD_BLOCK_ID = "blockId";

  /** 字段常量：批量块 ID 列表。 */
  private static final String FIELD_BLOCK_IDS = "blockIds";

  /** 字段常量：类型字段。 */
  private static final String FIELD_TYPE = "type";

  /** 字段常量：结果状态字段。 */
  private static final String FIELD_STATUS = "status";

  /** 字段常量：父容器块 ID。 */
  private static final String FIELD_PARENT_BLOCK_ID = "parentBlockId";

  /** 错误码：入参非法。 */
  private static final String CODE_INVALID_ARGUMENT = "invalid_argument";

  /** 无状态文档直写与编辑应用服务。 */
  private final DocumentAuthoringService authoring;

  /** 知识库公开读取与 Markdown 渲染入口。 */
  private final KnowledgeApi knowledge;

  /** 运行租约围栏。 */
  private final TaskFence fence;

  /** 文档阅读工作集登记服务。 */
  private final ConversationDocumentReads documentReads;

  /** 隔离阻塞 I/O 的有界调度器。 */
  private final Scheduler agentBlockingScheduler;

  /** 私有附件读取入口（可选注入，用于 {@code read_doc} 加载嵌入式资产内容）。 */
  private final ObjectProvider<AssetApi> assets;

  /**
   * 构造文档读写工具适配（供 Spring 容器装配）。
   *
   * @param authoring 无状态文档直写与编辑应用服务
   * @param knowledge 知识库公开读取与 Markdown 渲染入口
   * @param fence 运行租约围栏
   * @param documentReads 文档阅读工作集登记服务
   * @param agentBlockingScheduler 隔离阻塞 I/O 的有界调度器
   * @param assets 私有附件读取入口提供者，可为空
   */
  @Autowired
  public DocumentAuthoringTools(
      DocumentAuthoringService authoring,
      KnowledgeApi knowledge,
      TaskFence fence,
      ConversationDocumentReads documentReads,
      Scheduler agentBlockingScheduler,
      ObjectProvider<AssetApi> assets) {
    this.authoring = authoring;
    this.knowledge = knowledge;
    this.fence = fence;
    this.documentReads = documentReads;
    this.agentBlockingScheduler = agentBlockingScheduler;
    this.assets = assets;
  }

  /**
   * 构造无私有附件提供者的文档读写工具适配（兼容既有单测装配）。
   *
   * @param authoring 无状态文档直写与编辑应用服务
   * @param knowledge 知识库公开读取与 Markdown 渲染入口
   * @param fence 运行租约围栏
   * @param documentReads 文档阅读工作集登记服务
   * @param agentBlockingScheduler 隔离阻塞 I/O 的有界调度器
   */
  public DocumentAuthoringTools(
      DocumentAuthoringService authoring,
      KnowledgeApi knowledge,
      TaskFence fence,
      ConversationDocumentReads documentReads,
      Scheduler agentBlockingScheduler) {
    this(authoring, knowledge, fence, documentReads, agentBlockingScheduler, null);
  }

  /**
   * 装配 {@code read_doc}、{@code write_doc}、{@code edit_doc} 三个核心文档工具（默认不附带视觉图片）。
   *
   * @param lease 当前运行可信租约
   * @param active 取消与活跃状态检查回调
   * @param approvalMode 当前任务审批模式
   * @param draftScope 可选草稿范围约束
   * @param sandbox 可选沙箱访问句柄
   * @return 装配好的 Toolkit
   */
  public Toolkit toolkit(
      RunLease lease,
      BooleanSupplier active,
      ApprovalMode approvalMode,
      DocumentDraftRequest draftScope,
      SandboxFiles sandbox) {
    return toolkit(lease, active, approvalMode, draftScope, sandbox, () -> false);
  }

  /**
   * 装配 {@code read_doc}、{@code write_doc}、{@code edit_doc} 三个核心文档工具，并透传当前会话视觉能力。
   *
   * @param lease 当前运行可信租约
   * @param active 取消与活跃状态检查回调
   * @param approvalMode 当前任务审批模式
   * @param draftScope 可选草稿范围约束
   * @param sandbox 可选沙箱访问句柄
   * @param visionSupported 当前会话模型是否支持图片输入
   * @return 装配好的 Toolkit
   */
  public Toolkit toolkit(
      RunLease lease,
      BooleanSupplier active,
      ApprovalMode approvalMode,
      DocumentDraftRequest draftScope,
      SandboxFiles sandbox,
      BooleanSupplier visionSupported) {
    Toolkit toolkit = new Toolkit();
    registerReadDoc(toolkit, lease, active, visionSupported);
    registerWriteDoc(toolkit, lease, active, approvalMode, draftScope, sandbox);
    registerEditDoc(toolkit, lease, active, approvalMode, draftScope, sandbox);
    return toolkit;
  }

  /**
   * 构造仅包含只读 {@code read_doc} 的工具箱，供并行只读子 Agent（{@code delegate_tasks}）复用，绝不暴露写入。
   *
   * @param lease 当前运行可信租约
   * @param active 取消与活跃状态检查回调
   * @return 仅含 read_doc 的 Toolkit
   */
  public Toolkit readOnlyToolkit(RunLease lease, BooleanSupplier active) {
    return readOnlyToolkit(lease, active, () -> false);
  }

  /**
   * 构造仅包含只读 {@code read_doc} 的工具箱并透传视觉能力，供并行只读子 Agent 复用。
   *
   * @param lease 当前运行可信租约
   * @param active 取消与活跃状态检查回调
   * @param visionSupported 当前会话模型是否支持图片输入
   * @return 仅含 read_doc 的 Toolkit
   */
  public Toolkit readOnlyToolkit(
      RunLease lease, BooleanSupplier active, BooleanSupplier visionSupported) {
    Toolkit toolkit = new Toolkit();
    registerReadDoc(toolkit, lease, active, visionSupported);
    return toolkit;
  }

  private void registerReadDoc(
      Toolkit toolkit, RunLease lease, BooleanSupplier active, BooleanSupplier visionSupported) {
    ToolBase.Builder def = DocumentReadHandler.definition();
    toolkit.registerTool(
        new ToolBase(def) {
          @Override
          public Mono<ToolResultBlock> callAsync(ToolCallParam param) {
            return Mono.fromCallable(
                    () -> {
                      authorize(lease, active);
                      AssetApi assetApi = assets == null ? null : assets.getIfAvailable();
                      boolean allowVision =
                          visionSupported != null && visionSupported.getAsBoolean();
                      ToolResultBlock result =
                          DocumentReadHandler.execute(
                              knowledge, documentReads, assetApi, lease, allowVision, param);
                      authorize(lease, active);
                      return result;
                    })
                .subscribeOn(agentBlockingScheduler);
          }
        });
  }

  private void registerWriteDoc(
      Toolkit toolkit,
      RunLease lease,
      BooleanSupplier active,
      ApprovalMode approvalMode,
      DocumentDraftRequest draftScope,
      SandboxFiles sandbox) {
    Map<String, Object> properties = new LinkedHashMap<>();
    properties.put(FIELD_TITLE, ToolSchemas.described(ToolSchemas.stringRange(1, 200), "新文章标题"));
    properties.put(
        FIELD_MARKDOWN,
        ToolSchemas.described(
            ToolSchemas.string(),
            "完整 Markdown 正文（支持 Mermaid、dontskb-chart/metrics/timeline/tabs/mindmap、outputs/ 图片及 dontskb-diagram/html 嵌入）"));
    if (sandbox != null) {
      properties.put(
          FIELD_SANDBOX_PATH,
          ToolSchemas.described(ToolSchemas.string(), "可选：从沙箱工作区 Markdown 文件读取正文（与 markdown 二选一）"));
    }
    ToolBase.Builder def =
        ToolBase.builder()
            .name(AgentToolNames.WRITE_DOC)
            .description(
                "一步创建知识库文章：自动转换材料引用与工作区图片、校验 Mermaid/富块；Bypass 模式直接落盘，Default 模式冻结审批提案并挂起。")
            .readOnly(false)
            .concurrencySafe(false)
            .inputSchema(ToolSchemas.object(properties, List.of(FIELD_TITLE)));
    toolkit.registerTool(
        new ToolBase(def) {
          @Override
          public Mono<ToolResultBlock> callAsync(ToolCallParam param) {
            return Mono.fromCallable(
                    () -> executeWriteDoc(lease, active, approvalMode, draftScope, sandbox, param))
                .subscribeOn(agentBlockingScheduler);
          }
        });
  }

  private void registerEditDoc(
      Toolkit toolkit,
      RunLease lease,
      BooleanSupplier active,
      ApprovalMode approvalMode,
      DocumentDraftRequest draftScope,
      SandboxFiles sandbox) {
    Map<String, Object> opProps = new LinkedHashMap<>();
    opProps.put(
        FIELD_TYPE,
        ToolSchemas.stringEnum(
            List.of(
                "replace_text",
                "replace_block",
                "insert_after",
                "insert_before",
                "delete_block",
                "edit_table")));
    opProps.put(FIELD_BLOCK_ID, ToolSchemas.string());
    opProps.put(FIELD_BLOCK_IDS, ToolSchemas.array(ToolSchemas.string(), 64));
    opProps.put("afterBlockId", ToolSchemas.string());
    opProps.put("beforeBlockId", ToolSchemas.string());
    opProps.put(FIELD_PARENT_BLOCK_ID, ToolSchemas.string());
    opProps.put("oldText", ToolSchemas.string());
    opProps.put("newText", ToolSchemas.string());
    opProps.put(FIELD_MARKDOWN, ToolSchemas.string());
    if (sandbox != null) {
      opProps.put(FIELD_SANDBOX_PATH, ToolSchemas.string());
    }
    opProps.put("action", ToolSchemas.string());

    Map<String, Object> properties = new LinkedHashMap<>();
    properties.put(FIELD_DOCUMENT_ID, ToolSchemas.described(ToolSchemas.string(), "目标文章 ID"));
    properties.put(
        FIELD_BASE_REVISION,
        ToolSchemas.described(ToolSchemas.integerMin(1), "已用 read_doc 读取的当前修订号"));
    properties.put(FIELD_TITLE, ToolSchemas.described(ToolSchemas.stringRange(1, 200), "可选新标题"));
    properties.put(
        FIELD_OPERATIONS,
        ToolSchemas.described(
            ToolSchemas.arrayRange(
                ToolSchemas.openObjectWithProperties(opProps, List.of(FIELD_TYPE)), 1, 64),
            "有序局部编辑操作列表（replace_text/replace_block/insert_after/insert_before/delete_block/edit_table）"));

    ToolBase.Builder def =
        ToolBase.builder()
            .name(AgentToolNames.EDIT_DOC)
            .description(
                "按 baseRevision 局部编辑已有知识文章（精确文本替换、块替换、前后插入、删除块或表格编辑），保留未改动块 ID；Bypass 直写，Default 挂起审批。")
            .readOnly(false)
            .concurrencySafe(false)
            .inputSchema(
                ToolSchemas.object(
                    properties, List.of(FIELD_DOCUMENT_ID, FIELD_BASE_REVISION, FIELD_OPERATIONS)));
    toolkit.registerTool(
        new ToolBase(def) {
          @Override
          public Mono<ToolResultBlock> callAsync(ToolCallParam param) {
            return Mono.fromCallable(
                    () -> executeEditDoc(lease, active, approvalMode, draftScope, sandbox, param))
                .subscribeOn(agentBlockingScheduler);
          }
        });
  }

  private ToolResultBlock executeWriteDoc(
      RunLease lease,
      BooleanSupplier active,
      ApprovalMode approvalMode,
      DocumentDraftRequest draftScope,
      SandboxFiles sandbox,
      ToolCallParam param) {
    authorize(lease, active);
    String callId = param.getToolUseBlock().getId();
    Map<String, Object> input = param.getInput() == null ? Map.of() : param.getInput();
    DocumentWriteCommand command =
        DocumentWriteCommand.builder()
            .title(optionalString(input, FIELD_TITLE))
            .markdown(optionalString(input, FIELD_MARKDOWN))
            .sandboxPath(optionalString(input, FIELD_SANDBOX_PATH))
            .draftScope(draftScope)
            .build();
    DocumentWriteResult result = authoring.write(lease, callId, command, approvalMode, sandbox);
    return toWriteToolResult(lease, callId, AgentToolNames.WRITE_DOC, result);
  }

  private ToolResultBlock executeEditDoc(
      RunLease lease,
      BooleanSupplier active,
      ApprovalMode approvalMode,
      DocumentDraftRequest draftScope,
      SandboxFiles sandbox,
      ToolCallParam param) {
    authorize(lease, active);
    String callId = param.getToolUseBlock().getId();
    Map<String, Object> input = param.getInput() == null ? Map.of() : param.getInput();
    String documentId = optionalString(input, FIELD_DOCUMENT_ID);
    long baseRevision = optionalLong(input, FIELD_BASE_REVISION, -1L);
    List<DocumentEditOp> ops;
    try {
      ops = parseEditOperations(input.get(FIELD_OPERATIONS));
    } catch (IllegalArgumentException invalid) {
      return errorBlock(
          callId, AgentToolNames.EDIT_DOC, CODE_INVALID_ARGUMENT, invalid.getMessage());
    }
    DocumentEditCommand command =
        DocumentEditCommand.builder()
            .documentId(documentId)
            .baseRevision(baseRevision)
            .title(optionalString(input, FIELD_TITLE))
            .operations(ops)
            .draftScope(draftScope)
            .build();
    DocumentWriteResult result = authoring.edit(lease, callId, command, approvalMode, sandbox);
    return toWriteToolResult(lease, callId, AgentToolNames.EDIT_DOC, result);
  }

  private ToolResultBlock toWriteToolResult(
      RunLease lease, String callId, String toolName, DocumentWriteResult result) {
    return switch (result) {
      case DocumentWriteResult.Applied applied -> {
        String handle =
            documentReads == null
                ? null
                : documentReads.record(
                    lease, applied.documentId(), applied.title(), applied.revision());
        Map<String, Object> body = new LinkedHashMap<>();
        body.put(FIELD_STATUS, "applied");
        if (StringUtils.isNotBlank(handle)) {
          body.put("handle", handle);
          body.put("refLink", MaterialCitationCanonicalizer.REF_SCHEME + handle);
        }
        body.put(FIELD_DOCUMENT_ID, applied.documentId());
        body.put("revision", applied.revision());
        body.put(FIELD_TITLE, applied.title());
        body.put("changedBlocks", applied.changedBlockIds());
        if (!applied.warnings().isEmpty()) {
          body.put("warnings", applied.warnings());
        }
        yield ToolResultBlock.text(JsonUtils.toJson(body))
            .withState(ToolResultState.SUCCESS)
            .withIdAndName(callId, toolName);
      }
      case DocumentWriteResult.PendingProposal ignored ->
          throw new ToolSuspendException(SUSPEND_REASON);
      case DocumentWriteResult.Rejected rejected -> {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put(FIELD_STATUS, "error");
        body.put("code", rejected.code());
        body.put("message", rejected.message());
        if (rejected.currentRevision() != null) {
          body.put("currentRevision", rejected.currentRevision());
        }
        if (!rejected.details().isEmpty()) {
          body.put("details", rejected.details());
        }
        if (!rejected.warnings().isEmpty()) {
          body.put("warnings", rejected.warnings());
        }
        yield ToolResultBlock.text(JsonUtils.toJson(body))
            .withState(ToolResultState.ERROR)
            .withIdAndName(callId, toolName);
      }
    };
  }

  @SuppressWarnings("unchecked")
  private static List<DocumentEditOp> parseEditOperations(Object raw) {
    if (!(raw instanceof List<?> list) || list.isEmpty()) {
      throw new IllegalArgumentException("operations 必须为非空数组。");
    }
    List<DocumentEditOp> ops = new ArrayList<>(list.size());
    for (int i = 0; i < list.size(); i++) {
      if (!(list.get(i) instanceof Map<?, ?> rawMap)) {
        throw new IllegalArgumentException("operations[" + i + "] 必须为对象。");
      }
      Map<String, Object> map = (Map<String, Object>) rawMap;
      String type = optionalString(map, FIELD_TYPE);
      if (StringUtils.isBlank(type)) {
        throw new IllegalArgumentException("operations[" + i + "] 缺少 type。");
      }
      ops.add(
          switch (type.strip()) {
            case "replace_text" ->
                new DocumentEditOp.ReplaceText(
                    optionalString(map, FIELD_BLOCK_ID),
                    optionalString(map, "oldText"),
                    optionalString(map, "newText"));
            case "replace_block" ->
                new DocumentEditOp.ReplaceBlock(
                    optionalString(map, FIELD_BLOCK_ID),
                    optionalString(map, FIELD_MARKDOWN),
                    optionalString(map, FIELD_SANDBOX_PATH));
            case "insert_after" ->
                new DocumentEditOp.InsertAfter(
                    optionalString(map, "afterBlockId"),
                    optionalString(map, FIELD_PARENT_BLOCK_ID),
                    optionalString(map, FIELD_MARKDOWN),
                    optionalString(map, FIELD_SANDBOX_PATH));
            case "insert_before" ->
                new DocumentEditOp.InsertBefore(
                    optionalString(map, "beforeBlockId"),
                    optionalString(map, FIELD_PARENT_BLOCK_ID),
                    optionalString(map, FIELD_MARKDOWN),
                    optionalString(map, FIELD_SANDBOX_PATH));
            case "delete_block" -> new DocumentEditOp.DeleteBlock(parseDeleteBlockIds(map));
            case "edit_table" ->
                new DocumentEditOp.EditTable(optionalString(map, FIELD_BLOCK_ID), map);
            default -> throw new IllegalArgumentException("不支持的操作类型：" + type);
          });
    }
    return List.copyOf(ops);
  }

  private static List<String> parseDeleteBlockIds(Map<String, Object> map) {
    List<String> ids = new ArrayList<>();
    String single = optionalString(map, FIELD_BLOCK_ID);
    if (StringUtils.isNotBlank(single)) {
      ids.add(single.strip());
    }
    if (map.get(FIELD_BLOCK_IDS) instanceof List<?> list) {
      for (Object item : list) {
        if (item instanceof String text && !text.isBlank()) {
          ids.add(text.strip());
        }
      }
    }
    return List.copyOf(ids);
  }

  private void authorize(RunLease lease, BooleanSupplier active) {
    if (!active.getAsBoolean()) {
      throw new CancellationException();
    }
    fence.fenced(lease, () -> true);
  }

  private static ToolResultBlock errorBlock(
      String callId, String toolName, String code, String message) {
    String json = JsonUtils.toJson(Map.of(FIELD_STATUS, "error", "code", code, "message", message));
    return ToolResultBlock.text(json)
        .withState(ToolResultState.ERROR)
        .withIdAndName(callId, toolName);
  }

  private static String optionalString(Map<String, Object> map, String key) {
    Object val = map.get(key);
    return val instanceof String text ? text : null;
  }

  private static long optionalLong(Map<String, Object> map, String key, long defaultValue) {
    Object val = map.get(key);
    return val instanceof Number num ? num.longValue() : defaultValue;
  }
}
