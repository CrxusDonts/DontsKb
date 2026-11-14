package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.donts.backend.agent.domain.memory.service.PersonalMemoryPolicy;
import com.donts.backend.common.error.BusinessException;
import org.junit.jupiter.api.Test;

class PersonalMemoryTest {
  @Test
  void explicitPersonalFactsCannotContainCredentialsOrSignedUrls() {
    assertThat(PersonalMemoryPolicy.content("  喜欢中文简洁回答  ")).isEqualTo("喜欢中文简洁回答");
    for (String value :
        java.util.List.of(
            "Bearer secret-value",
            "sk-proj-sensitive",
            "https://example.com/a?X-Amz-Signature=abc",
            "password=private",
            "",
            "x".repeat(1025))) {
      assertThatThrownBy(() -> PersonalMemoryPolicy.content(value))
          .isInstanceOf(BusinessException.class);
    }
  }

  @Test
  void nativeMemoryReadsAreEphemeralAndSeeCorrectionAndDeletionOnNextRequest() {
    var store =
        org.mockito.Mockito.mock(
            com.donts.backend.agent.application.memory.port.PersonalMemoryStore.class);
    org.mockito.Mockito.when(store.context("owner")).thenReturn("偏好简洁", "偏好详细", "");
    var requests = new java.util.ArrayList<java.util.List<io.agentscope.core.message.Msg>>();
    var context =
        new com.donts.backend.agent.infrastructure.engine.memory.PersonalMemoryContext(
            store, "owner");
    var input =
        java.util.List.of(
            io.agentscope.core.message.Msg.builder()
                .role(io.agentscope.core.message.MsgRole.USER)
                .textContent("问题")
                .build());
    for (int n = 0; n < 3; n++) requests.add(context.messages(input));
    assertThat(requests.get(0).getFirst().getTextContent()).contains("偏好简洁");
    assertThat(requests.get(1).getFirst().getTextContent()).contains("偏好详细").doesNotContain("偏好简洁");
    assertThat(requests.get(2)).isSameAs(input);
    assertThat(input).hasSize(1);
  }
}
