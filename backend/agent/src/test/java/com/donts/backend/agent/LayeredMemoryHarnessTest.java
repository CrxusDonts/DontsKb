package com.donts.backend.agent;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.any;
import static org.mockito.Mockito.anyString;
import static org.mockito.Mockito.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.approval.port.ApprovalStore;
import com.donts.backend.agent.application.capability.TaskToolCatalog;
import com.donts.backend.agent.application.execution.LoopProgressGuard;
import com.donts.backend.agent.application.execution.dto.ExecutionItemDetail;
import com.donts.backend.agent.application.execution.tool.ToolDispatcher;
import com.donts.backend.agent.application.memory.EpisodeMemorySearch;
import com.donts.backend.agent.application.memory.dto.EpisodeMemoryHit;
import com.donts.backend.agent.application.memory.dto.PreferenceEvidence;
import com.donts.backend.agent.application.memory.dto.PreferenceOutcome;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.infrastructure.engine.AgentScopeToolBridge;
import com.donts.backend.agent.infrastructure.engine.HarnessFactory;
import com.donts.backend.agent.infrastructure.engine.TaskExecutionMiddleware;
import com.donts.backend.agent.infrastructure.engine.memory.MemoryToolHandlers;
import com.donts.backend.agent.infrastructure.engine.memory.NativePreferenceSave;
import com.donts.backend.agent.infrastructure.engine.prompt.AgentPromptComposer;
import com.donts.backend.identity.api.ExecutionIdentity;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.event.AgentResultEvent;
import io.agentscope.core.event.RequireUserConfirmEvent;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.message.ToolUseBlock;
import io.agentscope.core.model.ChatResponse;
import io.agentscope.core.model.ToolSchema;
import io.agentscope.core.state.InMemoryAgentStateStore;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import reactor.core.scheduler.Schedulers;

class LayeredMemoryHarnessTest {
  private static final Set<String> MEMORY_TOOLS =
      Set.of("memory_save", "memory_correct", "memory_forget", "recall_episodes");

  @Test
  void frozenCatalogAdmitsAndDescribesMemoryToolsOnlyWhenPresent() {
    var base = new UnifiedHarnessTest().currentSnapshot();
    var snapshot = withMemoryTools(base);
    assertThat(TaskToolCatalog.expected(snapshot)).containsAll(MEMORY_TOOLS);
    assertThat(AgentPromptComposer.compose(snapshot))
        .contains("memory_save", "memory_correct", "memory_forget", "recall_episodes");
    assertThat(AgentPromptComposer.compose(base)).doesNotContain("memory_save", "recall_episodes");

    var partial = new HashSet<>(snapshot.toolNames());
    partial.remove("memory_forget");
    var broken = snapshot.toBuilder().toolNames(partial).build();
    assertThatThrownBy(() -> TaskToolCatalog.expected(broken))
        .isInstanceOf(IllegalStateException.class);
  }

