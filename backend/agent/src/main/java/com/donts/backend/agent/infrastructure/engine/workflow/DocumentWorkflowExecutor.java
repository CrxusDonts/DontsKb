package com.donts.backend.agent.infrastructure.engine.workflow;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.approval.dto.AutoApplyDocumentResult;
import com.donts.backend.agent.application.approval.dto.PreparedProposalBody;
import com.donts.backend.agent.application.approval.dto.ProposalContent;
import com.donts.backend.agent.application.approval.dto.ProposalKind;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.execution.dto.EngineRunResult;
import com.donts.backend.agent.application.execution.port.DocumentWorkflowRunner;
import com.donts.backend.agent.application.execution.port.RunControl;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowSource;
import com.donts.backend.agent.application.task.dto.RunInput;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.ApprovalMode;
import com.donts.backend.agent.domain.task.model.TaskBlockerCode;
import com.donts.backend.agent.infrastructure.engine.observability.AgentTracer;
import com.donts.backend.agent.infrastructure.engine.observability.TraceRequest;
import com.donts.backend.agent.infrastructure.engine.workflow.DocumentWorkflow.WorkflowDraft;
import com.donts.backend.agent.infrastructure.persistence.task.DocumentWorkflowProgress;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import io.opentelemetry.api.trace.Span;
import io.opentelemetry.context.Scope;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.BooleanSupplier;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/**
 * 固定文档工作流执行适配器；直接经由 {@link ApprovalService#stageWorkflowBody} 与
 * {@link ApprovalService#freezeWorkflow} 发布待审批或 Bypass 自动应用提案。
 */
@Component
@RequiredArgsConstructor
public class DocumentWorkflowExecutor implements DocumentWorkflowRunner {
  /** 准备发布审阅的状态编码。 */
  private static final String REVIEW = "prepare_review";

  /** 复用已完成工作流草稿的检查点键名。 */
  private static final String DRAFT_KEY = "review_workflow_draft";

  /** 各业务目标的内容准备器。 */
  private final List<DocumentWorkflow> workflows;

  /** 恢复上一阶段的成功结果。 */
  private final DocumentWorkflowProgress progress;

  /** 不可变提案预编码、冻结与 Bypass 自动应用服务。 */
  private final ApprovalService approvals;

  /** 保证发布审批提案受当前运行租约保护。 */
  private final TaskFence fence;

  /** 发布正式提案前复核发起设备会话仍处于激活状态。 */
  private final ExecutionIdentity identity;

  /** Langfuse OTel 追踪门面。 */
  private final AgentTracer tracer;

  @Override
  public EngineRunResult run(RunInput input, RunControl control) {
    RunLease lease = input.lease();
    DocumentWorkflowSource source = input.workflow();
    if (source == null) {
      return new EngineRunResult.Failed(
          TaskBlockerCode.COMPLETION_CHECK_FAILED.getCode(), "缺失冻结文档工作流配置。", null);
    }
    String workflowType =
        source.target() == null || source.target().type() == null
            ? "unknown"
            : source.target().type();
    Map<String, Object> metadata = new LinkedHashMap<>();
    metadata.put("task_id", lease.taskId());
    metadata.put("run_id", lease.runId());
    metadata.put("workflow_type", workflowType);
    TraceRequest traceRequest =
        TraceRequest.builder()
            .spanName("dontskb.workflow." + workflowType)
            .traceName("agent.workflow." + workflowType)
            .observationType("agent")
            .sessionId(lease.conversationId())
            .userId(lease.ownerId())
            .input(input.goal())
            .metadata(metadata)
            .build();
    Span span = tracer.startSpan(traceRequest);
    try (Scope ignored = span.makeCurrent()) {
      EngineRunResult result = executeWorkflow(input, lease, source, control);
      finishWorkflowSpan(span, result);
      return result;
    } catch (RuntimeException | Error failure) {
      tracer.failSpan(span, failure);
      throw failure;
    } finally {
      span.end();
    }
  }

  private void finishWorkflowSpan(Span span, EngineRunResult result) {
    if (result instanceof EngineRunResult.Completed completed) {
      tracer.finishSpan(span, completed.candidateAnswer(), AgentTracer.LEVEL_DEFAULT, "completed");
    } else if (result instanceof EngineRunResult.PausedForDecision paused) {
      tracer.finishSpan(span, paused.summary(), AgentTracer.LEVEL_DEFAULT, "paused_for_decision");
    } else if (result instanceof EngineRunResult.Failed failed) {
      tracer.finishSpan(span, failed.diagnostic(), AgentTracer.LEVEL_ERROR, failed.blockerCode());
    }
  }

  private EngineRunResult executeWorkflow(
      RunInput input, RunLease lease, DocumentWorkflowSource source, RunControl control) {
    try {
      // 1. 准备或从检查点恢复工作流提案草稿，并在事务外预编码卸载大载荷。
      WorkflowDraft draft = prepareDraft(input, source, control::keepRunning);
      ProposalContent content = draft.toProposalContent();
      PreparedProposalBody body = approvals.stageWorkflowBody(lease, draft.proposalId(), content);
      // 2. 发布待审提案前再次核实发起会话未被撤销，避免为已失效会话写入挂起提案。
      SessionReference session = new SessionReference(lease.ownerId(), lease.sessionDigest());
      if (!identity.isActive(session)) {
        return new EngineRunResult.Failed(
            TaskBlockerCode.SESSION_REVOKED.getCode(), "发起设备会话已撤销。", null);
      }
      // 3. 在租约围栏内正式发布提案；Bypass 模式自动应用并收口，默认模式返回 PausedForDecision。
      ProposalSummary proposal =
          fence.fenced(
              lease, () -> approvals.freezeWorkflow(lease, draft.targetId(), content, body));
      if (input.capabilities() != null
          && input.capabilities().approvalMode() == ApprovalMode.BYPASS) {
        AutoApplyDocumentResult autoResult = approvals.tryAutoApplyDocument(lease, proposal.id());
        if (autoResult == AutoApplyDocumentResult.APPLIED) {
          String answer =
              ProposalKind.DOCUMENT_CREATE.getCode().equals(proposal.kind()) ? "文章已创建。" : "图表已更新。";
          return new EngineRunResult.Completed(answer, List.of());
        }
        return new EngineRunResult.Failed("revision_conflict", "文章已发生变化，未自动覆盖。", null);
      }
      return new EngineRunResult.PausedForDecision(
          proposal.id(), proposal.kind(), proposal.summary());
    } catch (WorkflowBlocked blocked) {
      return new EngineRunResult.Failed(blocked.getCode(), blocked.getMessage(), null);
    }
  }

  /**
   * 按冻结工作流源执行或恢复工作流提案准备。
   *
   * @param input 不可变运行输入
   * @param source 冻结文档工作流源
   * @param active 取消与活跃检查回调
   * @return 校验通过的工作流提案草稿
   */
  public WorkflowDraft prepareDraft(
      RunInput input, DocumentWorkflowSource source, BooleanSupplier active) {
    RunLease lease = input.lease();
    WorkflowDraft draft = progress.get(lease, DRAFT_KEY, WorkflowDraft.class);
    if (draft == null) {
      DocumentWorkflow workflow =
          workflows.stream()
              .filter(item -> item.type().equals(source.target().type()))
              .findFirst()
              .orElseThrow();
      draft = workflow.prepare(input, source, active);
      progress.save(lease, REVIEW, DRAFT_KEY, draft);
    }
    return draft;
  }
}
