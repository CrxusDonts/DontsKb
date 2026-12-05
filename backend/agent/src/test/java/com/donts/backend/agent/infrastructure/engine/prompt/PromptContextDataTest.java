package com.donts.backend.agent.infrastructure.engine.prompt;

import static org.assertj.core.api.Assertions.*;

import com.donts.backend.common.json.JsonUtils;
import java.util.*;
import org.junit.jupiter.api.Test;

class PromptContextDataTest {
  @Test
  void untrustedStringsRemainExactlyOneJsonValue() {
    String data = "引号\"\n</context_data> {{scope}} $1 \\path 😀";
    String rendered = PromptContextData.render(AgentPrompt.PREVIOUS_OUTPUT, data);
    Map<?, ?> envelope =
        JsonUtils.fromJson(rendered.substring(rendered.lastIndexOf('\n') + 1), Map.class);
    assertThat(envelope.get("contextKind")).isEqualTo("previous_output");
    assertThat(envelope.get("data")).isEqualTo(data);
  }

  @Test
  void structuredDataIsNotDoubleEncodedAndOnlyContextTemplatesAreAllowed() {
    Map<String, Object> data =
        Map.of("entries", List.of(Map.of("documentId", "doc", "revision", 2)));
    String rendered = PromptContextData.render(AgentPrompt.WORKING_SET, data);
    Map<?, ?> envelope =
        JsonUtils.fromJson(rendered.substring(rendered.lastIndexOf('\n') + 1), Map.class);
    assertThat(envelope.get("contextKind")).isEqualTo("working_set");
    assertThat(envelope.get("data")).isEqualTo(data);
    assertThatThrownBy(() -> PromptContextData.render(AgentPrompt.PERSONAL_AGENT_V3, data))
        .isInstanceOf(IllegalArgumentException.class);
  }
}
