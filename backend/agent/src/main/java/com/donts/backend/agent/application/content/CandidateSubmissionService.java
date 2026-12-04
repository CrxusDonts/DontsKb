package com.donts.backend.agent.application.content;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.approval.EditSegments;
import com.donts.backend.agent.application.approval.dto.DocumentCreateContent;
import com.donts.backend.agent.application.approval.dto.DocumentEditContent;
import com.donts.backend.agent.application.approval.dto.EditProposalContent;
import com.donts.backend.agent.application.approval.dto.OperationReceipt;
import com.donts.backend.agent.application.approval.dto.PreparedProposalBody;
import com.donts.backend.agent.application.approval.dto.ProposalContent;
import com.donts.backend.agent.application.approval.dto.ProposalStatus;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.content.artifact.DocumentArtifacts;
import com.donts.backend.agent.application.content.artifact.dto.DocumentArtifact;
import com.donts.backend.agent.application.content.dto.CandidateDecision;
import com.donts.backend.agent.application.content.dto.CandidateIssueCode;
import com.donts.backend.agent.application.content.dto.CandidatePayload;
import com.donts.backend.agent.application.content.dto.CandidateState;
import com.donts.backend.agent.application.content.dto.CandidateView;
import com.donts.backend.agent.application.content.dto.DocumentCandidate;
import com.donts.backend.agent.application.content.dto.EditCheckpoint;
import com.donts.backend.agent.application.content.dto.PreparedWorkflowReview;
import com.donts.backend.agent.application.content.port.DocumentCandidateStore;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowInput;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowSource;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowView;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.KnowledgeEditApi;
import com.donts.backend.knowledge.api.draft.DraftIssue;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import lombok.RequiredArgsConstructor;

/** 负责文档候选冻结为正式审批提案、工作流大载荷暂存/发布及续改检查点查询。 */
@RequiredArgsConstructor
class CandidateSubmissionService {
  /** 候选标识诊断路径指针。 */
  private static final String POINTER_CANDIDATE_ID = "/candidateId";

  /** 候选身份字段名。 */
  private static final String FIELD_CANDIDATE_ID = "candidateId";

  /** 候选当前版本字段名。 */
  private static final String FIELD_CANDIDATE_VERSION = "candidateVersion";

  /** 候选内容摘要字段名。 */
  private static final String FIELD_DIGEST = "digest";

  /** 修订变化的固定修复指引。 */
  private static final String REVISION_CHANGED = "文章已变化，请重读后重新准备。";

  /** 保存候选、工具调用和修复记录。 */
  private final DocumentCandidateStore store;

  /** 正式无写预览和修订检查。 */
  private final KnowledgeEditApi edits;

  /** 已有产品提案冻结和正式确认入口。 */
  private final ApprovalService approvals;

  /** 当前目标已核实作品。 */
  private final DocumentArtifacts artifacts;

  /** 会话、租约与目标修订围栏。 */
  private final TaskFence tasks;

  CandidateDecision request(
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
                    DocumentCandidates.recordInvalidInput(
                        store,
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
                    DocumentCandidates.diagnostic(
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
                    DocumentCandidates.diagnostic(
                        candidate, CandidateIssueCode.REVISION_CONFLICT, REVISION_CHANGED);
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
                    DocumentCandidates.diagnostic(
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

  PreparedWorkflowReview stageWorkflowReview(
      RunLease lease, DocumentWorkflowSource workflow, CandidateView view) {
    DocumentCandidate candidate =
        tasks.fenced(lease, () -> DocumentCandidates.require(store, lease, view.candidateId()));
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

  ProposalSummary publishWorkflowReview(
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

  EditCheckpoint editCheckpoint(RunLease lease) {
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
}
