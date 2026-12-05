package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.capability.port.CapabilityStore;
import com.donts.backend.agent.application.capability.port.TaskCapabilityAdmission;
import com.donts.backend.agent.application.conversation.port.ConversationContextUsageResolver;
import com.donts.backend.agent.application.conversation.port.ConversationStore;
import com.donts.backend.agent.application.conversation.port.ConversationWorkingSetStore;
import com.donts.backend.agent.application.conversation.port.TaskContextFreezer;
import com.donts.backend.agent.application.mcp.port.ExternalActionStore;
import com.donts.backend.agent.application.mcp.port.McpConnectionStore;
import com.donts.backend.agent.application.model.port.SessionModelAdmission;
import com.donts.backend.agent.application.sandbox.port.SandboxStore;
import com.donts.backend.agent.application.sandbox.port.SandboxTemplateResolver;
import com.donts.backend.agent.application.serviceconfig.port.ToolServiceConnections;
import com.donts.backend.agent.application.task.dto.EnqueueTaskCommand;
import com.donts.backend.agent.application.task.dto.QueueAction;
import com.donts.backend.agent.application.task.dto.RunInput;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.dto.TaskAdmissionQuery;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.application.task.policy.port.ExecutionPolicyAccess;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.AgentTask;
import com.donts.backend.agent.domain.task.model.DeliveryAssessment;
import com.donts.backend.agent.domain.task.model.DeliveryItem;
import com.donts.backend.agent.domain.task.model.DeliveryRequirement;
import com.donts.backend.agent.domain.task.model.RequestedOutput;
import com.donts.backend.agent.domain.task.model.TaskActionKind;
import com.donts.backend.agent.domain.task.model.TaskTransition;
import com.donts.backend.agent.infrastructure.execution.task.TaskQueueSignal;
import com.donts.backend.agent.infrastructure.persistence.approval.ApprovalMapper;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationMapper;
import com.donts.backend.agent.infrastructure.persistence.material.TaskMaterialMapper;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetMaintenanceApi;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.util.List;
import java.util.Optional;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/**
 * 任务聚合、准入、领取、CAS 状态迁移、租约心跳与逐项交付的 1-to-1 MyBatis 持久化适配器。
 */
@Repository
public class MybatisTaskStore implements TaskStore {
  /** 任务、运行与交付专属 Mapper。 */
  private final TaskMapper tasks;

  /** 会话行锁、消息绑定与引用索引 Mapper。 */
  private final ConversationMapper conversations;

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

  /** 同事务追加补充动作关联的会话消息。 */
  private final ConversationStore conversationStore;

  /** 提交后唤醒本进程后台调度器的信号器。 */
  private final ObjectProvider<TaskQueueSignal> queueSignal;

  /** 可选注入的外部 MCP 操作入队端口（用于 Bypass 自动入队）。 */
  private final ObjectProvider<ExternalActionStore> externalActions;

  /** 可选注入的实时会话上下文占用解析端口。 */
  private final ObjectProvider<ConversationContextUsageResolver> contextUsageResolver;

  /** 兼容测试构造（无实时上下文占用推送）。 */
  public MybatisTaskStore(
      TaskMapper tasks,
      ConversationMapper conversations,
      TaskStreamMapper streams,
      TaskMaterialMapper materials,
      ConversationEvents events,
      ApprovalMapper approvals,
      TaskFence fence,
      McpConnectionStore connections,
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
      ConversationStore conversationStore,
      ObjectProvider<TaskQueueSignal> queueSignal,
      ObjectProvider<ExternalActionStore> externalActions) {
    this(
        tasks,
        conversations,
        streams,
        materials,
        events,
        approvals,
        fence,
        connections,
        toolServices,
        sandboxes,
        sandboxAdmissions,
        capabilityAdmission,
        capabilityStore,
        executionPolicies,
        contextFreezer,
        workingSets,
        modelSelections,
        temporaryAssets,
        ownedAssets,
        conversationStore,
        queueSignal,
        externalActions,
        null);
  }

