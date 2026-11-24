package com.donts.backend.agent.infrastructure.persistence.task;

import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents;
import org.junit.jupiter.api.Test;

class StreamMessagesCurrentTest {
  @Test
  void deltaIsWrittenOnlyToCurrentMessageAndEvent() {
    TaskStreamMapper mapper = mock(TaskStreamMapper.class);
    ConversationEvents events = mock(ConversationEvents.class);
    RunLease lease = RunLease.builder().taskId("task").conversationId("conversation").build();
    when(mapper.appendStreamMessage("message", "text")).thenReturn(1);
    new StreamMessageSupport(mapper, events).appendText(lease, "message", "text");
    verify(mapper).appendStreamMessage("message", "text");
    verifyNoMoreInteractions(mapper);
    verify(events).append(eq("task"), eq("conversation"), any(), any());
  }
}
