package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.conversation.dto.AgentEventView;
import com.donts.backend.agent.application.conversation.dto.ConversationEventKind;
import com.donts.backend.agent.application.conversation.dto.ConversationSnapshot;
import com.donts.backend.agent.application.conversation.dto.ConversationView;
import com.donts.backend.agent.application.conversation.dto.EventPayload;
import com.donts.backend.agent.application.execution.dto.ExecutionItem;
import com.donts.backend.agent.application.execution.dto.ExecutionItemDetail;
import com.donts.backend.agent.application.execution.dto.ExecutionItemKind;
import com.donts.backend.agent.application.execution.dto.ExecutionItemPage;
import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.mcp.port.McpConnectionStore;
import com.donts.backend.agent.application.model.dto.ModelView;
import com.donts.backend.agent.application.sandbox.SandboxAdmissions;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.sandbox.dto.SandboxEventView;
import com.donts.backend.agent.application.sandbox.port.SandboxStore;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.dto.RubricCheck;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.TaskKind;
import com.donts.backend.agent.domain.task.service.ResearchPolicy;
import com.donts.backend.agent.domain.task.service.TaskPolicy;
import com.donts.backend.agent.infrastructure.engine.model.AgentModelProperties;
import com.donts.backend.agent.infrastructure.persistence.approval.ApprovalMapper;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationRow;
import com.donts.backend.agent.infrastructure.persistence.conversation.EventRow;
import com.donts.backend.agent.infrastructure.persistence.execution.ExecutionItemRow;
import com.donts.backend.agent.infrastructure.persistence.material.MaterialRow;
import com.donts.backend.agent.infrastructure.persistence.model.ModelBindingMapper;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.function.Supplier;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Repository
public class MybatisTaskStore implements TaskStore {
  /**
   * 当前功能的持久化访问入口，参与调用方事务。
   */
  private final AgentMapper mapper;

  /**
   * 与业务修改共同提交的会话事件追加器。
   */
  private final ConversationEvents events;

  /**
   * 审批提案持久化入口，用于任务终态与待确认状态协作。
   */
  private final ApprovalMapper approvals;

  /**
   * MCP 连接与授权快照访问入口。
   */
  private final McpConnectionStore connections;

  /**
   * 任务准入时冻结模型及连接版本的持久化入口。
   */
  private final ModelBindingMapper models;

  /**
   * 当前运行所需的模型或 MCP 配置。
   */
  private final AgentModelProperties properties;

  /**
   * 原事务内的状态转移与隔离校验协作者。
   */
  private final TaskLifecycle lifecycle;

  /**
   * 原事务内的模型和工具预算预留协作者。
   */
  private final BudgetReservations budgets;

  /**
   * 任务授权与固定模板持久化。
   */
  private final SandboxStore sandboxes;

  /**
   * 不进行远端I/O的模板绑定用例。
   */
  private final SandboxAdmissions sandboxAdmissions;

  public MybatisTaskStore(
      AgentMapper mapper,
      ConversationEvents events,
      ApprovalMapper approvals,
      McpConnectionStore connections,
      ModelBindingMapper models,
      AgentModelProperties properties,
      SandboxStore sandboxes,
      SandboxAdmissions sandboxAdmissions) {
    this.sandboxes = sandboxes;
    this.sandboxAdmissions = sandboxAdmissions;
    this.mapper = mapper;
    this.events = events;
    this.approvals = approvals;
    this.connections = connections;
    this.models = models;
    this.properties = properties;
    this.lifecycle = new TaskLifecycle(mapper, events, approvals);
    this.budgets = new BudgetReservations(mapper, events, lifecycle);
  }

