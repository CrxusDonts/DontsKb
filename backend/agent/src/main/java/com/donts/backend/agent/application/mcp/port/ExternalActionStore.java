package com.donts.backend.agent.application.mcp.port;

import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.mcp.dto.ExternalActionLease;
import com.donts.backend.agent.application.mcp.dto.McpActionContent;
import com.donts.backend.agent.application.mcp.dto.McpConnectionData;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.mcp.model.ExternalReceipt;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.util.Optional;

/**
 * 经用户批准的外部 MCP 写入操作队列、派发租约与结果持久化端口。
 */
public interface ExternalActionStore {
  ProposalSummary prepare(RunLease lease, String call, McpActionContent content);

  /** 在 Bypass 模式下将刚冻结的 PENDING 外部操作提案标记为 autoApproved（暂不入队远程队列）。 */
  default void markAutoApproved(RunLease lease, String proposalId) {}

  /**
   * 在任务原子切换至 WAITING_CONFIRMATION 并关闭运行租约的同一事务内，
   * 将当前目标修订下已标记 autoApproved 的外部操作入队至 agent_external_operations 并推进为 EXECUTING。
   */
  default void enqueueAutoApproved(
      String ownerId, String taskId, long goalRevision, String sessionDigest) {}

  ProposalSummary approve(
      SessionReference session, String proposal, String operation, String digest);

  Optional<ExternalActionLease> claim();

  McpConnectionData authorize(ExternalActionLease lease);

  void finish(ExternalActionLease lease, ExternalReceipt receipt);

  void unknown(ExternalActionLease lease);

  void rejectBeforeDispatch(ExternalActionLease lease, String reason);
}
