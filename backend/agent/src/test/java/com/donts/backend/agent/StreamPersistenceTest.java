package com.donts.backend.agent;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents;
import com.donts.backend.agent.infrastructure.persistence.task.AgentMapper;
import com.donts.backend.agent.infrastructure.persistence.task.MybatisTaskStore;
import com.donts.backend.agent.infrastructure.persistence.task.StreamFenceRow;
import org.junit.jupiter.api.Test;

class StreamPersistenceTest {
  @Test
  void appendDoesNotLoadTaskView() {
    AgentMapper mapper = mock(AgentMapper.class);
    ConversationEvents events = mock(ConversationEvents.class);
    MybatisTaskStore store =
        new MybatisTaskStore(
            mapper, events, null, null, null, null, null, null, null, null, null, null, null, null);
    ExecutionLease lease =
        ExecutionLease.builder()
            .ownerId("owner")
            .conversationId("conversation")
            .taskId("task")
            .runId("run")
            .goalRevision(1)
            .fencing(1)
            .build();
    StreamFenceRow task = new StreamFenceRow("task", "conversation", 0);
    when(mapper.lockConversation("owner", "conversation")).thenReturn("conversation");
    when(mapper.streamFence(lease)).thenReturn(task);
    when(mapper.openStreamMessageForGoal("owner", "task", 1)).thenReturn("message");
    when(mapper.appendStreamMessage("message", "hello")).thenReturn(1);
    store.delta(lease, "hello");
    store.thinking(lease, "thought");
    verify(mapper, never()).task(anyString(), anyString());
  }
}