  @Override
  @Transactional
  public void toolExecution(ExecutionLease lease, ExecutionItemDetail detail) {
    lifecycle.assertFence(lease);
    ExecutionItem item = detail.item();
    if (!lease.taskId().equals(item.taskId())
        || item.id() == null
        || item.callId() == null
        || item.callId().length() > 200) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (item.revision() == 1 && ExecutionItemKind.TOOL.getCode().equals(item.kind())) {
      String previous = mapper.previousExecution(lease, item.callId());
      item = item.toBuilder().retryOf(previous).build();
    } else if (ExecutionItemKind.TOOL.getCode().equals(item.kind())) {
      ExecutionItemRow previous = mapper.executionItem(lease.ownerId(), lease.taskId(), item.id());
      if (previous != null) {
        item = item.toBuilder().retryOf(previous.item().retryOf()).build();
      }
    }
    ExecutionItemDetail saved =
        new ExecutionItemDetail(
            item,
            detail.input(),
            detail.output(),
            detail.inputTruncated(),
            detail.outputTruncated());
    String summary = JsonUtils.toJson(item);
    String payload = JsonUtils.toJson(saved);
    if (mapper.execution(lease, saved, summary, payload) == 1) {
      TaskRow row = lifecycle.requireTask(lease.ownerId(), lease.taskId());
      ExecutionItem published = item;
      if ("request_document_approval".equals(item.name())) {
        ExecutionItemRow authoritative =
            mapper.executionItem(lease.ownerId(), lease.taskId(), item.id());
        if (authoritative != null) {
          published = authoritative.item();
        }
      }
      EventPayload event = EventPayload.builder().executionItem(published).build();
      events.append(row, ConversationEventKind.ACTIVITY, event);
    }
  }

  @Override
  public ExecutionItemPage executionItems(String owner, String task, String cursor) {
    lifecycle.requireTask(owner, task);
    if (cursor != null) {
      executionItem(owner, task, cursor);
    }
    List<ExecutionItemRow> rows = mapper.executionItems(owner, task, cursor);
    List<ExecutionItem> items = rows.stream().limit(20).map(ExecutionItemRow::item).toList();
    return new ExecutionItemPage(items, rows.size() > 20 ? items.getLast().id() : null);
  }

