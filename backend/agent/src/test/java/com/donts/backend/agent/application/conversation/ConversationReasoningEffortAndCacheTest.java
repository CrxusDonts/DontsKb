package com.donts.backend.agent.application.conversation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.conversation.dto.ConversationCompactionView;
import com.donts.backend.agent.application.conversation.dto.ConversationContextUsage;
import com.donts.backend.agent.application.conversation.dto.ConversationEventKind;
import com.donts.backend.agent.application.conversation.dto.ConversationPromptCacheUsage;
import com.donts.backend.agent.application.conversation.dto.ConversationView;
import com.donts.backend.agent.application.conversation.dto.EventPayload;
import com.donts.backend.agent.application.conversation.dto.SaveConversationCompactionCommand;
import com.donts.backend.agent.application.conversation.port.ConversationCompactionStore;
import com.donts.backend.agent.application.conversation.port.ConversationCompactionSummarizer;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.conversation.port.ConversationWorkingSetStore;
import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.material.KnowledgeMaterials;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.model.ModelProfiles;
import com.donts.backend.agent.application.model.TaskModelSelections;
import com.donts.backend.agent.application.model.dto.ConversationModelSelection;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.model.dto.ModelProfileView;
import com.donts.backend.agent.application.model.dto.ModelSelection;
import com.donts.backend.agent.application.model.dto.ModelSelectionCommand;
import com.donts.backend.agent.application.model.dto.ModelView;
import com.donts.backend.agent.application.model.port.SessionModelAdmission;
import com.donts.backend.agent.application.model.port.TaskModelSelectionStore;
import com.donts.backend.agent.application.task.AgentService;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.application.task.port.TaskStreamStore;
import com.donts.backend.agent.interfaces.http.conversation.AgentController;
import com.donts.backend.agent.interfaces.http.conversation.dto.CreateConversationRequest;
import com.donts.backend.agent.interfaces.http.conversation.dto.UpdateReasoningEffortRequest;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.ExecutionIdentity;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import com.donts.backend.knowledge.api.KnowledgeSearchApi;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.mock.web.MockHttpServletResponse;

class ConversationReasoningEffortAndCacheTest {
  private static final String OWNER = "owner-1";
  private static final String CONV = "00000000-0000-4000-8000-000000000001";
  private static final SessionReference SESSION = new SessionReference(OWNER, "digest-1");

  @Test
  void updateReasoningEffortValidatesAgainstEffectiveProfileAndSetsNoStoreHeader() {
    ExecutionIdentity identity = mock(ExecutionIdentity.class);
    when(identity.capture()).thenReturn(SESSION);
    ConversationStore conversations = mock(ConversationStore.class);
    SessionModelAdmission modelSelections = mock(SessionModelAdmission.class);
    ModelProfileView gpt54 =
        ModelProfileView.builder()
            .id("p-1")
            .modelName("gpt-5.4")
            .effectiveSupportedEfforts(List.of("low", "medium", "high", "xhigh"))
            .supportedEffortsSource("inferred")
            .build();
    when(modelSelections.effectiveProfile(OWNER, CONV)).thenReturn(Optional.of(gpt54));
    ConversationView updatedHigh =
        ConversationView.builder()
            .id(CONV)
            .title("新对话")
            .sequence(2L)
            .reasoningEffort("xhigh")
            .build();
    ConversationView cleared =
        ConversationView.builder().id(CONV).title("新对话").sequence(3L).reasoningEffort(null).build();
    when(conversations.updateReasoningEffort(OWNER, CONV, "xhigh")).thenReturn(updatedHigh);
    when(conversations.updateReasoningEffort(OWNER, CONV, null)).thenReturn(cleared);

    AgentService service =
        new AgentService(
            identity,
            conversations,
            mock(TaskStore.class),
            mock(TaskStreamStore.class),
            mock(TaskMaterialStore.class),
            mock(KnowledgeMaterials.class),
            mock(ConversationReferences.class),
            mock(KnowledgeSearchApi.class),
            mock(ConversationCompactionStore.class),
            modelSelections,
            null,
            null);
    AgentController controller =
        new AgentController(
            service,
            mock(ConversationMessageService.class),
            mock(ConversationCompactionService.class));

    MockHttpServletResponse response = new MockHttpServletResponse();
    var setRes =
        controller.updateReasoningEffort(
            CONV, new UpdateReasoningEffortRequest(" XHIGH "), response);
    assertThat(response.getHeader("Cache-Control")).isEqualTo("no-store");
    assertThat(setRes.data().reasoningEffort()).isEqualTo("xhigh");
    verify(conversations).lockForMessage(OWNER, CONV);
    verify(conversations).updateReasoningEffort(OWNER, CONV, "xhigh");

    // null 清除覆盖恢复跟随默认。
    var clearRes =
        controller.updateReasoningEffort(CONV, new UpdateReasoningEffortRequest(null), response);
    assertThat(clearRes.data().reasoningEffort()).isNull();
    verify(conversations).updateReasoningEffort(OWNER, CONV, null);

    // 不在当前模型生效列表中的档位拒绝 400 INVALID_INPUT。
    assertThatThrownBy(
            () ->
                controller.updateReasoningEffort(
                    CONV, new UpdateReasoningEffortRequest("max"), response))
        .isInstanceOfSatisfying(
            BusinessException.class,
            e -> assertThat(e.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));
    assertThatThrownBy(
            () ->
                controller.updateReasoningEffort(
                    CONV, new UpdateReasoningEffortRequest(""), response))
        .isInstanceOfSatisfying(
            BusinessException.class,
            e -> assertThat(e.getCode()).isEqualTo(ErrorCode.INVALID_INPUT));

    // POST /conversations 透传规范化后的 initialReasoningEffort。
    String opId = UUID.randomUUID().toString();
    when(conversations.createConversation(SESSION, opId, null, null, "high"))
        .thenReturn(updatedHigh.toBuilder().reasoningEffort("high").build());
    var created = controller.create(new CreateConversationRequest(opId, null, null, " HIGH "));
    assertThat(created.data().reasoningEffort()).isEqualTo("high");
    verify(conversations).createConversation(SESSION, opId, null, null, "high");
  }

