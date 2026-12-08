package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.approval.dto.ProposalStatus;
import com.donts.backend.agent.application.capability.port.CapabilityStore;
import com.donts.backend.agent.application.conversation.dto.ConversationContextSnapshot;
import com.donts.backend.agent.application.conversation.dto.ConversationContextUsage;
import com.donts.backend.agent.application.conversation.dto.ConversationEventKind;
import com.donts.backend.agent.application.conversation.dto.EventPayload;
import com.donts.backend.agent.application.conversation.dto.FrozenConversationContext;
import com.donts.backend.agent.application.conversation.dto.VisibleWorkRef;
import com.donts.backend.agent.application.conversation.port.ConversationTitleGenerationTrigger;
import com.donts.backend.agent.application.conversation.port.ConversationWorkingSetStore;
import com.donts.backend.agent.application.conversation.port.TaskContextFreezer;
import com.donts.backend.agent.application.mcp.port.ExternalActionStore;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot;
import com.donts.backend.agent.application.task.dto.RunInput;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.application.task.policy.port.ExecutionPolicyAccess;
import com.donts.backend.agent.domain.task.model.AgentTask;
import com.donts.backend.agent.domain.task.model.DeliveryAssessment;
import com.donts.backend.agent.domain.task.model.DeliveryRequirement;
import com.donts.backend.agent.domain.task.model.HistoryWindow;
import com.donts.backend.agent.domain.task.model.TaskBlockerCode;
import com.donts.backend.agent.domain.task.model.TaskStatus;
import com.donts.backend.agent.domain.task.model.TaskTransition;
import com.donts.backend.agent.infrastructure.persistence.approval.ApprovalMapper;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/** 任务领取、运行输入加载、租约心跳、终结结算与过期提案/租约恢复协调器。 */
@RequiredArgsConstructor
class TaskLeaseCoordinator {
  /** 交付核验完成证据策略标识。 */
  private static final String DELIVERY_POLICY = "delivery_assessment_v2";

  /** 任务、运行与交付专属 Mapper。 */
  private final TaskMapper tasks;

  /** 流消息闭合与恢复文本读取 Mapper。 */
  private final TaskStreamMapper streams;

  /** 同事务会话事件追加器。 */
  private final ConversationEvents events;

  /** 审批提案状态查询与失效处理 Mapper。 */
  private final ApprovalMapper approvals;

  /** 任务能力快照读取端口。 */
  private final CapabilityStore capabilityStore;

  /** 预算周期执行策略存储端口。 */
  private final ExecutionPolicyAccess executionPolicies;

  /** 任务领取时冻结会话历史与工作集端口。 */
  private final TaskContextFreezer contextFreezer;

  /** 冻结工作集读取端口。 */
  private final ConversationWorkingSetStore workingSets;

  /** 可选注入的外部 MCP 操作入队端口（用于 Bypass 自动入队）。 */
  private final ObjectProvider<ExternalActionStore> externalActions;

  /** 任务交付存储协作者。 */
  private final TaskDeliveryStore deliveryStore;

  /** 任务状态控制协作者。 */
  private final TaskControlRepository control;

  /** 可选注入的会话首轮异步标题生成触发端口。 */
  private final ObjectProvider<ConversationTitleGenerationTrigger> titleGenerator;

  Optional<RunLease> claim() {
    // 1. 跳过已被其他调度器持有的会话锁，确保同一会话仅有一个活跃任务。
    String conversationId = tasks.claimConversation();
    if (conversationId == null) {
      return Optional.empty();
    }
    TaskRow row = tasks.nextQueued(conversationId);
    if (row == null) {
      return Optional.empty();
    }
    // 2. 通过领域聚合根执行 claim 迁移并以 CAS 提交递增的隔离令牌。
    String runId = UUID.randomUUID().toString();
    AgentTask aggregate = control.toAggregate(row);
    TaskTransition transition = aggregate.claim(runId);
    AgentTask next = transition.next();
    int updated =
        tasks.casUpdateTask(
            aggregate.id(),
            aggregate.ownerId(),
            aggregate.goalRevision(),
            aggregate.fence(),
            next.goal(),
            next.goalRevision(),
            next.status().getCode(),
            next.fence(),
            next.sessionDigest(),
            next.budgetEpoch(),
            next.answer(),
            next.blocker(),
            true);
    if (updated != 1) {
      return Optional.empty();
    }
    tasks.cancelRunningDelegations(row.getOwnerId(), row.getId());
    // 3. 在领取时刻冻结历史与可见工作引用，登记本次运行并发布 TASK 事件。
    HistoryWindow history = freezeContextOnClaim(row, conversationId);
    String previousOutput =
        streams.latestStreamText(row.getOwnerId(), row.getId(), row.getGoalRevision());
    tasks.insertRun(
        runId,
        row.getId(),
        next.fence(),
        JsonUtils.toJson(history.exchanges()),
        history.omitted(),
        row.getBudgetEpoch(),
        row.getGoalRevision(),
        previousOutput == null ? "" : previousOutput);
    TaskRow saved = control.requireTask(row.getOwnerId(), row.getId());
    TaskView view = control.resolveView(saved);
    EventPayload payload = new EventPayload(view, null, null);
    events.append(saved, ConversationEventKind.TASK, payload);
    RunLease lease =
        RunLease.builder()
            .runId(runId)
            .taskId(row.getId())
            .conversationId(conversationId)
            .ownerId(row.getOwnerId())
            .sessionDigest(row.getSessionDigest())
            .fencing(next.fence())
            .goalRevision(row.getGoalRevision())
            .build();
    return Optional.of(lease);
  }

