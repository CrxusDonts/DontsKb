package com.donts.backend.agent.infrastructure.persistence.task;

import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents;
import org.junit.jupiter.api.Test;

class StreamMessagesCurrentTest {
  @Test
  void deltaIsWrittenOnlyToCurrentMessageAndEvent() {
    AgentMapper mapper = mock(AgentMapper.class);
    ConversationEvents events = mock(ConversationEvents.class);
    ExecutionLease lease =
        ExecutionLease.builder().taskId("task").conversationId("conversation").build();
    when(mapper.appendStreamMessage("message", "text")).thenReturn(1);
    new StreamMessages(mapper, events).text(lease, "message", "text");
    verify(mapper).appendStreamMessage("message", "text");
    verifyNoMoreInteractions(mapper);
    verify(events).append(eq("task"), eq("conversation"), any(), any());
  }
}
