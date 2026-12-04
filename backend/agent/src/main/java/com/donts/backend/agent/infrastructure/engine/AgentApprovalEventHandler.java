package com.donts.backend.agent.infrastructure.engine;

import com.donts.backend.agent.application.approval.ApprovalService;
import com.donts.backend.agent.application.approval.dto.AutoApplyDocumentResult;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.content.DocumentCandidates;
import com.donts.backend.agent.application.execution.dto.EngineRunResult;
import com.donts.backend.agent.application.execution.dto.ToolFailureCategory;
import com.donts.backend.agent.application.execution.dto.ToolOutcome;
import com.donts.backend.agent.application.execution.port.RunControl;
import com.donts.backend.agent.application.execution.tool.ToolDispatcher;
import com.donts.backend.agent.application.mcp.port.ExternalActionStore;
import com.donts.backend.agent.application.task.dto.RunInput;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.task.model.ApprovalMode;
import com.donts.backend.agent.infrastructure.engine.approval.UserInputTools;
import com.donts.backend.agent.infrastructure.engine.capture.CaptureTools;
import com.donts.backend.agent.infrastructure.engine.contentedit.DocumentTool;
import com.donts.backend.agent.infrastructure.engine.mcp.McpActionTools;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import io.agentscope.core.event.AllToolsDeniedEvent;
import io.agentscope.core.event.RequireExternalExecutionEvent;
import io.agentscope.core.event.RequireUserConfirmEvent;
import io.agentscope.core.message.ToolUseBlock;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;

/** 处理 AgentScope 流中的用户确认、外部执行暂停与 Bypass 自动批准事件。 */
@RequiredArgsConstructor
class AgentApprovalEventHandler {
  /** 提供用于恢复 ASK 断点的系统校验决定。 */
  private final DocumentCandidates documentCandidates;

  /** 只能生成远程操作提案的工具适配。 */
  private final McpActionTools actionTools;

  /** 收集材料读取及新建条目提案工具。 */
  private final CaptureTools captureTools;

  /** 统一应用层工具调度器。 */
  private final ToolDispatcher toolDispatcher;

  /** 向用户发起结构化确认的原生 HITL 工具。 */
  private final UserInputTools userInputTools;

  /** Bypass 模式下自动应用文档提案的可选服务。 */
  private final ObjectProvider<ApprovalService> approvalService;

  /** Bypass 模式下标记可自动入队的 MCP 操作的可选存储端口。 */
  private final ObjectProvider<ExternalActionStore> externalActions;

  boolean trustedValidationDenial(RunLease lease, AllToolsDeniedEvent event) {
    if (event.getDeniedToolCalls().isEmpty()) {
      return false;
    }
    Map<String, String> decisions = documentCandidates.systemDecisions(lease);
    return event.getDeniedToolCalls().stream()
        .allMatch(
            call ->
                call.getName().equals(DocumentTool.REQUEST.getCode())
                    && decisions.containsKey(call.getId()));
  }

  void prepareApproval(
      RequireUserConfirmEvent pending,
      RunInput runInput,
      RunControl control,
      AtomicReference<EngineRunResult> paused,
      AtomicBoolean external) {
    RunLease lease = runInput.lease();
    ApprovalMode mode = runInput.capabilities().approvalMode();
    ExternalActionStore actions = externalActions == null ? null : externalActions.getIfAvailable();
    for (ToolUseBlock call : pending.getToolCalls()) {
      if (call.getName().equals(McpActionTools.PREPARE)
          || call.getName().equals(McpActionTools.REQUEST_ACCESS)) {
        boolean isPrepare = call.getName().equals(McpActionTools.PREPARE);
        ProposalSummary proposal =
            isPrepare ? actionTools.prepare(lease, call) : actionTools.requestAccess(lease, call);
        if (isPrepare && mode == ApprovalMode.BYPASS && actions != null) {
          actions.markAutoApproved(lease, proposal.id());
        }
        paused.compareAndSet(
            null,
            new EngineRunResult.PausedForDecision(
                proposal.id(), proposal.kind(), proposal.summary()));
      } else if (call.getName().equals(CaptureTools.CREATE)) {
        Optional<ProposalSummary> waiting = captureTools.prepareForDecision(lease, call, mode);
        if (waiting.isEmpty()) {
          external.set(true);
        } else {
          ProposalSummary proposal = waiting.get();
          paused.compareAndSet(
              null,
              new EngineRunResult.PausedForDecision(
                  proposal.id(), proposal.kind(), proposal.summary()));
        }
      } else if (DocumentTool.REQUEST.getCode().equals(call.getName())) {
        prepareCandidateApproval(runInput, control, call, mode, paused, external);
        if (paused.get() instanceof EngineRunResult.Failed) {
          break;
        }
      } else {
        throw new IllegalStateException("Tool ACL denied");
      }
    }
  }

  private void prepareCandidateApproval(
      RunInput runInput,
      RunControl control,
      ToolUseBlock call,
      ApprovalMode mode,
      AtomicReference<EngineRunResult> paused,
      AtomicBoolean external) {
    ToolOutcome<?> outcome =
        toolDispatcher.dispatch(
            runInput.lease(),
            runInput.capabilities(),
            call.getId(),
            call.getName(),
            call.getInput(),
            control,
            false);
    ApprovalService approvals = approvalService == null ? null : approvalService.getIfAvailable();
    switch (outcome) {
      case ToolOutcome.AwaitingDecision<?> waiting -> {
        if (mode == ApprovalMode.BYPASS && approvals != null) {
          AutoApplyDocumentResult autoResult =
              approvals.tryAutoApplyDocument(runInput.lease(), waiting.proposalId());
          if (autoResult == AutoApplyDocumentResult.APPLIED) {
            external.set(true);
          } else {
            paused.compareAndSet(
                null, new EngineRunResult.Failed("revision_conflict", "文章已发生变化，未自动覆盖。", null));
          }
        } else {
          paused.compareAndSet(
              null,
              new EngineRunResult.PausedForDecision(
                  waiting.proposalId(), waiting.proposalKind(), waiting.summary()));
        }
      }
      case ToolOutcome.NeedsCorrection<?> correction -> external.set(true);
      case ToolOutcome.Failed<?> failure
          when failure.category() == ToolFailureCategory.BUDGET_EXHAUSTED ->
          throw new BusinessException(ErrorCode.AGENT_BUDGET_EXHAUSTED);
      default -> throw new IllegalStateException("Unexpected document approval tool outcome");
    }
  }

  void handleExternalExecution(
      RequireExternalExecutionEvent pending,
      RunLease lease,
      AtomicReference<EngineRunResult> paused,
      AtomicBoolean external) {
    boolean waitingUserInput = false;
    boolean hasOtherExternal = false;
    for (ToolUseBlock call : pending.getToolCalls()) {
      if (UserInputTools.ASK_USER.equals(call.getName())) {
        if (userInputTools != null && userInputTools.needsUserResponse(lease, call)) {
          waitingUserInput = true;
          userInputTools
              .findProposal(lease, call.getId())
              .ifPresent(
                  proposal ->
                      paused.compareAndSet(
                          null,
                          new EngineRunResult.PausedForDecision(
                              proposal.id(), proposal.kind(), proposal.summary())));
        } else {
          hasOtherExternal = true;
        }
      } else {
        hasOtherExternal = true;
      }
    }
    if (waitingUserInput) {
      paused.compareAndSet(null, new EngineRunResult.PausedForDecision(null, null, "等待用户补充确认。"));
    } else if (hasOtherExternal) {
      external.set(true);
    }
  }
}
