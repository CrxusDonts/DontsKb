package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.approval.dto.ProposalStatus;
import com.donts.backend.agent.application.capability.port.CapabilityStore;
import com.donts.backend.agent.application.capability.port.TaskCapabilityAdmission;
import com.donts.backend.agent.application.conversation.dto.ConversationContextSnapshot;
import com.donts.backend.agent.application.conversation.dto.ConversationEventKind;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageAction;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageCommand;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageKind;
import com.donts.backend.agent.application.conversation.dto.ConversationMessageRole;
import com.donts.backend.agent.application.conversation.dto.DocumentDraftRequest;
import com.donts.backend.agent.application.conversation.dto.EventPayload;
import com.donts.backend.agent.application.conversation.dto.FrozenConversationContext;
import com.donts.backend.agent.application.conversation.dto.VisibleWorkRef;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.conversation.port.ConversationWorkingSetStore;
import com.donts.backend.agent.application.conversation.port.TaskContextFreezer;
import com.donts.backend.agent.application.material.dto.MaterialCard;
import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.mcp.port.ExternalActionStore;
import com.donts.backend.agent.application.mcp.port.McpConnectionStore;
import com.donts.backend.agent.application.model.dto.ModelExecutionOptions;
import com.donts.backend.agent.application.model.dto.ModelView;
import com.donts.backend.agent.application.model.port.SessionModelAdmission;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.sandbox.port.SandboxStore;
import com.donts.backend.agent.application.sandbox.port.SandboxTemplateResolver;
import com.donts.backend.agent.application.schedule.dto.ScheduleTrigger;
import com.donts.backend.agent.application.serviceconfig.dto.ToolServiceProvider;
import com.donts.backend.agent.application.serviceconfig.port.ToolServiceConnections;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.task.dto.DocumentWorkflowSource;
import com.donts.backend.agent.application.task.dto.EnqueueTaskCommand;
import com.donts.backend.agent.application.task.dto.ExecutionPolicySnapshot;
import com.donts.backend.agent.application.task.dto.QueueAction;
import com.donts.backend.agent.application.task.dto.RunInput;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.dto.TaskAdmissionQuery;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.application.task.policy.port.ExecutionPolicyAccess;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.ActionRequirement;
import com.donts.backend.agent.domain.task.model.AgentTask;
import com.donts.backend.agent.domain.task.model.AnswerRequirement;
import com.donts.backend.agent.domain.task.model.ApprovalMode;
import com.donts.backend.agent.domain.task.model.CaptureRequirement;
import com.donts.backend.agent.domain.task.model.CreateDocumentRequirement;
import com.donts.backend.agent.domain.task.model.DeliveryAssessment;
import com.donts.backend.agent.domain.task.model.DeliveryItem;
import com.donts.backend.agent.domain.task.model.DeliveryRequirement;
import com.donts.backend.agent.domain.task.model.DeliveryStatus;
import com.donts.backend.agent.domain.task.model.DocumentRef;
import com.donts.backend.agent.domain.task.model.EditRequirement;
import com.donts.backend.agent.domain.task.model.HistoryWindow;
import com.donts.backend.agent.domain.task.model.OutputRef;
import com.donts.backend.agent.domain.task.model.OutputRequirement;
import com.donts.backend.agent.domain.task.model.ProposalRef;
import com.donts.backend.agent.domain.task.model.RequestedOutput;
import com.donts.backend.agent.domain.task.model.TaskActionKind;
import com.donts.backend.agent.domain.task.model.TaskBlockerCode;
import com.donts.backend.agent.domain.task.model.TaskEventIntent;
import com.donts.backend.agent.domain.task.model.TaskRef;
import com.donts.backend.agent.domain.task.model.TaskStatus;
import com.donts.backend.agent.domain.task.model.TaskTransition;
import com.donts.backend.agent.domain.task.service.RequestedOutputs;
import com.donts.backend.agent.domain.task.service.ResearchPolicy;
import com.donts.backend.agent.infrastructure.execution.task.TaskQueueSignal;
import com.donts.backend.agent.infrastructure.persistence.approval.ApprovalMapper;
import com.donts.backend.agent.infrastructure.persistence.approval.ProposalRow;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationMapper;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationMessageRow;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationReferenceRow;
import com.donts.backend.agent.infrastructure.persistence.material.TaskMaterialMapper;
import com.donts.backend.agent.infrastructure.persistence.model.ModelBindingMapper;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetMaintenanceApi;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/**
 * 任务聚合、准入、领取、CAS 状态迁移、租约心跳与逐项交付的 1-to-1 MyBatis 持久化适配器。
 */
@Repository
public class MybatisTaskStore implements TaskStore {
  /** 单会话最大任务数上限。 */
  private static final int MAX_TASKS_PER_CONVERSATION = 100;

