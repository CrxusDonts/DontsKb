package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.domain.memory.service.PersonalMemoryPolicy;
import com.donts.backend.agent.infrastructure.engine.memory.PersonalMemoryModel;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.UserMessage;
import io.agentscope.core.model.*;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import reactor.core.publisher.Flux;

class PersonalMemoryAuditTest {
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
    when(memories.context("owner")).thenReturn(text.toString());
    var requests = new ArrayList<List<Msg>>();
    var model = new PersonalMemoryModel(recording(requests), memories, "owner");
    var input = List.<Msg>of(new UserMessage("user", "问题"));
    model.stream(input, List.of(), null).blockLast();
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
    when(memories.context("owner")).thenReturn("已确认偏好", "");
    var requests = new ArrayList<List<Msg>>();
    var model = new PersonalMemoryModel(recording(requests), memories, "owner");
    var input = List.<Msg>of(new UserMessage("user", "问题"));
    var response = model.stream(input, List.of(), null);
    response.blockLast();
    response.blockLast();
    assertThat(requests.getFirst().getFirst().getTextContent()).contains("已确认偏好");
    assertThat(requests.getLast()).isSameAs(input);
    assertThat(input).hasSize(1);
  }

  @Test
  void decoratorPreservesIndependentNativeModelCapabilities() {
    var requests = new ArrayList<List<Msg>>();
    Model delegate =
        new Model() {
          public String getModelName() {
            return "native-capable";
          }

          public int getContextWindowSize() {
            return 128000;
          }

          public boolean supportsNativeStructuredOutput() {
            return true;
          }

          public boolean supportsNativeStructuredOutputWithTools() {
            return false;
          }

          public Flux<ChatResponse> stream(
              List<Msg> messages, List<ToolSchema> tools, GenerateOptions options) {
            requests.add(messages);
            return Flux.empty();
          }
        };
    var model = new PersonalMemoryModel(delegate, mock(PersonalMemoryStore.class), "owner");
    assertThat(model.getModelName()).isEqualTo("native-capable");
    assertThat(model.getContextWindowSize()).isEqualTo(128000);
    assertThat(model.supportsNativeStructuredOutput()).isTrue();
    assertThat(model.supportsNativeStructuredOutputWithTools()).isFalse();
  }

  @Test
  void decoratorPreservesNativeStructuredOutputWithToolsWhenSupported() {
    Model delegate =
        new Model() {
          public String getModelName() {
            return "native-tools";
          }

          public boolean supportsNativeStructuredOutput() {
            return false;
          }

          public boolean supportsNativeStructuredOutputWithTools() {
            return true;
          }

          public Flux<ChatResponse> stream(
              List<Msg> messages, List<ToolSchema> tools, GenerateOptions options) {
            return Flux.empty();
          }
        };
    var model = new PersonalMemoryModel(delegate, mock(PersonalMemoryStore.class), "owner");
    assertThat(model.supportsNativeStructuredOutput()).isFalse();
    assertThat(model.supportsNativeStructuredOutputWithTools()).isTrue();
  }

  private static Model recording(List<List<Msg>> requests) {
    return new Model() {
      public String getModelName() {
        return "deterministic-no-network";
      }

      public Flux<ChatResponse> stream(
          List<Msg> messages, List<ToolSchema> tools, GenerateOptions options) {
        requests.add(messages);
        return Flux.empty();
      }
    };
  }
}
