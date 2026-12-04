package com.donts.backend.agent.application.content;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.approval.EditSegments;
import com.donts.backend.agent.application.approval.dto.*;
import com.donts.backend.agent.application.capability.port.CapabilityStore;
import com.donts.backend.agent.application.content.artifact.ArtifactReferences;
import com.donts.backend.agent.application.content.artifact.DocumentArtifacts;
import com.donts.backend.agent.application.content.artifact.dto.ArtifactSourceException;
import com.donts.backend.agent.application.content.artifact.dto.DocumentArtifact;
import com.donts.backend.agent.application.content.dto.*;
import com.donts.backend.agent.application.content.port.DocumentCandidateStore;
import com.donts.backend.agent.application.conversation.dto.DocumentDraftRequest;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowInput;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowSource;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowView;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.ExecutionLimits;
import com.donts.backend.common.error.*;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.*;
import com.donts.backend.knowledge.api.draft.*;
import com.donts.backend.knowledge.api.edit.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.*;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/**
 * 在当前任务租约事务中准备和修复文档候选；只有明确审批入口可将其冻结为强类型正式提案。
 */
@Component
@RequiredArgsConstructor
public class DocumentCandidates {
  /** 新建文档候选的固定目标槽位标识。 */
  private static final String TARGET_NEW = "new";

  /** 已读修订诊断路径指针。 */
  private static final String POINTER_BASE_REVISION = "/baseRevision";

  /** 候选标识诊断路径指针。 */
  private static final String POINTER_CANDIDATE_ID = "/candidateId";

  /** 标题字段诊断路径指针。 */
  private static final String POINTER_TITLE = "/title";

  /** 编辑操作字段诊断路径指针。 */
  private static final String POINTER_OPERATIONS = "/operations";

  /** 候选身份字段名。 */
  private static final String FIELD_CANDIDATE_ID = "candidateId";

  /** 候选期望版本字段名。 */
  private static final String FIELD_EXPECTED_VERSION = "expectedVersion";

  /** 候选当前版本字段名。 */
  private static final String FIELD_CANDIDATE_VERSION = "candidateVersion";

  /** 候选内容摘要字段名。 */
  private static final String FIELD_DIGEST = "digest";

  /** 修订变化的固定修复指引。 */
  private static final String REVISION_CHANGED = "文章已变化，请重读后重新准备。";

  /** 候选引用类型标识。 */
  private static final String KIND_CANDIDATE = "candidate";

  /** 默认单候选自动修复上限。 */
  private static final int DEFAULT_CANDIDATE_REPAIRS = 2;

  /** 默认单目标自动修复上限。 */
  private static final int DEFAULT_TARGET_REPAIRS = 6;

  /** 保存候选、工具调用和修复记录。 */
  private final DocumentCandidateStore store;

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

  /** 会话、租约与目标修订围栏。 */
  private final TaskFence tasks;

  /** 已冻结的用户文章操作。 */
  private final CapabilityStore capabilities;

  private static boolean canRevise(DocumentCandidate old, CandidateCommand command) {
    return command.candidateId() != null
        && command.expectedVersion() != null
        && command.expectedVersion() == old.version()
        && old.state() != CandidateState.STOPPED
        && old.state() != CandidateState.ABANDONED
        && old.state() != CandidateState.SUBMITTED;
  }

