package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.approval.dto.ProposalStatus;
import com.donts.backend.agent.application.capability.port.CapabilityStore;
import com.donts.backend.agent.application.conversation.dto.ConversationContextUsage;
import com.donts.backend.agent.application.conversation.dto.ConversationEventKind;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageAction;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageCommand;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageKind;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageRole;
import com.donts.backend.agent.application.conversation.dto.DocumentDraftRequest;
import com.donts.backend.agent.application.conversation.dto.EventPayload;
import com.donts.backend.agent.application.conversation.port.ConversationContextUsageResolver;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.model.dto.ModelView;
import com.donts.backend.agent.application.model.port.SessionModelAdmission;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.task.dto.QueueAction;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.application.task.policy.port.ExecutionPolicyAccess;
import com.donts.backend.agent.domain.task.model.AgentTask;
import com.donts.backend.agent.domain.task.model.DeliveryRequirement;
import com.donts.backend.agent.domain.task.model.RequestedOutput;
import com.donts.backend.agent.domain.task.model.TaskActionKind;
import com.donts.backend.agent.domain.task.model.TaskEventIntent;
import com.donts.backend.agent.domain.task.model.TaskRef;
import com.donts.backend.agent.domain.task.model.TaskStatus;
import com.donts.backend.agent.domain.task.model.TaskTransition;
import com.donts.backend.agent.domain.task.service.RequestedOutputs;
import com.donts.backend.agent.infrastructure.execution.task.TaskQueueSignal;
import com.donts.backend.agent.infrastructure.persistence.approval.ApprovalMapper;
import com.donts.backend.agent.infrastructure.persistence.approval.ProposalRow;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationMapper;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationReferenceRegistrar;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationReferenceRow;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetMaintenanceApi;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;

/** 任务 CAS 状态迁移、控制动作（steer/edit/resume/queueAction/cancel）与通用聚合/引用辅助。 */
@RequiredArgsConstructor
class TaskControlRepository {
  /** 任务引用标题最大截取长度。 */
  private static final int MAX_REF_TITLE_LENGTH = 160;

  /** 任务、运行与交付专属 Mapper。 */
  private final TaskMapper tasks;

  /** 会话行锁、消息绑定与引用索引 Mapper。 */
  private final ConversationMapper conversations;

  /** 同事务追加补充动作关联的会话消息。 */
  private final ConversationStore conversationStore;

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

  /** 会话模型选择准入与修订校验端口。 */
  private final ObjectProvider<SessionModelAdmission> modelSelections;

  /** 可选注入的临时对象维护边界。 */
  private final ObjectProvider<AssetMaintenanceApi> temporaryAssets;

  /** 可选注入的私有资产查询边界。 */
  private final ObjectProvider<AssetApi> ownedAssets;

  /** 提交后唤醒本进程后台调度器的信号器。 */
  private final ObjectProvider<TaskQueueSignal> queueSignal;

  /** 任务交付存储协作者。 */
  private final TaskDeliveryStore deliveryStore;

  /** 可选注入的实时会话上下文占用解析端口。 */
  private final ObjectProvider<ConversationContextUsageResolver> contextUsageResolver;

