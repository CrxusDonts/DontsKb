package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.domain.memory.service.PersonalMemoryPolicy;
import com.donts.backend.agent.infrastructure.engine.memory.PersonalMemoryContext;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.UserMessage;
import io.agentscope.core.model.*;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

class PersonalMemoryAuditTest {
  private static final RunLease LEASE = RunLease.builder().ownerId("owner").build();

  @ParameterizedTest
  @ValueSource(ints = {11, 50})
  void everyLegalMultilineMemoryReachesProviderWithoutSilentLineTruncation(int count) {
    var text = new StringBuilder();
    for (int i = 0; i < count; i++) {
      String content =
          PersonalMemoryPolicy.content("条" + "\n".repeat(1016) + String.format("end-%03d", i));
      text.append("[memory-").append(i).append(" r1] ").append(content).append('\n');
    }
    var memories = mock(PersonalMemoryStore.class);
    when(memories.recall(LEASE, null)).thenReturn(text.toString());
    var requests = new ArrayList<List<Msg>>();
    var model = new PersonalMemoryContext(memories, LEASE, null);
    var input = List.<Msg>of(new UserMessage("user", "问题"));
    requests.add(model.messages(input));
    assertThat(requests).hasSize(1);
    assertThat(requests.getFirst().getFirst().getTextContent())
        .contains(String.format("end-%03d", count - 1));
    for (int i = 0; i < count; i++) {
      assertThat(requests.getFirst().getFirst().getTextContent()).contains("[memory-" + i + " r1]");
    }
    assertThat(input).hasSize(1);
  }

  @Test
  void resubscriptionReadsAuthorityAgainSoRevocationNeverLeaksPreviousRequest() {
    var memories = mock(PersonalMemoryStore.class);
    when(memories.recall(LEASE, null)).thenReturn("已确认偏好", "");
    var requests = new ArrayList<List<Msg>>();
    var model = new PersonalMemoryContext(memories, LEASE, null);
    var input = List.<Msg>of(new UserMessage("user", "问题"));
    requests.add(model.messages(input));
    requests.add(model.messages(input));
    assertThat(requests.getFirst().getFirst().getTextContent()).contains("已确认偏好");
    assertThat(requests.getLast()).isSameAs(input);
    assertThat(input).hasSize(1);
  }
}
