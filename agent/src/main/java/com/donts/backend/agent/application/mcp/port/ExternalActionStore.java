package com.donts.backend.agent.application.mcp.port;

import com.donts.backend.agent.application.approval.dto.ProposalSummary;
import com.donts.backend.agent.application.mcp.dto.ExternalActionLease;
import com.donts.backend.agent.application.mcp.dto.McpActionContent;
import com.donts.backend.agent.application.mcp.dto.McpConnectionData;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.domain.mcp.model.ExternalReceipt;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.util.Optional;

public interface ExternalActionStore {
  ProposalSummary prepare(ExecutionLease lease, String call, McpActionContent content);

  ProposalSummary approve(
      SessionReference session, String proposal, String operation, String digest);

  ProposalSummary reconcile(
      SessionReference session, String proposal, String operation, String digest);

  Optional<ExternalActionLease> claim();

  McpConnectionData authorize(ExternalActionLease lease, boolean write);

  void finish(ExternalActionLease lease, ExternalReceipt receipt);

  void unknown(ExternalActionLease lease);

  void rejectBeforeDispatch(ExternalActionLease lease, String reason);
}