  @Override
  public ExecutionItemDetail executionItem(String owner, String task, String item) {
    lifecycle.requireTask(owner, task);
    ExecutionItemRow row = mapper.executionItem(owner, task, item);
    if (row == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    return row.detail();
  }

  @Override
  @Transactional
  public ConversationView createConversation(String owner, String operationId) {
    // 同一账号与操作键只创建一个会话，冲突时读取已存在结果。
    mapper.createConversation(UUID.randomUUID().toString(), owner, operationId);
    return mapper.byOperation(owner, operationId).view();
  }

  @Override
  public List<ConversationView> conversations(String owner) {
    return mapper.conversations(owner).stream().map(ConversationRow::view).toList();
  }

  @Override
  @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
  public ConversationSnapshot snapshot(String owner, String id) {
    // 在同一可重复读快照中读取会话序号与任务投影，作为后续增量订阅基线。
    ConversationView c = requireConversation(owner, id);
    List<TaskRow> rows = mapper.tasks(id);
    List<TaskView> taskViews = rows.stream().map(TaskRow::view).toList();
    return new ConversationSnapshot(c, taskViews, c.sequence());
  }

  @Override
  @Transactional
  public TaskView enqueue(
      SessionReference session,
      String conversation,
      String operation,
      String goal,
      ModelView model) {
    return enqueue(session, conversation, operation, goal, model, TaskKind.AGENT, List.of());
  }

  @Override
  @Transactional
  public TaskView enqueue(
      SessionReference session,
      String conversation,
      String operation,
      String goal,
      ModelView model,
      TaskKind kind,
      List<MaterialContent> context) {
    return enqueue(
        session, conversation, operation, goal, model, kind, context, ExecutionInputs.empty());
  }

  @Override
  @Transactional
  public TaskView enqueue(
      SessionReference session,
      String conversation,
      String operation,
      String goal,
      ModelView model,
      TaskKind kind,
      List<MaterialContent> context,
      ExecutionInputs options) {
    if (kind == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    // 1. 先锁定会话并核对幂等输入；已准入请求不受当前模型可用性变化影响。
    lifecycle.lockConversation(session.ownerId(), conversation);
    List<String> contextIds = context.stream().map(m -> m.metadata().sourceId()).sorted().toList();
    Optional<TaskView> duplicate =
        admitted(session.ownerId(), conversation, operation, goal, kind, contextIds, options);
    if (duplicate.isPresent()) {
      return duplicate.get();
    }
    if (!model.available()) {
      throw new BusinessException(ErrorCode.AGENT_MODEL_UNAVAILABLE);
    }
    if (mapper.tasks(conversation).size() >= 100) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    // 2. 冻结模型、设备授权与材料来源，任务和初始化材料共同提交。
    models.connection(model.version(), properties.getBaseUrl());
    models.model(model.id(), model.version(), model.name(), model.version());
    TaskRow row = new TaskRow();
    row.setId(UUID.randomUUID().toString());
    row.setConversationId(conversation);
    row.setOwnerId(session.ownerId());
    row.setOperationId(operation);
    row.setSessionDigest(session.digest());
    row.setGoal(goal);
    row.setKind(kind.getCode());
    List<String> frozenContextIds =
        context.stream().map(m -> m.metadata().sourceId()).sorted().toList();
    String contextIdsJson = JsonUtils.toJson(frozenContextIds);
    row.setContextIds(contextIdsJson);
    row.setModelId(model.id());
    row.setModelVersion(model.version());
    mapper.insertTask(row);
    {
      sandboxes.admit(
          session.ownerId(),
          row.getId(),
          options,
          sandboxAdmissions.template(session.ownerId(), options));
    }
    connections.freeze(session.ownerId(), row.getId(), session.digest());
    ResearchPolicy.materialBudget(
        context.size(), context.stream().mapToLong(m -> m.metadata().byteSize()).sum());
    for (MaterialContent material : context) {
      mapper.materialInsert(row.getId(), session.ownerId(), material);
    }
    // 3. 更新会话展示并追加任务事件；事件失败时回滚本次准入。
    mapper.title(conversation, goal);
    TaskRow saved = mapper.task(session.ownerId(), row.getId());
    events.append(saved, ConversationEventKind.TASK, new EventPayload(saved.view(), null, null));
    return saved.view();
  }

  @Override
  @Transactional
  public TaskView cancel(String owner, String id) {
    return lifecycle.cancel(owner, id);
  }

  @Override
  @Transactional
  public Optional<ExecutionLease> claim() {
    return lifecycle.claim();
  }

  @Override
  @Transactional
  public boolean heartbeat(ExecutionLease lease) {
    return lifecycle.heartbeat(lease);
  }

  @Override
  @Transactional
  public void reserveModel(ExecutionLease lease) {
    budgets.reserveModel(lease);
  }

  @Override
  @Transactional
  public void delta(ExecutionLease lease, String text) {
    lifecycle.assertFence(lease);
    if (mapper.delta(lease.taskId(), text) != 1) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    TaskRow row = lifecycle.requireTask(lease.ownerId(), lease.taskId());
    events.append(row, ConversationEventKind.MESSAGE_DELTA, new EventPayload(null, text, null));
  }

  @Override
  @Transactional
  public void thinking(ExecutionLease lease, String text) {
    // 与回答使用同一会话锁与租约围栏；预算及事件共同提交，跨恢复仍受单任务上限约束。
    lifecycle.assertFence(lease);
    if (text == null || text.isEmpty()) {
      return;
    }
    TaskRow row = lifecycle.requireTask(lease.ownerId(), lease.taskId());
    if (row.getThinkingBytes() > 65536) {
      return;
    }
    long total = row.getThinkingBytes() + (long) text.getBytes(StandardCharsets.UTF_8).length;
    mapper.thinkingBytes(lease.taskId(), (int) Math.min(total, 65537));
    if (total <= 65536) {
      events.append(row, ConversationEventKind.THINKING_DELTA, new EventPayload(null, text, null));
    }
  }

  @Override
  @Transactional
  public void progress(ExecutionLease lease, String action) {
    lifecycle.assertFence(lease);
    TaskRow row = lifecycle.requireTask(lease.ownerId(), lease.taskId());
    if (Objects.equals(row.getCurrentAction(), action)) {
      return;
    }
    mapper.activity(lease.taskId(), action);
    events.appendTask(row, ConversationEventKind.ACTIVITY);
  }

  @Override
  @Transactional
  public void finish(ExecutionLease lease, String answer, String blocker) {
    lifecycle.finish(lease, answer, blocker);
  }

  @Override
  @Transactional
  public void recoverExpired() {
    lifecycle.recoverExpired();
  }

  @Override
  @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
  public List<AgentEventView> events(String owner, String conversation, long after) {
    // 在一致快照内核对归属和游标覆盖范围，缺失增量时明确要求重新取快照。
    ConversationView c = requireConversation(owner, conversation);
    if (TaskPolicy.needsSnapshot(after, mapper.first(conversation), c.sequence())) {
      throw new BusinessException(ErrorCode.AGENT_RESYNC_REQUIRED);
    }
    List<EventRow> rows = mapper.events(conversation, after);
    return rows.stream()
        .map(
            e ->
                AgentEventView.builder()
                    .schemaVersion(1)
                    .eventId(e.eventId())
                    .conversationId(e.conversationId())
                    .taskId(e.taskId())
                    .sequence(e.sequence())
                    .occurredAt(e.occurredAt())
                    .kind(e.kind())
                    .payload(JsonUtils.fromJson(e.payload(), EventPayload.class))
                    .build())
        .toList();
  }

  @Override
  public long firstSequence(String owner, String conversation) {
    requireConversation(owner, conversation);
    return mapper.first(conversation);
  }

  @Override
  @Transactional
  public <T> T fenced(ExecutionLease lease, Supplier<T> work) {
    return lifecycle.fenced(lease, work);
  }

  @Override
  public Optional<TaskView> admitted(
      String owner,
      String conversation,
      String operation,
      String goal,
      TaskKind kind,
      List<String> contextIds) {
    return admitted(
        owner, conversation, operation, goal, kind, contextIds, ExecutionInputs.empty());
  }

  @Override
  public Optional<TaskView> admitted(
      String owner,
      String conversation,
      String operation,
      String goal,
      TaskKind kind,
      List<String> contextIds,
      ExecutionInputs options) {
    if (kind == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    requireConversation(owner, conversation);
    TaskRow row = mapper.duplicate(conversation, operation);
    if (row == null) {
      return Optional.empty();
    }
    if (!sandboxes.options(owner, row.getId()).equals(options)
        || !row.getOriginalGoal().equals(goal)
        || !row.getKind().equals(kind.getCode())
        || !Arrays.asList(JsonUtils.fromJson(row.getContextIds(), String[].class))
            .equals(contextIds)) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    return Optional.of(row.view());
  }

  @Override
  @Transactional
  public TaskView steer(
      SessionReference session, String task, String operation, long revision, String instruction) {
    return lifecycle.steer(session, task, operation, revision, instruction);
  }

  @Override
  @Transactional
  public TaskView edit(
      SessionReference session, String task, String operation, long revision, String goal) {
    return lifecycle.edit(session, task, operation, revision, goal);
  }

  @Override
  @Transactional
  public TaskView resume(SessionReference session, String task, String operation, long revision) {
    return lifecycle.resume(session, task, operation, revision);
  }

  @Override
  @Transactional
  public void reserveTool(ExecutionLease lease, String tool) {
    budgets.reserveTool(lease, tool);
  }

  @Override
  @Transactional
  public void sandboxEvent(ExecutionLease lease, SandboxEventView event) {
    lifecycle.assertFence(lease);
    TaskRow row = lifecycle.requireTask(lease.ownerId(), lease.taskId());
    EventPayload payload =
        EventPayload.builder().task(row.view()).sandbox(event).code(event.code()).build();
    events.append(row, event.kind(), payload);
  }

  @Override
  @Transactional
  public void plan(ExecutionLease lease, String text) {
    lifecycle.assertFence(lease);
    if (text == null || text.isBlank() || text.getBytes(StandardCharsets.UTF_8).length > 32768) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    mapper.plan(lease.taskId(), text);
    TaskRow row = lifecycle.requireTask(lease.ownerId(), lease.taskId());
    events.append(row, ConversationEventKind.ACTIVITY, new EventPayload(row.view(), null, null));
  }

  @Override
  @Transactional
  public void recordRead(ExecutionLease lease, String material, int offset, int end) {
    lifecycle.assertFence(lease);
    if (offset < 0
        || end < offset
        || mapper.recordRead(lease.taskId(), material, offset, end) != 1) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    TaskRow row = lifecycle.requireTask(lease.ownerId(), lease.taskId());
    events.append(row, ConversationEventKind.ACTIVITY, new EventPayload(row.view(), null, null));
  }

  @Override
  @Transactional
  public void retryAnswer(ExecutionLease lease) {
    lifecycle.assertFence(lease);
    mapper.clearDraft(lease.taskId());
    TaskRow row = lifecycle.requireTask(lease.ownerId(), lease.taskId());
    events.append(row, ConversationEventKind.ACTIVITY, new EventPayload(row.view(), null, null));
  }

  @Override
  @Transactional
  public void rubric(ExecutionLease lease, RubricCheck check) {
    lifecycle.rubric(lease, check);
  }

  @Override
  @Transactional
  public List<MaterialView> materialViews(ExecutionLease lease) {
    lifecycle.assertFence(lease);
    List<MaterialView> views = mapper.materialViews(lease.ownerId(), lease.taskId());
    ResearchPolicy.materialBudget(views.size(), 0);
    return views;
  }

  @Override
  @Transactional
  public Optional<MaterialContent> material(ExecutionLease lease, String document) {
    lifecycle.assertFence(lease);
    MaterialRow row = mapper.material(lease.taskId(), document);
    return Optional.ofNullable(row).map(MaterialRow::content);
  }

  @Override
  @Transactional
  public MaterialContent saveMaterial(ExecutionLease lease, MaterialContent material) {
    lifecycle.assertFence(lease);
    // 同来源优先复用原冻结材料；新增材料才计入数量和字节预算。
    MaterialRow duplicate = mapper.material(lease.taskId(), material.metadata().sourceId());
    if (duplicate != null) {
      return duplicate.content();
    }
    List<MaterialView> current =
        lifecycle.requireTask(lease.ownerId(), lease.taskId()).view().materials();
    ResearchPolicy.materialBudget(
        current.size() + 1,
        current.stream().mapToLong(MaterialView::byteSize).sum() + material.metadata().byteSize());
    // 材料与活动事件共同提交，正文转存继续使用该持久材料标识。
    mapper.materialInsert(lease.taskId(), lease.ownerId(), material);
    TaskRow row = lifecycle.requireTask(lease.ownerId(), lease.taskId());
    events.append(row, ConversationEventKind.ACTIVITY, new EventPayload(row.view(), null, null));
    MaterialRow saved = mapper.material(lease.taskId(), material.metadata().sourceId());
    return saved.content();
  }

  @Override
  @Transactional
  public MaterialContent materialBlob(ExecutionLease lease, String document, String asset) {
    lifecycle.assertFence(lease);
    MaterialRow material = mapper.material(lease.taskId(), document);
    if (material == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    // 上传在事务外完成；只有当前租约仍有效时才将冻结原文切换到稳定附件。
    mapper.materialBlob(lease.taskId(), material.id(), asset);
    MaterialRow saved = mapper.material(lease.taskId(), document);
    return saved.content();
  }

  @Override
  public MaterialContent readMaterial(String owner, String task, String id) {
    lifecycle.requireTask(owner, task);
    MaterialRow row = mapper.materialById(owner, task, id);
    if (row == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    return row.content();
  }

  private ConversationView requireConversation(String owner, String id) {
    ConversationRow c = mapper.conversation(owner, id);
    if (c == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    return c.view();
  }
}
