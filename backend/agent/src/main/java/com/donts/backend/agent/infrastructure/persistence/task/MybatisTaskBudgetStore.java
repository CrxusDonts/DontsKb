package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.conversation.dto.ConversationContextUsage;
import com.donts.backend.agent.application.conversation.dto.ConversationEventKind;
import com.donts.backend.agent.application.conversation.dto.ConversationPromptCacheUsage;
import com.donts.backend.agent.application.conversation.dto.EventPayload;
import com.donts.backend.agent.application.conversation.port.ConversationContextUsageResolver;
import com.donts.backend.agent.application.task.dto.ExecutionBudgetRemaining;
import com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.application.task.policy.port.ExecutionPolicyAccess;
import com.donts.backend.agent.application.task.port.TaskBudgetStore;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.TaskStatus;
import com.donts.backend.agent.domain.task.service.UuidStrings;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetMaintenanceApi;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/**
 * 任务执行预算（活跃时间、模型请求、输出 token、工具调用）的 1-to-1 MyBatis 持久化适配器。
 */
@Repository
@RequiredArgsConstructor
public class MybatisTaskBudgetStore implements TaskBudgetStore {
  /** 模型调用活动标签。 */
  private static final String MODEL_ACTIVITY = "model";

  /** SHA-256 十六进制输入摘要格式。 */
  private static final String SHA256_REGEX = "[0-9a-f]{64}";

  /** 预算扣减与结算专属 Mapper。 */
  private final TaskBudgetMapper budgets;

  /** 任务行查询 Mapper。 */
  private final TaskMapper tasks;

  /** 模型请求边界闭合未完成流消息所需 Mapper。 */
  private final TaskStreamMapper streams;

  /** 权威预算策略快照查询入口。 */
  private final ExecutionPolicyAccess executionPolicies;

  /** 会话锁与运行租约围栏端口。 */
  private final TaskFence fence;

  /** 同事务会话事件追加器。 */
  private final ConversationEvents events;

  /** 可选注入的临时对象维护边界。 */
  private final ObjectProvider<AssetMaintenanceApi> temporaryAssets;

  /** 可选注入的私有资产查询边界。 */
  private final ObjectProvider<AssetApi> ownedAssets;

  /** 可选注入的实时会话上下文占用解析端口。 */
  private final ObjectProvider<ConversationContextUsageResolver> contextUsageResolver;

  @Override
  @Transactional
  public ExecutionBudgetRemaining remaining(RunLease lease) {
    fence.assertActive(lease);
    TaskBudgetLimits limits = resolveLimits(lease.taskId());
    return budgets.remaining(
        lease.ownerId(), lease.taskId(), limits.activeMillis(), limits.modelRequests());
  }

