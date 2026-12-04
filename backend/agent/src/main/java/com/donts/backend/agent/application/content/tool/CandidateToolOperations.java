package com.donts.backend.agent.application.content.tool;

import static com.donts.backend.agent.application.content.tool.CandidateToolProtocol.*;

import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.content.DocumentCandidates;
import com.donts.backend.agent.application.content.ModelReferences;
import com.donts.backend.agent.application.content.ModelToolCalls;
import com.donts.backend.agent.application.content.artifact.ModelArtifactReferences;
import com.donts.backend.agent.application.content.artifact.dto.ArtifactSourceException;
import com.donts.backend.agent.application.content.dto.CandidateCommand;
import com.donts.backend.agent.application.content.dto.CandidateDecision;
import com.donts.backend.agent.application.content.dto.CandidateInspection;
import com.donts.backend.agent.application.content.dto.CandidateMode;
import com.donts.backend.agent.application.content.dto.CandidateView;
import com.donts.backend.agent.application.content.dto.CorrectionEvidence;
import com.donts.backend.agent.application.content.dto.ModelReference;
import com.donts.backend.agent.application.content.tool.CandidateContentSources.ResolvedBody;
import com.donts.backend.agent.application.execution.dto.ToolCall;
import com.donts.backend.agent.application.execution.dto.ToolOutcome;
import com.donts.backend.agent.application.sandbox.port.SandboxFiles;
import com.donts.backend.agent.application.task.CorrectionProgress;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.draft.DraftIssue;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/** 在当前租约下准备、修订、读取、放弃候选或冻结待确认提案。 */
@Component
@RequiredArgsConstructor
public class CandidateToolOperations {
  /** 引用对象类型：文档候选。 */
  private static final String CANDIDATE_KIND = "candidate";

  /** 文档候选与结算状态管理。 */
  private final DocumentCandidates candidates;

  /** 不透明模型引用签发与解析。 */
  private final ModelReferences references;

  /** 会话及执行租约隔离。 */
  private final TaskFence fence;

  /** 作品引用在候选正文中的解析与替换。 */
  private final ModelArtifactReferences artifactReferences;

  /** 同类诊断无进展阻断追踪。 */
  private final CorrectionProgress progress;

  /** 原始输入的持久幂等账本。 */
  private final ModelToolCalls calls;

  /** 在进入候选事务前准备模型指定的正文和沙箱文件。 */
  private final CandidateContentSources contentSources;

  ToolOutcome<Object> apply(Invocation call) {
    CandidateDecision decision = request(call.context().lease(), call);
    ProposalSummary proposal = decision.proposal();
    if (proposal != null) {
      return new ToolOutcome.AwaitingDecision<>(
          call.id(), proposal.id(), proposal.kind(), proposal.summary());
    }
    return new ToolOutcome.NeedsCorrection<>("candidate_rejected", decision.diagnostic());
  }

  /** 校验并接收 `apply_document_candidate` 正式审批请求。 */
  private CandidateDecision request(RunLease lease, Invocation call) {
    Map<String, Object> input = call.input();
    String ref = approvalReference(input);
    if (ref == null) {
      DraftIssue issue =
          new DraftIssue(
              INVALID_ARGUMENT, CANDIDATE_REF_PATH, "只传有效的 candidateRef。", null, Map.of());
      return candidates.rejectRequest(lease, call.id(), input, issue);
    }
    try {
      ModelReference reference = references.resolve(lease, ref, CANDIDATE_KIND);
      return candidates.request(
          lease, call.id(), reference.objectId(), reference.version(), reference.digest());
    } catch (BusinessException failure) {
      if (failure.getCode() != ErrorCode.NOT_FOUND) {
        throw failure;
      }
      DraftIssue issue =
          new DraftIssue(
              INVALID_REFERENCE, CANDIDATE_REF_PATH, "引用不存在或不属于当前目标，请重新准备。", null, Map.of());
      return candidates.rejectRequest(lease, call.id(), input, issue);
    }
  }

  ToolOutcome<Object> discard(Invocation call) {
    RunLease lease = call.context().lease();
    return fence.fenced(
        lease,
        () -> {
          Map<String, Object> input = call.input();
          if (!isValidDiscardInput(input)) {
            return error(INVALID_ARGUMENT, POINTER_ROOT, "提供候选引用和放弃原因。");
          }
          String ref = (String) input.get(FIELD_CANDIDATE_REF);
          String reason = (String) input.get(FIELD_REASON);
          try {
            calls.claim(lease, call.id(), call.context().toolName(), input);
            ModelReference reference = references.resolve(lease, ref, CANDIDATE_KIND);
            CandidateView result = candidates.discard(lease, call.id(), reference, reason);
            return success(
                Map.of(
                    FIELD_STATUS, result.status(), FIELD_CANDIDATE_REF, ref, FIELD_REASON, reason));
          } catch (BusinessException failure) {
            if (!isCandidateRefError(failure)) {
              throw failure;
            }
            return error("cannot_discard", CANDIDATE_REF_PATH, "候选已提交、引用无效或不可放弃。");
          }
        });
  }

