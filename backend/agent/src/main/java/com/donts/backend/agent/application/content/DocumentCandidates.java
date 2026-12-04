package com.donts.backend.agent.application.content;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.capability.port.CapabilityStore;
import com.donts.backend.agent.application.content.CandidateCompiler.Prepared;
import com.donts.backend.agent.application.content.CandidateCompiler.SegmentBoundary;
import com.donts.backend.agent.application.content.artifact.DocumentArtifacts;
import com.donts.backend.agent.application.content.dto.CandidateCall;
import com.donts.backend.agent.application.content.dto.CandidateCommand;
import com.donts.backend.agent.application.content.dto.CandidateDecision;
import com.donts.backend.agent.application.content.dto.CandidateInspection;
import com.donts.backend.agent.application.content.dto.CandidateIssueCode;
import com.donts.backend.agent.application.content.dto.CandidateMode;
import com.donts.backend.agent.application.content.dto.CandidatePayload;
import com.donts.backend.agent.application.content.dto.CandidateState;
import com.donts.backend.agent.application.content.dto.CandidateVerification;
import com.donts.backend.agent.application.content.dto.CandidateView;
import com.donts.backend.agent.application.content.dto.CorrectionEvidence;
import com.donts.backend.agent.application.content.dto.DocumentCandidate;
import com.donts.backend.agent.application.content.dto.EditCheckpoint;
import com.donts.backend.agent.application.content.dto.ModelReference;
import com.donts.backend.agent.application.content.dto.PreparedWorkflowReview;
import com.donts.backend.agent.application.content.port.DocumentCandidateStore;
import com.donts.backend.agent.application.conversation.dto.DocumentDraftRequest;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowSource;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.ExecutionLimits;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.agent.domain.task.service.UuidStrings;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.KnowledgeDraftApi;
import com.donts.backend.knowledge.api.KnowledgeEditApi;
import com.donts.backend.knowledge.api.draft.DraftIssue;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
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

  /** 候选标识诊断路径指针。 */
  private static final String POINTER_CANDIDATE_ID = "/candidateId";

  /** 候选身份字段名。 */
  private static final String FIELD_CANDIDATE_ID = "candidateId";

  /** 候选期望版本字段名。 */
  private static final String FIELD_EXPECTED_VERSION = "expectedVersion";

  /** 候选当前版本字段名。 */
  private static final String FIELD_CANDIDATE_VERSION = "candidateVersion";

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

  private CandidateCompiler compiler() {
    return new CandidateCompiler(drafts, knowledge, edits, approvals, artifacts);
  }

  private CandidateSubmissionService submissionService() {
    return new CandidateSubmissionService(store, edits, approvals, artifacts, tasks);
  }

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
    return UuidStrings.require(command.documentId());
  }

  static CandidateView diagnostic(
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
    return ContentDigests.sha256(body);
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
  public List<Map<String, Object>> parseMarkdownNodes(String markdown) {
    return compiler().parseMarkdownNodes(markdown);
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
          DocumentCandidate current = require(store, lease, reference.objectId());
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
          Optional<CandidateView> replay = replayed(store, lease, call, callHash);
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
              record(store, lease, call, callHash, old.view());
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
    Optional<CandidateView> replay = replayed(store, lease, call, hash);
    if (replay.isPresent()) {
      return replay.get();
    }
    DocumentDraftRequest draft =
        capabilities
            .find(lease.ownerId(), lease.taskId())
            .map(CapabilitySnapshot::documentDraft)
            .orElse(null);
    CandidateCompiler candidateCompiler = compiler();
    SegmentBoundary boundary = candidateCompiler.editBoundary(lease, command);
    if (boundary.issue() != null) {
      CandidateView result =
          CandidateView.builder()
              .status(CandidateState.INVALID.getCode())
              .issues(List.of(boundary.issue()))
              .warnings(List.of())
              .build();
      record(store, lease, call, hash, result);
      return result;
    }
    CandidateCompiler.requireDraftTarget(draft, command, boundary.savedRevision());
    String target = target(command);
    Optional<DocumentCandidate> previous =
        command.candidateId() == null
            ? store.active(lease, target)
            : Optional.of(require(store, lease, command.candidateId()));
    if (previous.isPresent() && !previous.get().targetKey().equals(target)) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    DocumentCandidate old = previous.orElse(null);
    if (old != null && old.state() == CandidateState.READY && old.inputHash().equals(hash)) {
      record(store, lease, call, hash, old.view());
      return old.view();
    }
    if (old != null && !canRevise(old, command)) {
      CandidateView stopped =
          diagnostic(old, CandidateIssueCode.CANDIDATE_CONFLICT, "使用已有候选的当前版本；已提交或停止的候选不可原地更改。");
      record(store, lease, call, hash, stopped);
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
      record(store, lease, call, hash, stopped);
      return stopped;
    }
    if (old != null) {
      store.reserveRepair(lease, maxTarget);
    }
    String id = old == null ? UUID.randomUUID().toString() : old.id();
    int version = old == null ? 1 : old.version() + 1;
    String operation =
        UUID.nameUUIDFromBytes((id + ":" + version).getBytes(StandardCharsets.UTF_8)).toString();
    Prepared prepared = candidateCompiler.compile(lease, operation, command, draft);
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
    record(store, lease, call, seed.hash(), view);
    return view;
  }

  static Optional<CandidateView> replayed(
      DocumentCandidateStore store, RunLease lease, String call, String hash) {
    Optional<CandidateCall> replay = store.call(lease, call);
    if (replay.isEmpty()) {
      return Optional.empty();
    }
    if (!replay.get().inputHash().equals(hash)) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    return Optional.of(JsonUtils.fromJson(replay.get().result(), CandidateView.class));
  }

  /** 读取候选某版本的错误指纹与诊断摘要，用于检测无进展循环。 */
  public CorrectionEvidence correctionEvidence(RunLease lease, String id, int version) {
    return tasks.fenced(
        lease,
        () -> {
          DocumentCandidate current = require(store, lease, id);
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
          Optional<CandidateView> replay = replayed(store, lease, call, fingerprint);
          if (replay.isPresent()) {
            return replay.get();
          }
          DocumentCandidate current = require(store, lease, reference.objectId());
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
          record(store, lease, call, fingerprint, result);
          return result;
        });
  }

  /** 在无进展检测触发后将候选标记为 STOPPED。 */
  public CandidateView stopAfterNoProgress(RunLease lease, String id, int version) {
    return tasks.fenced(
        lease,
        () -> {
          DocumentCandidate candidate = require(store, lease, id);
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
          DocumentCandidate current = require(store, lease, id);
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
          DocumentCandidate current = require(store, lease, id);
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
    return submissionService().request(lease, call, id, version, digest, null, null);
  }

  /** 在数据库事务外为文档工作流候选预先准备大载荷附件，避免发布提案时跨事务 I/O。 */
  public PreparedWorkflowReview stageWorkflowReview(
      RunLease lease, DocumentWorkflowSource workflow, CandidateView view) {
    return submissionService().stageWorkflowReview(lease, workflow, view);
  }

  /** 将已预备载荷的工作流候选正式冻结为待用户审批的提案。 */
  public ProposalSummary publishWorkflowReview(
      RunLease lease, DocumentWorkflowSource workflow, PreparedWorkflowReview staged) {
    return submissionService().publishWorkflowReview(lease, workflow, staged);
  }

  /** 记录参数级无效输入诊断并按需扣减修复预算。 */
  public CandidateView invalidInput(RunLease lease, String call, Object input, DraftIssue issue) {
    return tasks.fenced(lease, () -> recordInvalidInput(store, lease, call, input, issue));
  }

  static CandidateView recordInvalidInput(
      DocumentCandidateStore store, RunLease lease, String call, Object input, DraftIssue issue) {
    String fingerprint = hash("input_error:" + JsonUtils.toCanonicalJson(input));
    Optional<CandidateView> replay = replayed(store, lease, call, fingerprint);
    if (replay.isPresent()) {
      return replay.get();
    }
    boolean stopped =
        store.failures(lease, fingerprint) > 0 || store.repairs(lease) >= DEFAULT_TARGET_REPAIRS;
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
                        DEFAULT_CANDIDATE_REPAIRS, DEFAULT_TARGET_REPAIRS - store.repairs(lease)))
            .build();
    record(store, lease, call, fingerprint, result);
    return result;
  }

  /** 拒绝不满足审批前置条件的请求并记录系统决策，不扣减候选修复预算。 */
  public CandidateDecision rejectRequest(
      RunLease lease, String call, Object input, DraftIssue issue) {
    return tasks.fenced(
        lease,
        () -> {
          String fingerprint = hash("request_error:" + JsonUtils.toCanonicalJson(input));
          Optional<CandidateView> replay = replayed(store, lease, call, fingerprint);
          CandidateView diagnostic =
              replay.orElseGet(
                  () -> {
                    CandidateView result =
                        CandidateView.builder()
                            .status(CandidateState.INVALID.getCode())
                            .issues(List.of(issue))
                            .warnings(List.of())
                            .build();
                    record(store, lease, call, fingerprint, result);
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
    return submissionService().editCheckpoint(lease);
  }

  static DocumentCandidate require(DocumentCandidateStore store, RunLease lease, String id) {
    return store.find(lease, id).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
  }

  static void record(
      DocumentCandidateStore store,
      RunLease lease,
      String call,
      String hash,
      CandidateView result) {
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
}