  private static String target(CandidateCommand command) {
    if (command.mode() == CandidateMode.CREATE) {
      return TARGET_NEW;
    }
    if (command.mode() != CandidateMode.EDIT || command.documentId() == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    try {
      return UUID.fromString(command.documentId()).toString();
    } catch (IllegalArgumentException invalid) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  private static CandidateView diagnostic(
      DocumentCandidate candidate, CandidateIssueCode code, String message) {
    DraftIssue issue =
        new DraftIssue(
            code.getCode(),
            POINTER_CANDIDATE_ID,
            message,
            null,
            Map.of(FIELD_CANDIDATE_VERSION, candidate.version()));
    CandidateState status =
        candidate.state() == CandidateState.STOPPED
            ? CandidateState.STOPPED
            : CandidateState.INVALID;
    return CandidateView.builder()
        .status(status.getCode())
        .candidateId(candidate.id())
        .candidateVersion(candidate.version())
        .baseRevision(candidate.view().baseRevision())
        .issues(List.of(issue))
        .warnings(List.of())
        .repairAttemptsRemaining(Math.max(0, 3 - candidate.attempts()))
        .build();
  }

  private static Object logicalInput(CandidateCommand command) {
    Map<?, ?> encoded = JsonUtils.fromJson(JsonUtils.toJson(command), Map.class);
    Map<String, Object> content = new LinkedHashMap<>();
    for (Map.Entry<?, ?> entry : encoded.entrySet()) {
      if (!Set.of(FIELD_CANDIDATE_ID, FIELD_EXPECTED_VERSION).contains(entry.getKey())) {
        content.put((String) entry.getKey(), entry.getValue());
      }
    }
    return content;
  }

  private static String hash(String body) {
    try {
      return HexFormat.of()
          .formatHex(
              MessageDigest.getInstance("SHA-256").digest(body.getBytes(StandardCharsets.UTF_8)));
    } catch (NoSuchAlgorithmException impossible) {
      throw new IllegalStateException(impossible);
    }
  }

  private static Prepared issue(CandidateIssueCode code, String path, String message) {
    DraftIssue issue = new DraftIssue(code.getCode(), path, message, null, Map.of());
    return new Prepared(null, List.of(issue), List.of());
  }

  /** 在围栏内按调用标识查询已记录的候选结果，供工具重放复用。 */
  public Optional<CandidateView> recorded(RunLease lease, String call) {
    return tasks.fenced(
        lease,
        () ->
            store
                .call(lease, call)
                .map(saved -> JsonUtils.fromJson(saved.result(), CandidateView.class)));
  }

  /** 使用默认修复预算准备或编译文档候选。 */
  public CandidateView prepare(RunLease lease, String call, CandidateCommand command) {
    return prepare(lease, call, command, null);
  }

  /** 在围栏内按给定修复预算编译并持久化文档候选。 */
  public CandidateView prepare(
      RunLease lease, String call, CandidateCommand command, ExecutionLimits limits) {
    return tasks.fenced(lease, () -> prepareLocked(lease, call, command, limits));
  }

  /** 将沙箱或内联 Markdown 片段编译为原生块 JSON 节点列表（用于拼接作品占位或编辑插入）。 */
  @SuppressWarnings("unchecked")
  public List<Map<String, Object>> parseMarkdownNodes(String markdown) {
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

  private static int candidateRepairs(ExecutionLimits limits) {
    return limits != null ? limits.candidateRepairs() : DEFAULT_CANDIDATE_REPAIRS;
  }

  private static int targetRepairs(ExecutionLimits limits) {
    return limits != null ? limits.targetRepairs() : DEFAULT_TARGET_REPAIRS;
  }

  /** 计算候选视图用于不透明引用校验的稳定摘要。 */
  public static String referenceDigest(CandidateView view) {
    return view.digest() == null ? hash(JsonUtils.toCanonicalJson(view)) : view.digest();
  }

  /** 按不透明引用和默认预算修订已有文档候选。 */
  public CandidateView revise(
      RunLease lease, String call, ModelReference reference, CandidateCommand replacement) {
    return revise(lease, call, reference, replacement, null);
  }

  /** 在围栏内按版本引用校验一致性，并避免相同错误输入重复空转消耗预算。 */
  public CandidateView revise(
      RunLease lease,
      String call,
      ModelReference reference,
      CandidateCommand replacement,
      ExecutionLimits limits) {
    return tasks.fenced(
        lease,
        () -> {
          // 1. 校验引用归属当前账号、任务、目标修订及 candidate 类型。
          if (!Objects.equals(reference.ownerId(), lease.ownerId())
              || !Objects.equals(reference.taskId(), lease.taskId())
              || reference.goalRevision() != lease.goalRevision()
              || !KIND_CANDIDATE.equals(reference.kind())) {
            throw new BusinessException(ErrorCode.NOT_FOUND);
          }
          DocumentCandidate current = require(lease, reference.objectId());
          DocumentCandidate old =
              current.version() == reference.version()
                  ? current
                  : store
                      .findVersion(lease, reference.objectId(), reference.version())
                      .orElseThrow(() -> new BusinessException(ErrorCode.OPERATION_CONFLICT));
          if (!referenceDigest(old.view()).equals(reference.digest())) {
            throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
          }
          CandidateMode mode =
              TARGET_NEW.equals(old.targetKey()) ? CandidateMode.CREATE : CandidateMode.EDIT;
          if (invalidReplacement(replacement, mode)) {
            throw new BusinessException(ErrorCode.INVALID_INPUT);
          }
          CandidateCommand command =
              CandidateCommand.builder()
                  .mode(mode)
                  .documentId(mode == CandidateMode.EDIT ? old.targetKey() : null)
                  .baseRevision(mode == CandidateMode.EDIT ? old.view().baseRevision() : null)
                  .title(replacement.title())
                  .format(replacement.format())
                  .body(replacement.body())
                  .operations(replacement.operations())
                  .segment(old.view().segment())
                  .candidateId(old.id())
                  .expectedVersion(old.version())
                  .build();
          String callHash = hash(JsonUtils.toCanonicalJson(command));
          Optional<CandidateView> replay = replayed(lease, call, callHash);
          if (replay.isPresent()) {
            return replay.get();
          }
          if (current.version() != reference.version()) {
            throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
          }
          // 2. 若提交与上一版 INVALID 完全一致的逻辑输入与诊断，直接复用原结果不重复扣减预算。
          if (old.state() == CandidateState.INVALID && old.errorHash() != null) {
            String sameError =
                hash(
                    JsonUtils.toCanonicalJson(
                        Map.of("input", logicalInput(command), "issues", old.view().issues())));
            if (old.errorHash().equals(sameError)) {
              record(lease, call, callHash, old.view());
              return old.view();
            }
          }
          return prepareLocked(lease, call, command, limits);
        });
  }

  private static boolean invalidReplacement(CandidateCommand replacement, CandidateMode mode) {
    return replacement.mode() != null && replacement.mode() != mode
        || replacement.documentId() != null
        || replacement.baseRevision() != null
        || replacement.candidateId() != null
        || replacement.expectedVersion() != null;
  }

  private CandidateView prepareLocked(
      RunLease lease, String call, CandidateCommand command, ExecutionLimits limits) {
    String hash = hash(JsonUtils.toCanonicalJson(command));
    Optional<CandidateView> replay = replayed(lease, call, hash);
    if (replay.isPresent()) {
      return replay.get();
    }
    DocumentDraftRequest draft =
        capabilities
            .find(lease.ownerId(), lease.taskId())
            .map(CapabilitySnapshot::documentDraft)
            .orElse(null);
    SegmentBoundary boundary = editBoundary(lease, command);
    if (boundary.issue() != null) {
      CandidateView result =
          CandidateView.builder()
              .status(CandidateState.INVALID.getCode())
              .issues(List.of(boundary.issue()))
              .warnings(List.of())
              .build();
      record(lease, call, hash, result);
      return result;
    }
    requireDraftTarget(draft, command, boundary.savedRevision());
    String target = target(command);
    Optional<DocumentCandidate> previous =
        command.candidateId() == null
            ? store.active(lease, target)
            : Optional.of(require(lease, command.candidateId()));
    if (previous.isPresent() && !previous.get().targetKey().equals(target)) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    DocumentCandidate old = previous.orElse(null);
    if (old != null && old.state() == CandidateState.READY && old.inputHash().equals(hash)) {
      record(lease, call, hash, old.view());
      return old.view();
    }
    if (old != null && !canRevise(old, command)) {
      CandidateView stopped =
          diagnostic(old, CandidateIssueCode.CANDIDATE_CONFLICT, "使用已有候选的当前版本；已提交或停止的候选不可原地更改。");
      record(lease, call, hash, stopped);
      return stopped;
    }
    if (old == null && command.expectedVersion() != null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    int maxCandidate = candidateRepairs(limits);
    int maxTarget = targetRepairs(limits);
    if (old != null && (old.attempts() - 1 >= maxCandidate || store.repairs(lease) >= maxTarget)) {
      CandidateView stopped =
          diagnostic(old, CandidateIssueCode.REPAIR_BUDGET_EXHAUSTED, "本目标自动修正预算已耗尽。");
      record(lease, call, hash, stopped);
      return stopped;
    }
    if (old != null) {
      store.reserveRepair(lease, maxTarget);
    }
    String id = old == null ? UUID.randomUUID().toString() : old.id();
    int version = old == null ? 1 : old.version() + 1;
    String operation =
        UUID.nameUUIDFromBytes((id + ":" + version).getBytes(StandardCharsets.UTF_8)).toString();
    Prepared prepared = compile(lease, operation, command, draft);
    CandidateSeed seed = new CandidateSeed(id, version, hash);
    return persistPrepared(lease, call, command, prepared, seed, maxCandidate, maxTarget);
  }

  private CandidateView persistPrepared(
      RunLease lease,
      String call,
      CandidateCommand command,
      Prepared prepared,
      CandidateSeed seed,
      int maxCandidate,
      int maxTarget) {
    String errorHash =
        prepared.issues().isEmpty()
            ? null
            : hash(
                JsonUtils.toCanonicalJson(
                    Map.of("input", logicalInput(command), "issues", prepared.issues())));
    CandidateState state =
        prepared.issues().isEmpty() ? CandidateState.READY : CandidateState.INVALID;
    CandidateView view =
        CandidateView.builder()
            .status(state.getCode())
            .segment(command.segment())
            .candidateId(seed.id())
            .candidateVersion(seed.version())
            .baseRevision(command.baseRevision() == null ? 0 : command.baseRevision())
            .digest(prepared.payload() == null ? null : hash(prepared.payload()))
            .issues(prepared.issues())
            .warnings(prepared.warnings())
            .repairAttemptsRemaining(
                Math.max(
                    0,
                    Math.min(
                        maxCandidate - (seed.version() - 1), maxTarget - store.repairs(lease))))
            .build();
    DocumentCandidate saved =
        DocumentCandidate.builder()
            .id(seed.id())
            .ownerId(lease.ownerId())
            .taskId(lease.taskId())
            .goalRevision(lease.goalRevision())
            .targetKey(target(command))
            .version(seed.version())
            .state(state)
            .inputHash(seed.hash())
            .errorHash(errorHash)
            .attempts(seed.version())
            .payload(prepared.payload())
            .view(view)
            .build();
    store.save(saved);
    record(lease, call, seed.hash(), view);
    return view;
  }

  private Optional<CandidateView> replayed(RunLease lease, String call, String hash) {
    Optional<CandidateCall> replay = store.call(lease, call);
    if (replay.isEmpty()) {
      return Optional.empty();
    }
    if (!replay.get().inputHash().equals(hash)) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    return Optional.of(JsonUtils.fromJson(replay.get().result(), CandidateView.class));
  }

  /** 当前候选可使用的正式修订及阻止重复写入的原因。
   * @param savedRevision 同篇前段已提交的修订
   * @param issue 阻止本段提交的原因
   */
  private record SegmentBoundary(Long savedRevision, DraftIssue issue) {}

  private SegmentBoundary editBoundary(RunLease lease, CandidateCommand command) {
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

  private static void requireDraftTarget(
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

  private Prepared compile(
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

  /** 读取候选某版本的错误指纹与诊断摘要，用于检测无进展循环。 */
  public CorrectionEvidence correctionEvidence(RunLease lease, String id, int version) {
    return tasks.fenced(
        lease,
        () -> {
          DocumentCandidate current = require(lease, id);
          DocumentCandidate candidate =
              current.version() == version
                  ? current
                  : store
                      .findVersion(lease, id, version)
                      .orElseThrow(() -> new BusinessException(ErrorCode.OPERATION_CONFLICT));
          if (candidate.errorHash() == null || candidate.view().issues().isEmpty()) {
            return null;
          }
          return new CorrectionEvidence(
              candidate.errorHash(), hash(JsonUtils.toCanonicalJson(candidate.view().issues())));
        });
  }

  /** 在围栏内按版本引用放弃未提交的文档候选。 */
  public CandidateView discard(
      RunLease lease, String call, ModelReference reference, String reason) {
    return tasks.fenced(
        lease,
        () -> {
          if (!Objects.equals(reference.ownerId(), lease.ownerId())
              || !Objects.equals(reference.taskId(), lease.taskId())
              || reference.goalRevision() != lease.goalRevision()
              || !KIND_CANDIDATE.equals(reference.kind())) {
            throw new BusinessException(ErrorCode.NOT_FOUND);
          }
          if (reason == null || reason.isBlank() || reason.length() > 1000) {
            throw new BusinessException(ErrorCode.INVALID_INPUT);
          }
          String fingerprint =
              hash(JsonUtils.toCanonicalJson(List.of("discard", reference.ref(), reason)));
          Optional<CandidateView> replay = replayed(lease, call, fingerprint);
          if (replay.isPresent()) {
            return replay.get();
          }
          DocumentCandidate current = require(lease, reference.objectId());
          if (current.version() != reference.version()
              || !referenceDigest(current.view()).equals(reference.digest())
              || current.state() == CandidateState.SUBMITTED
              || current.state() == CandidateState.ABANDONED) {
            throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
          }
          DocumentCandidate abandoned =
              current.toBuilder().state(CandidateState.ABANDONED).abandonReason(reason).build();
          store.save(abandoned);
          CandidateView result =
              current.view().toBuilder().status(CandidateState.ABANDONED.getCode()).build();
          record(lease, call, fingerprint, result);
          return result;
        });
  }

  /** 在无进展检测触发后将候选标记为 STOPPED。 */
  public CandidateView stopAfterNoProgress(RunLease lease, String id, int version) {
    return tasks.fenced(
        lease,
        () -> {
          DocumentCandidate candidate = require(lease, id);
          if (candidate.version() != version
              || candidate.state() != CandidateState.INVALID
                  && candidate.state() != CandidateState.STOPPED) {
            throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
          }
          if (candidate.state() != CandidateState.STOPPED) {
            DocumentCandidate stopped = candidate.toBuilder().state(CandidateState.STOPPED).build();
            store.save(stopped);
          }
          List<DraftIssue> issues = new ArrayList<>(candidate.view().issues());
          issues.add(new DraftIssue("no_progress", "/", "连续相同内容和诊断，已停止自动修正。", null, Map.of()));
          return candidate.view().toBuilder()
              .status(CandidateState.STOPPED.getCode())
              .issues(issues)
              .repairAttemptsRemaining(0)
              .build();
        });
  }

  /** 在围栏内检查指定版本候选的结构内容与关联提案。 */
  public CandidateInspection inspect(RunLease lease, String id, int version) {
    return tasks.fenced(
        lease,
        () -> {
          DocumentCandidate current = require(lease, id);
          DocumentCandidate candidate =
              current.version() == version
                  ? current
                  : store
                      .findVersion(lease, id, version)
                      .orElseThrow(() -> new BusinessException(ErrorCode.OPERATION_CONFLICT));
          CandidatePayload payload =
              candidate.payload() == null
                  ? null
                  : JsonUtils.fromJson(candidate.payload(), CandidatePayload.class);
          return new CandidateInspection(
              candidate.state().getCode(),
              candidate.view(),
              payload == null ? null : payload.content(),
              candidate.proposalId());
        });
  }

  /** 读取受租约和目标约束的精确历史版本，依据冻结载荷生成核对证据。 */
  public CandidateVerification verification(RunLease lease, String id, int version) {
    return tasks.fenced(
        lease,
        () -> {
          DocumentCandidate current = require(lease, id);
          DocumentCandidate candidate =
              current.version() == version
                  ? current
                  : store
                      .findVersion(lease, id, version)
                      .orElseThrow(() -> new BusinessException(ErrorCode.OPERATION_CONFLICT));
          CandidatePayload payload =
              candidate.payload() == null
                  ? null
                  : JsonUtils.fromJson(candidate.payload(), CandidatePayload.class);
          return CandidateVerifications.describe(payload);
        });
  }

  /** 将已就绪的精确版本候选冻结为正式文档审批提案，并在事务外按需卸载大载荷。 */
  public CandidateDecision request(
      RunLease lease, String call, String id, int version, String digest) {
    return request(lease, call, id, version, digest, null, null);
  }

  private CandidateDecision request(
      RunLease lease,
      String call,
      String id,
      int version,
      String digest,
      DocumentWorkflowSource workflow,
      PreparedWorkflowReview staged) {
    // 1. 围栏内校验候选版本、摘要、源文档修订与引用作品版本，再原子冻结为强类型提案。
    CandidateDecision decision =
        tasks.fenced(
            lease,
            () -> {
              Optional<DocumentCandidate> found = store.find(lease, id);
              if (found.isEmpty()) {
                DraftIssue issue =
                    new DraftIssue(
                        CandidateIssueCode.CANDIDATE_NOT_FOUND.getCode(),
                        POINTER_CANDIDATE_ID,
                        "当前目标下没有该候选；请检查本任务prepare/inspect返回的候选身份。",
                        null,
                        Map.of());
                CandidateView diagnostic =
                    invalidInput(
                        lease,
                        call,
                        Map.of(
                            FIELD_CANDIDATE_ID,
                            id,
                            FIELD_CANDIDATE_VERSION,
                            version,
                            FIELD_DIGEST,
                            Objects.toString(digest, "")),
                        issue);
                store.systemDecision(lease, call, JsonUtils.toJson(diagnostic));
                return new CandidateDecision(null, diagnostic);
              }
              DocumentCandidate candidate = found.get();
              if (candidate.version() != version
                  || !reviewable(lease, candidate, staged)
                  || digest == null
                  || !digest.equals(candidate.view().digest())) {
                CandidateView diagnostic =
                    diagnostic(
                        candidate,
                        CandidateIssueCode.CANDIDATE_NOT_READY,
                        "仅可请求批准当前READY版本及相同digest；先检查现有候选。");
                store.systemDecision(lease, call, JsonUtils.toJson(diagnostic));
                return new CandidateDecision(null, diagnostic);
              }
              CandidatePayload payload =
                  JsonUtils.fromJson(candidate.payload(), CandidatePayload.class);
              if (payload.edit() != null
                  && !edits.currentRevision(
                      lease.ownerId(),
                      payload.edit().prepared().before().id(),
                      payload.edit().plan().baseRevision())) {
                CandidateView diagnostic =
                    diagnostic(candidate, CandidateIssueCode.REVISION_CONFLICT, REVISION_CHANGED);
                store.systemDecision(lease, call, JsonUtils.toJson(diagnostic));
                return new CandidateDecision(null, diagnostic);
              }
              List<DocumentArtifact> ready = artifacts.ready(lease);
              if (payload.artifacts().stream()
                  .anyMatch(
                      a ->
                          ready.stream()
                              .noneMatch(
                                  current ->
                                      current.id().equals(a.id())
                                          && current.version() == a.version()
                                          && Objects.equals(
                                              current.sourceHash(), a.sourceHash())))) {
                CandidateView diagnostic =
                    diagnostic(
                        candidate,
                        CandidateIssueCode.ARTIFACT_VERSION_CHANGED,
                        "引用作品已变化，请重新准备并检查候选。");
                store.systemDecision(lease, call, JsonUtils.toJson(diagnostic));
                return new CandidateDecision(null, diagnostic);
              }
              ProposalSummary proposal;
              if (staged != null) {
                requireWorkflowScope(workflow, payload);
                String target =
                    payload.create() == null
                        ? candidate.targetKey()
                        : payload.create().operationId();
                proposal =
                    approvals.freezeWorkflow(
                        lease,
                        target,
                        proposalContent(payload, candidate.targetKey()),
                        staged.body());
              } else {
                proposal =
                    payload.create() != null
                        ? approvals.freezeCreate(lease, call, payload.create())
                        : approvals.freezeEdit(lease, call, candidate.targetKey(), payload.edit());
              }
              artifacts.link(
                  lease,
                  proposal.id(),
                  payload.artifacts().stream().map(DocumentArtifact::id).toList());
              if (staged != null && staged.expiredProposalId() != null) {
                store.renewExpiredProposal(
                    lease, id, version, staged.expiredProposalId(), proposal.id());
              } else {
                DocumentCandidate submitted =
                    candidate.toBuilder()
                        .state(CandidateState.SUBMITTED)
                        .proposalId(proposal.id())
                        .build();
                store.save(submitted);
              }
              return new CandidateDecision(proposal, null);
            });
    // 2. 非工作流场景下在事务外按需卸载超大提案正文到私有对象存储。
    if (decision.proposal() != null && staged == null) {
      approvals.offloadCandidate(lease, decision.proposal());
    }
    return decision;
  }

  /** 在数据库事务外为文档工作流候选预先准备大载荷附件，避免发布提案时跨事务 I/O。 */
  public PreparedWorkflowReview stageWorkflowReview(
      RunLease lease, DocumentWorkflowSource workflow, CandidateView view) {
    DocumentCandidate candidate = tasks.fenced(lease, () -> require(lease, view.candidateId()));
    String expired = candidate.state() == CandidateState.SUBMITTED ? candidate.proposalId() : null;
    if (candidate.version() != view.candidateVersion()
        || !Objects.equals(candidate.view().digest(), view.digest())
        || !(candidate.state() == CandidateState.READY || isExpired(lease, expired))) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    CandidatePayload payload = JsonUtils.fromJson(candidate.payload(), CandidatePayload.class);
    requireWorkflowScope(workflow, payload);
    String key =
        String.join(
            ":",
            lease.taskId(),
            view.candidateId(),
            Integer.toString(view.candidateVersion()),
            Objects.toString(expired, "first"));
    String id = UUID.nameUUIDFromBytes(key.getBytes(StandardCharsets.UTF_8)).toString();
    PreparedProposalBody body =
        approvals.stageWorkflowBody(lease, id, proposalContent(payload, candidate.targetKey()));
    return new PreparedWorkflowReview(view, expired, body);
  }

  /** 将已预备载荷的工作流候选正式冻结为待用户审批的提案。 */
  public ProposalSummary publishWorkflowReview(
      RunLease lease, DocumentWorkflowSource workflow, PreparedWorkflowReview staged) {
    CandidateView view = staged.candidate();
    CandidateDecision decision =
        request(
            lease,
            staged.body().id(),
            view.candidateId(),
            view.candidateVersion(),
            view.digest(),
            workflow,
            staged);
    if (decision.proposal() == null) {
      boolean conflict =
          decision.diagnostic().issues().stream()
              .anyMatch(
                  issue -> CandidateIssueCode.REVISION_CONFLICT.getCode().equals(issue.code()));
      throw new BusinessException(
          conflict ? ErrorCode.REVISION_CONFLICT : ErrorCode.OPERATION_CONFLICT);
    }
    return decision.proposal();
  }

  private boolean reviewable(
      RunLease lease, DocumentCandidate candidate, PreparedWorkflowReview staged) {
    return candidate.state() == CandidateState.READY
        || (staged != null
            && candidate.state() == CandidateState.SUBMITTED
            && Objects.equals(candidate.proposalId(), staged.expiredProposalId())
            && isExpired(lease, staged.expiredProposalId()));
  }

  private boolean isExpired(RunLease lease, String id) {
    return id != null
        && ProposalStatus.EXPIRED.getCode().equals(approvals.inspect(lease.ownerId(), id).status());
  }

  private static ProposalContent proposalContent(CandidatePayload payload, String targetKey) {
    return payload.create() != null
        ? new DocumentCreateContent(payload.create())
        : new DocumentEditContent(targetKey, payload.edit());
  }

  private static void requireWorkflowScope(
      DocumentWorkflowSource workflow, CandidatePayload payload) {
    DocumentWorkflowView target = workflow.target();
    if (DocumentWorkflowInput.ORGANIZE_CAPTURE.equals(target.type()) && payload.create() != null) {
      return;
    }
    EditProposalContent edit = payload.edit();
    if (DocumentWorkflowInput.REPLACE_DIAGRAM.equals(target.type())
        && edit != null
        && target.documentId().equals(edit.prepared().before().id())
        && target.baseRevision() == edit.plan().baseRevision()
        && edit.plan().title() == null
        && edit.prepared().preview().changedBlockIds().equals(List.of(target.blockId()))
        && payload.artifacts().size() == 1) {
      return;
    }
    throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
  }

  /** 记录参数级无效输入诊断并按需扣减修复预算。 */
  public CandidateView invalidInput(RunLease lease, String call, Object input, DraftIssue issue) {
    return tasks.fenced(
        lease,
        () -> {
          String fingerprint = hash("input_error:" + JsonUtils.toCanonicalJson(input));
          Optional<CandidateView> replay = replayed(lease, call, fingerprint);
          if (replay.isPresent()) {
            return replay.get();
          }
          boolean stopped =
              store.failures(lease, fingerprint) > 0
                  || store.repairs(lease) >= DEFAULT_TARGET_REPAIRS;
          if (!stopped) {
            store.reserveRepair(lease);
          }
          CandidateState status = stopped ? CandidateState.STOPPED : CandidateState.INVALID;
          CandidateView result =
              CandidateView.builder()
                  .status(status.getCode())
                  .issues(List.of(issue))
                  .warnings(List.of())
                  .repairAttemptsRemaining(
                      stopped
                          ? 0
                          : Math.min(
                              DEFAULT_CANDIDATE_REPAIRS,
                              DEFAULT_TARGET_REPAIRS - store.repairs(lease)))
                  .build();
          record(lease, call, fingerprint, result);
          return result;
        });
  }

  /** 拒绝不满足审批前置条件的请求并记录系统决策，不扣减候选修复预算。 */
  public CandidateDecision rejectRequest(
      RunLease lease, String call, Object input, DraftIssue issue) {
    return tasks.fenced(
        lease,
        () -> {
          String fingerprint = hash("request_error:" + JsonUtils.toCanonicalJson(input));
          Optional<CandidateView> replay = replayed(lease, call, fingerprint);
          CandidateView diagnostic =
              replay.orElseGet(
                  () -> {
                    CandidateView result =
                        CandidateView.builder()
                            .status(CandidateState.INVALID.getCode())
                            .issues(List.of(issue))
                            .warnings(List.of())
                            .build();
                    record(lease, call, fingerprint, result);
                    return result;
                  });
          store.systemDecision(lease, call, JsonUtils.toJson(diagnostic));
          return new CandidateDecision(null, diagnostic);
        });
  }

  /** 读取当前目标修订已记录的系统审批拒绝决策。 */
  public Map<String, String> systemDecisions(RunLease lease) {
    return tasks.fenced(lease, () -> store.systemDecisions(lease));
  }

  /** 返回知识正文草稿工具支持的全部能力描述。 */
  public Map<String, Object> capabilities() {
    return drafts.capabilities(null);
  }

  /** 按节点家族返回知识正文草稿能力描述。 */
  public Map<String, Object> capabilities(String family) {
    return drafts.capabilities(family);
  }

  /** 模型会话可能在工具回包前中断，以本目标的已提交修订和可审批候选重新定位。 */
  public EditCheckpoint editCheckpoint(RunLease lease) {
    return tasks.fenced(
        lease,
        () -> {
          List<ProposalSummary> editsForGoal = approvals.editProposals(lease);
          Map<String, EditCheckpoint.Saved> latest = new LinkedHashMap<>();
          for (ProposalSummary proposal : EditSegments.saved(editsForGoal, lease.goalRevision())) {
            OperationReceipt receipt = proposal.receipt();
            latest.put(
                receipt.targetId(),
                new EditCheckpoint.Saved(
                    receipt.targetId(),
                    receipt.revision(),
                    receipt.operationId(),
                    receipt.changedBlockIds().stream().limit(8).toList(),
                    receipt.segment()));
          }
          return new EditCheckpoint(List.copyOf(latest.values()), store.reviewableEdits(lease));
        });
  }

  /** 在围栏内列出当前目标修订的全部文档候选，供交付评估按权威证据判定。 */
  public List<DocumentCandidate> listForGoal(RunLease lease) {
    return tasks.fenced(lease, () -> store.list(lease));
  }

  /** 校验当前目标下不存在未提交的悬空候选。 */
  public void requireSettled(RunLease lease) {
    tasks.fenced(
        lease,
        () -> {
          List<DocumentCandidate> current = store.list(lease);
          if (current.isEmpty() && store.repairs(lease) > 0
              || current.stream().anyMatch(value -> value.state() != CandidateState.SUBMITTED)) {
            throw new CandidatePendingException();
          }
          return true;
        });
  }

  private DocumentCandidate require(RunLease lease, String id) {
    return store.find(lease, id).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
  }

  private void record(RunLease lease, String call, String hash, CandidateView result) {
    CandidateCall saved = new CandidateCall(hash, JsonUtils.toJson(result));
    store.record(lease, call, saved);
  }

  /**
   * 本次编译的稳定身份与调用指纹。
   *
   * @param id 稳定候选身份
   * @param version 候选当前版本
   * @param hash 本调用输入指纹
   */
  private record CandidateSeed(String id, int version, String hash) {}

  /**
   * 应用内部的一次无业务写编译结果。
   *
   * @param payload 冻结的完整原生批准输入
   * @param issues 可定位且有界的诊断
   * @param warnings 格式转换限制与告警
   */
  private record Prepared(
      String payload, List<DraftIssue> issues, List<MarkdownWarning> warnings) {}
}