  TaskView applyTransition(
      AgentTask previous, TaskTransition transition, List<RequestedOutput> requestedOutputs) {
    // 1. 先按归属锁会话，再按原修订和原 fencing 执行条件 CAS 更新。
    lockConversation(previous.ownerId(), previous.conversationId());
    AgentTask next = transition.next();
    if (transition.eventIntent() == TaskEventIntent.NONE && next.equals(previous)) {
      return resolveView(requireTask(previous.ownerId(), previous.id()));
    }
    boolean clearAction =
        next.status() == TaskStatus.QUEUED
            || next.status() == TaskStatus.RUNNING
            || next.status() == TaskStatus.COMPLETED
            || next.status() == TaskStatus.BLOCKED
            || next.status() == TaskStatus.CANCELLED;
    int updated =
        tasks.casUpdateTask(
            previous.id(),
            previous.ownerId(),
            previous.goalRevision(),
            previous.fence(),
            next.goal(),
            next.goalRevision(),
            next.status().getCode(),
            next.fence(),
            next.sessionDigest(),
            next.budgetEpoch(),
            next.answer(),
            next.blocker(),
            clearAction);
    if (updated != 1) {
      ErrorCode conflict =
          previous.status() == TaskStatus.RUNNING && next.currentRunId() == null
              ? ErrorCode.AGENT_LEASE_LOST
              : ErrorCode.OPERATION_CONFLICT;
      throw new BusinessException(conflict);
    }
    if ((previous.status() == TaskStatus.RUNNING || previous.status() == TaskStatus.STOPPING)
        && (next.status() != TaskStatus.RUNNING
            || previous.goalRevision() != next.goalRevision()
            || previous.fence() != next.fence())) {
      tasks.cancelRunningDelegations(previous.ownerId(), previous.id());
    }
    // 2. 在同一事务内执行迁移要求附带的提案作废、流闭合与新目标修订初始交付项初始化。
    if (transition.invalidatePendingProposals()) {
      approvals.invalidate(previous.id(), TaskStatus.CANCELLED.getCode());
    }
    if (transition.closeActiveStream()) {
      StreamMessageSupport streamSupport = new StreamMessageSupport(streams, events);
      streamSupport.close(previous.ownerId(), previous.id(), previous.conversationId());
    }
    if (next.goalRevision() > previous.goalRevision()) {
      deliveryStore.declareInitialDeliveries(
          previous.ownerId(),
          previous.id(),
          next.goalRevision(),
          next.goal(),
          DocumentDraftRequest.deliveries(
              capabilityStore
                  .find(previous.ownerId(), previous.id())
                  .map(CapabilitySnapshot::documentDraft)
                  .orElse(null),
              next.goalRevision()),
          requestedOutputs);
    }
    upsertTaskReference(
        previous.ownerId(),
        previous.conversationId(),
        previous.id(),
        next.goalRevision(),
        next.goal(),
        next.status().getCode());
    // 3. 读取最新投影并追加对应会话事件；需要重新调度时登记提交后唤醒信号。
    TaskRow saved = requireTask(previous.ownerId(), previous.id());
    TaskView view = resolveView(saved);
    appendTransitionEvent(saved, view, transition.eventIntent(), next.blocker());
    if (transition.requeue()) {
      wakeQueueAfterCommit();
    }
    return view;
  }

  TaskView executeControlAction(
      SessionReference session,
      String taskId,
      String operationId,
      long expectedRevision,
      TaskActionKind kind,
      String instruction,
      List<RequestedOutput> requestedOutputs) {
    // 1. 锁定所属会话后先检查 agent_task_actions 幂等记录，重复提交直接返回当前视图。
    TaskRow original = requireTask(session.ownerId(), taskId);
    lockConversation(session.ownerId(), original.getConversationId());
    TaskRow locked = requireTask(session.ownerId(), taskId);
    ActionRow duplicate = tasks.action(taskId, operationId);
    if (duplicate != null) {
      if (!duplicate.kind().equals(kind.getCode())
          || duplicate.baseRevision() != expectedRevision
          || !Objects.equals(duplicate.instruction(), instruction)) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      return resolveView(locked);
    }
    // 2. 用锁定后的任务事实重建领域聚合，并校验修订与状态迁移。
    AgentTask aggregate = toAggregate(locked);
    TaskTransition transition =
        switch (kind) {
          case STEER -> aggregate.steer(expectedRevision, instruction, session.digest());
          case EDIT -> aggregate.editQueued(expectedRevision, instruction, session.digest());
          case RESUME -> aggregate.resume(expectedRevision, session.digest());
        };
    // 3. 恢复路径显式冻结新预算周期的执行策略；随后 CAS 提交聚合变更与动作幂等记录。
    if (transition.openNewBudgetEpoch()) {
      SessionModelAdmission selections = modelSelections.getObject();
      ModelView binding = selections.existingBindingForSession(session, locked.getConversationId());
      ModelExecutionOptions initialOptions =
          selections.initialOptions(session.ownerId(), locked.getConversationId());
      executionPolicies.forNewEpoch(
          session.ownerId(), taskId, transition.next().budgetEpoch(), binding, initialOptions);
    }
    tasks.insertAction(taskId, operationId, kind.getCode(), expectedRevision, instruction);
    List<RequestedOutput> revisionOutputs = requestedOutputs;
    if (kind == TaskActionKind.STEER) {
      List<DeliveryRequirement> previous =
          deliveryStore.deliveryRequirements(session.ownerId(), taskId, expectedRevision);
      revisionOutputs =
          new ArrayList<>(RequestedOutputs.carryForward(taskId, expectedRevision, previous));
      revisionOutputs.addAll(requestedOutputs);
    }
    return applyTransition(aggregate, transition, revisionOutputs);
  }

