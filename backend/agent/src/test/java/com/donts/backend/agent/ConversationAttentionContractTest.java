package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.agent.application.conversation.dto.ConversationView;
import com.donts.backend.common.json.JsonUtils;
import org.junit.jupiter.api.Test;

class ConversationAttentionContractTest {
  @Test
  void conversationMetadataExposesActionTargetsInsteadOfConversationStateCounters() {
    String json =
        JsonUtils.toJson(ConversationView.builder().id("conversation").title("继续聊").build());
    assertThat(json).doesNotContain("activeTasks", "pendingApprovals", "completedTasks");
    assertThat(json).contains("\"attention\":[]");
  }
}
