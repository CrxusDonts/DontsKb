package com.donts.backend.agent.application.content;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.approval.dto.CreateProposalContent;
import com.donts.backend.agent.application.approval.dto.EditProposalContent;
import com.donts.backend.agent.application.approval.dto.OperationReceipt;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.content.dto.DocumentEditCommand;
import com.donts.backend.agent.application.content.dto.DocumentEditOp;
import com.donts.backend.agent.application.content.dto.DocumentEditSummary;
import com.donts.backend.agent.application.content.dto.DocumentWriteCommand;
import com.donts.backend.agent.application.content.dto.DocumentWriteResult;
import com.donts.backend.agent.application.conversation.dto.DocumentDraftRequest;
import com.donts.backend.agent.application.sandbox.port.SandboxFiles;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.ApprovalMode;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.KnowledgeDraftApi;
import com.donts.backend.knowledge.api.KnowledgeEditApi;
import com.donts.backend.knowledge.api.edit.ContentEditPlan;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.springframework.stereotype.Service;

/**
 * 无状态文档直写与局部编辑编排服务（取代旧版 Candidate / Artifact 草稿状态机）：
 * 负责范围与修订检查、协调 {@link DocumentMarkdownCompiler} / {@link DocumentEditCompiler} /
 * {@link DocumentBlockValidator}，以及按 {@link ApprovalMode} 分流 Bypass 单事务直写与 Default 提案挂起。
 */
@Service
@RequiredArgsConstructor
public class DocumentAuthoringService {
  /** 错误码：修订冲突。 */
  private static final String CODE_REVISION_CONFLICT = "revision_conflict";

  /** 错误码：标题非法。 */
  private static final String CODE_TITLE_INVALID = "title_invalid";

  /** 错误码：草稿范围受限。 */
  private static final String CODE_DRAFT_SCOPE = "document_draft_scope";

  /** 修订冲突文案前缀。 */
  private static final String MSG_REVISION_CHANGED = "文章修订已变更为 r";

  /** 详情键：最新修订号。 */
  private static final String DETAIL_CURRENT_REVISION = "currentRevision";

  /** 知识库公开快照与 Markdown 渲染 API。 */
  private final KnowledgeApi knowledge;

  /** 知识库公开局部编辑预览 API。 */
  private final KnowledgeEditApi edits;

  /** 知识库公开语义表格操作编译 API。 */
  private final KnowledgeDraftApi drafts;

  /** 提案冻结、大载荷卸载与 Bypass 单事务自动应用服务。 */
  private final ApprovalService approvals;

  /** 运行租约围栏。 */
  private final TaskFence fence;

  /** Markdown 与媒资/嵌入编译组件。 */
  private final DocumentMarkdownCompiler markdownCompiler;

  /** 代码块（Mermaid 与受控富块）校验组件。 */
  private final DocumentBlockValidator blockValidator;

  /**
   * 无状态执行新建文档（{@code write_doc}）：编译校验后按 {@link ApprovalMode} 分流落盘或冻结提案。
   *
   * @param lease 当前运行可信租约
   * @param callId 工具调用标识
   * @param command 新建命令
   * @param mode 当前会话审批模式
   * @param sandbox 可选沙箱访问句柄（已发布产物优先零沙箱直读）
   * @return 封闭写入结果
   */
  public DocumentWriteResult write(
      RunLease lease,
      String callId,
      DocumentWriteCommand command,
      ApprovalMode mode,
      SandboxFiles sandbox) {
    try {
      validateDraftScopeForCreate(command.draftScope());
      String title = requireValidTitle(command.title());
      String operationId = deterministicUuid(lease, callId, "create");
      Set<String> warnings = new LinkedHashSet<>();
      String rawMarkdown =
          markdownCompiler.resolveInput(lease, command.markdown(), command.sandboxPath(), sandbox);
      DocumentContent content =
          markdownCompiler.compileDocument(lease, operationId, rawMarkdown, sandbox, warnings);
      blockValidator.validateIntroducedCodeBlocks(lease, content.editor(), sandbox, warnings);

      String renderedMarkdown = renderMarkdownSafe(content, rawMarkdown);
      CreateProposalContent proposalContent =
          new CreateProposalContent(operationId, title, renderedMarkdown, content);
      List<String> warningList = List.copyOf(warnings);

      if (mode == ApprovalMode.BYPASS) {
        OperationReceipt receipt =
            approvals.createAutoApprovedCreate(lease, callId, proposalContent);
        return DocumentWriteResult.Applied.builder()
            .documentId(receipt.targetId())
            .revision(receipt.revision())
            .title(title)
            .changedBlockIds(receipt.changedBlockIds())
            .warnings(warningList)
            .build();
      }
      ProposalSummary proposal =
          fence.fenced(lease, () -> approvals.freezeCreate(lease, callId, proposalContent));
      approvals.offloadProposal(lease, proposal);
      return new DocumentWriteResult.PendingProposal(
          proposal.id(), proposal.kind(), proposal.summary(), warningList);
    } catch (AuthoringRejection rejection) {
      return toRejected(rejection);
    }
  }