  TaskView queueAction(SessionReference session, String taskId, QueueAction action) {
    String ownerId = session.ownerId();
    TaskRow original = requireTask(ownerId, taskId);
    String conversationId = original.getConversationId();
    // 领取、审批和 steer 共用会话锁，锁内重读保证来源尚未运行。
    lockConversation(ownerId, conversationId);
    TaskRow source = requireTask(ownerId, taskId);
    boolean apply = action.appliesToRunningTask();
    String kind = apply ? "queue_apply" : "queue_withdraw";
    ActionRow duplicate = tasks.action(taskId, action.operationId());
    if (duplicate != null) {
      if (!kind.equals(duplicate.kind())
          || duplicate.baseRevision() != action.goalRevision()
          || !Objects.equals(duplicate.targetTaskId(), action.targetTaskId())
          || !Objects.equals(duplicate.targetGoalRevision(), action.targetGoalRevision())) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      return resolveView(source);
    }
    if (!source.canManageQueuedTask()
        || source.getGoalRevision() != action.goalRevision()
        || (apply && !source.canApplyQueuedText())) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    if (apply) {
      TaskRow target = requireTask(ownerId, action.targetTaskId());
      if (!conversationId.equals(target.getConversationId())) {
        throw new BusinessException(ErrorCode.NOT_FOUND);
      }
      if (!TaskStatus.RUNNING.getCode().equals(target.getStatus())) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
    }

    String disposition = apply ? "applied" : "removed";
    if (tasks.markQueueDisposition(ownerId, taskId, action.goalRevision(), disposition) != 1) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    AgentTask aggregate = toAggregate(source);
    TaskView result = applyTransition(aggregate, aggregate.cancel(), List.of());
    if (apply) {
      applyQueuedText(session, source, action);
    }
    tasks.insertQueueAction(
        taskId,
        action.operationId(),
        kind,
        action.goalRevision(),
        action.targetTaskId(),
        action.targetGoalRevision());
    return result;
  }

  TaskView cancel(String ownerId, String taskId) {
    TaskRow original = requireTask(ownerId, taskId);
    lockConversation(ownerId, original.getConversationId());
    TaskRow locked = requireTask(ownerId, taskId);
    AgentTask aggregate = toAggregate(locked);
    TaskTransition transition = aggregate.cancel();
    return applyTransition(aggregate, transition, List.of());
  }

  AgentTask toAggregate(TaskRow row) {
    List<ProposalRow> taskProposals = approvals.list(row.getId());
    boolean inFlight =
        taskProposals.stream()
            .anyMatch(
                proposal ->
                    ProposalStatus.fromCode(proposal.getStatus()).isInFlightExternalAction());
    boolean pending = approvals.pending(row.getId(), row.getGoalRevision());
    return row.toAggregate(inFlight, pending);
  }

  TaskView resolveView(TaskRow row) {
    return TaskRow.resolveView(row, temporaryAssets, ownedAssets);
  }

