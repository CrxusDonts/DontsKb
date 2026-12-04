package com.donts.backend.agent.application.content;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.approval.EditSegments;
import com.donts.backend.agent.application.approval.dto.CreateProposalContent;
import com.donts.backend.agent.application.approval.dto.EditProposalContent;
import com.donts.backend.agent.application.approval.dto.EditSegment;
import com.donts.backend.agent.application.approval.dto.OperationReceipt;
import com.donts.backend.agent.application.approval.dto.ProposalStatus;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.content.artifact.ArtifactReferences;
import com.donts.backend.agent.application.content.artifact.DocumentArtifacts;
import com.donts.backend.agent.application.content.artifact.dto.ArtifactSourceException;
import com.donts.backend.agent.application.content.artifact.dto.DocumentArtifact;
import com.donts.backend.agent.application.content.dto.CandidateCommand;
import com.donts.backend.agent.application.content.dto.CandidateIssueCode;
import com.donts.backend.agent.application.content.dto.CandidateMode;
import com.donts.backend.agent.application.content.dto.CandidatePayload;
import com.donts.backend.agent.application.conversation.dto.DocumentDraftRequest;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.KnowledgeDraftApi;
import com.donts.backend.knowledge.api.KnowledgeEditApi;
import com.donts.backend.knowledge.api.draft.DraftIssue;
import com.donts.backend.knowledge.api.draft.DraftOperations;
import com.donts.backend.knowledge.api.draft.DraftResult;
import com.donts.backend.knowledge.api.edit.ContentEditOperation;
import com.donts.backend.knowledge.api.edit.ContentEditPlan;
import com.donts.backend.knowledge.api.edit.ContentEditPreview;
import com.donts.backend.knowledge.api.edit.MarkdownWarning;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import lombok.RequiredArgsConstructor;

/** 负责文档候选的编辑边界校验、草稿范围约束与无业务写编译预览。 */
@RequiredArgsConstructor
class CandidateCompiler {
  /** 已读修订诊断路径指针。 */
  private static final String POINTER_BASE_REVISION = "/baseRevision";

  /** 标题字段诊断路径指针。 */
  private static final String POINTER_TITLE = "/title";

  /** 编辑操作字段诊断路径指针。 */
  private static final String POINTER_OPERATIONS = "/operations";

  /** 修订变化的固定修复指引。 */
  private static final String REVISION_CHANGED = "文章已变化，请重读后重新准备。";

  /** 知识模块公开的原生草稿准备和规则入口。 */
  private final KnowledgeDraftApi drafts;

  /** Markdown 投影等知识公开能力。 */
  private final KnowledgeApi knowledge;

  /** 正式无写预览和修订检查。 */
  private final KnowledgeEditApi edits;

  /** 已有产品提案冻结和正式确认入口。 */
  private final ApprovalService approvals;

  /** 当前目标已核实作品。 */
  private final DocumentArtifacts artifacts;

  /**
   * 当前候选可使用的正式修订及阻止重复写入的原因。
   *
   * @param savedRevision 同篇前段已提交的修订
   * @param issue 阻止本段提交的原因
   */
  record SegmentBoundary(Long savedRevision, DraftIssue issue) {}

  /**
   * 应用内部的一次无业务写编译结果。
   *
   * @param payload 冻结的完整原生批准输入
   * @param issues 可定位且有界的诊断
   * @param warnings 格式转换限制与告警
   */
  record Prepared(String payload, List<DraftIssue> issues, List<MarkdownWarning> warnings) {}

  /** 将沙箱或内联 Markdown 片段编译为原生块 JSON 节点列表（用于拼接作品占位或编辑插入）。 */
  @SuppressWarnings("unchecked")
  List<Map<String, Object>> parseMarkdownNodes(String markdown) {
    if (markdown == null || markdown.isBlank()) {
      return List.of();
    }
    KnowledgeApi.MarkdownConversion converted = knowledge.parseMarkdown(markdown, List.of());
    Map<String, Object> doc =
        JsonUtils.fromJson(JsonUtils.toJson(converted.content().editor()), Map.class);
    Object content = doc.get("content");
    if (!(content instanceof List<?> list)) {
      return List.of();
    }
    List<Map<String, Object>> result = new ArrayList<>(list.size());
    for (Object item : list) {
      if (item instanceof Map<?, ?> map) {
        result.add((Map<String, Object>) map);
      }
    }
    return List.copyOf(result);
  }

