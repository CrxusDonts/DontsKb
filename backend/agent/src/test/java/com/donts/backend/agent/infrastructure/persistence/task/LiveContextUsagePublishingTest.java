package com.donts.backend.agent.infrastructure.persistence.task;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.donts.backend.agent.application.conversation.ConversationContextUsageCalculator;
import com.donts.backend.agent.application.conversation.LiveConversationContextUsage;
import com.donts.backend.agent.application.conversation.dto.ConversationContextUsage;
import com.donts.backend.agent.application.conversation.dto.ConversationEventKind;
import com.donts.backend.agent.application.conversation.dto.EventPayload;
import com.donts.backend.agent.application.conversation.port.ConversationCompactionStore;
import com.donts.backend.agent.application.conversation.port.ConversationContextUsageResolver;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.model.dto.ModelProfileView;
import com.donts.backend.agent.application.model.port.SessionModelAdmission;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.application.task.policy.port.ExecutionPolicyAccess;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.TaskEventIntent;
import com.donts.backend.agent.domain.task.model.TaskStatus;
import com.donts.backend.agent.infrastructure.persistence.approval.ApprovalMapper;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationMapper;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.ObjectProvider;

class LiveContextUsagePublishingTest {
  private static final String OWNER = "owner-1";
  private static final String CONV = "conv-1";
  private static final Instant NOW = Instant.parse("2026-12-05T01:30:00Z");

  @SuppressWarnings("unchecked")
  private static ObjectProvider<ConversationContextUsageResolver> providerOf(
      ConversationContextUsageResolver resolver) {
    ObjectProvider<ConversationContextUsageResolver> provider = mock(ObjectProvider.class);
    when(provider.getIfAvailable()).thenReturn(resolver);
    return provider;
  }

  private static LiveConversationContextUsage liveResolver() {
    ConversationStore conversations = mock(ConversationStore.class);
    ConversationCompactionStore compactions = mock(ConversationCompactionStore.class);
    SessionModelAdmission models = mock(SessionModelAdmission.class);
    when(conversations.forkHistory(OWNER, CONV)).thenReturn(List.of());
    when(conversations.listReferences(eq(OWNER), eq(CONV), eq(null), eq(null), anyInt()))
        .thenReturn(List.of());
    when(compactions.findLatest(OWNER, CONV)).thenReturn(Optional.empty());
    ModelProfileView hydrogen =
        ModelProfileView.builder()
            .id("p-1")
            .revision(1L)
            .configurationVersionId("v-1")
            .name("Gemini 4 Hydrogen")
            .providerId("prov-1")
            .modelName("gemini-4-hydrogen")
            .enabled(true)
            .archived(false)
            .options(ModelExecutionOptions.defaults())
            .build();
    when(models.effectiveProfile(OWNER, CONV)).thenReturn(Optional.of(hydrogen));
    return new LiveConversationContextUsage(conversations, compactions, models);
  }