  /** 默认答复交付项名称。 */
  private static final String DEFAULT_ANSWER_LABEL = "回答用户问题";

  /** 交付核验完成证据策略标识。 */
  private static final String DELIVERY_POLICY = "delivery_assessment_v2";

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

  /** 准入冻结初始材料写入 Mapper。 */
  private final TaskMaterialMapper materials;

  /** 同事务会话事件追加器。 */
  private final ConversationEvents events;

  /** 审批提案状态查询与失效处理 Mapper。 */
  private final ApprovalMapper approvals;

  /** 运行租约围栏端口。 */
  private final TaskFence fence;

  /** MCP 连接授权冻结存储端口。 */
  private final McpConnectionStore connections;

  /** 模型元数据持久化入口。 */
  private final ModelBindingMapper models;

  /** 工具服务配置冻结端口。 */
  private final ToolServiceConnections toolServices;

  /** 沙箱准入选项存储端口。 */
  private final SandboxStore sandboxes;

  /** 沙箱模板准入解析端口。 */
  private final SandboxTemplateResolver sandboxAdmissions;

  /** 任务能力快照冻结端口。 */
  private final TaskCapabilityAdmission capabilityAdmission;

  /** 任务能力快照读取端口。 */
  private final CapabilityStore capabilityStore;

  /** 预算周期执行策略存储端口。 */
  private final ExecutionPolicyAccess executionPolicies;

  /** 任务领取时冻结会话历史与工作集端口。 */
  private final TaskContextFreezer contextFreezer;

  /** 冻结工作集读取端口。 */
  private final ConversationWorkingSetStore workingSets;

  /** 会话模型选择准入与修订校验端口。 */
  private final ObjectProvider<SessionModelAdmission> modelSelections;

  /** 可选注入的临时对象维护边界。 */
  private final ObjectProvider<AssetMaintenanceApi> temporaryAssets;

  /** 可选注入的私有资产查询边界。 */
  private final ObjectProvider<AssetApi> ownedAssets;

  /** 提交后唤醒本进程后台调度器的信号器。 */
  private TaskQueueSignal queueSignal;

  /** 可选注入的外部 MCP 操作入队端口（用于 Bypass 自动入队）。 */
  private ExternalActionStore externalActions;

  @Autowired(required = false)
  public void setExternalActions(ExternalActionStore externalActions) {
    this.externalActions = externalActions;
  }

  @Autowired
  public MybatisTaskStore(
      TaskMapper tasks,
      ConversationMapper conversations,
      TaskStreamMapper streams,
      TaskMaterialMapper materials,
      ConversationEvents events,
      ApprovalMapper approvals,
      TaskFence fence,
      McpConnectionStore connections,
      ModelBindingMapper models,
      ToolServiceConnections toolServices,
      SandboxStore sandboxes,
      SandboxTemplateResolver sandboxAdmissions,
      TaskCapabilityAdmission capabilityAdmission,
      CapabilityStore capabilityStore,
      ExecutionPolicyAccess executionPolicies,
      TaskContextFreezer contextFreezer,
      ConversationWorkingSetStore workingSets,
      ObjectProvider<SessionModelAdmission> modelSelections,
      ObjectProvider<AssetMaintenanceApi> temporaryAssets,
      ObjectProvider<AssetApi> ownedAssets,
      ConversationStore conversationStore) {
    this.tasks = tasks;
    this.conversations = conversations;
    this.streams = streams;
    this.materials = materials;
    this.events = events;
    this.approvals = approvals;
    this.fence = fence;
    this.connections = connections;
    this.models = models;
    this.toolServices = toolServices;
    this.sandboxes = sandboxes;
    this.sandboxAdmissions = sandboxAdmissions;
    this.capabilityAdmission = capabilityAdmission;
    this.capabilityStore = capabilityStore;
    this.executionPolicies = executionPolicies;
    this.contextFreezer = contextFreezer;
    this.workingSets = workingSets;
    this.modelSelections = modelSelections;
    this.temporaryAssets = temporaryAssets;
    this.ownedAssets = ownedAssets;
    this.conversationStore = conversationStore;
  }

  /**
   * 注入可选的任务队列唤醒信号；数据库领取始终是唯一权威。
   *
   * @param signal 队列唤醒信号组件
   */
  @Autowired(required = false)
  public void setTaskQueueSignal(TaskQueueSignal signal) {
    this.queueSignal = signal;
  }

