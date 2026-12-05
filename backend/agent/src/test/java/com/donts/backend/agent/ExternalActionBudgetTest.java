package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.mcp.dto.ExternalActionLease;
import com.donts.backend.agent.application.mcp.port.McpConnectionStore;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.infrastructure.mcp.McpGateway;
import com.donts.backend.agent.infrastructure.persistence.approval.ApprovalMapper;
import com.donts.backend.agent.infrastructure.persistence.approval.ProposalRow;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationMapper;
import com.donts.backend.agent.infrastructure.persistence.mcp.ExternalActionMapper;
import com.donts.backend.agent.infrastructure.persistence.mcp.McpMapper;
import com.donts.backend.agent.infrastructure.persistence.mcp.MybatisExternalActionStore;
import com.donts.backend.agent.infrastructure.persistence.task.TaskMapper;
import com.donts.backend.agent.infrastructure.persistence.task.TaskRow;
import com.donts.backend.identity.api.ExecutionIdentity;
import java.util.List;
import org.junit.jupiter.api.Test;

class ExternalActionBudgetTest {
  @Test
  void exhaustedApprovedWriteWasNeverDispatchedAndMustNotBecomeUnknown() {
    var mapper = mock(ExternalActionMapper.class);
    var approvals = mock(ApprovalMapper.class);
    var taskMapper = mock(TaskMapper.class);
    var conversations = mock(ConversationMapper.class);
    var lease =
        ExternalActionLease.builder()
            .proposalId("proposal")
            .ownerId("owner")
            .taskId("task")
            .connectionId("connection")
            .sessionDigest("session")
            .fencing(1)
            .build();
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
            ExternalActionLease.builder()
                .proposalId("proposal")
                .ownerId("owner")
                .taskId("task")
                .connectionId("connection")
                .sessionDigest("session")
                .fencing(0)
                .build());
    when(mapper.claim("proposal")).thenReturn(1);
    when(mapper.rejectBeforeDispatch(eq(lease), anyString())).thenReturn(1);
    when(approvals.get("owner", "proposal")).thenReturn(row);
    when(taskMapper.task("owner", "task")).thenReturn(task);
    var store =
        new MybatisExternalActionStore(
            mapper,
            approvals,
            taskMapper,
            conversations,
            new ConversationEvents(
                conversations,
                taskMapper,
                new com.donts.backend.agent.infrastructure.events.EventSignal(),
                null,
                null),
            mock(McpMapper.class),
            mock(TaskFence.class),
            mock(McpConnectionStore.class),
            mock(McpGateway.class),
            mock(ExecutionIdentity.class),
            org.mockito.Mockito.mock(
                com.donts.backend.agent.application.mcp.port.McpBusinessAccessStore.class),
            null);

    assertThat(store.claim()).isEmpty();
    verify(mapper).proposal("proposal", "rejected", null);
    verify(mapper, never()).proposal("proposal", "unknown", null);
    verify(taskMapper).forceTaskStatus("task", "blocked", null, "budget_exhausted_before_dispatch");
    verify(mapper, never()).refundWriteReservation(anyString(), anyLong());
  }
}
