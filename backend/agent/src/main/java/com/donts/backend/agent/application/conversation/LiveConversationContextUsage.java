package com.donts.backend.agent.application.conversation;

import com.donts.backend.agent.application.conversation.dto.ConversationCompactionRecord;
import com.donts.backend.agent.application.conversation.dto.ConversationContextUsage;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageView;
import com.donts.backend.agent.application.conversation.dto.ConversationPromptCacheUsage;
import com.donts.backend.agent.application.conversation.dto.ConversationSnapshot;
import com.donts.backend.agent.application.conversation.dto.WorkRefSummary;
import com.donts.backend.agent.application.conversation.port.ConversationCompactionStore;
import com.donts.backend.agent.application.conversation.port.ConversationContextUsageResolver;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.model.dto.ModelProfileView;
import com.donts.backend.agent.application.model.port.SessionModelAdmission;
import com.donts.backend.agent.application.task.dto.ExecutionUsageView;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import java.util.ArrayList;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Component;

/**
 * 基于轻量单表任务切片实时计算服务端权威 {@link ConversationContextUsage}，供模型结算与任务终态事件推送使用。
 */
@Component
@RequiredArgsConstructor
public class LiveConversationContextUsage implements ConversationContextUsageResolver {
  /** 会话工作集引用摘要查询上限（与快照口径保持一致）。 */
  private static final int REFERENCE_LIMIT = 200;

  /** 会话分支历史与引用摘要读取端口。 */
  private final ConversationStore conversations;

  /** 最近一次持久化压缩记录查询端口。 */
  private final ConversationCompactionStore compactions;

  /** 当前会话生效模型配置查询端口。 */
  private final SessionModelAdmission modelSelections;

  /** 可选注入的任务模型预算存储端口，用于聚合会话已结算 Prompt 缓存命中统计（延迟获取避免与预算存储循环依赖）。 */
  private final ObjectProvider<TaskBudgetStore> taskBudgets;

  @Override
  public ConversationContextUsage resolve(
      String ownerId,
      String conversationId,
      List<TaskView> tasks,
      String activeTaskId,
      Integer settledInputTokens) {
    if (ownerId == null || conversationId == null) {
      return null;
    }
    List<TaskView> effectiveTasks =
        applySettledInput(tasks == null ? List.of() : tasks, activeTaskId, settledInputTokens);
    List<ConversationMessageView> forkHistory = conversations.forkHistory(ownerId, conversationId);
    List<WorkRefSummary> references =
        conversations.listReferences(ownerId, conversationId, null, null, REFERENCE_LIMIT);
    ConversationCompactionRecord latestCompaction =
        compactions.findLatest(ownerId, conversationId).orElse(null);
    ModelProfileView activeProfile =
        modelSelections.effectiveProfile(ownerId, conversationId).orElse(null);
    ConversationSnapshot snapshot =
        ConversationSnapshot.builder()
            .messages(forkHistory)
            .tasks(effectiveTasks)
            .references(references)
            .build();
    TaskBudgetStore budgetStore = taskBudgets == null ? null : taskBudgets.getIfAvailable();
    ConversationPromptCacheUsage promptCache =
        budgetStore == null ? null : budgetStore.promptCacheUsage(ownerId, conversationId);
    return ConversationContextUsageCalculator.calculate(
        snapshot, latestCompaction, activeProfile, List.of(), promptCache);
  }

  private static List<TaskView> applySettledInput(
      List<TaskView> tasks, String activeTaskId, Integer settledInputTokens) {
    if (activeTaskId == null || settledInputTokens == null || settledInputTokens <= 0) {
      return tasks;
    }
    List<TaskView> updated = new ArrayList<>(tasks.size());
    for (TaskView task : tasks) {
      if (task != null && activeTaskId.equals(task.id())) {
        ExecutionUsageView baseUsage = task.executionUsage();
        ExecutionUsageView.ExecutionUsageViewBuilder usageBuilder =
            baseUsage == null ? ExecutionUsageView.builder() : baseUsage.toBuilder();
        ExecutionUsageView patchedUsage =
            usageBuilder.latestInputTokens(settledInputTokens.longValue()).build();
        TaskView patchedTask = task.toBuilder().executionUsage(patchedUsage).build();
        updated.add(patchedTask);
      } else {
        updated.add(task);
      }
    }
    return List.copyOf(updated);
  }
}
