package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.mcp.dto.ExternalActionLease;
import com.donts.backend.agent.application.mcp.port.McpConnectionStore;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.infrastructure.mcp.McpGateway;
import com.donts.backend.agent.infrastructure.persistence.approval.ApprovalMapper;
import com.donts.backend.agent.infrastructure.persistence.approval.ProposalRow;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents;
import com.donts.backend.agent.infrastructure.persistence.mcp.ExternalActionMapper;
import com.donts.backend.agent.infrastructure.persistence.mcp.McpMapper;
import com.donts.backend.agent.infrastructure.persistence.mcp.MybatisExternalActions;
import com.donts.backend.agent.infrastructure.persistence.task.AgentMapper;
import com.donts.backend.agent.infrastructure.persistence.task.TaskRow;
import com.donts.backend.identity.api.ExecutionIdentity;
import java.util.*;
import org.junit.jupiter.api.Test;

class ExternalActionBudgetTest {
  @Test
  void exhaustedApprovedWriteWasNeverDispatchedAndMustNotBecomeUnknown() {
    var mapper = mock(ExternalActionMapper.class);
    var approvals = mock(ApprovalMapper.class);
    var agents = mock(AgentMapper.class);
    var lease =
        new ExternalActionLease("proposal", "owner", "task", "connection", "session", 1, "write");
    var row = new ProposalRow();
    row.setId("proposal");
    row.setRunId("run");
    row.setGoalRevision(1);
    var task = new TaskRow();
    task.setId("task");
    task.setOwnerId("owner");
    task.setConversationId("conversation");
    task.setGoalRevision(1);
    task.setStatus("waiting_confirmation");
    when(mapper.expiring()).thenReturn(List.of());
    when(mapper.candidate())
        .thenReturn(
            new ExternalActionLease(
                "proposal", "owner", "task", "connection", "session", 0, "write"));
    when(mapper.claim("proposal")).thenReturn(1);
    when(mapper.rejectBeforeDispatch(eq(lease), anyString())).thenReturn(1);
    when(approvals.get("owner", "proposal")).thenReturn(row);
    when(agents.task("owner", "task")).thenReturn(task);
    var store =
        new MybatisExternalActions(
            mapper,
            approvals,
            agents,
            new ConversationEvents(agents),
            mock(McpMapper.class),
            mock(TaskStore.class),
            mock(McpConnectionStore.class),
            mock(McpGateway.class),
            mock(ExecutionIdentity.class));

    assertThat(store.claim()).isEmpty();
    verify(mapper).proposal("proposal", "rejected", null);
    verify(mapper, never()).proposal("proposal", "unknown", null);
    verify(agents).finishTask("task", "blocked", null, "budget_exhausted_before_dispatch");
    verify(mapper, never()).reserveVerification(any());
  }
}