  SegmentBoundary editBoundary(RunLease lease, CandidateCommand command) {
    if (command.mode() != CandidateMode.EDIT) {
      return new SegmentBoundary(null, null);
    }
    List<ProposalSummary> proposals =
        approvals.editProposals(lease).stream()
            .filter(p -> Objects.equals(command.documentId(), p.targetId()))
            .toList();
    if (proposals.stream().anyMatch(p -> ProposalStatus.fromCode(p.status()).isUnresolved())) {
      return new SegmentBoundary(
          null,
          new DraftIssue(
              "edit_awaiting_decision", "/documentId", "已有待确认的编辑，须先核对原审批结果。", null, Map.of()));
    }
    OperationReceipt previous =
        EditSegments.saved(proposals, lease.goalRevision()).stream()
            .map(ProposalSummary::receipt)
            .filter(r -> r.segment() != null)
            .max(Comparator.comparingLong(OperationReceipt::revision))
            .orElse(null);
    EditSegment segment = command.segment();
    int expected = previous == null ? 1 : previous.segment().ordinal() + 1;
    if (previous != null && (segment == null || previous.segment().next() == null)
        || segment != null && segment.ordinal() != expected) {
      return new SegmentBoundary(
          null,
          new DraftIssue(
              "edit_segment_conflict",
              "/segment",
              "核对已保存段的回执。已保存的段不可重复编辑，后续段须按顺序提交。",
              null,
              Map.of("nextOrdinal", expected)));
    }
    return new SegmentBoundary(previous == null ? null : previous.revision(), null);
  }

  static void requireDraftTarget(
      DocumentDraftRequest draft, CandidateCommand command, Long authorizedRevision) {
    if (draft == null) {
      return;
    }
    if (DocumentDraftRequest.CREATE.equals(draft.kind())) {
      if (command.mode() != CandidateMode.CREATE) {
        throw new BusinessException(ErrorCode.AGENT_DOCUMENT_DRAFT_SCOPE);
      }
      return;
    }
    if (command.mode() != CandidateMode.EDIT
        || !draft.documentId().equals(command.documentId())
        || !Objects.equals(
            authorizedRevision == null ? draft.baseRevision() : authorizedRevision,
            command.baseRevision())
        || command.title() != null) {
      throw new BusinessException(ErrorCode.AGENT_DOCUMENT_DRAFT_SCOPE);
    }
  }

  Prepared compile(
      RunLease lease, String operation, CandidateCommand command, DocumentDraftRequest draft) {
    try {
      return compileContent(lease, operation, command, draft);
    } catch (ArtifactSourceException failure) {
      return new Prepared(null, List.of(failure.getIssue()), List.of());
    }
  }

