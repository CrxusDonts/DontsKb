package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.donts.backend.agent.infrastructure.engine.TaskKindResolver;
import com.donts.backend.agent.infrastructure.engine.model.MeteredModel;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import io.agentscope.core.message.*;
import io.agentscope.core.model.*;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CancellationException;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import reactor.core.publisher.Flux;
import reactor.core.scheduler.Schedulers;

class TaskKindResolverTest {
  final TaskKindResolver resolver = new TaskKindResolver(Schedulers.immediate());

  Model model(Flux<ChatResponse> responses) {
    return new Model() {
      public String getModelName() {
        return "contract";
      }

      public Flux<ChatResponse> stream(
          List<Msg> messages, List<ToolSchema> tools, GenerateOptions options) {
        assertThat(messages.getFirst().getTextContent())
            .contains("判断任务类型", "answer", "research", "edit", "collect", "action");
        assertThat(messages.getLast().getTextContent())
            .contains("目标原文", "页面", "收集卡片", "已冻结的服务操作工具");
        assertThat(tools).extracting(ToolSchema::getName).containsExactly("choose_task_kind");
        assertThat(options.getMaxTokens()).isGreaterThanOrEqualTo(2048);
        assertThat(options.getToolChoice()).isEqualTo(new ToolChoice.Specific("choose_task_kind"));
        return responses;
      }
    };
  }

  Flux<ChatResponse> choice(String kind) {
    return Flux.just(
        ChatResponse.builder()
            .content(
                List.of(
                    ToolUseBlock.builder()
                        .id("choice")
                        .name("choose_task_kind")
                        .input(Map.of("kind", kind, "reason", "符合用户目标"))
                        .build()))
            .finishReason("tool_calls")
            .build());
  }

  @Test
  void acceptsFiveKindsWithOneMeteredRequestEach() {
    AtomicInteger requests = new AtomicInteger();
    for (String kind : List.of("answer", "research", "edit", "collect", "action")) {
      Model metered =
          new MeteredModel(
              model(choice(kind)), requests::incrementAndGet, () -> true, Schedulers.immediate());
      var result = resolver.resolve(metered, "目标原文", 0, 0, true, () -> true);
      assertThat(result.kind()).isEqualTo(kind);
      assertThat(result.reason()).isEqualTo("符合用户目标");
      assertThat(result.fallback()).isFalse();
    }
    assertThat(requests).hasValue(5);
  }

  @Test
  void assemblesFragmentedChoiceAfterReasoningWithOneReservation() {
    var chunks = new java.util.ArrayList<ChatResponse>();
    chunks.add(
        ChatResponse.builder()
            .content(List.of(ThinkingBlock.builder().thinking("先判断目标").build()))
            .build());
    chunks.add(
        ChatResponse.builder()
            .content(
                List.of(
                    ToolUseBlock.builder()
                        .id("choice")
                        .name("choose_task_kind")
                        .input(Map.of())
                        .build()))
            .build());
    for (String part : List.of("{\"kind\":", "\"edit\",", "\"reason\":\"修改文章\"}")) {
      chunks.add(
          ChatResponse.builder()
              .content(
                  List.of(
                      ToolUseBlock.builder()
                          .id("")
                          .name("__fragment__")
                          .input(Map.of())
                          .content(part)
                          .build()))
              .build());
    }
    chunks.add(ChatResponse.builder().content(List.of()).finishReason("tool_calls").build());
    var requests = new AtomicInteger();
    Model metered =
        new MeteredModel(
            model(Flux.fromIterable(chunks)),
            requests::incrementAndGet,
            () -> true,
            Schedulers.immediate());
    var result = resolver.resolve(metered, "目标原文", 1, 0, false, () -> true);
    assertThat(result.kind()).isEqualTo("edit");
    assertThat(result.reason()).isEqualTo("修改文章");
    assertThat(result.fallback()).isFalse();
    assertThat(requests).hasValue(1);
  }

  @Test
  void constraintsCannotDropContextOrInventActionPermissions() {
    assertThat(resolver.resolve(model(choice("answer")), "目标原文", 1, 0, false, () -> true).kind())
        .isEqualTo("research");
    assertThat(resolver.resolve(model(choice("answer")), "目标原文", 0, 1, false, () -> true).kind())
        .isEqualTo("research");
    assertThat(resolver.resolve(model(choice("action")), "目标原文", 0, 0, false, () -> true).kind())
        .isEqualTo("answer");
    var constrained = resolver.resolve(model(choice("action")), "目标原文", 1, 1, false, () -> true);
    assertThat(constrained.kind()).isEqualTo("research");
    assertThat(constrained.fallback()).isTrue();
  }

  @Test
  void failuresTimeoutAndInvalidResponsesFallBackDeterministically() {
    List<Flux<ChatResponse>> invalid =
        List.of(
            Flux.error(new IllegalStateException("provider failed")),
            Flux.error(new TimeoutException()),
            choice("auto"),
            choice("invalid"),
            Flux.empty(),
            Flux.just(
                ChatResponse.builder()
                    .content(List.of(TextBlock.builder().text("answer").build()))
                    .finishReason("stop")
                    .build()),
            choice("edit").concatWith(choice("collect")),
            Flux.just(
                ChatResponse.builder()
                    .content(
                        List.of(
                            ToolUseBlock.builder()
                                .id("bad")
                                .name("wrong_tool")
                                .input(Map.of("kind", "edit", "reason", "x"))
                                .build()))
                    .finishReason("tool_calls")
                    .build()),
            Flux.just(
                ChatResponse.builder()
                    .content(
                        List.of(
                            ToolUseBlock.builder()
                                .id("long")
                                .name("choose_task_kind")
                                .input(Map.of("kind", "edit", "reason", "文".repeat(201)))
                                .build()))
                    .finishReason("tool_calls")
                    .build()));
    for (var response : invalid) {
      for (int context : List.of(0, 1)) {
        var result = resolver.resolve(model(response), "目标原文", 0, context, false, () -> true);
        assertThat(result.kind()).isEqualTo(context == 0 ? "answer" : "research");
        assertThat(result.fallback()).isTrue();
        assertThat(result.reason()).doesNotContain("provider failed");
      }
    }
  }

  @Test
  void failedProviderAttemptStillConsumesExactlyOneModelReservation() {
    AtomicInteger requests = new AtomicInteger();
    Model metered =
        new MeteredModel(
            model(Flux.error(new IllegalStateException("provider failed"))),
            requests::incrementAndGet,
            () -> true,
            Schedulers.immediate());
    var result = resolver.resolve(metered, "目标原文", 0, 0, false, () -> true);
    assertThat(result.kind()).isEqualTo("answer");
    assertThat(result.fallback()).isTrue();
    assertThat(requests).hasValue(1);
  }

  @Test
  void exhaustedBudgetLostLeaseAndCancellationAreNeverConvertedToFallback() {
    for (ErrorCode code : List.of(ErrorCode.AGENT_BUDGET_EXHAUSTED, ErrorCode.AGENT_LEASE_LOST)) {
      Model metered =
          new MeteredModel(
              model(choice("edit")),
              () -> {
                throw new BusinessException(code);
              },
              () -> true,
              Schedulers.immediate());
      assertThatThrownBy(() -> resolver.resolve(metered, "目标原文", 0, 0, false, () -> true))
          .isInstanceOf(BusinessException.class);
    }
    assertThatThrownBy(
            () -> resolver.resolve(model(choice("edit")), "目标原文", 0, 0, false, () -> false))
        .isInstanceOf(CancellationException.class);
  }
}
