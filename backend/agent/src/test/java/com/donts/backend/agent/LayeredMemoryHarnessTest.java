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
import com.donts.backend.agent.application.memory.dto.PreferenceCandidate;
import com.donts.backend.agent.application.memory.dto.PreferenceEvidence;
import com.donts.backend.agent.application.memory.dto.PreferenceListPage;
import com.donts.backend.agent.application.memory.dto.PreferenceReceipt;
import com.donts.backend.agent.application.memory.port.PersonalMemoryStore;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.domain.task.model.AgentToolNames;
import com.donts.backend.agent.infrastructure.engine.AgentScopeToolBridge;
import com.donts.backend.agent.infrastructure.engine.HarnessFactory;
import com.donts.backend.agent.infrastructure.engine.TaskExecutionMiddleware;
import com.donts.backend.agent.infrastructure.engine.memory.MemoryToolHandler;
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
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import reactor.core.scheduler.Schedulers;

class LayeredMemoryHarnessTest {
  @Test
  void frozenCatalogAdmitsSingleUnifiedMemoryToolOnlyWhenPresent() {
    var base = new UnifiedHarnessTest().currentSnapshot();
    var snapshot = withMemoryTool(base);
    assertThat(TaskToolCatalog.expected(snapshot)).contains(AgentToolNames.MEMORY);
    assertThat(TaskToolCatalog.expected(base)).doesNotContain(AgentToolNames.MEMORY);

    var legacy = new HashSet<>(base.toolNames());
    legacy.add("memory_save");
    var broken = base.toBuilder().toolNames(legacy).build();
    assertThatThrownBy(() -> TaskToolCatalog.expected(broken))
        .isInstanceOf(IllegalStateException.class);
  }