  ToolOutcome<Object> edit(Invocation call) {
    RunLease lease = call.context().lease();
    SandboxFiles sandbox = call.context().sandboxFiles();
    ToolOutcome<Object> replay = fence.fenced(lease, () -> replay(lease, call));
    if (replay != null) {
      return replay;
    }
    ToolOutcome<Object> invalid = validateEditInput(call.input());
    if (invalid != null) {
      return invalid;
    }
    Map<String, Object> input = call.input();
    Object expandedOps;
    try {
      expandedOps = contentSources.expandOperations(sandbox, input.get(FIELD_OPERATIONS));
    } catch (ArtifactSourceException failure) {
      return fromArtifactIssue(failure);
    }
    String id = (String) input.get(FIELD_DOCUMENT_ID);
    Number revision = (Number) input.get(FIELD_BASE_REVISION);
    return fence.fenced(
        lease,
        () -> {
          try {
            CandidateCommand command =
                CandidateCommand.builder()
                    .mode(CandidateMode.EDIT)
                    .documentId(id)
                    .baseRevision(revision.longValue())
                    .segment(segment(input.get("segment")))
                    .title((String) input.get(FIELD_TITLE))
                    .operations(artifactReferences.resolve(lease, expandedOps))
                    .build();
            CandidateView view = candidates.prepare(lease, call.id(), command);
            return output(lease, call, view);
          } catch (ArtifactSourceException failure) {
            return fromArtifactIssue(failure);
          }
        });
  }

  ToolOutcome<Object> inspect(Invocation call) {
    RunLease lease = call.context().lease();
    return fence.fenced(
        lease,
        () -> {
          Map<String, Object> input = call.input();
          if (!isValidInspectInput(input)) {
            return error(INVALID_ARGUMENT, CANDIDATE_REF_PATH, "提供引用和合法视图。");
          }
          String ref = (String) input.get(FIELD_CANDIDATE_REF);
          try {
            ModelReference resolved = references.resolve(lease, ref, CANDIDATE_KIND);
            CandidateInspection inspection =
                candidates.inspect(lease, resolved.objectId(), resolved.version());
            if (!DocumentCandidates.referenceDigest(inspection.candidate())
                .equals(resolved.digest())) {
              return error(STALE_REFERENCE, CANDIDATE_REF_PATH, "候选版本不匹配。");
            }
            Object result =
                VIEW_NATIVE.equals(input.get(FIELD_VIEW))
                    ? inspection
                    : candidates.verification(lease, resolved.objectId(), resolved.version());
            String json = JsonUtils.toJson(result);
            if (json.getBytes(StandardCharsets.UTF_8).length > 65536) {
              return error("scope_required", "/view", "内容超过读取范围，请缩小范围。");
            }
            return success(result);
          } catch (BusinessException failure) {
            if (failure.getCode() != ErrorCode.NOT_FOUND
                && failure.getCode() != ErrorCode.OPERATION_CONFLICT) {
              throw failure;
            }
            return error(STALE_REFERENCE, CANDIDATE_REF_PATH, "引用不存在或已过期。");
          }
        });
  }

  ToolOutcome<Object> revise(Invocation call) {
    RunLease lease = call.context().lease();
    SandboxFiles sandbox = call.context().sandboxFiles();
    ToolOutcome<Object> replay = fence.fenced(lease, () -> replay(lease, call));
    if (replay != null) {
      return replay;
    }
    ToolOutcome<Object> validationError = validateReviseInput(call.input(), sandbox != null);
    if (validationError != null) {
      return validationError;
    }
    Map<String, Object> input = call.input();
    String ref = (String) input.get(FIELD_CANDIDATE_REF);
    ResolvedBody resolvedBody;
    Object expandedOps;
    try {
      resolvedBody = contentSources.resolveBody(sandbox, (String) input.get(FIELD_FORMAT), input);
      expandedOps = contentSources.expandOperations(sandbox, input.get(FIELD_OPERATIONS));
    } catch (ArtifactSourceException failure) {
      return fromArtifactIssue(failure);
    }
    return fence.fenced(
        lease, () -> executeRevise(lease, call, input, ref, resolvedBody, expandedOps));
  }

  private ToolOutcome<Object> executeRevise(
      RunLease lease,
      Invocation call,
      Map<String, Object> input,
      String ref,
      ResolvedBody resolvedBody,
      Object expandedOps) {
    try {
      ModelReference resolved = references.resolve(lease, ref, CANDIDATE_KIND);
      CandidateCommand replacement =
          CandidateCommand.builder()
              .title((String) input.get(FIELD_TITLE))
              .format(resolvedBody.format())
              .body(artifactReferences.resolve(lease, resolvedBody.body()))
              .operations(artifactReferences.resolve(lease, expandedOps))
              .build();
      CandidateView view = candidates.revise(lease, call.id(), resolved, replacement);
      return output(lease, call, view);
    } catch (ArtifactSourceException failure) {
      return fromArtifactIssue(failure);
    } catch (BusinessException failure) {
      if (!isCandidateRefError(failure)) {
        throw failure;
      }
      return error(
          failure.getCode() == ErrorCode.OPERATION_CONFLICT ? STALE_REFERENCE : INVALID_REFERENCE,
          CANDIDATE_REF_PATH,
          "引用无效或已过期，请重新读取当前目标。");
    }
  }