  @Override
  public Optional<TaskView> admitted(TaskAdmissionQuery query) {
    // 1. 先核实会话归属并查找同操作键的历史任务记录。
    if (query == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    requireConversationExists(query.ownerId(), query.conversationId());
    TaskRow row = tasks.duplicate(query.conversationId(), query.operationId());
    if (row == null) {
      return Optional.empty();
    }
    // 2. 逐项核对幂等指纹（原始目标、上下文材料、执行选项、模型修订、工作流、技能与父/返工关联）。
    List<String> requestedSkills = query.skillIds().stream().distinct().sorted().toList();
    List<String> existingSkills = capabilityAdmission.pinnedSkillIds(query.ownerId(), row.getId());
    DocumentWorkflowSource existingWorkflow = row.workflowSource();
    String existingWorkflowDigest = existingWorkflow == null ? null : existingWorkflow.digest();
    List<String> existingContexts =
        Arrays.asList(JsonUtils.fromJson(row.getContextIds(), String[].class));
    if (!sandboxes.options(query.ownerId(), row.getId()).equals(query.executionInputs())
        || !row.getOriginalGoal().equals(query.goal())
        || !Objects.equals(row.getExpectedSelectionRevision(), query.expectedSelectionRevision())
        || !Objects.equals(row.getExpectedApprovalMode(), query.expectedApprovalMode())
        || !Objects.equals(existingWorkflowDigest, query.workflowDigest())
        || !existingSkills.equals(requestedSkills)
        || !Objects.equals(row.getParentTaskId(), query.parentTaskId())
        || !Objects.equals(row.getReworkOfTaskId(), query.reworkOfTaskId())
        || !existingContexts.equals(query.contextIds())) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    return Optional.of(resolveView(row));
  }

  @Override
  public boolean atConversationLimit(String ownerId, String conversationId) {
    return tasks.taskCount(ownerId, conversationId) >= MAX_TASKS_PER_CONVERSATION;
  }

  @Override
  @Transactional
  public TaskView enqueue(EnqueueTaskCommand command) {
    // 1. 锁定会话并优先核对幂等重放；已准入请求直接返回，不受当前模型可用性波动影响。
    if (command == null || command.session() == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    SessionReference session = command.session();
    lockConversation(session.ownerId(), command.conversationId());
    List<String> contextIds =
        command.contextMaterials().stream()
            .map(material -> material.metadata().sourceId())
            .sorted()
            .toList();
    TaskAdmissionQuery admissionQuery =
        TaskAdmissionQuery.builder()
            .ownerId(session.ownerId())
            .conversationId(command.conversationId())
            .operationId(command.operationId())
            .goal(command.goal())
            .contextIds(contextIds)
            .executionInputs(command.executionInputs())
            .expectedSelectionRevision(command.expectedSelectionRevision())
            .expectedApprovalMode(command.expectedApprovalMode())
            .workflowDigest(command.workflow() == null ? null : command.workflow().digest())
            .skillIds(command.skillIds())
            .parentTaskId(command.parentTaskId())
            .reworkOfTaskId(command.reworkOfTaskId())
            .build();
    Optional<TaskView> duplicate = admitted(admissionQuery);
    if (duplicate.isPresent()) {
      return duplicate.get();
    }
    // 2. 校验会话模型选择修订、审批模式一致性、可用模型与单会话任务数量预算。
    ApprovalMode approvalMode =
        ApprovalMode.fromCodeOrDefault(
            conversations.approvalMode(session.ownerId(), command.conversationId()));
    if (command.expectedApprovalMode() != null
        && !approvalMode.getCode().equals(command.expectedApprovalMode())) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    SessionModelAdmission selections = modelSelections.getObject();
    selections.requireSelectionRevision(
        session.ownerId(), command.conversationId(), command.expectedSelectionRevision());
    ModelView model = selections.admitForSession(session, command.conversationId());
    if (!model.available()) {
      throw new BusinessException(ErrorCode.AGENT_MODEL_UNAVAILABLE);
    }
    if (atConversationLimit(session.ownerId(), command.conversationId())) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    // 3. 写入任务主表并冻结策略、工具服务、沙箱、MCP 连接、能力快照、初始材料与初始交付要求。
    models.model(model.id(), model.version(), model.name(), model.version());
    TaskRow row = buildNewTaskRow(command, model, contextIds);
    tasks.insertTask(row);
    ScheduleTrigger trigger = command.scheduleTrigger();
    if (trigger != null) {
      tasks.insertOccurrence(trigger.scheduleId(), trigger.scheduledFor(), row.getId());
    }
    tasks.expectedSelectionRevision(
        session.ownerId(), row.getId(), command.expectedSelectionRevision());
    if (command.expectedApprovalMode() != null) {
      tasks.expectedApprovalMode(session.ownerId(), row.getId(), command.expectedApprovalMode());
    }
    freezeTaskDependencies(command, row.getId(), model, selections, approvalMode);
    persistInitialMaterials(session.ownerId(), row.getId(), command.contextMaterials());
    declareInitialDeliveries(
        session.ownerId(),
        row.getId(),
        1L,
        command.goal(),
        command.initialDeliveries(),
        command.requestedOutputs());
    // 4. 关联触发消息、登记会话任务引用、更新标题并同事务追加 TASK 事件后唤醒队列。
    if (command.triggerMessageId() != null && !command.triggerMessageId().isBlank()) {
      int linked =
          conversations.linkMessageTask(
              session.ownerId(), command.conversationId(), command.triggerMessageId(), row.getId());
      if (linked != 1) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
    }
    upsertTaskReference(
        session.ownerId(),
        command.conversationId(),
        row.getId(),
        1L,
        command.goal(),
        TaskStatus.QUEUED.getCode());
    conversations.updateTitle(command.conversationId(), command.goal());
    TaskRow saved = requireTask(session.ownerId(), row.getId());
    TaskView view = resolveView(saved);
    EventPayload payload = new EventPayload(view, null, null);
    events.append(saved, ConversationEventKind.TASK, payload);
    wakeQueueAfterCommit();
    return view;
  }

  @Override
  public Optional<TaskView> findView(String ownerId, String taskId) {
    TaskRow row = tasks.task(ownerId, taskId);
    return Optional.ofNullable(row).map(this::resolveView);
  }

  @Override
  public List<TaskView> listViews(String ownerId, String conversationId) {
    requireConversationExists(ownerId, conversationId);
    List<TaskRow> rows = tasks.tasks(conversationId);
    return TaskRow.resolveViews(ownerId, rows, temporaryAssets, ownedAssets);
  }

  @Override
  public AgentTask loadAggregate(String ownerId, String taskId) {
    TaskRow row = requireTask(ownerId, taskId);
    return toAggregate(row);
  }

  @Override
  @Transactional
  public TaskView applyTransition(AgentTask previous, TaskTransition transition) {
    return applyTransition(previous, transition, List.of());
  }

  private TaskView applyTransition(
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
      declareInitialDeliveries(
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

  @Override
  @Transactional
  public TaskView steer(
      SessionReference session,
      String taskId,
      String operationId,
      long expectedRevision,
      String instruction,
      List<RequestedOutput> requestedOutputs) {
    return executeControlAction(
        session,
        taskId,
        operationId,
        expectedRevision,
        TaskActionKind.STEER,
        instruction,
        requestedOutputs);
  }

  @Override
  @Transactional
  public TaskView editQueued(
      SessionReference session,
      String taskId,
      String operationId,
      long expectedRevision,
      String newGoal) {
    return executeControlAction(
        session, taskId, operationId, expectedRevision, TaskActionKind.EDIT, newGoal, List.of());
  }

  @Override
  @Transactional
  public TaskView queueAction(SessionReference session, String taskId, QueueAction action) {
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
    TaskView result = applyTransition(aggregate, aggregate.cancel());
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

  @Override
  @Transactional
  public TaskView resume(
      SessionReference session, String taskId, String operationId, long expectedRevision) {
    return executeControlAction(
        session, taskId, operationId, expectedRevision, TaskActionKind.RESUME, null, List.of());
  }

  @Override
  @Transactional
  public TaskView cancel(String ownerId, String taskId) {
    TaskRow original = requireTask(ownerId, taskId);
    lockConversation(ownerId, original.getConversationId());
    TaskRow locked = requireTask(ownerId, taskId);
    AgentTask aggregate = toAggregate(locked);
    TaskTransition transition = aggregate.cancel();
    return applyTransition(aggregate, transition);
  }

  @Override
  @Transactional
  public Optional<RunLease> claim() {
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
    AgentTask aggregate = toAggregate(row);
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
    TaskRow saved = requireTask(row.getOwnerId(), row.getId());
    TaskView view = resolveView(saved);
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

  @Override
  @Transactional(readOnly = true)
  public RunInput loadRunInput(RunLease lease) {
    // 组装单次运行所需的不可变上下文，避免将聊天历史与策略塞进轻量租约 RunLease。
    TaskRow row = requireTask(lease.ownerId(), lease.taskId());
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
        deliveryRequirements(lease.ownerId(), lease.taskId(), lease.goalRevision());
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
        .build();
  }

  @Override
  @Transactional
  public boolean heartbeat(RunLease lease) {
    lockConversation(lease.ownerId(), lease.conversationId());
    String state = tasks.fenceStatus(lease.runId(), lease.fencing());
    TaskRow task = requireTask(lease.ownerId(), lease.taskId());
    return TaskStatus.RUNNING.getCode().equals(state)
        && task.getGoalRevision() == lease.goalRevision()
        && tasks.heartbeat(lease.runId()) == 1;
  }

  @Override
  @Transactional
  public void finish(RunLease lease, DeliveryAssessment assessment, String forcedBlocker) {
    // 1. 固定先锁会话再校验运行租约；租约已过期或已被接管时静默返回，拒绝迟到结果。
    lockConversation(lease.ownerId(), lease.conversationId());
    String state = tasks.fenceStatus(lease.runId(), lease.fencing());
    if (state == null) {
      return;
    }
    TaskRow locked = requireTask(lease.ownerId(), lease.taskId());
    AgentTask aggregate = toAggregate(locked);
    // 2. 调用领域聚合根判定合法终态或重排意图，并按需落库本轮逐项交付结果。
    TaskTransition transition =
        aggregate.finish(
            lease.runId(), lease.fencing(), lease.goalRevision(), assessment, forcedBlocker);
    AgentTask next = transition.next();
    if (assessment != null
        && !assessment.items().isEmpty()
        && aggregate.status() != TaskStatus.STOPPING
        && aggregate.goalRevision() == lease.goalRevision()) {
      upsertDeliveryItemsInternal(
          lease.ownerId(), lease.taskId(), lease.goalRevision(), assessment.items());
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
    tasks.finishRun(lease.runId(), toRunTerminalStatus(next.status()));
    if (next.status() == TaskStatus.WAITING_CONFIRMATION && externalActions != null) {
      externalActions.enqueueAutoApproved(
          lease.ownerId(), lease.taskId(), next.goalRevision(), next.sessionDigest());
    }
    upsertTaskReference(
        lease.ownerId(),
        lease.conversationId(),
        lease.taskId(),
        next.goalRevision(),
        next.goal(),
        next.status().getCode());
    TaskRow saved = requireTask(lease.ownerId(), lease.taskId());
    TaskView view = resolveView(saved);
    appendTransitionEvent(saved, view, transition.eventIntent(), next.blocker());
    if (transition.requeue()) {
      wakeQueueAfterCommit();
    }
  }

  @Override
  @Transactional
  public void recoverExpired() {
    // 1. 先处理超时的待审批提案，将其标记过期并阻塞等待中的任务。
    for (String taskId : approvals.expiredTasks()) {
      TaskRow original = tasks.findTask(taskId);
      if (original == null) {
        continue;
      }
      lockConversation(original.getOwnerId(), original.getConversationId());
      TaskRow current = requireTask(original.getOwnerId(), taskId);
      if (TaskStatus.fromCode(current.getStatus()) != TaskStatus.WAITING_CONFIRMATION) {
        continue;
      }
      approvals.invalidate(taskId, ProposalStatus.EXPIRED.getCode());
      tasks.forceTaskStatus(
          taskId, TaskStatus.BLOCKED.getCode(), null, TaskBlockerCode.PROPOSAL_EXPIRED.getCode());
      TaskRow saved = requireTask(original.getOwnerId(), taskId);
      EventPayload payload = new EventPayload(resolveView(saved), null, saved.getBlocker());
      events.append(saved, ConversationEventKind.APPROVAL, payload);
    }
    // 2. 再处理已超过租约期限的活跃运行；仅终止确认失活的运行，不重放结果未知的写入。
    for (String taskId : tasks.expiredTaskIds()) {
      TaskRow original = tasks.findTask(taskId);
      if (original == null) {
        continue;
      }
      lockConversation(original.getOwnerId(), original.getConversationId());
      TaskRow locked = tasks.lockTask(taskId);
      TaskStatus nextStatus =
          TaskStatus.fromCode(locked.getStatus()) == TaskStatus.STOPPING
              ? TaskStatus.CANCELLED
              : TaskStatus.BLOCKED;
      if (tasks.expireRuns(taskId, nextStatus.getCode()) == 0) {
        continue;
      }
      StreamMessageSupport streamSupport = new StreamMessageSupport(streams, events);
      streamSupport.close(locked.getOwnerId(), taskId, locked.getConversationId());
      approvals.invalidate(taskId, TaskStatus.CANCELLED.getCode());
      String blocker =
          nextStatus == TaskStatus.BLOCKED ? TaskBlockerCode.EXECUTION_INTERRUPTED.getCode() : null;
      tasks.cancelRunningDelegations(locked.getOwnerId(), taskId);
      tasks.forceTaskStatus(taskId, nextStatus.getCode(), null, blocker);
      TaskRow saved = requireTask(locked.getOwnerId(), taskId);
      EventPayload payload = new EventPayload(resolveView(saved), null, saved.getBlocker());
      events.append(saved, ConversationEventKind.TASK, payload);
    }
  }

  @Override
  public List<DeliveryRequirement> deliveryRequirements(
      String ownerId, String taskId, long goalRevision) {
    requireTask(ownerId, taskId);
    return tasks.listDeliveries(ownerId, taskId, goalRevision).stream()
        .map(TaskDeliveryRow::requirement)
        .toList();
  }

  @Override
  public List<DeliveryItem> deliveries(String ownerId, String taskId, long goalRevision) {
    requireTask(ownerId, taskId);
    return tasks.listDeliveries(ownerId, taskId, goalRevision).stream()
        .map(TaskDeliveryRow::item)
        .toList();
  }

  @Override
  @Transactional
  public void saveDeliveries(
      RunLease lease, List<DeliveryRequirement> requirements, List<DeliveryItem> items) {
    fence.assertActive(lease);
    Map<String, DeliveryRequirement> requirementById = new LinkedHashMap<>();
    if (requirements != null) {
      for (DeliveryRequirement requirement : requirements) {
        requirementById.put(requirement.deliveryId(), requirement);
      }
    }
    List<DeliveryItem> safeItems = items == null ? List.of() : List.copyOf(items);
    for (int i = 0; i < safeItems.size(); i++) {
      DeliveryItem item = safeItems.get(i);
      DeliveryRequirement requirement = requirementById.get(item.deliveryId());
      TaskDeliveryRow row =
          toDeliveryRow(
              lease.ownerId(), lease.taskId(), lease.goalRevision(), i, requirement, item);
      tasks.upsertDelivery(row);
    }
    TaskRow saved = requireTask(lease.ownerId(), lease.taskId());
    TaskView view = resolveView(saved);
    EventPayload payload = EventPayload.builder().task(view).deliveries(safeItems).build();
    events.append(saved, ConversationEventKind.DELIVERY, payload);
  }

  @Override
  @Transactional
  public void saveInitialDeliveries(
      String ownerId, String taskId, long goalRevision, List<DeliveryRequirement> requirements) {
    TaskRow row = requireTask(ownerId, taskId);
    lockConversation(ownerId, row.getConversationId());
    List<TaskDeliveryRow> existing = tasks.listDeliveries(ownerId, taskId, goalRevision);
    persistInitialDeliveriesInternal(ownerId, taskId, goalRevision, requirements, existing);
  }

  private TaskView executeControlAction(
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
          deliveryRequirements(session.ownerId(), taskId, expectedRevision);
      revisionOutputs =
          new ArrayList<>(RequestedOutputs.carryForward(taskId, expectedRevision, previous));
      revisionOutputs.addAll(requestedOutputs);
    }
    return applyTransition(aggregate, transition, revisionOutputs);
  }

  private TaskRow buildNewTaskRow(
      EnqueueTaskCommand command, ModelView model, List<String> contextIds) {
    TaskRow row = new TaskRow();
    row.setId(UUID.randomUUID().toString());
    row.setConversationId(command.conversationId());
    row.setOwnerId(command.session().ownerId());
    row.setOperationId(command.operationId());
    row.setSessionDigest(command.session().digest());
    row.setGoal(command.goal());
    row.setContextIds(JsonUtils.toJson(contextIds));
    row.setModelId(model.id());
    row.setModelVersion(model.version());
    if (command.workflow() != null) {
      row.setWorkflowInput(JsonUtils.toJson(command.workflow()));
    }
    row.setTriggerMessageId(command.triggerMessageId());
    row.setParentTaskId(command.parentTaskId());
    if (command.sourceRef() != null) {
      row.setSourceRefJson(JsonUtils.toJson(command.sourceRef()));
    }
    row.setReworkOfTaskId(command.reworkOfTaskId());
    row.setQueueTextOnly(isQueueTextOnly(command));
    return row;
  }

  private boolean isQueueTextOnly(EnqueueTaskCommand command) {
    if (command.workflow() != null
        || command.parentTaskId() != null
        || command.sourceRef() != null
        || command.reworkOfTaskId() != null
        || command.documentDraft() != null
        || !command.contextMaterials().isEmpty()
        || !command.executionInputs().inputAssetIds().isEmpty()
        || !command.inputOutputs().isEmpty()
        || !command.skillIds().isEmpty()
        || !command.requestedOutputs().isEmpty()
        || !command.initialDeliveries().isEmpty()) {
      return false;
    }
    if (command.triggerMessageId() == null) {
      return true;
    }
    ConversationMessageRow trigger =
        conversations.findMessageById(
            command.session().ownerId(), command.conversationId(), command.triggerMessageId());
    return trigger != null && trigger.view().references().isEmpty();
  }

  private void freezeTaskDependencies(
      EnqueueTaskCommand command,
      String taskId,
      ModelView model,
      SessionModelAdmission selections,
      ApprovalMode approvalMode) {
    SessionReference session = command.session();
    ExecutionInputs options = command.executionInputs();
    ModelExecutionOptions initialOptions =
        selections.initialOptions(session.ownerId(), command.conversationId());
    executionPolicies.forNewEpoch(session.ownerId(), taskId, 1, model, initialOptions);
    toolServices.freeze(session.ownerId(), taskId, ToolServiceProvider.E2B);
    toolServices.freeze(session.ownerId(), taskId, ToolServiceProvider.TAVILY);
    String template = sandboxAdmissions.template(session.ownerId(), taskId, options);
    sandboxes.admit(session.ownerId(), taskId, options, template);
    if (command.scheduleTrigger() == null) {
      connections.freeze(session.ownerId(), taskId, session.digest());
    }
    capabilityAdmission.freeze(
        session,
        taskId,
        options,
        template,
        command.skillIds(),
        command.inputOutputs(),
        command.documentDraft(),
        command.scheduleTrigger() != null,
        approvalMode);
  }

  private void persistInitialMaterials(
      String ownerId, String taskId, List<MaterialContent> contextMaterials) {
    long totalBytes =
        contextMaterials.stream().mapToLong(material -> material.metadata().byteSize()).sum();
    ResearchPolicy.materialBudget(contextMaterials.size(), totalBytes);
    for (MaterialContent material : contextMaterials) {
      MaterialCard card = material.metadata().card();
      String cardJson = card == null ? null : JsonUtils.toJson(card);
      materials.insertMaterial(taskId, ownerId, material, cardJson);
    }
  }

  private void declareInitialDeliveries(
      String ownerId,
      String taskId,
      long goalRevision,
      String goal,
      List<DeliveryRequirement> initialDeliveries,
      List<RequestedOutput> requestedOutputs) {
    List<DeliveryRequirement> initial =
        initialDeliveries.isEmpty()
            ? List.of(
                new AnswerRequirement(
                    UUID.randomUUID().toString(), goalRevision, DEFAULT_ANSWER_LABEL, true))
            : initialDeliveries;
    List<DeliveryRequirement> requirements =
        RequestedOutputs.declare(taskId, goalRevision, goal, initial, requestedOutputs);
    persistInitialDeliveriesInternal(ownerId, taskId, goalRevision, requirements, List.of());
  }

  private void persistInitialDeliveriesInternal(
      String ownerId,
      String taskId,
      long goalRevision,
      List<DeliveryRequirement> requirements,
      List<TaskDeliveryRow> existing) {
    Set<String> existingIds =
        existing.stream().map(TaskDeliveryRow::id).collect(Collectors.toSet());
    int ordinal = existing.stream().mapToInt(TaskDeliveryRow::ordinal).max().orElse(-1) + 1;
    for (DeliveryRequirement requirement : requirements) {
      if (existingIds.contains(requirement.deliveryId())) {
        continue;
      }
      DeliveryItem pendingItem =
          DeliveryItem.builder()
              .deliveryId(requirement.deliveryId())
              .kind(requirement.deliveryKind().getCode())
              .label(requirement.label())
              .required(requirement.required())
              .status(DeliveryStatus.PENDING.getCode())
              .build();
      TaskDeliveryRow row =
          toDeliveryRow(ownerId, taskId, goalRevision, ordinal, requirement, pendingItem);
      tasks.upsertDelivery(row);
      ordinal++;
    }
  }

  private void upsertDeliveryItemsInternal(
      String ownerId, String taskId, long goalRevision, List<DeliveryItem> items) {
    List<TaskDeliveryRow> existingRows = tasks.listDeliveries(ownerId, taskId, goalRevision);
    Map<String, DeliveryRequirement> requirementById = new LinkedHashMap<>();
    for (TaskDeliveryRow row : existingRows) {
      requirementById.put(row.id(), row.requirement());
    }
    for (int i = 0; i < items.size(); i++) {
      DeliveryItem item = items.get(i);
      DeliveryRequirement requirement = requirementById.get(item.deliveryId());
      TaskDeliveryRow row = toDeliveryRow(ownerId, taskId, goalRevision, i, requirement, item);
      tasks.upsertDelivery(row);
    }
  }

  private TaskDeliveryRow toDeliveryRow(
      String ownerId,
      String taskId,
      long goalRevision,
      int ordinal,
      DeliveryRequirement requirement,
      DeliveryItem item) {
    DeliveryRequirement resolvedRequirement =
        requirement != null ? requirement : fallbackRequirement(goalRevision, item);
    String workRefJson = item.ref() == null ? null : JsonUtils.toJson(item.ref());
    return TaskDeliveryRow.builder()
        .id(item.deliveryId())
        .taskId(taskId)
        .ownerId(ownerId)
        .goalRevision(goalRevision)
        .ordinal(ordinal)
        .kind(item.kind())
        .label(item.label())
        .required(item.required())
        .status(item.status())
        .requirementJson(JsonUtils.toJson(resolvedRequirement))
        .workRefJson(workRefJson)
        .reason(item.reason())
        .nextAction(item.nextAction())
        .receiptOperationId(item.receiptOperationId())
        .build();
  }

  private static DeliveryRequirement fallbackRequirement(long goalRevision, DeliveryItem item) {
    return switch (item.kindEnum()) {
      case ANSWER ->
          new AnswerRequirement(item.deliveryId(), goalRevision, item.label(), item.required());
      case OUTPUT ->
          new OutputRequirement(
              item.deliveryId(),
              goalRevision,
              item.label(),
              item.ref() instanceof OutputRef output ? output.relativePath() : null,
              item.required());
      case DOCUMENT_EDIT -> {
        // 优先从正式文档引用或提案目标提取真实文档 ID；已交付项的基准修订需低于已保存修订，避免重评失败。
        String documentId = resolveEditDocumentId(item);
        long baseRevision = resolveEditBaseRevision(item);
        yield EditRequirement.builder()
            .deliveryId(item.deliveryId())
            .goalRevision(goalRevision)
            .label(item.label())
            .documentId(documentId)
            .baseRevision(baseRevision)
            .required(item.required())
            .build();
      }
      case DOCUMENT_CREATE ->
          new CreateDocumentRequirement(
              item.deliveryId(), goalRevision, item.label(), item.required());
      case CAPTURE_NOTE ->
          new CaptureRequirement(item.deliveryId(), goalRevision, item.label(), item.required());
      case MCP_ACTION ->
          ActionRequirement.builder()
              .deliveryId(item.deliveryId())
              .goalRevision(goalRevision)
              .label(item.label())
              .required(item.required())
              .build();
    };
  }

  private static String resolveEditDocumentId(DeliveryItem item) {
    if (item.ref() instanceof DocumentRef doc) {
      return doc.documentId();
    }
    if (item.ref() instanceof ProposalRef proposal && proposal.targetId() != null) {
      return proposal.targetId();
    }
    return item.deliveryId();
  }

  private static long resolveEditBaseRevision(DeliveryItem item) {
    if (item.ref() instanceof DocumentRef doc) {
      return item.isDelivered() ? Math.max(0L, doc.revision() - 1L) : doc.revision();
    }
    return 0L;
  }

  private HistoryWindow freezeContextOnClaim(TaskRow row, String conversationId) {
    List<TaskRow> previousTasks = tasks.tasks(conversationId);
    List<TaskView> historyViews =
        previousTasks.stream()
            .filter(task -> !task.getId().equals(row.getId()))
            .map(this::historyView)
            .toList();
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

  private TaskView historyView(TaskRow row) {
    TaskView view = row.view();
    String latest = streams.latestStreamText(row.getOwnerId(), row.getId(), row.getGoalRevision());
    TaskView.TaskViewBuilder builder = view.toBuilder();
    return builder.currentText(latest == null ? "" : latest).build();
  }

  private void upsertTaskReference(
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
    conversations.upsertReference(row);
  }

  private void appendTransitionEvent(
      TaskRow saved, TaskView view, TaskEventIntent intent, String blocker) {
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
    EventPayload payload = new EventPayload(view, null, blocker);
    events.append(saved, kind, payload);
  }

  private static String toRunTerminalStatus(TaskStatus nextStatus) {
    return switch (nextStatus) {
      case COMPLETED -> TaskStatus.COMPLETED.getCode();
      case CANCELLED -> TaskStatus.CANCELLED.getCode();
      default -> TaskStatus.BLOCKED.getCode();
    };
  }

  private AgentTask toAggregate(TaskRow row) {
    List<ProposalRow> taskProposals = approvals.list(row.getId());
    boolean inFlight =
        taskProposals.stream()
            .anyMatch(
                proposal ->
                    ProposalStatus.fromCode(proposal.getStatus()).isInFlightExternalAction());
    boolean pending = approvals.pending(row.getId(), row.getGoalRevision());
    return row.toAggregate(inFlight, pending);
  }

  private TaskView resolveView(TaskRow row) {
    return TaskRow.resolveView(row, temporaryAssets, ownedAssets);
  }

  private TaskRow requireTask(String ownerId, String taskId) {
    TaskRow row = tasks.task(ownerId, taskId);
    if (row == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    return row;
  }

  private void requireConversationExists(String ownerId, String conversationId) {
    if (conversations.conversationSequence(ownerId, conversationId) == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
  }

  private void lockConversation(String ownerId, String conversationId) {
    if (conversations.lockConversation(ownerId, conversationId) == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
  }

  private void wakeQueueAfterCommit() {
    if (queueSignal != null) {
      queueSignal.afterCommitWake();
    }
  }
}
