package com.donts.backend.agent;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationMapper;
import com.donts.backend.agent.infrastructure.persistence.task.MybatisTaskStreamStore;
import com.donts.backend.agent.infrastructure.persistence.task.StreamFenceRow;
import com.donts.backend.agent.infrastructure.persistence.task.TaskMapper;
import com.donts.backend.agent.infrastructure.persistence.task.TaskStreamMapper;
import org.junit.jupiter.api.Test;

class StreamPersistenceTest {
  @Test
  void appendDoesNotLoadTaskView() {
    TaskStreamMapper streams = mock(TaskStreamMapper.class);
    ConversationMapper conversations = mock(ConversationMapper.class);
    TaskMapper tasks = mock(TaskMapper.class);
    TaskFence fence = mock(TaskFence.class);
    ConversationEvents events = mock(ConversationEvents.class);
    MybatisTaskStreamStore store =
        new MybatisTaskStreamStore(streams, conversations, tasks, fence, events, null, null);
    RunLease lease =
        RunLease.builder()
            .ownerId("owner")
            .conversationId("conversation")
            .taskId("task")
            .runId("run")
            .goalRevision(1)
            .fencing(1)
            .build();
    StreamFenceRow task = new StreamFenceRow("task", "conversation", 0);
    when(conversations.lockConversation("owner", "conversation")).thenReturn("conversation");
    when(streams.streamFence(lease)).thenReturn(task);
    when(streams.openStreamMessageForGoal("owner", "task", 1)).thenReturn("message");
    when(streams.appendStreamMessage("message", "hello")).thenReturn(1);
    store.delta(lease, "hello");
    store.thinking(lease, "thought");
    verify(tasks, never()).task(anyString(), anyString());
  }
}
