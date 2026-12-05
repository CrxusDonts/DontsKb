package com.donts.backend.agent.infrastructure.engine;

import com.donts.backend.agent.application.approval.dto.ProposalStatus;
import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.execution.dto.EngineRunResult;
import com.donts.backend.agent.application.task.dto.RunLease;
import io.agentscope.core.event.RequireExternalExecutionEvent;
import io.agentscope.core.message.ToolUseBlock;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import lombok.RequiredArgsConstructor;

/**
 * 统一处理所有通过 {@code ToolSuspendException} 触发的外部执行挂起事件：
 * 依据持久化提案表判定每个挂起调用是继续等待用户确认/答复，还是已就绪可恢复注入回执。
 */
@RequiredArgsConstructor
class AgentApprovalEventHandler {
  /** 审批与用户澄清提案查询端口。 */
  private final ApprovalStore approvals;

  void handleExternalExecution(
      RequireExternalExecutionEvent pending,
      RunLease lease,
      AtomicReference<EngineRunResult> paused,
      AtomicBoolean external) {
    boolean waitingDecision = false;
    boolean hasResolvedOrOther = false;
    for (ToolUseBlock call : pending.getToolCalls()) {
      Optional<ProposalSummary> proposalOpt =
          approvals == null
              ? Optional.empty()
              : approvals.byCall(
                  lease.ownerId(), lease.taskId(), lease.goalRevision(), call.getId());
      if (proposalOpt.isPresent()) {
        ProposalSummary proposal = proposalOpt.get();
        boolean unresolved =
            ProposalStatus.findByCode(proposal.status())
                .map(ProposalStatus::isUnresolved)
                .orElse(false);
        if (unresolved) {
          waitingDecision = true;
          paused.compareAndSet(
              null,
              new EngineRunResult.PausedForDecision(
                  proposal.id(), proposal.kind(), proposal.summary()));
        } else {
          hasResolvedOrOther = true;
        }
      } else {
        hasResolvedOrOther = true;
      }
    }
    if (waitingDecision) {
      paused.compareAndSet(null, new EngineRunResult.PausedForDecision(null, null, "等待用户确认挂起提案。"));
    } else if (hasResolvedOrOther) {
      external.set(true);
    }
  }
}