  private Prepared compileContent(
      RunLease lease, String operation, CandidateCommand command, DocumentDraftRequest draft) {
    Set<String> references =
        ArtifactReferences.ids(
            command.mode() == CandidateMode.CREATE ? command.body() : command.operations());
    List<DocumentArtifact> proofs =
        artifacts.ready(lease).stream().filter(a -> references.contains(a.id())).toList();

    if (command.title() != null
        && (command.title().codePointCount(0, command.title().length()) > 200
            || command.title().codePoints().anyMatch(Character::isISOControl))) {
      return issue(CandidateIssueCode.TITLE_INVALID, POINTER_TITLE, "标题最多200码点且不含控制符。");
    }
    if (command.mode() == CandidateMode.CREATE) {
      return compileCreate(lease, operation, command, proofs);
    }
    if (command.baseRevision() == null || command.baseRevision() < 1) {
      return issue(CandidateIssueCode.INVALID_ARGUMENT, POINTER_BASE_REVISION, "修改必须提供已读取的正修订号。");
    }
    KnowledgeApi.DocumentSnapshot source =
        knowledge.readSnapshot(lease.ownerId(), command.documentId());
    if (source.revision() != command.baseRevision()) {
      return issue(CandidateIssueCode.REVISION_CONFLICT, POINTER_BASE_REVISION, REVISION_CHANGED);
    }
    Object resolvedOperations =
        ArtifactReferences.edits(command.operations(), proofs, source.id(), source.content());
    DraftOperations operations =
        proofs.isEmpty()
            ? drafts.operations(lease.ownerId(), operation, resolvedOperations, source.content())
            : drafts.operationsExpanded(
                lease.ownerId(), operation, resolvedOperations, source.content());
    if (!operations.issues().isEmpty()) {
      return new Prepared(null, operations.issues(), operations.warnings());
    }
    if (draft != null
        && operations.operations().stream()
            .anyMatch(edit -> !(edit instanceof ContentEditOperation.Insert))) {
      return issue(
          CandidateIssueCode.INVALID_ARGUMENT, POINTER_OPERATIONS, "本任务只插入内容。原文、标题和已有块需要保留。");
    }
    ContentEditPlan plan =
        new ContentEditPlan(
            operation, command.baseRevision(), command.title(), operations.operations());
    try {
      KnowledgeEditApi.PreparedEdit prepared =
          edits.preview(lease.ownerId(), command.documentId(), plan);
      if (!operations.warnings().isEmpty()) {
        List<MarkdownWarning> combined = new ArrayList<>(prepared.preview().warnings());
        combined.addAll(operations.warnings());
        ContentEditPreview preview =
            prepared.preview().toBuilder().warnings(combined.stream().distinct().toList()).build();
        prepared =
            new KnowledgeEditApi.PreparedEdit(prepared.before(), prepared.candidate(), preview);
      }
      List<DraftIssue> artifactIssues =
          CandidateArtifacts.check(
              prepared.before().content(), prepared.candidate().content(), proofs);
      if (!artifactIssues.isEmpty()) {
        return new Prepared(null, artifactIssues, prepared.preview().warnings());
      }
      EditProposalContent edit = new EditProposalContent(plan, prepared, command.segment());
      CandidatePayload payload =
          new CandidatePayload(prepared.candidate().content(), null, edit, proofs);
      return new Prepared(JsonUtils.toJson(payload), List.of(), prepared.preview().warnings());
    } catch (BusinessException failure) {
      if (failure.getCode() == ErrorCode.REVISION_CONFLICT) {
        return issue(CandidateIssueCode.REVISION_CONFLICT, POINTER_BASE_REVISION, REVISION_CHANGED);
      }
      if (failure.getCode() != ErrorCode.INVALID_INPUT
          && failure.getCode() != ErrorCode.PREVIEW_MISMATCH) {
        throw failure;
      }
      return issue(
          CandidateIssueCode.CONTENT_INVALID,
          POINTER_OPERATIONS,
          "操作不符合已读块、匹配次数、原生结构或资源声明，请检查真实原文。");
    }
  }

  private Prepared compileCreate(
      RunLease lease, String operation, CandidateCommand command, List<DocumentArtifact> proofs) {
    if (command.title() == null || command.title().isBlank()) {
      return issue(CandidateIssueCode.TITLE_INVALID, POINTER_TITLE, "新建标题不能为空。");
    }
    Object resolvedBody = ArtifactReferences.resolve(command.body(), proofs);
    DraftResult result =
        proofs.isEmpty()
            ? drafts.prepare(lease.ownerId(), operation, command.format(), resolvedBody)
            : drafts.prepareExpanded(lease.ownerId(), operation, command.format(), resolvedBody);
    if (!result.issues().isEmpty()) {
      return new Prepared(null, result.issues(), result.warnings());
    }
    List<DraftIssue> artifactIssues = CandidateArtifacts.check(null, result.content(), proofs);
    if (!artifactIssues.isEmpty()) {
      return new Prepared(null, artifactIssues, result.warnings());
    }
    KnowledgeApi.MarkdownText projection = knowledge.renderMarkdown(result.content());
    CreateProposalContent create =
        new CreateProposalContent(
            operation, command.title(), projection.markdown(), result.content());
    CandidatePayload payload = new CandidatePayload(result.content(), create, null, proofs);
    return new Prepared(JsonUtils.toJson(payload), List.of(), result.warnings());
  }

  private static Prepared issue(CandidateIssueCode code, String path, String message) {
    DraftIssue issue = new DraftIssue(code.getCode(), path, message, null, Map.of());
    return new Prepared(null, List.of(issue), List.of());
  }
}