  @Test
  void modelSwitchPreservesCompatibleEffortAndAutoClearsIncompatibleEffort() {
    TaskModelSelectionStore store = mock(TaskModelSelectionStore.class);
    ModelProfiles profiles = mock(ModelProfiles.class);
    TaskBudgetStore budgets = mock(TaskBudgetStore.class);
    ExecutionHistoryStore history = mock(ExecutionHistoryStore.class);
    ExecutionIdentity identity = mock(ExecutionIdentity.class);
    when(identity.isActive(any())).thenReturn(true);
    when(store.lock(OWNER, CONV)).thenReturn(true);

    ModelSelection gpt54Sel = new ModelSelection("personal", "p-gpt", "v-gpt", 1L, 1L);
    ModelSelection geminiSel = new ModelSelection("personal", "p-gem", "v-gem", 1L, 1L);
    ModelSelection gpt4oSel = new ModelSelection("personal", "p-4o", "v-4o", 1L, 1L);

    when(profiles.findProfile(OWNER, geminiSel))
        .thenReturn(
            Optional.of(
                ModelProfileView.builder()
                    .id("p-gem")
                    .modelName("gemini-4-neon")
                    .effectiveSupportedEfforts(List.of("low", "medium", "high"))
                    .supportedEffortsSource("inferred")
                    .build()));
    when(profiles.findProfile(OWNER, gpt4oSel))
        .thenReturn(
            Optional.of(
                ModelProfileView.builder()
                    .id("p-4o")
                    .modelName("gpt-4o")
                    .effectiveSupportedEfforts(List.of())
                    .supportedEffortsSource("none")
                    .build()));

    TaskModelSelections selections =
        new TaskModelSelections(store, profiles, budgets, history, identity);

    // 1. 当前会话覆盖为 high，切换至 gemini-4-neon（支持 high）-> 保留不清除。
    when(store.current(OWNER, CONV))
        .thenReturn(Optional.of(new ConversationModelSelection(1L, gpt54Sel)));
    when(store.reasoningEffort(OWNER, CONV)).thenReturn("high");
    selections.change(
        OWNER, CONV, new ModelSelectionCommand(UUID.randomUUID().toString(), 1L, geminiSel));
    verify(store, never()).clearReasoningEffort(OWNER, CONV);

    // 2. 当前会话覆盖为 xhigh，切换至 gemini-4-neon（不支持 xhigh）-> 同事务清零。
    when(store.reasoningEffort(OWNER, CONV)).thenReturn("xhigh");
    selections.change(
        OWNER, CONV, new ModelSelectionCommand(UUID.randomUUID().toString(), 1L, geminiSel));
    verify(store).clearReasoningEffort(OWNER, CONV);

    // 3. 当前会话覆盖为 low，切换至非推理模型 gpt-4o -> 同事务清零。
    when(store.reasoningEffort(OWNER, CONV)).thenReturn("low");
    selections.change(
        OWNER, CONV, new ModelSelectionCommand(UUID.randomUUID().toString(), 1L, gpt4oSel));
    verify(store, org.mockito.Mockito.times(2)).clearReasoningEffort(OWNER, CONV);
  }