  /**
   * 无状态执行局部编辑文档（{@code edit_doc}）：校验修订、编译操作、校验新增块并按审批模式分流。
   *
   * @param lease 当前运行可信租约
   * @param callId 工具调用标识
   * @param command 编辑命令
   * @param mode 当前会话审批模式
   * @param sandbox 可选沙箱访问句柄
   * @return 封闭写入结果
   */
  public DocumentWriteResult edit(
      RunLease lease,
      String callId,
      DocumentEditCommand command,
      ApprovalMode mode,
      SandboxFiles sandbox) {
    try {
      validateDraftScopeForEdit(command.draftScope(), command);
      String documentId = requireNonBlank(command.documentId(), "documentId 不能为空。");
      if (command.baseRevision() < 1) {
        throw AuthoringRejection.of(
            AuthoringRejection.CODE_INVALID_ARGUMENT, "baseRevision 必须为正整数。");
      }
      String title = command.title() == null ? null : requireValidTitle(command.title());
      KnowledgeApi.DocumentSnapshot current = readDocumentSnapshot(lease.ownerId(), documentId);
      if (current.revision() != command.baseRevision()) {
        throw new AuthoringRejection(
            CODE_REVISION_CONFLICT,
            MSG_REVISION_CHANGED + current.revision() + "，请先用 read_doc 读取最新版本后重试。",
            current.revision(),
            Map.of(DETAIL_CURRENT_REVISION, current.revision()),
            List.of());
      }

      String operationId = deterministicUuid(lease, callId, "edit:" + documentId);
      Set<String> warnings = new LinkedHashSet<>();
      EditProposalContent editProposal =
          buildEditProposal(
              lease, operationId, current, command.operations(), title, sandbox, warnings);
      List<String> warningList = List.copyOf(warnings);

      if (mode == ApprovalMode.BYPASS) {
        Optional<OperationReceipt> applied =
            approvals.createAutoApprovedEdit(lease, callId, documentId, editProposal);
        if (applied.isEmpty()) {
          KnowledgeApi.DocumentSnapshot latest = readDocumentSnapshot(lease.ownerId(), documentId);
          return new DocumentWriteResult.Rejected(
              CODE_REVISION_CONFLICT,
              MSG_REVISION_CHANGED + latest.revision() + "，未自动覆盖。",
              latest.revision(),
              Map.of(DETAIL_CURRENT_REVISION, latest.revision()),
              warningList);
        }
        OperationReceipt receipt = applied.get();
        KnowledgeEditApi.PreparedEdit prepared = editProposal.prepared();
        return DocumentWriteResult.Applied.builder()
            .documentId(receipt.targetId())
            .revision(receipt.revision())
            .title(prepared.candidate().title())
            .changedBlockIds(receipt.changedBlockIds())
            .warnings(warningList)
            .edit(DocumentEditSummary.verified(prepared, receipt))
            .build();
      }
      ProposalSummary proposal =
          fence.fenced(lease, () -> approvals.freezeEdit(lease, callId, documentId, editProposal));
      approvals.offloadProposal(lease, proposal);
      return new DocumentWriteResult.PendingProposal(
          proposal.id(), proposal.kind(), proposal.summary(), warningList);
    } catch (AuthoringRejection rejection) {
      return toRejected(rejection);
    }
  }