  RunInput loadRunInput(RunLease lease) {
    // 组装单次运行所需的不可变上下文，避免将聊天历史与策略塞进轻量租约 RunLease。
    TaskRow row = control.requireTask(lease.ownerId(), lease.taskId());
    ExecutionPolicySnapshot policy =
        executionPolicies
            .find(lease.ownerId(), lease.taskId(), row.getBudgetEpoch())
            .orElseThrow(() -> new IllegalStateException("Missing current execution policy"));
    CapabilitySnapshot capabilities =
        capabilityStore
            .find(lease.ownerId(), lease.taskId())
            .orElseThrow(() -> new IllegalStateException("Missing task capability snapshot"));
    Optional<FrozenConversationContext> frozen =
        workingSets.frozen(lease.ownerId(), lease.taskId(), lease.goalRevision());
    HistoryWindow history =
        frozen.map(FrozenConversationContext::history).orElse(HistoryWindow.freeze(List.of()));
    List<VisibleWorkRef> visibleRefs =
        frozen
            .map(FrozenConversationContext::workingSet)
            .map(ConversationContextSnapshot::refs)
            .orElse(List.of());
    String previousOutput =
        streams.latestStreamText(lease.ownerId(), lease.taskId(), lease.goalRevision());
    List<DeliveryRequirement> requirements =
        deliveryStore.deliveryRequirements(lease.ownerId(), lease.taskId(), lease.goalRevision());
    return RunInput.builder()
        .lease(lease)
        .goal(row.getGoal())
        .modelId(row.getModelId())
        .modelVersion(row.getModelVersion())
        .history(history)
        .visibleRefs(visibleRefs)
        .previousOutput(previousOutput == null ? "" : previousOutput)
        .policy(policy)
        .capabilities(capabilities)
        .workflow(row.workflowSource())
        .deliveryRequirements(requirements)
        .activatedSkills(row.parsedActivatedSkills())
        .build();
  }

