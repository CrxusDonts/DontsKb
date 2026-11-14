package com.donts.backend.agent.application.task.port;

import com.donts.backend.agent.application.conversation.dto.*;
import java.util.List;

public interface ConversationStore {
  ConversationView createConversation(String owner, String operationId);

  List<ConversationView> conversations(String owner);

  ConversationSnapshot snapshot(String owner, String conversationId);

  List<AgentEventView> events(String owner, String conversationId, long after);

  long firstSequence(String owner, String conversationId);
}