  /**
   * 供固定工作流（如 {@code CaptureArticleWorkflow}）复用的无状态新建提案编译入口。
   *
   * @param lease 当前运行可信租约
   * @param title 文档标题
   * @param markdown Markdown 正文
   * @param sandbox 可选沙箱访问句柄
   * @return 冻结后的新建提案内容
   */
  public CreateProposalContent compileCreateProposal(
      RunLease lease, String title, String markdown, SandboxFiles sandbox) {
    String validTitle = requireValidTitle(title);
    String operationId =
        deterministicUuid(
            lease, "workflow-create", validTitle + ":" + ContentDigests.sha256(markdown));
    Set<String> warnings = new LinkedHashSet<>();
    DocumentContent content =
        markdownCompiler.compileDocument(lease, operationId, markdown, sandbox, warnings);
    blockValidator.validateIntroducedCodeBlocks(lease, content.editor(), sandbox, warnings);
    String rendered = renderMarkdownSafe(content, markdown);
    return new CreateProposalContent(operationId, validTitle, rendered, content);
  }

  /**
   * 供固定工作流（如 {@code ArticleDiagramWorkflow}）复用的无状态编辑提案编译入口。
   *
   * @param lease 当前运行可信租约
   * @param documentId 目标文档标识
   * @param baseRevision 目标基准修订号
   * @param operations 局部编辑操作列表
   * @param title 可选新标题
   * @param sandbox 可选沙箱访问句柄
   * @return 冻结后的编辑提案内容
   */
  public EditProposalContent compileEditProposal(
      RunLease lease,
      String documentId,
      long baseRevision,
      List<DocumentEditOp> operations,
      String title,
      SandboxFiles sandbox) {
    KnowledgeApi.DocumentSnapshot current = readDocumentSnapshot(lease.ownerId(), documentId);
    if (current.revision() != baseRevision) {
      throw new AuthoringRejection(
          CODE_REVISION_CONFLICT,
          MSG_REVISION_CHANGED + current.revision() + "。",
          current.revision(),
          Map.of(DETAIL_CURRENT_REVISION, current.revision()),
          List.of());
    }
    String operationId = deterministicUuid(lease, "workflow-edit", documentId + ":" + baseRevision);
    Set<String> warnings = new LinkedHashSet<>();
    return buildEditProposal(lease, operationId, current, operations, title, sandbox, warnings);
  }

  private EditProposalContent buildEditProposal(
      RunLease lease,
      String operationId,
      KnowledgeApi.DocumentSnapshot current,
      List<DocumentEditOp> operations,
      String title,
      SandboxFiles sandbox,
      Set<String> warnings) {
    DocumentEditCompiler.CompiledEdits compiled;
    try {
      compiled =
          title != null && operations != null && operations.isEmpty()
              ? new DocumentEditCompiler.CompiledEdits(List.of(), List.of())
              : DocumentEditCompiler.compile(
                  lease.ownerId(),
                  operationId,
                  current.content(),
                  operations,
                  drafts,
                  (md, path) ->
                      markdownCompiler.compileFragment(
                          lease, operationId, md, path, sandbox, warnings));
    } catch (DocumentEditCompiler.CompileFailure failure) {
      throw new AuthoringRejection(
          failure.code(), failure.getMessage(), null, failure.details(), List.copyOf(warnings));
    }

    for (EditorNode node : compiled.introducedNodes()) {
      blockValidator.validateIntroducedCodeBlocks(lease, node, sandbox, warnings);
    }

    ContentEditPlan plan =
        new ContentEditPlan(operationId, current.revision(), title, compiled.operations());
    try {
      KnowledgeEditApi.PreparedEdit prepared = edits.preview(lease.ownerId(), current.id(), plan);
      return new EditProposalContent(plan, prepared);
    } catch (BusinessException failure) {
      if (failure.getCode() == ErrorCode.REVISION_CONFLICT) {
        KnowledgeApi.DocumentSnapshot latest = readDocumentSnapshot(lease.ownerId(), current.id());
        throw new AuthoringRejection(
            CODE_REVISION_CONFLICT,
            MSG_REVISION_CHANGED + latest.revision() + "。",
            latest.revision(),
            Map.of(DETAIL_CURRENT_REVISION, latest.revision()),
            List.copyOf(warnings));
      }
      if (failure.getCode() == ErrorCode.INVALID_INPUT
          || failure.getCode() == ErrorCode.PREVIEW_MISMATCH) {
        throw AuthoringRejection.of(
            AuthoringRejection.CODE_INVALID_ARGUMENT, "编辑操作不符合当前块结构或资源归属要求，请核对最新正文。");
      }
      throw failure;
    }
  }