  ToolOutcome<Object> create(Invocation call) {
    RunLease lease = call.context().lease();
    SandboxFiles sandbox = call.context().sandboxFiles();
    ToolOutcome<Object> replay = fence.fenced(lease, () -> replay(lease, call));
    if (replay != null) {
      return replay;
    }
    ToolOutcome<Object> validationError = validateCreateInput(call.input(), sandbox != null);
    if (validationError != null) {
      return validationError;
    }
    Map<String, Object> input = call.input();
    String title = (String) input.get(FIELD_TITLE);
    String format = (String) input.get(FIELD_FORMAT);
    ResolvedBody resolvedBody;
    try {
      resolvedBody = contentSources.resolveBody(sandbox, format, input);
    } catch (ArtifactSourceException failure) {
      return fromArtifactIssue(failure);
    }
    return fence.fenced(
        lease,
        () -> {
          try {
            CandidateCommand command =
                CandidateCommand.builder()
                    .mode(CandidateMode.CREATE)
                    .title(title)
                    .format(resolvedBody.format())
                    .body(artifactReferences.resolve(lease, resolvedBody.body()))
                    .build();
            CandidateView view = candidates.prepare(lease, call.id(), command);
            return output(lease, call, view);
          } catch (ArtifactSourceException failure) {
            return fromArtifactIssue(failure);
          }
        });
  }

  private ToolOutcome<Object> replay(RunLease lease, Invocation call) {
    try {
      calls.claim(lease, call.id(), call.context().toolName(), call.input());
    } catch (BusinessException failure) {
      if (failure.getCode() != ErrorCode.OPERATION_CONFLICT) {
        throw failure;
      }
      return error("call_conflict", POINTER_ROOT, "同一调用标识已用于不同输入。");
    }
    return candidates
        .recorded(lease, call.id())
        .map(view -> output(lease, call, view))
        .orElse(null);
  }

  private ToolOutcome<Object> output(RunLease lease, Invocation call, CandidateView view) {
    Map<String, Object> result = new LinkedHashMap<>();
    result.put(FIELD_STATUS, view.status());
    if (view.segment() != null) {
      result.put("segment", view.segment());
    }
    result.put(FIELD_ISSUES, view.issues());
    result.put("warnings", view.warnings());
    result.put(FIELD_REPAIR_ATTEMPTS, view.repairAttemptsRemaining());
    if (view.candidateId() != null && view.candidateVersion() > 0) {
      ModelReference ref =
          references.issue(
              lease,
              CANDIDATE_KIND,
              view.candidateId(),
              view.candidateVersion(),
              DocumentCandidates.referenceDigest(view));
      result.put(FIELD_CANDIDATE_REF, ref.ref());
      result.put(
          "verification",
          candidates.verification(lease, view.candidateId(), view.candidateVersion()));
    }
    if ("ready".equals(view.status())) {
      return success(result);
    }
    String code = view.issues().isEmpty() ? view.status() : view.issues().getFirst().code();
    if (!NEEDS_CORRECTION.equals(view.status())
        || !(result.get(FIELD_CANDIDATE_REF) instanceof String ref)) {
      return new ToolOutcome.NeedsCorrection<>(code, result);
    }
    ModelReference resolved = references.resolve(lease, ref, CANDIDATE_KIND);
    CorrectionEvidence evidence =
        candidates.correctionEvidence(lease, resolved.objectId(), resolved.version());
    if (evidence == null
        || !progress.observe(
            lease,
            "document",
            resolved.objectId(),
            evidence.sourceHash(),
            evidence.diagnosticsHash(),
            call.id())) {
      return new ToolOutcome.NeedsCorrection<>(code, result);
    }
    CandidateView stopped =
        candidates.stopAfterNoProgress(lease, resolved.objectId(), resolved.version());
    result.put(FIELD_STATUS, stopped.status());
    result.put(
        FIELD_ISSUES,
        stopped.issues().isEmpty() ? List.of(Map.of(FIELD_CODE, "no_progress")) : stopped.issues());
    result.put(FIELD_REPAIR_ATTEMPTS, 0);
    return new ToolOutcome.NeedsCorrection<>("no_progress", result);
  }

  private static boolean isCandidateRefError(BusinessException failure) {
    return failure.getCode() == ErrorCode.NOT_FOUND
        || failure.getCode() == ErrorCode.OPERATION_CONFLICT
        || failure.getCode() == ErrorCode.INVALID_INPUT;
  }

  /**
   * @param context 本次调用的可信上下文
   * @param input 待校验的工具参数
   */
  record Invocation(ToolCall context, Map<String, Object> input) {
    String id() {
      return context.callId();
    }
  }
}