  @Test
  void actualHarnessShowsUnifiedMemorySchemaAndReturnsBudgetedProductReceipts() {
    var fixture = new UnifiedHarnessTest();
    var snapshot = withMemoryTool(fixture.currentSnapshot());
    UUID owner = UUID.randomUUID();
    UUID conversation = UUID.randomUUID();
    var lease =
        fixture.lease.toBuilder()
            .ownerId(owner.toString())
            .conversationId(conversation.toString())
            .build();
    var preferences = mock(PersonalMemoryStore.class);
    var episodes = mock(EpisodeMemorySearch.class);
    var memoryHandler = new MemoryToolHandler(preferences, episodes);
    var identity = mock(ExecutionIdentity.class);
    when(identity.isActive(new ExecutionIdentity.SessionReference(owner.toString(), "digest")))
        .thenReturn(true);
    var dispatcher =
        new ToolDispatcher(
            List.of(memoryHandler),
            fixture.budgets,
            fixture.history,
            mock(ApprovalStore.class),
            new LoopProgressGuard(),
            identity,
            Clock.systemUTC());
    var toolkit = fixture.toolkit(snapshot);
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
    when(episodes.search(owner, conversation, List.of("周报"), null)).thenReturn(List.of(hit));
    var id = UUID.randomUUID().toString();
    var observed = new PreferenceEvidence("周报", "周报", "先列风险", null);
    var corrected = new PreferenceEvidence("周报", "周报", "先列进展", null);
    when(preferences.observeReceipt(lease, observed))
        .thenReturn(PreferenceReceipt.saved(id, 1L, "已保存长期记忆并立即生效。"));
    when(preferences.listActive(lease, "周报", 0, 50))
        .thenReturn(
            new PreferenceListPage(
                1, 0, List.of(new PreferenceCandidate(id, 1L, "周报", "周报", "先列风险"))));
    when(preferences.correctReceipt(lease, id, 1, corrected))
        .thenReturn(PreferenceReceipt.saved(id, 2L, "已更正个人记忆并立即生效。"));
    when(preferences.forgetReceipt(lease, id, 2)).thenReturn(PreferenceReceipt.forgotten(id, 3L));
    when(preferences.recall(lease))
        .thenReturn("", "", "旧偏好 [" + id + " r1]", "旧偏好 [" + id + " r1]", "刚更正后的样本", "", "");

    var turn = new AtomicInteger(-1);
    var model =
        fixture.model(
            (messages, tools) -> {
              if (turn.get() < 0) {
                turn.incrementAndGet();
                assertThat(tools)
                    .extracting(ToolSchema::getName)
                    .contains(AgentToolNames.TOOL_SEARCH)
                    .doesNotContain(AgentToolNames.MEMORY);
                var load =
                    ToolUseBlock.builder()
                        .id("load-memory")
                        .name(AgentToolNames.TOOL_SEARCH)
                        .input(Map.of("query", AgentToolNames.MEMORY))
                        .build();
                return ChatResponse.builder()
                    .content(List.of(load))
                    .finishReason("tool_calls")
                    .build();
              }
              assertThat(tools)
                  .extracting(ToolSchema::getName)
                  .contains(AgentToolNames.MEMORY)
                  .doesNotContain(
                      "memory_save",
                      "memory_correct",
                      "memory_forget",
                      "recall_episodes",
                      "memory_get",
                      "memory_search",
                      "write_file");
              int step = turn.getAndIncrement();
              String outputs =
                  messages.stream()
                      .flatMap(message -> message.getContentBlocks(ToolResultBlock.class).stream())
                      .map(block -> block.getOutput().toString())
                      .toList()
                      .toString();
              return switch (step) {
                case 0 -> {
                  ToolSchema memorySchema =
                      tools.stream()
                          .filter(tool -> AgentToolNames.MEMORY.equals(tool.getName()))
                          .findFirst()
                          .orElseThrow();
                  Map<?, ?> fields = (Map<?, ?>) memorySchema.getParameters().get("properties");
                  assertThat(fields.containsKey("quote")).isFalse();
                  assertThat(fields.containsKey("offset")).isTrue();
                  assertThat(fields.containsKey("queries")).isTrue();
                  assertThat(fields.containsKey("recentDays")).isTrue();
                  Map<?, ?> assertionField = (Map<?, ?>) fields.get("assertion");
                  assertThat(assertionField.get("maxLength")).isEqualTo(1000);
                  yield call(
                      "save",
                      Map.of("action", "save", "topic", "周报", "scope", "周报", "assertion", "先列风险"));
                }
                case 1 -> {
                  assertThat(outputs).contains("SAVED");
                  assertThat(messages)
                      .anySatisfy(message -> assertThat(message.getTextContent()).contains("旧偏好"));
                  yield call("list", Map.of("action", "list", "query", "周报"));
                }
                case 2 -> {
                  assertThat(outputs).contains("先列风险");
                  yield call(
                      "correct",
                      Map.of(
                          "action",
                          "correct",
                          "id",
                          id,
                          "revision",
                          1,
                          "topic",
                          "周报",
                          "scope",
                          "周报",
                          "assertion",
                          "先列进展"));
                }
                case 3 -> {
                  assertThat(outputs).contains("SAVED");
                  yield call("forget", Map.of("action", "forget", "id", id, "revision", 2));
                }
                case 4 -> {
                  assertThat(outputs).contains("FORGOTTEN");
                  assertThat(messages)
                      .noneMatch(
                          message -> String.valueOf(message.getTextContent()).contains("刚更正后的样本"));
                  yield call("recall", Map.of("action", "recall", "query", "周报"));
                }
                case 5 -> {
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
              .streamEvents("把刚才总结的周报写作规范记下来", context)
              .collectList()
              .block(Duration.ofSeconds(10));
      assertThat(events)
          .anyMatch(AgentResultEvent.class::isInstance)
          .noneMatch(RequireUserConfirmEvent.class::isInstance);
    }
    assertThat(turn).hasValue(6);
    verify(fixture.budgets, times(5))
        .reserveTool(
            eq(lease), eq(AgentToolNames.MEMORY), anyString(), anyString(), eq(false), eq(false));
    verify(preferences).observeReceipt(lease, observed);
    verify(preferences).listActive(lease, "周报", 0, 50);
    verify(preferences).correctReceipt(lease, id, 1, corrected);
    verify(preferences).forgetReceipt(lease, id, 2);
    verify(preferences, times(7)).recall(lease);
    verify(episodes).search(owner, conversation, List.of("周报"), null);

    var items = ArgumentCaptor.forClass(ExecutionItemDetail.class);
    verify(fixture.history, org.mockito.Mockito.atLeast(10)).toolExecution(any(), items.capture());
    assertThat(
            items.getAllValues().stream()
                .filter(item -> AgentToolNames.MEMORY.equals(item.item().name())))
        .hasSize(10)
        .allSatisfy(
            item ->
                assertThat(item.input() + item.output()).doesNotContain("先列风险", "先列进展", "历史交付摘要"));
  }

  @Test
  void recallSupportsPureRecentDaysMultiQueriesAndRejectsEmptyRecall() {
    var preferences = mock(PersonalMemoryStore.class);
    var episodes = mock(EpisodeMemorySearch.class);
    var handler = new MemoryToolHandler(preferences, episodes);
    var schema = handler.inputSchema(false);
    Map<?, ?> properties = (Map<?, ?>) schema.jsonSchema().get("properties");
    assertThat(properties.containsKey("queries")).isTrue();
    assertThat(properties.containsKey("recentDays")).isTrue();

    UUID owner = UUID.randomUUID();
    UUID conversation = UUID.randomUUID();
    var fixture = new UnifiedHarnessTest();
    var lease =
        fixture.lease.toBuilder()
            .ownerId(owner.toString())
            .conversationId(conversation.toString())
            .build();
    var call =
        com.donts.backend.agent.application.execution.dto.ToolCall.builder()
            .lease(lease)
            .callId("call-recent")
            .toolName("memory")
            .inputHash("hash")
            .active(() -> true)
            .build();

    var recentInput = schema.decode(Map.of("action", "recall", "recentDays", 7));
    when(episodes.search(owner, conversation, List.of(), 7)).thenReturn(List.of());
    assertThat(handler.invoke(recentInput, call))
        .isInstanceOf(
            com.donts.backend.agent.application.execution.dto.ToolOutcome.Succeeded.class);
    verify(episodes).search(owner, conversation, List.of(), 7);

    var multiInput =
        schema.decode(
            Map.of(
                "action",
                "recall",
                "query",
                "数据库锁表",
                "queries",
                List.of("数据库锁表", "MySQL死锁", "InnoDB事务阻塞", "锁等待超时"),
                "recentDays",
                30));
    when(episodes.search(
            owner, conversation, List.of("数据库锁表", "MySQL死锁", "InnoDB事务阻塞", "锁等待超时"), 30))
        .thenReturn(List.of());
    assertThat(handler.invoke(multiInput, call))
        .isInstanceOf(
            com.donts.backend.agent.application.execution.dto.ToolOutcome.Succeeded.class);
    verify(episodes)
        .search(owner, conversation, List.of("数据库锁表", "MySQL死锁", "InnoDB事务阻塞", "锁等待超时"), 30);

    var cappedInput =
        schema.decode(
            Map.of("action", "recall", "query", "q0", "queries", List.of("q1", "q2", "q3", "q4")));
    assertThat(cappedInput.queries()).containsExactly("q0", "q1", "q2", "q3");

    assertThatThrownBy(() -> schema.decode(Map.of("action", "recall")))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> schema.decode(Map.of("action", "recall", "query", "   ")))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> schema.decode(Map.of("action", "recall", "recentDays", 0)))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(() -> schema.decode(Map.of("action", "recall", "recentDays", 366)))
        .isInstanceOf(IllegalArgumentException.class);
    assertThatThrownBy(
            () ->
                schema.decode(
                    Map.of("action", "recall", "queries", List.of("a", "b", "c", "d", "e"))))
        .isInstanceOf(IllegalArgumentException.class);
  }

  private static CapabilitySnapshot withMemoryTool(CapabilitySnapshot base) {
    var names = new HashSet<>(base.toolNames());
    names.add(AgentToolNames.MEMORY);
    return base.toBuilder().toolNames(names).build();
  }

  private static ChatResponse call(String suffix, Map<String, Object> args) {
    var tool =
        ToolUseBlock.builder().id("call-" + suffix).name(AgentToolNames.MEMORY).input(args).build();
    return ChatResponse.builder().content(List.of(tool)).finishReason("tool_calls").build();
  }
}