  @Test
  void dispatchResolvesSessionOverrideThenModelDefaultThenNull() {
    TaskModelSelectionStore store = mock(TaskModelSelectionStore.class);
    ModelProfiles profiles = mock(ModelProfiles.class);
    TaskBudgetStore budgets = mock(TaskBudgetStore.class);
    ExecutionHistoryStore history = mock(ExecutionHistoryStore.class);
    ExecutionIdentity identity = mock(ExecutionIdentity.class);
    when(identity.isActive(any())).thenReturn(true);

    ModelSelection sel = new ModelSelection("personal", "p-gem", "v-gem", 1L, 1L);
    when(store.current(OWNER, CONV))
        .thenReturn(Optional.of(new ConversationModelSelection(1L, sel)));
    when(profiles.resolveForDispatch(OWNER, sel))
        .thenReturn(new ModelView("p-gem", "Gemini", "v-gem", true, "gemini"));
    when(profiles.optionsForDispatch(OWNER, sel))
        .thenReturn(new ModelExecutionOptions("medium", 16_384, 180, "explicit", 1_048_576));
    when(profiles.findProfile(OWNER, sel))
        .thenReturn(
            Optional.of(
                ModelProfileView.builder()
                    .id("p-gem")
                    .modelName("gemini-4-neon")
                    .options(
                        new ModelExecutionOptions("medium", 16_384, 180, "explicit", 1_048_576))
                    .effectiveSupportedEfforts(List.of("low", "medium", "high"))
                    .supportedEffortsSource("inferred")
                    .build()));

    TaskModelSelections selections =
        new TaskModelSelections(store, profiles, budgets, history, identity);
    RunLease lease =
        RunLease.builder()
            .ownerId(OWNER)
            .conversationId(CONV)
            .taskId("task-1")
            .runId("run-1")
            .sessionDigest("digest-1")
            .build();

    // 1. 会话覆盖为 high（兼容）-> 派发绑定使用 high。
    when(store.reasoningEffort(OWNER, CONV)).thenReturn("high");
    var binding1 = selections.beginRequest(lease, UUID.randomUUID().toString());
    assertThat(binding1.options().reasoningEffort()).isEqualTo("high");
    assertThat(selections.initialOptions(OWNER, CONV).reasoningEffort()).isEqualTo("high");

    // 2. 会话覆盖为 null -> 回退模型默认 medium。
    when(store.reasoningEffort(OWNER, CONV)).thenReturn(null);
    var binding2 = selections.beginRequest(lease, UUID.randomUUID().toString());
    assertThat(binding2.options().reasoningEffort()).isEqualTo("medium");

    // 3. 会话覆盖残留不兼容值 xhigh -> 回退模型默认 medium。
    when(store.reasoningEffort(OWNER, CONV)).thenReturn("xhigh");
    var binding3 = selections.beginRequest(lease, UUID.randomUUID().toString());
    assertThat(binding3.options().reasoningEffort()).isEqualTo("medium");

    // 4. 事件载荷重置为 null 时按 NON_NULL 序列化为 {} 且可无损反序列化。
    EventPayload clearedPayload = EventPayload.builder().reasoningEffort(null).build();
    String json = JsonUtils.toJson(clearedPayload);
    assertThat(json).isEqualTo("{}");
    assertThat(JsonUtils.fromJson(json, EventPayload.class).reasoningEffort()).isNull();
    assertThat(ConversationEventKind.fromCode("reasoning_effort_changed"))
        .isEqualTo(ConversationEventKind.REASONING_EFFORT_CHANGED);
  }

