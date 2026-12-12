package com.donts.backend.agent.infrastructure.engine.contentedit;

import com.donts.backend.agent.application.content.DocumentAuthoringService;
import com.donts.backend.agent.application.content.dto.DocumentEditCommand;
import com.donts.backend.agent.application.content.dto.DocumentEditOp;
import com.donts.backend.agent.application.content.dto.DocumentWriteCommand;
import com.donts.backend.agent.application.content.dto.DocumentWriteResult;
import com.donts.backend.agent.application.conversation.ConversationDocumentReads;
import com.donts.backend.agent.application.conversation.MaterialCitationCanonicalizer;
import com.donts.backend.agent.application.conversation.dto.DocumentDraftRequest;
import com.donts.backend.agent.application.execution.tool.ToolInputSchema;
import com.donts.backend.agent.application.execution.tool.ToolSchemas;
import com.donts.backend.agent.application.sandbox.port.SandboxFiles;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.domain.task.model.ApprovalMode;
import com.donts.backend.agent.infrastructure.engine.NativeToolFailure;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.KnowledgeApi;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolResultState;
import io.agentscope.core.tool.ToolBase;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.ToolSuspendException;
import io.agentscope.core.tool.Toolkit;
import java.math.BigDecimal;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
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

  /** 字段常量：结果状态字段。 */
  private static final String FIELD_STATUS = "status";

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
    properties.put(FIELD_TITLE, ToolSchemas.stringRange(1, 200));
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
            .description("创建知识库文章，自动转换引用与工作区图片。Default 等待审批，Bypass 直写。")
            .readOnly(false)
            .concurrencySafe(false)
            .inputSchema(
                ToolSchemas.object(
                    properties,
                    sandbox == null ? List.of(FIELD_TITLE, FIELD_MARKDOWN) : List.of(FIELD_TITLE)));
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
    DocumentOperationSchema operations = new DocumentOperationSchema(sandbox != null);
    Map<String, Object> properties = new LinkedHashMap<>();
    properties.put(FIELD_DOCUMENT_ID, DocumentLocator.schema());
    properties.put(
        FIELD_BASE_REVISION,
        ToolSchemas.described(ToolSchemas.integerMin(1), "已用 read_doc 读取的当前修订号"));
    properties.put(FIELD_TITLE, ToolSchemas.stringRange(1, 200));
    properties.put(
        FIELD_OPERATIONS,
        ToolSchemas.described(
            operations.schema(),
            "按顺序编辑。只改标题传 []。insert_after 追加到容器末尾用 parentBlockId，追加到文末用 appendToEnd=true。"));

    ToolBase.Builder def =
        ToolBase.builder()
            .name(AgentToolNames.EDIT_DOC)
            .description("局部编辑已有文章，保留未改动块 ID。Default 等待审批，Bypass 直写。")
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
                    () ->
                        executeEditDoc(
                            lease, active, approvalMode, draftScope, sandbox, operations, param))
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
    try {
      Set<String> fields =
          sandbox == null
              ? Set.of(FIELD_TITLE, FIELD_MARKDOWN)
              : Set.of(FIELD_TITLE, FIELD_MARKDOWN, FIELD_SANDBOX_PATH);
      if (!fields.containsAll(input.keySet())
          || input.containsKey(FIELD_MARKDOWN) == input.containsKey(FIELD_SANDBOX_PATH)) {
        throw new IllegalArgumentException("请提供标题和唯一的正文来源，允许字段为 " + fields);
      }
      for (String key : input.keySet()) {
        ToolInputSchema.text(input, key);
      }
      if (!input.containsKey(FIELD_TITLE)) {
        throw new IllegalArgumentException("缺少 title");
      }
    } catch (IllegalArgumentException invalid) {
      return NativeToolFailure.ERROR.result(
          callId, AgentToolNames.WRITE_DOC, CODE_INVALID_ARGUMENT, invalid.getMessage());
    }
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
      DocumentOperationSchema operations,
      ToolCallParam param) {
    authorize(lease, active);
    String callId = param.getToolUseBlock().getId();
    Map<String, Object> input = param.getInput() == null ? Map.of() : param.getInput();
    String documentId;
    long baseRevision;
    List<DocumentEditOp> ops;
    try {
      if (!Set.of(FIELD_DOCUMENT_ID, FIELD_BASE_REVISION, FIELD_TITLE, FIELD_OPERATIONS)
          .containsAll(input.keySet())) {
        throw new IllegalArgumentException("只允许 documentId、baseRevision、title 和 operations。");
      }
      documentId = ToolInputSchema.text(input, FIELD_DOCUMENT_ID);
      if (documentId == null) {
        throw new IllegalArgumentException("请指定 documentId。");
      }
      baseRevision = revision(input.get(FIELD_BASE_REVISION));
      ops =
          operations.parse(
              input.get(FIELD_OPERATIONS), ToolInputSchema.text(input, FIELD_TITLE) != null);
    } catch (IllegalArgumentException invalid) {
      return NativeToolFailure.ERROR.result(
          callId, AgentToolNames.EDIT_DOC, CODE_INVALID_ARGUMENT, invalid.getMessage());
    }
    DocumentLocator target = DocumentLocator.resolve(documentReads, lease, documentId);
    if (target == null) {
      return DocumentLocator.unknown(callId, AgentToolNames.EDIT_DOC);
    }
    if (!target.matchesRevision(baseRevision)) {
      return DocumentLocator.conflict(callId, AgentToolNames.EDIT_DOC);
    }
    DocumentEditCommand command =
        DocumentEditCommand.builder()
            .documentId(target.documentId())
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
        if (applied.edit() == null) {
          body.put(FIELD_TITLE, applied.title());
        } else {
          body.put("edit", applied.edit());
        }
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
        if (rejected.currentRevision() != null) {
          body.put("currentRevision", rejected.currentRevision());
        }
        if (!rejected.details().isEmpty()) {
          body.put("details", rejected.details());
        }
        if (!rejected.warnings().isEmpty()) {
          body.put("warnings", rejected.warnings());
        }
        yield NativeToolFailure.ERROR.result(
            callId, toolName, rejected.code(), rejected.message(), body);
      }
    };
  }

  private void authorize(RunLease lease, BooleanSupplier active) {
    if (!active.getAsBoolean()) {
      throw new CancellationException();
    }
    fence.fenced(lease, () -> true);
  }

  private static String optionalString(Map<String, Object> map, String key) {
    Object val = map.get(key);
    return val instanceof String text ? text : null;
  }

  private static long revision(Object value) {
    if (value instanceof Number number) {
      try {
        long revision = new BigDecimal(number.toString()).longValueExact();
        if (revision > 0) {
          return revision;
        }
      } catch (ArithmeticException | NumberFormatException invalid) {
        // 仅返回约束，避免回显原始参数。
      }
    }
    throw new IllegalArgumentException("baseRevision 必须是正整数。");
  }
}