  TaskRow requireTask(String ownerId, String taskId) {
    TaskRow row = tasks.task(ownerId, taskId);
    if (row == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    return row;
  }

  void requireConversationExists(String ownerId, String conversationId) {
    if (conversations.conversationSequence(ownerId, conversationId) == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
  }

  void lockConversation(String ownerId, String conversationId) {
    if (conversations.lockConversation(ownerId, conversationId) == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
  }

  void upsertTaskReference(
      String ownerId,
      String conversationId,
      String taskId,
      long goalRevision,
      String goal,
      String status) {
    TaskRef ref = new TaskRef(taskId, goalRevision);
    String title =
        goal != null && goal.length() > MAX_REF_TITLE_LENGTH
            ? goal.substring(0, MAX_REF_TITLE_LENGTH)
            : goal == null || goal.isBlank() ? taskId : goal;
    ConversationReferenceRow row =
        ConversationReferenceRow.builder()
            .id(UUID.randomUUID().toString())
            .ownerId(ownerId)
            .conversationId(conversationId)
            .refType(ref.refType())
            .objectKey(ref.objectKey())
            .sourceTaskId(taskId)
            .goalRevision(goalRevision)
            .versionLabel("r" + goalRevision)
            .title(title)
            .status(status)
            .refJson(JsonUtils.toJson(ref))
            .build();
    ConversationReferenceRegistrar referenceRegistrar =
        new ConversationReferenceRegistrar(conversations);
    referenceRegistrar.upsertReference(row);
  }

  void appendTransitionEvent(TaskRow saved, TaskView view, TaskEventIntent intent, String blocker) {
    if (intent == null || intent == TaskEventIntent.NONE) {
      return;
    }
    ConversationEventKind kind =
        switch (intent) {
          case TASK -> ConversationEventKind.TASK;
          case APPROVAL -> ConversationEventKind.APPROVAL;
          case DELIVERY -> ConversationEventKind.DELIVERY;
          case RESULT -> ConversationEventKind.RESULT;
          case ERROR -> ConversationEventKind.ERROR;
          case NONE -> ConversationEventKind.TASK;
        };
    ConversationContextUsage contextUsage =
        isTerminalStatus(view.status()) ? resolveTerminalContextUsage(saved, view) : null;
    EventPayload payload =
        EventPayload.builder().task(view).code(blocker).contextUsage(contextUsage).build();
    events.append(saved, kind, payload);
  }

  ConversationContextUsage resolveTerminalContextUsage(TaskRow saved, TaskView view) {
    ConversationContextUsageResolver resolver =
        contextUsageResolver == null ? null : contextUsageResolver.getIfAvailable();
    if (resolver == null || saved == null || view == null) {
      return null;
    }
    List<TaskContextRow> rows =
        tasks.findContextUsageTasks(saved.getOwnerId(), saved.getConversationId());
    List<TaskView> merged = new ArrayList<>(rows == null ? 1 : rows.size() + 1);
    boolean replaced = false;
    if (rows != null) {
      for (TaskContextRow row : rows) {
        if (row == null) {
          continue;
        }
        if (view.id().equals(row.id())) {
          merged.add(view);
          replaced = true;
        } else {
          merged.add(row.toView());
        }
      }
    }
    if (!replaced) {
      merged.add(view);
    }
    return resolver.resolve(
        saved.getOwnerId(), saved.getConversationId(), List.copyOf(merged), null, null);
  }

  private static boolean isTerminalStatus(String status) {
    return TaskStatus.COMPLETED.getCode().equals(status)
        || TaskStatus.BLOCKED.getCode().equals(status)
        || TaskStatus.CANCELLED.getCode().equals(status);
  }

  void wakeQueueAfterCommit() {
    TaskQueueSignal signal = queueSignal == null ? null : queueSignal.getIfAvailable();
    if (signal != null) {
      signal.afterCommitWake();
    }
  }

  private void applyQueuedText(SessionReference session, TaskRow source, QueueAction action) {
    // 来源的回执保证整个操作幂等。目标写入沿用正常 steer 的动作、消息和事件。
    String steerOperation = UUID.randomUUID().toString();
    executeControlAction(
        session,
        action.targetTaskId(),
        steerOperation,
        action.targetGoalRevision(),
        TaskActionKind.STEER,
        source.getGoal(),
        List.of());
    ConversationMessageCommand message =
        ConversationMessageCommand.builder()
            .conversationId(source.getConversationId())
            .ownerId(session.ownerId())
            .operationId(steerOperation)
            .role(ConversationMessageRole.USER)
            .kind(ConversationMessageKind.USER_INPUT)
            .content(source.getGoal())
            .action(ConversationMessageAction.STEER)
            .targetTaskId(action.targetTaskId())
            .targetGoalRevision(action.targetGoalRevision())
            .linkedTaskId(action.targetTaskId())
            .build();
    conversationStore.appendMessage(message);
  }
}
