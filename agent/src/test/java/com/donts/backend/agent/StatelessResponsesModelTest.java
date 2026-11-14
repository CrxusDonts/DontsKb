package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;

import com.donts.backend.agent.infrastructure.engine.model.StatelessResponsesModel;
import io.agentscope.core.message.ContentBlock;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.MsgRole;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ThinkingBlock;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.model.GenerateOptions;
import io.agentscope.core.model.Model;
import io.agentscope.core.model.ToolSchema;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;
import reactor.core.publisher.Flux;

class StatelessResponsesModelTest {
  private static List<String> thinking(List<ContentBlock> content) {
    return content.stream()
        .filter(ThinkingBlock.class::isInstance)
        .map(block -> ((ThinkingBlock) block).getThinking())
        .toList();
  }

  private static Model delegate(AtomicReference<List<Msg>> forwarded, ChatResponse response) {
    return new Model() {
      public String getModelName() {
        return "deterministic";
      }

      public Flux<ChatResponse> stream(
          List<Msg> messages, List<ToolSchema> tools, GenerateOptions options) {
        forwarded.set(messages);
        return Flux.just(response);
      }
    };
  }

  @Test
  void terminalRawReasoningIsNotPromotedToLiveTextAndIsNotReplayed() {
    var forwarded = new AtomicReference<List<Msg>>();
    var model =
        new StatelessResponsesModel(
            delegate(
                forwarded,
                ChatResponse.builder()
                    .content(
                        List.of(
                            ThinkingBlock.builder()
                                .metadata(Map.of("openai.reasoning.text", "先看材料"))
                                .build(),
                            TextBlock.builder().text("答案").build()))
                    .finishReason("stop")
                    .build()));
    Msg previous =
        Msg.builder()
            .role(MsgRole.ASSISTANT)
            .content(
                List.of(
                    ThinkingBlock.builder().thinking("不能重放").build(),
                    TextBlock.builder().text("上次回答").build()))
            .build();

    var responses = model.stream(List.of(previous), List.of(), null).collectList().block();

    assertThat(responses).hasSize(1);
    assertThat(thinking(responses.getFirst().getContent())).isEmpty();
    assertThat(forwarded.get()).hasSize(1);
    assertThat(forwarded.get().getFirst().getContent())
        .noneMatch(ThinkingBlock.class::isInstance)
        .anyMatch(block -> block instanceof TextBlock text && text.getText().equals("上次回答"));
  }

  @Test
  void encryptedThinkingStaysReplayable() {
    var forwarded = new AtomicReference<List<Msg>>();
    var encrypted =
        ThinkingBlock.builder()
            .thinking("可重放")
            .metadata(Map.of("openai.reasoning.encrypted_content", "enc"))
            .build();
    var model =
        new StatelessResponsesModel(
            delegate(
                forwarded,
                ChatResponse.builder()
                    .content(List.of(encrypted, TextBlock.builder().text("答案").build()))
                    .finishReason("stop")
                    .build()));
    Msg previous = Msg.builder().role(MsgRole.ASSISTANT).content(List.of(encrypted)).build();

    var responses = model.stream(List.of(previous), List.of(), null).collectList().block();

    assertThat(thinking(responses.getFirst().getContent())).containsExactly("可重放");
    assertThat(forwarded.get().getFirst().getContent()).containsExactly(encrypted);
  }

  @Test
  void blankThinkingWithoutReplayDataIsDropped() {
    var model =
        new StatelessResponsesModel(
            delegate(
                new AtomicReference<>(),
                ChatResponse.builder()
                    .content(
                        List.of(
                            ThinkingBlock.builder().build(),
                            TextBlock.builder().text("答案").build()))
                    .finishReason("stop")
                    .build()));

    var responses = model.stream(List.of(), List.of(), null).collectList().block();

    assertThat(responses.getFirst().getContent()).noneMatch(ThinkingBlock.class::isInstance);
  }
}