  @Override
  @Transactional(readOnly = true)
  public ExecutionBudgetRemaining remainingReadOnly(RunLease lease) {
    if (lease == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    // 1. 纯只读核验运行状态、隔离令牌与目标修订，禁止获取会话或任务行锁。
    String status =
        tasks.fenceStatusReadOnly(
            lease.ownerId(), lease.taskId(), lease.runId(), lease.fencing(), lease.goalRevision());
    if (!TaskStatus.RUNNING.getCode().equals(status)) {
      throw new BusinessException(ErrorCode.AGENT_LEASE_LOST);
    }
    // 2. 在同一只读事务中解析任务生效预算并读取剩余预算；活跃时间耗尽时提前通知守护通道停机。
    TaskBudgetLimits limits = resolveLimits(lease.taskId());
    ExecutionBudgetRemaining remaining =
        budgets.remaining(
            lease.ownerId(), lease.taskId(), limits.activeMillis(), limits.modelRequests());
    if (remaining == null) {
      throw new BusinessException(ErrorCode.AGENT_LEASE_LOST);
    }
    if (remaining.activeMillis() <= 0) {
      throw new BusinessException(ErrorCode.AGENT_BUDGET_EXHAUSTED);
    }
    return remaining;
  }

  @Override
  @Transactional
  public boolean canReserveOutputTokens(RunLease lease, int maxOutput) {
    fence.assertActive(lease);
    return maxOutput > 0 && hasOutputBudget(currentPolicy(lease), maxOutput);
  }

  private ExecutionPolicySnapshot currentPolicy(RunLease lease) {
    TaskRow task = requireTask(lease.ownerId(), lease.taskId());
    return executionPolicies
        .find(lease.ownerId(), lease.taskId(), task.getBudgetEpoch())
        .orElseThrow(() -> new BusinessException(ErrorCode.INVALID_INPUT));
  }

  private boolean hasOutputBudget(ExecutionPolicySnapshot policy, int maxOutput) {
    return budgets.outputUsed(policy.taskId(), policy.budgetEpoch()) + maxOutput
        <= policy.limits().outputTokens();
  }

  @Override
  @Transactional
  public void reserveModel(RunLease lease, String operationId, int maxOutput) {
    reserveModel(lease, operationId, maxOutput, true);
  }

  @Override
  @Transactional
  public void reserveDelegatedModel(RunLease lease, String operationId, int maxOutput) {
    reserveModel(lease, operationId, maxOutput, false);
  }

  private void reserveModel(
      RunLease lease, String operationId, int maxOutput, boolean parentModel) {
    // 1. 锁定会话并校验租约，验证幂等操作键与正整数输出预留上限。
    fence.assertActive(lease);
    UuidStrings.require(operationId);
    if (maxOutput < 1) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    // 2. 幂等重放检查：同一操作键且参数一致时直接返回，否则报 OPERATION_CONFLICT。
    ModelReservationRow existing = budgets.modelReservation(operationId);
    if (existing != null) {
      if (!existing.ownerId().equals(lease.ownerId())
          || !existing.taskId().equals(lease.taskId())
          || !existing.runId().equals(lease.runId())
          || existing.reservedOutput() != maxOutput) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      return;
    }
    // 3. 从权威持久化策略核对当前预算周期的输出 token 上限与请求次数限额。
    ExecutionPolicySnapshot policy = currentPolicy(lease);
    int epoch = policy.budgetEpoch();
    if (!hasOutputBudget(policy, maxOutput)) {
      throw new BusinessException(ErrorCode.AGENT_BUDGET_EXHAUSTED);
    }
    if (budgets.reserveModelRun(
            lease.runId(), policy.limits().modelRequests(), policy.limits().activeMillis())
        != 1) {
      throw new BusinessException(ErrorCode.AGENT_BUDGET_EXHAUSTED);
    }
    // 4. 闭合先前模型流消息、登记模型活动与预留记录，并同事务追加 activity 事件。
    if (parentModel) {
      StreamMessageSupport streamSupport = new StreamMessageSupport(streams, events);
      streamSupport.close(lease);
      budgets.setActivity(lease.taskId(), MODEL_ACTIVITY);
    }
    if (budgets.insertModelReservation(lease, operationId, epoch, maxOutput) != 1) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    TaskRow saved = requireTask(lease.ownerId(), lease.taskId());
    TaskView view = TaskRow.resolveView(saved, temporaryAssets, ownedAssets);
    EventPayload payload = new EventPayload(view, null, null);
    events.append(saved, ConversationEventKind.ACTIVITY, payload);
  }

  @Override
  @Transactional
  public void settleModel(
      RunLease lease, String operationId, int inputTokens, int outputTokens, int cachedTokens) {
    settleModelInternal(lease, operationId, inputTokens, outputTokens, cachedTokens, true);
  }

  @Override
  @Transactional
  public void settleDelegatedModel(
      RunLease lease, String operationId, int inputTokens, int outputTokens, int cachedTokens) {
    settleModelInternal(lease, operationId, inputTokens, outputTokens, cachedTokens, false);
  }

  private void settleModelInternal(
      RunLease lease,
      String operationId,
      int inputTokens,
      int outputTokens,
      int cachedTokens,
      boolean publishLiveUsage) {
    // 1. 校验租约与用量非负约束，原子结算未结算的预留记录。
    fence.assertActive(lease);
    if (inputTokens < 0 || outputTokens < 0 || cachedTokens < 0 || cachedTokens > inputTokens) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (budgets.settleModel(lease, operationId, inputTokens, outputTokens, cachedTokens) == 1) {
      if (publishLiveUsage && inputTokens > 0) {
        publishLiveContextUsage(lease, inputTokens);
      }
      return;
    }
    // 2. 已结算记录仅在重放完全一致时幂等通过，防止篡改历史用量。
    ModelReservationRow row = budgets.modelReservation(operationId);
    if (row == null
        || !row.ownerId().equals(lease.ownerId())
        || !row.taskId().equals(lease.taskId())
        || !row.runId().equals(lease.runId())
        || !row.settled()
        || row.chargedOutput() != outputTokens
        || !Objects.equals(row.inputTokens(), inputTokens)
        || !Objects.equals(row.cachedTokens(), cachedTokens)) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
  }

  private void publishLiveContextUsage(RunLease lease, int inputTokens) {
    ConversationContextUsageResolver resolver =
        contextUsageResolver == null ? null : contextUsageResolver.getIfAvailable();
    if (resolver == null || lease.conversationId() == null) {
      return;
    }
    TaskMetaRow meta = tasks.findTaskMeta(lease.ownerId(), lease.taskId());
    if (meta == null) {
      return;
    }
    List<TaskContextRow> contextRows =
        tasks.findContextUsageTasks(lease.ownerId(), lease.conversationId());
    List<TaskView> lightweightTasks =
        contextRows == null ? List.of() : contextRows.stream().map(TaskContextRow::toView).toList();
    ConversationContextUsage usage =
        resolver.resolve(
            lease.ownerId(), lease.conversationId(), lightweightTasks, lease.taskId(), inputTokens);
    if (usage == null) {
      return;
    }
    String action = meta.currentAction() == null ? "" : meta.currentAction();
    EventPayload payload = EventPayload.builder().currentAction(action).contextUsage(usage).build();
    events.append(lease.taskId(), lease.conversationId(), ConversationEventKind.ACTIVITY, payload);
  }

  @Override
  @Transactional
  public void reserveTool(
      RunLease lease,
      String toolName,
      String callId,
      String inputHash,
      boolean ask,
      boolean trustedRecovery) {
    // 1. 锁定会话与租约围栏，校验工具名、调用标识与输入 SHA-256 摘要。
    fence.assertActive(lease);
    if (toolName == null
        || toolName.isBlank()
        || toolName.length() > 200
        || callId == null
        || callId.isBlank()
        || callId.length() > 200
        || inputHash == null
        || !inputHash.matches(SHA256_REGEX)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    // 2. 扣减工具额度并记录本次工具尝试审计行。
    TaskBudgetLimits limits = resolveLimits(lease.taskId());
    if (budgets.reserveToolRun(lease.runId(), limits.toolCalls(), limits.activeMillis()) != 1) {
      throw new BusinessException(ErrorCode.AGENT_BUDGET_EXHAUSTED);
    }
    budgets.setActivity(lease.taskId(), toolName);
    TaskRow saved = requireTask(lease.ownerId(), lease.taskId());
    TaskView view = TaskRow.resolveView(saved, temporaryAssets, ownedAssets);
    EventPayload payload = new EventPayload(view, null, null);
    events.append(saved, ConversationEventKind.ACTIVITY, payload);
    budgets.insertToolAttempt(
        lease, UUID.randomUUID().toString(), callId, toolName, inputHash, true);
  }

  @Override
  @Transactional(readOnly = true)
  public ConversationPromptCacheUsage promptCacheUsage(String ownerId, String conversationId) {
    if (ownerId == null || conversationId == null) {
      return null;
    }
    PromptCacheUsageRow row = budgets.promptCacheUsage(ownerId, conversationId);
    return row == null ? null : row.toView();
  }

  private TaskBudgetLimits resolveLimits(String taskId) {
    return TaskBudgetLimitResolver.resolve(tasks.findBudgetPolicyByTask(taskId));
  }

  private TaskRow requireTask(String ownerId, String taskId) {
    TaskRow row = tasks.task(ownerId, taskId);
    if (row == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    return row;
  }
}