  /** Spring 主构造，注入可选实时上下文占用解析端口。 */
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
      ConversationStore conversationStore,
      ObjectProvider<TaskQueueSignal> queueSignal,
      ObjectProvider<ExternalActionStore> externalActions,
      ObjectProvider<ConversationContextUsageResolver> contextUsageResolver) {
    this.tasks = tasks;
    this.conversations = conversations;
    this.streams = streams;
    this.materials = materials;
    this.events = events;
    this.approvals = approvals;
    this.fence = fence;
    this.connections = connections;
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
    this.queueSignal = queueSignal;
    this.externalActions = externalActions;
    this.contextUsageResolver = contextUsageResolver;
  }

  private TaskDeliveryStore deliveryStore() {
    return new TaskDeliveryStore(tasks, conversations, events, fence, temporaryAssets, ownedAssets);
  }

  private TaskControlRepository controlRepository() {
    return new TaskControlRepository(
        tasks,
        conversations,
        conversationStore,
        streams,
        events,
        approvals,
        capabilityStore,
        executionPolicies,
        modelSelections,
        temporaryAssets,
        ownedAssets,
        queueSignal,
        deliveryStore(),
        contextUsageResolver);
  }

  private TaskAdmissionRepository admissionRepository() {
    return new TaskAdmissionRepository(
        tasks,
        conversations,
        materials,
        events,
        toolServices,
        sandboxes,
        sandboxAdmissions,
        capabilityAdmission,
        executionPolicies,
        modelSelections,
        deliveryStore(),
        controlRepository());
  }

  private TaskLeaseCoordinator leaseCoordinator() {
    return new TaskLeaseCoordinator(
        tasks,
        streams,
        events,
        approvals,
        capabilityStore,
        executionPolicies,
        contextFreezer,
        workingSets,
        externalActions,
        deliveryStore(),
        controlRepository());
  }

  @Override
  public Optional<TaskView> admitted(TaskAdmissionQuery query) {
    return admissionRepository().admitted(query);
  }

  @Override
  public boolean atConversationLimit(String ownerId, String conversationId) {
    return admissionRepository().atConversationLimit(ownerId, conversationId);
  }

  @Override
  @Transactional
  public TaskView enqueue(EnqueueTaskCommand command) {
    return admissionRepository().enqueue(command, connections);
  }

  @Override
  public Optional<TaskView> findView(String ownerId, String taskId) {
    TaskRow row = tasks.task(ownerId, taskId);
    return Optional.ofNullable(row).map(r -> controlRepository().resolveView(r));
  }

  @Override
  public List<TaskView> listViews(String ownerId, String conversationId) {
    controlRepository().requireConversationExists(ownerId, conversationId);
    List<TaskRow> rows = tasks.tasks(conversationId);
    return TaskRow.resolveViews(ownerId, rows, temporaryAssets, ownedAssets);
  }

  @Override
  public AgentTask loadAggregate(String ownerId, String taskId) {
    TaskControlRepository control = controlRepository();
    return control.toAggregate(control.requireTask(ownerId, taskId));
  }

  @Override
  @Transactional
  public TaskView applyTransition(AgentTask previous, TaskTransition transition) {
    return controlRepository().applyTransition(previous, transition, List.of());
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
    return controlRepository()
        .executeControlAction(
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
    return controlRepository()
        .executeControlAction(
            session,
            taskId,
            operationId,
            expectedRevision,
            TaskActionKind.EDIT,
            newGoal,
            List.of());
  }

  @Override
  @Transactional
  public TaskView queueAction(SessionReference session, String taskId, QueueAction action) {
    return controlRepository().queueAction(session, taskId, action);
  }

  @Override
  @Transactional
  public TaskView resume(
      SessionReference session, String taskId, String operationId, long expectedRevision) {
    return controlRepository()
        .executeControlAction(
            session, taskId, operationId, expectedRevision, TaskActionKind.RESUME, null, List.of());
  }

  @Override
  @Transactional
  public TaskView cancel(String ownerId, String taskId) {
    return controlRepository().cancel(ownerId, taskId);
  }

  @Override
  @Transactional
  public Optional<RunLease> claim() {
    return leaseCoordinator().claim();
  }

  @Override
  @Transactional(readOnly = true)
  public RunInput loadRunInput(RunLease lease) {
    return leaseCoordinator().loadRunInput(lease);
  }

  @Override
  @Transactional
  public boolean heartbeat(RunLease lease) {
    return leaseCoordinator().heartbeat(lease);
  }

  @Override
  @Transactional
  public void finish(RunLease lease, DeliveryAssessment assessment, String forcedBlocker) {
    leaseCoordinator().finish(lease, assessment, forcedBlocker);
  }

  @Override
  @Transactional
  public void recoverExpired() {
    leaseCoordinator().recoverExpired();
  }

  @Override
  public List<DeliveryRequirement> deliveryRequirements(
      String ownerId, String taskId, long goalRevision) {
    return deliveryStore().deliveryRequirements(ownerId, taskId, goalRevision);
  }

  @Override
  public List<DeliveryItem> deliveries(String ownerId, String taskId, long goalRevision) {
    return deliveryStore().deliveries(ownerId, taskId, goalRevision);
  }

  @Override
  @Transactional
  public void saveDeliveries(
      RunLease lease, List<DeliveryRequirement> requirements, List<DeliveryItem> items) {
    deliveryStore().saveDeliveries(lease, requirements, items);
  }

  @Override
  @Transactional
  public void saveInitialDeliveries(
      String ownerId, String taskId, long goalRevision, List<DeliveryRequirement> requirements) {
    deliveryStore().saveInitialDeliveries(ownerId, taskId, goalRevision, requirements);
  }
}