  boolean heartbeat(RunLease lease) {
    control.lockConversation(lease.ownerId(), lease.conversationId());
    String state = tasks.fenceStatus(lease.runId(), lease.fencing());
    TaskMetaRow task = tasks.findTaskMeta(lease.ownerId(), lease.taskId());
    if (task == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    if (!TaskStatus.RUNNING.getCode().equals(state)
        || task.goalRevision() != lease.goalRevision()) {
      return false;
    }
    TaskBudgetLimits limits =
        TaskBudgetLimitResolver.resolve(tasks.findBudgetPolicyByTask(lease.taskId()));
    return tasks.heartbeat(lease.runId(), limits.activeMillis()) == 1;
  }

  void finish(RunLease lease, DeliveryAssessment assessment, String forcedBlocker) {
    // 1. 固定先锁会话再校验运行租约；租约已过期或已被接管时静默返回，拒绝迟到结果。
    control.lockConversation(lease.ownerId(), lease.conversationId());
    String state = tasks.fenceStatus(lease.runId(), lease.fencing());
    if (state == null) {
      return;
    }
    TaskRow locked = control.requireTask(lease.ownerId(), lease.taskId());
    AgentTask aggregate = control.toAggregate(locked);
    // 2. 调用领域聚合根判定合法终态或重排意图，并按需落库本轮逐项交付结果。
    TaskTransition transition =
        aggregate.finish(
            lease.runId(), lease.fencing(), lease.goalRevision(), assessment, forcedBlocker);
    AgentTask next = transition.next();
    if (assessment != null
        && !assessment.items().isEmpty()
        && aggregate.status() != TaskStatus.STOPPING
        && aggregate.goalRevision() == lease.goalRevision()) {
      deliveryStore.upsertDeliveryItemsInternal(
          lease.ownerId(),
          lease.taskId(),
          lease.goalRevision(),
          assessment.requirements(),
          assessment.items());
    }
    // 3. 闭合流、执行任务 CAS 更新、保存完成结果、推进运行终态并追加会话事件。
    StreamMessageSupport streamSupport = new StreamMessageSupport(streams, events);
    streamSupport.close(lease);
    int updated =
        tasks.casUpdateTask(
            aggregate.id(),
            aggregate.ownerId(),
            aggregate.goalRevision(),
            aggregate.fence(),
            next.goal(),
            next.goalRevision(),
            next.status().getCode(),
            next.fence(),
            next.sessionDigest(),
            next.budgetEpoch(),
            next.answer(),
            next.blocker(),
            true);
    if (updated != 1) {
      throw new BusinessException(ErrorCode.AGENT_LEASE_LOST);
    }
    if (transition.invalidatePendingProposals()) {
      approvals.invalidate(lease.taskId(), TaskStatus.CANCELLED.getCode());
    }
    if (next.status() == TaskStatus.COMPLETED
        && next.answer() != null
        && !next.answer().isBlank()) {
      Map<String, Object> completionEvidence =
          Map.of(
              "revision", lease.goalRevision(), "deterministic", true, "policy", DELIVERY_POLICY);
      tasks.insertTaskResult(
          lease.taskId(),
          lease.goalRevision(),
          next.answer(),
          JsonUtils.toJson(completionEvidence));
    }
    tasks.cancelRunningDelegations(lease.ownerId(), lease.taskId());
    TaskBudgetLimits limits =
        TaskBudgetLimitResolver.resolve(tasks.findBudgetPolicyByTask(lease.taskId()));
    tasks.finishRun(lease.runId(), toRunTerminalStatus(next.status()), limits.activeMillis());
    ExternalActionStore actionStore =
        externalActions == null ? null : externalActions.getIfAvailable();
    if (next.status() == TaskStatus.WAITING_CONFIRMATION && actionStore != null) {
      actionStore.enqueueAutoApproved(
          lease.ownerId(), lease.taskId(), next.goalRevision(), next.sessionDigest());
    }
    control.upsertTaskReference(
        lease.ownerId(),
        lease.conversationId(),
        lease.taskId(),
        next.goalRevision(),
        next.goal(),
        next.status().getCode());
    TaskRow saved = control.requireTask(lease.ownerId(), lease.taskId());
    TaskView view = control.resolveView(saved);
    control.appendTransitionEvent(saved, view, transition.eventIntent(), next.blocker());
    if (next.status() == TaskStatus.COMPLETED) {
      scheduleAutoTitleAfterCommit(lease, next.goal(), next.answer());
    }
    if (transition.requeue()) {
      control.wakeQueueAfterCommit();
    }
  }

  private void scheduleAutoTitleAfterCommit(RunLease lease, String goal, String answer) {
    ConversationTitleGenerationTrigger trigger =
        titleGenerator == null ? null : titleGenerator.getIfAvailable();
    if (trigger == null) {
      return;
    }
    Runnable schedule =
        () ->
            trigger.scheduleIfEligible(
                lease.ownerId(), lease.conversationId(), lease.taskId(), goal, answer);
    if (TransactionSynchronizationManager.isSynchronizationActive()) {
      TransactionSynchronizationManager.registerSynchronization(
          new TransactionSynchronization() {
            @Override
            public void afterCommit() {
              schedule.run();
            }
          });
    } else {
      schedule.run();
    }
  }

  void recoverExpired() {
    // 1. 先处理超时的待审批提案，将其标记过期并阻塞等待中的任务。
    for (String taskId : approvals.expiredTasks()) {
      TaskRow original = tasks.findTask(taskId);
      if (original == null) {
        continue;
      }
      control.lockConversation(original.getOwnerId(), original.getConversationId());
      TaskRow current = control.requireTask(original.getOwnerId(), taskId);
      if (TaskStatus.fromCode(current.getStatus()) != TaskStatus.WAITING_CONFIRMATION) {
        continue;
      }
      approvals.invalidate(taskId, ProposalStatus.EXPIRED.getCode());
      tasks.forceTaskStatus(
          taskId, TaskStatus.BLOCKED.getCode(), null, TaskBlockerCode.PROPOSAL_EXPIRED.getCode());
      TaskRow saved = control.requireTask(original.getOwnerId(), taskId);
      TaskView view = control.resolveView(saved);
      ConversationContextUsage usage = control.resolveTerminalContextUsage(saved, view);
      EventPayload payload =
          EventPayload.builder().task(view).code(saved.getBlocker()).contextUsage(usage).build();
      events.append(saved, ConversationEventKind.APPROVAL, payload);
    }
    // 2. 再处理已超过租约期限的活跃运行；仅终止确认失活的运行，不重放结果未知的写入。
    for (String taskId : tasks.expiredTaskIds()) {
      TaskRow original = tasks.findTask(taskId);
      if (original == null) {
        continue;
      }
      control.lockConversation(original.getOwnerId(), original.getConversationId());
      TaskRow locked = tasks.lockTask(taskId);
      TaskStatus nextStatus =
          TaskStatus.fromCode(locked.getStatus()) == TaskStatus.STOPPING
              ? TaskStatus.CANCELLED
              : TaskStatus.BLOCKED;
      TaskBudgetLimits limits =
          TaskBudgetLimitResolver.resolve(tasks.findBudgetPolicyByTask(taskId));
      if (tasks.expireRuns(taskId, nextStatus.getCode(), limits.activeMillis()) == 0) {
        continue;
      }
      StreamMessageSupport streamSupport = new StreamMessageSupport(streams, events);
      streamSupport.close(locked.getOwnerId(), taskId, locked.getConversationId());
      approvals.invalidate(taskId, TaskStatus.CANCELLED.getCode());
      String blocker =
          nextStatus == TaskStatus.BLOCKED ? TaskBlockerCode.EXECUTION_INTERRUPTED.getCode() : null;
      tasks.cancelRunningDelegations(locked.getOwnerId(), taskId);
      tasks.forceTaskStatus(taskId, nextStatus.getCode(), null, blocker);
      TaskRow saved = control.requireTask(locked.getOwnerId(), taskId);
      TaskView view = control.resolveView(saved);
      ConversationContextUsage usage = control.resolveTerminalContextUsage(saved, view);
      EventPayload payload =
          EventPayload.builder().task(view).code(saved.getBlocker()).contextUsage(usage).build();
      events.append(saved, ConversationEventKind.TASK, payload);
    }
  }

  private HistoryWindow freezeContextOnClaim(TaskRow row, String conversationId) {
    List<TaskRow> previousTasks = tasks.tasks(conversationId);
    List<TaskRow> candidates =
        previousTasks.stream()
            .filter(task -> !task.getId().equals(row.getId()))
            .filter(task -> task.getSupersededByTaskId() == null)
            .toList();
    Map<String, String> latestByTaskRevision = loadLatestStreamTexts(row.getOwnerId(), candidates);
    List<TaskView> historyViews =
        candidates.stream().map(task -> historyView(task, latestByTaskRevision)).toList();
    HistoryWindow history =
        contextFreezer != null
            ? contextFreezer.freezeHistory(row.getOwnerId(), conversationId, historyViews)
            : HistoryWindow.freeze(List.of());
    if (contextFreezer != null) {
      FrozenConversationContext context =
          contextFreezer.freezeForTask(
              row.getOwnerId(), conversationId, row.getId(), row.getGoalRevision(), history);
      history = context.history();
    }
    return history;
  }

  private Map<String, String> loadLatestStreamTexts(String ownerId, List<TaskRow> candidates) {
    if (candidates.isEmpty()) {
      return Map.of();
    }
    List<String> taskIds = candidates.stream().map(TaskRow::getId).distinct().toList();
    List<LatestStreamTextRow> rows = streams.latestStreamTexts(ownerId, taskIds);
    if (rows == null || rows.isEmpty()) {
      return Map.of();
    }
    Map<String, String> index = new HashMap<>(rows.size() * 2);
    for (LatestStreamTextRow item : rows) {
      if (item != null && item.taskId() != null) {
        index.put(streamTextKey(item.taskId(), item.goalRevision()), item.content());
      }
    }
    return index;
  }

  private static String streamTextKey(String taskId, long goalRevision) {
    return taskId + ":" + goalRevision;
  }

  private static TaskView historyView(TaskRow row, Map<String, String> latestByTaskRevision) {
    TaskView view = row.view();
    String latest = latestByTaskRevision.get(streamTextKey(row.getId(), row.getGoalRevision()));
    TaskView.TaskViewBuilder builder = view.toBuilder();
    return builder.currentText(latest == null ? "" : latest).build();
  }

  private static String toRunTerminalStatus(TaskStatus nextStatus) {
    return switch (nextStatus) {
      case COMPLETED -> TaskStatus.COMPLETED.getCode();
      case CANCELLED -> TaskStatus.CANCELLED.getCode();
      default -> TaskStatus.BLOCKED.getCode();
    };
  }
}