  @Test
  void compactionCommitRetainsPromptCacheUsageInPostCompactionContextUsage() {
    ExecutionIdentity identity = mock(ExecutionIdentity.class);
    ConversationStore conversations = mock(ConversationStore.class);
    ConversationWorkingSetStore workingSet = mock(ConversationWorkingSetStore.class);
    ConversationCompactionStore compactions = mock(ConversationCompactionStore.class);
    SessionModelAdmission models = mock(SessionModelAdmission.class);
    ConversationCompactionSummarizer summarizer = mock(ConversationCompactionSummarizer.class);
    TaskBudgetStore budgets = mock(TaskBudgetStore.class);

    when(identity.isActive(SESSION)).thenReturn(true);
    when(compactions.findByOperation(eq(OWNER), eq(CONV), any())).thenReturn(Optional.empty());
    when(compactions.findLatest(OWNER, CONV)).thenReturn(Optional.empty());
    when(conversations.forkHistory(OWNER, CONV)).thenReturn(List.of());
    TaskView t1 =
        TaskView.builder()
            .id("t-1")
            .goal("第一轮")
            .status("completed")
            .answer("结论")
            .createdAt(Instant.parse("2026-12-05T01:00:00Z"))
            .build();
    when(workingSet.tasks(OWNER, CONV)).thenReturn(List.of(t1));
    when(models.admitForSession(SESSION, CONV))
        .thenReturn(new ModelView("m1", "GPT-5.4 Pro", "v1", true, "responses"));
    when(models.initialOptions(OWNER, CONV))
        .thenReturn(new ModelExecutionOptions("xhigh", 16_384, 180, "explicit", 1_050_000));
    when(models.effectiveProfile(OWNER, CONV))
        .thenReturn(
            Optional.of(
                ModelProfileView.builder()
                    .id("m1")
                    .modelName("gpt-5.4-pro")
                    .options(new ModelExecutionOptions("xhigh", 16_384, 180, "explicit", 1_050_000))
                    .effectiveSupportedEfforts(List.of("medium", "high", "xhigh"))
                    .supportedEffortsSource("inferred")
                    .build()));
    ConversationPromptCacheUsage cache =
        ConversationPromptCacheUsage.builder()
            .inputTokens(100_000L)
            .cachedTokens(75_000L)
            .settledRequests(4)
            .latestInputTokens(30_000L)
            .latestCachedTokens(24_000L)
            .build();
    when(budgets.promptCacheUsage(OWNER, CONV)).thenReturn(cache);
    @SuppressWarnings("unchecked")
    ObjectProvider<TaskBudgetStore> budgetProvider = mock(ObjectProvider.class);
    when(budgetProvider.getIfAvailable()).thenReturn(budgets);

    ArgumentCaptor<com.donts.backend.agent.application.conversation.dto.CompactionSummaryRequest>
        reqCaptor =
            ArgumentCaptor.forClass(
                com.donts.backend.agent.application.conversation.dto.CompactionSummaryRequest
                    .class);
    when(summarizer.summarize(reqCaptor.capture()))
        .thenReturn(CompletableFuture.completedFuture("## 交接摘要\n已压缩。"));
    ArgumentCaptor<SaveConversationCompactionCommand> saveCaptor =
        ArgumentCaptor.forClass(SaveConversationCompactionCommand.class);
    when(compactions.saveWithMessage(saveCaptor.capture()))
        .thenAnswer(
            inv -> {
              SaveConversationCompactionCommand cmd = inv.getArgument(0);
              return ConversationCompactionView.builder()
                  .id(cmd.id())
                  .conversationId(cmd.conversationId())
                  .messageId(cmd.messageId())
                  .compactedTurns(cmd.compactedTurns())
                  .sourceChars(cmd.sourceChars())
                  .summaryChars(cmd.summaryChars())
                  .summary(cmd.summaryText())
                  .createdAt(Instant.now())
                  .sequence(5L)
                  .build();
            });

    ConversationCompactionService service =
        new ConversationCompactionService(
            identity,
            conversations,
            workingSet,
            compactions,
            models,
            summarizer,
            null,
            null,
            budgetProvider);
    service
        .compact(
            SESSION,
            CONV,
            new com.donts.backend.agent.application.conversation.dto.CompactConversationCommand(
                UUID.randomUUID().toString(), null))
        .join();

    assertThat(reqCaptor.getValue().effectiveSupportedEfforts())
        .containsExactly("medium", "high", "xhigh");
    ConversationContextUsage postUsage = saveCaptor.getValue().contextUsage();
    assertThat(postUsage).isNotNull();
    assertThat(postUsage.promptCache()).isEqualTo(cache);
  }
}
