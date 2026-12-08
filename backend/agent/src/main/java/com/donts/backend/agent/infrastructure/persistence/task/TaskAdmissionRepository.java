package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.capability.port.TaskCapabilityAdmission;
import com.donts.backend.agent.application.conversation.dto.ConversationContextUsage;
import com.donts.backend.agent.application.conversation.dto.ConversationEventKind;
import com.donts.backend.agent.application.conversation.dto.EventPayload;
import com.donts.backend.agent.application.material.dto.MaterialCard;
import com.donts.backend.agent.application.material.dto.MaterialContent;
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
import com.donts.backend.agent.application.task.dto.DocumentWorkflowSource;
import com.donts.backend.agent.application.task.dto.EnqueueTaskCommand;
import com.donts.backend.agent.application.task.dto.TaskAdmissionQuery;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.application.task.policy.port.ExecutionPolicyAccess;
import com.donts.backend.agent.domain.conversation.service.ConversationTitleFormatter;
import com.donts.backend.agent.domain.task.model.ApprovalMode;
import com.donts.backend.agent.domain.task.model.TaskStatus;
import com.donts.backend.agent.domain.task.service.ResearchPolicy;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationMapper;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationMessageRow;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationReferenceRegistrar;
import com.donts.backend.agent.infrastructure.persistence.material.TaskMaterialMapper;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.util.Arrays;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;

/** 任务准入幂等校验、新任务行入库与全量依赖快照冻结协作者。 */
@RequiredArgsConstructor
class TaskAdmissionRepository {
  /** 单会话最大未替换任务数上限。 */
  private static final int MAX_TASKS_PER_CONVERSATION = 100;

  /** 单会话总任务行硬上限（含已替换历史任务），防止反复替换刷表。 */
  private static final int MAX_TOTAL_TASKS_PER_CONVERSATION = 300;

  /** 任务、运行与交付专属 Mapper。 */
  private final TaskMapper tasks;

  /** 会话行锁、消息绑定与引用索引 Mapper。 */
  private final ConversationMapper conversations;

  /** 准入冻结初始材料写入 Mapper。 */
  private final TaskMaterialMapper materials;

  /** 同事务会话事件追加器。 */
  private final ConversationEvents events;

  /** 工具服务配置冻结端口。 */
  private final ToolServiceConnections toolServices;

  /** 沙箱准入选项存储端口。 */
  private final SandboxStore sandboxes;

  /** 沙箱模板准入解析端口。 */
  private final SandboxTemplateResolver sandboxAdmissions;

  /** 任务能力快照冻结端口。 */
  private final TaskCapabilityAdmission capabilityAdmission;

  /** 预算周期执行策略存储端口。 */
  private final ExecutionPolicyAccess executionPolicies;

  /** 会话模型选择准入与修订校验端口。 */
  private final ObjectProvider<SessionModelAdmission> modelSelections;

  /** 任务交付存储协作者。 */
  private final TaskDeliveryStore deliveryStore;

  /** 任务状态控制协作者。 */
  private final TaskControlRepository control;

  Optional<TaskView> admitted(TaskAdmissionQuery query) {
    // 1. 先核实会话归属并查找同操作键的历史任务记录。
    if (query == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    control.requireConversationExists(query.ownerId(), query.conversationId());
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
    return Optional.of(control.resolveView(row));
  }

  boolean atConversationLimit(String ownerId, String conversationId) {
    return tasks.taskCount(ownerId, conversationId) >= MAX_TASKS_PER_CONVERSATION
        || tasks.totalTaskCount(ownerId, conversationId) >= MAX_TOTAL_TASKS_PER_CONVERSATION;
  }

  TaskView enqueue(EnqueueTaskCommand command, McpConnectionStore connections) {
    // 1. 锁定会话并优先核对幂等重放；已准入请求直接返回，不受当前模型可用性波动影响。
    if (command == null || command.session() == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    SessionReference session = command.session();
    control.lockConversation(session.ownerId(), command.conversationId());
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
    freezeTaskDependencies(command, row.getId(), model, selections, approvalMode, connections);
    persistInitialMaterials(
        session.ownerId(), command.conversationId(), row.getId(), command.contextMaterials());
    deliveryStore.declareInitialDeliveries(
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
    control.upsertTaskReference(
        session.ownerId(),
        command.conversationId(),
        row.getId(),
        1L,
        command.goal(),
        TaskStatus.QUEUED.getCode());
    conversations.updateTitle(
        command.conversationId(), ConversationTitleFormatter.placeholder(command.goal()));
    TaskRow saved = control.requireTask(session.ownerId(), row.getId());
    TaskView view = control.resolveView(saved);
    ConversationContextUsage contextUsage =
        command.replacingTask() ? control.resolveTerminalContextUsage(saved, view) : null;
    EventPayload payload = EventPayload.builder().task(view).contextUsage(contextUsage).build();
    events.append(saved, ConversationEventKind.TASK, payload);
    control.wakeQueueAfterCommit();
    return view;
  }

  private TaskRow buildNewTaskRow(
      EnqueueTaskCommand command, ModelView model, List<String> contextIds) {
    TaskRow row = new TaskRow();
    String id =
        command.taskId() == null || command.taskId().isBlank()
            ? UUID.randomUUID().toString()
            : command.taskId().strip();
    row.setId(id);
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
      ApprovalMode approvalMode,
      McpConnectionStore connections) {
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
      String ownerId,
      String conversationId,
      String taskId,
      List<MaterialContent> contextMaterials) {
    long totalBytes =
        contextMaterials.stream().mapToLong(material -> material.metadata().byteSize()).sum();
    ResearchPolicy.materialBudget(contextMaterials.size(), totalBytes);
    ConversationReferenceRegistrar referenceRegistrar =
        new ConversationReferenceRegistrar(conversations);
    for (MaterialContent material : contextMaterials) {
      MaterialCard card = material.metadata().card();
      String cardJson = card == null ? null : JsonUtils.toJson(card);
      materials.insertMaterial(taskId, ownerId, material, cardJson);
      referenceRegistrar.registerMaterialReference(
          ownerId, conversationId, taskId, material.metadata(), null);
    }
  }
}