  @Test
  void settleModelEmitsLightweightExactContextUsageEventWhileReplayAndDelegatedDoNot() {
    TaskBudgetMapper budgetMapper = mock(TaskBudgetMapper.class);
    TaskMapper taskMapper = mock(TaskMapper.class);
    TaskStreamMapper streamMapper = mock(TaskStreamMapper.class);
    ExecutionPolicyAccess policies = mock(ExecutionPolicyAccess.class);
    TaskFence fence = mock(TaskFence.class);
    ConversationEvents events = mock(ConversationEvents.class);

    RunLease lease =
        RunLease.builder()
            .ownerId(OWNER)
            .conversationId(CONV)
            .taskId("task-1")
            .runId("run-1")
            .goalRevision(1L)
            .build();
    when(taskMapper.findTaskMeta(OWNER, "task-1"))
        .thenReturn(
            TaskMetaRow.builder()
                .id("task-1")
                .conversationId(CONV)
                .ownerId(OWNER)
                .goalRevision(1L)
                .status(TaskStatus.RUNNING.getCode())
                .currentAction("model")
                .build());
    when(taskMapper.findContextUsageTasks(OWNER, CONV))
        .thenReturn(
            List.of(
                TaskContextRow.builder()
                    .id("task-1")
                    .goal("分析生产日志")
                    .goalRevision(1L)
                    .status(TaskStatus.RUNNING.getCode())
                    .createdAt(NOW)
                    .build()));

    // 1. 首次主模型结算：推送轻量 activity 事件携带 currentAction 与 exact contextUsage（无 20 表 TASK_SELECT）。
    when(budgetMapper.settleModel(lease, "op-1", 12_000, 400, 0)).thenReturn(1);
    MybatisTaskBudgetStore store =
        new MybatisTaskBudgetStore(
            budgetMapper,
            taskMapper,
            streamMapper,
            policies,
            fence,
            events,
            null,
            null,
            providerOf(liveResolver()));
    store.settleModel(lease, "op-1", 12_000, 400, 0);

    verify(taskMapper, never()).task(any(), any());
    ArgumentCaptor<EventPayload> payloadCaptor = ArgumentCaptor.forClass(EventPayload.class);
    verify(events, times(1))
        .append(
            eq("task-1"), eq(CONV), eq(ConversationEventKind.ACTIVITY), payloadCaptor.capture());
    EventPayload emitted = payloadCaptor.getValue();
    assertThat(emitted.task()).isNull();
    assertThat(emitted.currentAction()).isEqualTo("model");
    ConversationContextUsage usage = emitted.contextUsage();
    assertThat(usage).isNotNull();
    assertThat(usage.estimationMode()).isEqualTo(ConversationContextUsageCalculator.MODE_EXACT);
    assertThat(usage.usedTokens()).isEqualTo(12_000);
    assertThat(usage.meterMaxTokens()).isEqualTo(1_048_576);
    assertThat(usage.hardWindowTokens()).isEqualTo(1_048_576);
    assertThat(usage.triggerTokens()).isEqualTo((int) Math.floor((1_048_576 - 16_384) * 0.80));
    assertThat(usage.breakdown().currentTask())
        .isEqualTo(12_000 - ConversationContextUsageCalculator.SYSTEM_AND_TOOLS_TOKENS);
    assertThat(usage.canCompact()).isFalse();

    // 2. 幂等重放不重复推送事件。
    when(budgetMapper.settleModel(lease, "op-1", 12_000, 400, 0)).thenReturn(0);
    when(budgetMapper.modelReservation("op-1"))
        .thenReturn(
            ModelReservationRow.builder()
                .ownerId(OWNER)
                .taskId("task-1")
                .runId("run-1")
                .reservedOutput(16_384)
                .chargedOutput(400)
                .inputTokens(12_000)
                .cachedTokens(0)
                .settled(true)
                .build());
    store.settleModel(lease, "op-1", 12_000, 400, 0);
    verify(events, times(1))
        .append(eq("task-1"), eq(CONV), eq(ConversationEventKind.ACTIVITY), any());

    // 3. 子任务/压缩等派生模型结算不覆盖父会话实时上下文计量。
    when(budgetMapper.settleModel(lease, "op-child", 2_000, 150, 0)).thenReturn(1);
    store.settleDelegatedModel(lease, "op-child", 2_000, 150, 0);
    verify(events, times(1))
        .append(eq("task-1"), eq(CONV), eq(ConversationEventKind.ACTIVITY), any());
  }

  @Test
  void terminalResultTransitionEventIncludesFreshPostTaskContextUsageWithCanCompactTrue() {
    TaskMapper taskMapper = mock(TaskMapper.class);
    ConversationEvents events = mock(ConversationEvents.class);
    TaskControlRepository control =
        new TaskControlRepository(
            taskMapper,
            mock(ConversationMapper.class),
            mock(ConversationStore.class),
            mock(TaskStreamMapper.class),
            events,
            mock(ApprovalMapper.class),
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            providerOf(liveResolver()));

    TaskRow saved = new TaskRow();
    saved.setId("task-done");
    saved.setConversationId(CONV);
    saved.setOwnerId(OWNER);
    saved.setGoal("总结全部改动");
    saved.setGoalRevision(1L);
    saved.setStatus(TaskStatus.COMPLETED.getCode());
    saved.setAnswer("已完成总结并核实所有测试通过。");
    saved.setCreatedAt(NOW);
    TaskView view = saved.view();

    when(taskMapper.findContextUsageTasks(OWNER, CONV))
        .thenReturn(
            List.of(
                TaskContextRow.builder()
                    .id("task-done")
                    .goal("总结全部改动")
                    .goalRevision(1L)
                    .status(TaskStatus.COMPLETED.getCode())
                    .answer("已完成总结并核实所有测试通过。")
                    .createdAt(NOW)
                    .build()));

    control.appendTransitionEvent(saved, view, TaskEventIntent.RESULT, null);

    ArgumentCaptor<EventPayload> payloadCaptor = ArgumentCaptor.forClass(EventPayload.class);
    verify(events).append(eq(saved), eq(ConversationEventKind.RESULT), payloadCaptor.capture());
    EventPayload emitted = payloadCaptor.getValue();
    assertThat(emitted.task()).isEqualTo(view);
    ConversationContextUsage usage = emitted.contextUsage();
    assertThat(usage).isNotNull();
    assertThat(usage.canCompact()).isTrue();
    assertThat(usage.compactDisabledReason()).isNull();
    assertThat(usage.historyTurns()).isEqualTo(1);
    assertThat(usage.compactableTurns()).isEqualTo(1);
    assertThat(usage.breakdown().currentTask()).isZero();
    assertThat(usage.meterMaxTokens()).isEqualTo(1_048_576);
    assertThat(usage.hardWindowTokens()).isEqualTo(1_048_576);
    assertThat(usage.triggerTokens()).isEqualTo((int) Math.floor((1_048_576 - 16_384) * 0.80));
  }
}