  @Test
  void actualHarnessShowsEveryMemorySchemaAndReturnsBudgetedProductReceipts() {
    var fixture = new UnifiedHarnessTest();
    var snapshot = withMemoryTools(fixture.currentSnapshot());
    UUID owner = UUID.randomUUID();
    UUID conversation = UUID.randomUUID();
    var lease =
        fixture.lease.toBuilder()
            .ownerId(owner.toString())
            .conversationId(conversation.toString())
            .build();
    var preferences = mock(PersonalMemoryStore.class);
    var episodes = mock(EpisodeMemorySearch.class);
    var handlers =
        new MemoryToolHandlers(preferences, new NativePreferenceSave(preferences), episodes);
    var identity = mock(ExecutionIdentity.class);
    when(identity.isActive(new ExecutionIdentity.SessionReference(owner.toString(), "digest")))
        .thenReturn(true);
    var dispatcher =
        new ToolDispatcher(
            List.of(
                handlers.observePersonalPreference(),
                handlers.correctPersonalPreference(),
                handlers.forgetPersonalPreference(),
                handlers.recallAgentEpisodes()),
            fixture.budgets,
            fixture.history,
            mock(ApprovalStore.class),
            new LoopProgressGuard(),
            identity,
            Clock.systemUTC());
    var toolkit = fixture.toolkit();
    var bridge = new AgentScopeToolBridge(dispatcher, Schedulers.immediate());
    bridge.attach(
        toolkit,
        lease,
        snapshot,
        () -> true,
        null,
        new AtomicReference<>(),
        new AtomicReference<>());
    var middleware =
        new TaskExecutionMiddleware(
            fixture.budgets,
            fixture.history,
            lease,
            fixture.policy,
            snapshot,
            () -> true,
            Schedulers.immediate(),
            preferences,
            dispatcher.registeredNames(),
            null);
    var priorTask = UUID.randomUUID();
    var priorConversation = UUID.randomUUID();
    var hit =
        EpisodeMemoryHit.builder()
            .taskId(priorTask)
            .conversationId(priorConversation)
            .conversationTitle("以前的周报")
            .status("completed")
            .goal("回顾周报")
            .answerExcerpt("历史交付摘要")
            .deliveries(List.of())
            .endedAt(Instant.EPOCH)
            .build();
    when(episodes.search(owner, conversation, "周报")).thenReturn(List.of(hit));
    var id = UUID.randomUUID().toString();
    String saveQuote = "以后周报先列风险。";
    String correction = "以后周报先列进展。";
    String withdrawal = "忘记我的周报偏好。";
    var observed = new PreferenceEvidence("周报", "周报", "先列风险", saveQuote);
    var corrected = new PreferenceEvidence("周报", "周报", "先列进展", correction);
    when(preferences.observe(lease, observed)).thenReturn(PreferenceOutcome.SAVED);
    when(preferences.correct(lease, id, 1, corrected)).thenReturn(PreferenceOutcome.SAVED);
    when(preferences.forget(lease, id, 2, withdrawal)).thenReturn(PreferenceOutcome.FORGOTTEN);
    when(preferences.recall(lease, null)).thenReturn("", "旧偏好 [" + id + " r1]", "刚更正后的样本", "", "");

    var turn = new AtomicInteger();
    var model =
        fixture.model(
            (messages, tools) -> {
              assertThat(tools)
                  .extracting(ToolSchema::getName)
                  .containsAll(MEMORY_TOOLS)
                  .doesNotContain("memory_get", "memory_search", "write_file");
              int step = turn.getAndIncrement();
              String outputs =
                  messages.stream()
                      .flatMap(message -> message.getContentBlocks(ToolResultBlock.class).stream())
                      .map(block -> block.getOutput().toString())
                      .toList()
                      .toString();
              return switch (step) {
                case 0 -> {
                  ToolSchema save =
                      tools.stream()
                          .filter(tool -> "memory_save".equals(tool.getName()))
                          .findFirst()
                          .orElseThrow();
                  Map<?, ?> fields = (Map<?, ?>) save.getParameters().get("properties");
                  Map<?, ?> quote = (Map<?, ?>) fields.get("quote");
                  assertThat(String.valueOf(quote.get("description"))).contains("本轮用户本人", "完整原话");
                  assertThat(quote.get("maxLength")).isEqualTo(1024);
                  yield call(
                      "memory_save",
                      Map.of(
                          "topic", "周报", "scope", "周报", "assertion", "先列风险", "quote", saveQuote));
                }
                case 1 -> {
                  assertThat(outputs).contains("SAVED");
                  assertThat(messages)
                      .anySatisfy(message -> assertThat(message.getTextContent()).contains("旧偏好"));
                  yield call(
                      "memory_correct",
                      Map.of(
                          "id",
                          id,
                          "revision",
                          1,
                          "topic",
                          "周报",
                          "scope",
                          "周报",
                          "assertion",
                          "先列进展",
                          "quote",
                          correction));
                }
                case 2 -> {
                  assertThat(outputs).contains("SAVED");
                  yield call("memory_forget", Map.of("id", id, "revision", 2, "quote", withdrawal));
                }
                case 3 -> {
                  assertThat(outputs).contains("FORGOTTEN");
                  assertThat(messages)
                      .noneMatch(
                          message -> String.valueOf(message.getTextContent()).contains("刚更正后的样本"));
                  yield call("recall_episodes", Map.of("query", "周报"));
                }
                case 4 -> {
                  assertThat(outputs)
                      .contains(priorTask.toString(), priorConversation.toString(), "历史交付摘要");
                  yield fixture.text();
                }
                default -> throw new AssertionError("Unexpected model request");
              };
            });
    try (var harness =
        HarnessFactory.agent(model, new InMemoryAgentStateStore(), toolkit, middleware, snapshot)) {
      var context =
          RuntimeContext.builder().userId(owner.toString()).sessionId(lease.runId()).build();
      var events =
          harness
              .streamEvents(String.join("\n", saveQuote, correction, withdrawal), context)
              .collectList()
              .block(Duration.ofSeconds(10));
      assertThat(events)
          .anyMatch(AgentResultEvent.class::isInstance)
          .noneMatch(RequireUserConfirmEvent.class::isInstance);
    }
    assertThat(turn).hasValue(5);
    for (String name : MEMORY_TOOLS) {
      verify(fixture.budgets)
          .reserveTool(eq(lease), eq(name), anyString(), anyString(), eq(false), eq(false));
    }
    verify(preferences).observe(lease, observed);
    verify(preferences).correct(lease, id, 1, corrected);
    verify(preferences).forget(lease, id, 2, withdrawal);
    verify(preferences, times(5)).recall(lease, null);
    verify(episodes).search(owner, conversation, "周报");

    var items = ArgumentCaptor.forClass(ExecutionItemDetail.class);
    verify(fixture.history, org.mockito.Mockito.atLeast(8)).toolExecution(any(), items.capture());
    assertThat(
            items.getAllValues().stream().filter(item -> MEMORY_TOOLS.contains(item.item().name())))
        .hasSize(8)
        .allSatisfy(
            item ->
                assertThat(item.input() + item.output())
                    .doesNotContain(saveQuote, correction, withdrawal, "历史交付摘要"));
  }

  private static CapabilitySnapshot withMemoryTools(CapabilitySnapshot base) {
    var names = new HashSet<>(base.toolNames());
    names.addAll(MEMORY_TOOLS);
    return base.toBuilder().toolNames(names).build();
  }

  private static ChatResponse call(String name, Map<String, Object> args) {
    var tool = ToolUseBlock.builder().id("call-" + name).name(name).input(args).build();
    return ChatResponse.builder().content(List.of(tool)).finishReason("tool_calls").build();
  }
}