  private KnowledgeApi.DocumentSnapshot readDocumentSnapshot(String ownerId, String documentId) {
    try {
      return knowledge.readSnapshot(ownerId, documentId);
    } catch (BusinessException failure) {
      if (failure.getCode() == ErrorCode.NOT_FOUND) {
        throw AuthoringRejection.of(
            DocumentEditCompiler.CODE_NOT_FOUND, "文档不存在或无权访问：" + documentId);
      }
      throw failure;
    }
  }

  private String renderMarkdownSafe(DocumentContent content, String fallback) {
    KnowledgeApi.MarkdownText rendered = knowledge.renderMarkdown(content);
    return rendered == null ? fallback : StringUtils.defaultIfBlank(rendered.markdown(), fallback);
  }

  private static DocumentWriteResult.Rejected toRejected(AuthoringRejection rejection) {
    return new DocumentWriteResult.Rejected(
        rejection.code(),
        rejection.getMessage(),
        rejection.currentRevision(),
        rejection.details(),
        rejection.warnings());
  }

  private static void validateDraftScopeForCreate(DocumentDraftRequest scope) {
    if (scope != null && !DocumentDraftRequest.CREATE.equals(scope.kind())) {
      throw AuthoringRejection.of(CODE_DRAFT_SCOPE, "当前任务限定为编辑已有文章，不能新建页面。");
    }
  }

  private static void validateDraftScopeForEdit(
      DocumentDraftRequest scope, DocumentEditCommand command) {
    if (scope == null) {
      return;
    }
    if (DocumentDraftRequest.CREATE.equals(scope.kind())
        || !scope.documentId().equals(command.documentId())
        || command.title() != null) {
      throw AuthoringRejection.of(CODE_DRAFT_SCOPE, "当前任务限定为增补指定文档正文，不可改标题或目标文章。");
    }
    boolean hasNonInsert =
        command.operations().stream()
            .anyMatch(
                op ->
                    !(op instanceof DocumentEditOp.InsertAfter)
                        && !(op instanceof DocumentEditOp.InsertBefore));
    if (hasNonInsert) {
      throw AuthoringRejection.of(CODE_DRAFT_SCOPE, "本任务仅允许向指定文章插入内容，原有块必须保留。");
    }
  }

  private static String requireValidTitle(String title) {
    if (title == null
        || title.isBlank()
        || title.codePointCount(0, title.length()) > 200
        || !StandardCharsets.UTF_8.newEncoder().canEncode(title)
        || title.codePoints().anyMatch(Character::isISOControl)) {
      throw AuthoringRejection.of(CODE_TITLE_INVALID, "标题需为 1–200 码点且不含控制字符。");
    }
    return title.strip();
  }

  private static String requireNonBlank(String value, String message) {
    if (value == null || value.isBlank()) {
      throw AuthoringRejection.of(AuthoringRejection.CODE_INVALID_ARGUMENT, message);
    }
    return value.strip();
  }

  private static String deterministicUuid(RunLease lease, String callId, String discriminator) {
    String seed =
        lease.ownerId()
            + ":"
            + lease.taskId()
            + ":"
            + lease.goalRevision()
            + ":"
            + callId
            + ":"
            + discriminator;
    return UUID.nameUUIDFromBytes(seed.getBytes(StandardCharsets.UTF_8)).toString();
  }
}
