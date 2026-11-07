package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.conversation.dto.AgentEventView;
import com.donts.backend.agent.application.conversation.dto.ConversationSnapshot;
import com.donts.backend.agent.application.conversation.dto.ConversationView;
import com.donts.backend.agent.application.conversation.dto.EventPayload;
import com.donts.backend.agent.application.material.dto.MaterialContent;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.mcp.port.McpConnectionStore;
import com.donts.backend.agent.application.model.dto.ModelView;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.dto.RubricCheck;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.ConversationExchange;
import com.donts.backend.agent.domain.task.model.HistoryWindow;
import com.donts.backend.agent.domain.task.service.ResearchPolicy;
import com.donts.backend.agent.domain.task.service.TaskPolicy;
import com.donts.backend.agent.infrastructure.engine.model.AgentModelProperties;
import com.donts.backend.agent.infrastructure.persistence.approval.ApprovalMapper;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents;
import com.donts.backend.agent.infrastructure.persistence.material.MaterialRow;
import com.donts.backend.agent.infrastructure.persistence.model.ModelBindingMapper;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.Supplier;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Repository
@RequiredArgsConstructor
public class MybatisTaskStore implements TaskStore {
  /**
   * 任务等待用户确认提案的状态编码。
   */
  private static final String WAITING = "waiting_confirmation";

  /**
   * 文章编辑任务或目标编辑动作的编码。
   */
  private static final String EDIT = "edit";

  /**
   * 显式恢复任务动作的编码。
   */
  private static final String RESUME = "resume";

  /**
   * 任务活动事件编码。
   */
  private static final String ACTIVITY = "activity";

  /**
   * 完整任务状态事件编码。
   */
  private static final String TASK = "task";

  /**
   * 任务或提案已取消的状态编码。
   */
  private static final String CANCELLED = "cancelled";

  /**
   * 任务执行中的状态编码。
   */
  private static final String RUNNING = "running";

  /**
   * 任务受阻的状态编码。
   */
  private static final String BLOCKED = "blocked";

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

  @Override
  @Transactional
  public ConversationView createConversation(String owner, String operationId) {
    // 同一账号与操作键只创建一个会话，冲突时读取已存在结果。
    mapper.createConversation(UUID.randomUUID().toString(), owner, operationId);
    return mapper.byOperation(owner, operationId);
  }

  @Override
  public List<ConversationView> conversations(String owner) {
    return mapper.conversations(owner);
  }

  @Override
  @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
  public ConversationSnapshot snapshot(String owner, String id) {
    // 在同一可重复读快照中读取会话序号与任务投影，作为后续增量订阅基线。
    ConversationView c = requireConversation(owner, id);
    return new ConversationSnapshot(
        c, mapper.tasks(id).stream().map(TaskRow::view).toList(), c.sequence());
  }

  @Override
  @Transactional
  public TaskView enqueue(
      SessionReference session,
      String conversation,
      String operation,
      String goal,
      ModelView model) {
    return enqueue(session, conversation, operation, goal, model, "answer", List.of());
  }

  @Override
  @Transactional
  public TaskView enqueue(
      SessionReference session,
      String conversation,
      String operation,
      String goal,
      ModelView model,
      String kind,
      List<MaterialContent> context) {
    // 1. 先锁定会话并核对幂等输入；已准入请求不受当前模型可用性变化影响。
    lockConversation(session.ownerId(), conversation);
    Optional<TaskView> duplicate =
        admitted(
            session.ownerId(),
            conversation,
            operation,
            goal,
            kind,
            context.stream().map(m -> m.metadata().sourceId()).sorted().toList());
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
    row.setKind(kind);
    row.setContextIds(
        JsonUtils.toJson(context.stream().map(m -> m.metadata().sourceId()).sorted().toList()));
    row.setModelId(model.id());
    row.setModelVersion(model.version());
    mapper.insertTask(row);
    connections.freeze(session.ownerId(), row.getId(), session.digest());
    ResearchPolicy.materialBudget(
        context.size(), context.stream().mapToLong(m -> m.metadata().byteSize()).sum());
    for (MaterialContent material : context) {
      mapper.materialInsert(row.getId(), session.ownerId(), material);
    }
    // 3. 更新会话展示并追加任务事件；事件失败时回滚本次准入。
    mapper.title(conversation, goal);
    TaskRow saved = mapper.task(session.ownerId(), row.getId());
    events.append(saved, TASK, new EventPayload(saved.view(), null, null));
    return saved.view();
  }

  @Override
  @Transactional
  public TaskView cancel(String owner, String id) {
    // 先按归属定位会话再取锁；执行中的任务先标记停止，等待执行收尾。
    TaskRow original = requireTask(owner, id);
    lockConversation(owner, original.getConversationId());
    TaskRow row = requireTask(owner, id);
    if (Set.of("queued", WAITING, "blocked").contains(row.getStatus())) {
      approvals.invalidate(id, CANCELLED);
      mapper.finishTask(id, CANCELLED, null, null);
    } else if (row.getStatus().equals(RUNNING)) {
      mapper.stopping(id);
    } else {
      return row.view();
    }
    TaskRow saved = requireTask(owner, id);
    events.append(saved, TASK, new EventPayload(saved.view(), null, null));
    return saved.view();
  }

  @Override
  @Transactional
  public Optional<ExecutionLease> claim() {
    // 1. 跳过其他调度器持有的会话锁；同一会话只允许一个活跃任务。
    String conversation = mapper.claimConversation();
    if (conversation == null) {
      return Optional.empty();
    }
    TaskRow row = mapper.next(conversation);
    if (row == null || mapper.start(row.getId()) != 1) {
      return Optional.empty();
    }
    // 2. 递增隔离令牌，并在领取时冻结已成功的历史，避免排队期间上下文过早固定。
    String run = UUID.randomUUID().toString();
    long fence = row.getFence() + 1;
    HistoryWindow history =
        HistoryWindow.freeze(
            mapper.tasks(conversation).stream()
                .filter(t -> t.getStatus().equals("completed") && t.getAnswer() != null)
                .map(t -> new ConversationExchange(t.getId(), t.getGoal(), t.getAnswer()))
                .toList());
    // 3. 执行记录、预算周期与状态事件在本事务中共同提交。
    mapper.run(
        run,
        row.getId(),
        fence,
        JsonUtils.toJson(history.exchanges()),
        history.omitted(),
        row.getBudgetEpoch(),
        row.getGoalRevision(),
        row.getPartialText());
    TaskRow saved = requireTask(row.getOwnerId(), row.getId());
    events.append(saved, TASK, new EventPayload(saved.view(), null, null));
    return Optional.of(
        new ExecutionLease(
            run,
            row.getId(),
            conversation,
            row.getOwnerId(),
            row.getSessionDigest(),
            fence,
            row.getGoal(),
            row.getGoalRevision(),
            row.getModelId(),
            row.getModelVersion(),
            history,
            row.getKind(),
            row.getPartialText()));
  }

  @Override
  @Transactional
  public boolean heartbeat(ExecutionLease lease) {
    lockConversation(lease.ownerId(), lease.conversationId());
    // 在会话锁下核对当前执行、租约截止和目标修订，再续租或进入收尾。
    String state = mapper.fence(lease.runId(), lease.fencing());
    return RUNNING.equals(state)
        && requireTask(lease.ownerId(), lease.taskId()).getGoalRevision() == lease.goalRevision()
        && mapper.heartbeat(lease.runId()) == 1;
  }

  @Override
  @Transactional
  public void reserveModel(ExecutionLease lease) {
    assertFence(lease);
    if (mapper.reserve(lease.runId()) != 1) {
      throw new BusinessException(ErrorCode.AGENT_BUDGET_EXHAUSTED);
    }
    mapper.activity(lease.taskId(), "model");
    TaskRow row = requireTask(lease.ownerId(), lease.taskId());
    events.append(row, ACTIVITY, new EventPayload(row.view(), null, null));
  }

  @Override
  @Transactional
  public void delta(ExecutionLease lease, String text) {
    assertFence(lease);
    if (mapper.delta(lease.taskId(), text) != 1) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    TaskRow row = requireTask(lease.ownerId(), lease.taskId());
    events.append(row, "message_delta", new EventPayload(null, text, null));
  }

  @Override
  @Transactional
  public void finish(ExecutionLease lease, String answer, String blocker) {
    lockConversation(lease.ownerId(), lease.conversationId());
    String state = mapper.fence(lease.runId(), lease.fencing());
    if (state == null) {
      return;
    }
    TaskRow task = requireTask(lease.ownerId(), lease.taskId());
    boolean stopping = state.equals("stopping");
    // 目标已被引导修改时只结束旧执行并重新排队，不提交旧目标结果。
    if (!stopping && task.getGoalRevision() != lease.goalRevision()) {
      mapper.finishRun(lease.runId(), BLOCKED);
      mapper.requeue(lease.taskId());
      TaskRow next = requireTask(lease.ownerId(), lease.taskId());
      events.append(next, TASK, new EventPayload(next.view(), null, null));
      return;
    }
    if (waitingApproval(lease, task, stopping, blocker)) {
      return;
    }
    // 完成判定同时核对回答、材料阅读或业务回执；通过后才保存权威结果。
    boolean valid =
        TaskPolicy.answerComplete(
            task.getGoalRevision(), lease.goalRevision(), answer, stopping, blocker != null);
    if (Set.of(EDIT, "collect", "action").contains(task.getKind()) && valid) {
      valid = editComplete(task);
    }
    if ("research".equals(task.getKind()) && valid) {
      valid = researchComplete(task, answer);
    }
    String status = stopping ? CANCELLED : valid ? "completed" : BLOCKED;
    String reason =
        stopping ? null : valid ? null : blocker != null ? blocker : "completion_check_failed";
    if (valid) {
      mapper.result(
          lease.taskId(),
          lease.goalRevision(),
          answer,
          JsonUtils.toJson(
              Map.of(
                  "revision",
                  lease.goalRevision(),
                  "deterministic",
                  true,
                  "policy",
                  completionPolicy(task),
                  "rubric",
                  task.getRubric() == null ? "not_required" : task.getRubric())));
    }
    // 结果、执行终态、任务终态与事件一起提交，任一步失败均回滚。
    mapper.finishRun(lease.runId(), status);
    mapper.finishTask(lease.taskId(), status, valid ? answer : null, reason);
    TaskRow saved = requireTask(lease.ownerId(), lease.taskId());
    events.append(
        saved,
        valid ? "result" : reason != null ? "error" : TASK,
        new EventPayload(saved.view(), null, reason));
  }

  @Override
  @Transactional
  public void recoverExpired() {
    // 1. 先使过期提案失效并阻塞等待中的任务，不继续执行未经确认的操作。
    for (String id : approvals.expiredTasks()) {
      TaskRow original = mapper.findTask(id);
      lockConversation(original.getOwnerId(), original.getConversationId());
      if (!requireTask(original.getOwnerId(), id).getStatus().equals(WAITING)) {
        continue;
      }
      approvals.invalidate(id, "expired");
      mapper.finishTask(id, BLOCKED, null, "proposal_expired");
      TaskRow saved = requireTask(original.getOwnerId(), id);
      events.append(saved, "approval", new EventPayload(saved.view(), null, saved.getBlocker()));
    }
    // 2. 重新检查执行租约；只终止确认过期的执行，不重放结果未知的请求。
    for (String id : mapper.expired()) {
      TaskRow original = mapper.findTask(id);
      // 所有写路径按会话、任务、执行顺序取锁。
      // 本轮只处理已过期执行，不重放结果未知的模型请求。
      if (original == null) {
        continue;
      }
      lockConversation(original.getOwnerId(), original.getConversationId());
      original = mapper.lockTask(id);
      String status = original.getStatus().equals("stopping") ? CANCELLED : BLOCKED;
      if (mapper.expire(id, status) == 0) {
        continue;
      }
      approvals.invalidate(id, CANCELLED);
      mapper.finishTask(id, status, null, status.equals(BLOCKED) ? "execution_interrupted" : null);
      TaskRow saved = requireTask(original.getOwnerId(), id);
      events.append(saved, TASK, new EventPayload(saved.view(), null, saved.getBlocker()));
    }
  }

  @Override
  @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
  public List<AgentEventView> events(String owner, String conversation, long after) {
    // 在一致快照内核对归属和游标覆盖范围，缺失增量时明确要求重新取快照。
    ConversationView c = requireConversation(owner, conversation);
    if (TaskPolicy.needsSnapshot(after, mapper.first(conversation), c.sequence())) {
      throw new BusinessException(ErrorCode.AGENT_RESYNC_REQUIRED);
    }
    return mapper.events(conversation, after).stream()
        .map(
            e ->
                new AgentEventView(
                    1,
                    e.eventId(),
                    e.conversationId(),
                    e.taskId(),
                    e.sequence(),
                    e.occurredAt(),
                    e.kind(),
                    JsonUtils.fromJson(e.payload(), EventPayload.class)))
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
    // 会话锁与租约校验持续覆盖整个回调，框架状态写入不能脱离本事务。
    assertFence(lease);
    return work.get();
  }

  @Override
  public Optional<TaskView> admitted(
      String owner,
      String conversation,
      String operation,
      String goal,
      String kind,
      List<String> contextIds) {
    requireConversation(owner, conversation);
    TaskRow row = mapper.duplicate(conversation, operation);
    if (row == null) {
      return Optional.empty();
    }
    if (!row.getOriginalGoal().equals(goal)
        || !row.getKind().equals(kind)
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
    return action(session, task, operation, revision, "steer", instruction);
  }

  @Override
  @Transactional
  public TaskView edit(
      SessionReference session, String task, String operation, long revision, String goal) {
    return action(session, task, operation, revision, EDIT, goal);
  }

  @Override
  @Transactional
  public TaskView resume(SessionReference session, String task, String operation, long revision) {
    return action(session, task, operation, revision, RESUME, null);
  }

  private TaskView action(
      SessionReference session,
      String task,
      String operation,
      long revision,
      String kind,
      String instruction) {
    // 1. 在会话锁内核对动作幂等记录、目标修订与当前状态。
    TaskRow original = requireTask(session.ownerId(), task);
    lockConversation(session.ownerId(), original.getConversationId());
    TaskRow row = requireTask(session.ownerId(), task);
    ActionRow duplicate = mapper.action(task, operation);
    if (duplicate != null) {
      if (!duplicate.kind().equals(kind)
          || duplicate.baseRevision() != revision
          || !Objects.equals(duplicate.instruction(), instruction)) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      return row.view();
    }
    if (approvals.list(task).stream()
        .anyMatch(p -> Set.of("executing", "unknown").contains(p.getStatus()))) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    boolean validState =
        switch (kind) {
          case "steer" -> Set.of(RUNNING, WAITING).contains(row.getStatus());
          case EDIT -> row.getStatus().equals("queued");
          case RESUME -> row.getStatus().equals(BLOCKED);
          default -> false;
        };
    if (row.getGoalRevision() != revision || !validState) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    // 2. 恢复显式开启新预算周期；编辑或引导变更目标并使旧提案失效。
    if (kind.equals(RESUME)) {
      mapper.authorize(task, session.digest());
      mapper.requeue(task);
    } else {
      String goal =
          TaskPolicy.goal(
              kind.equals(EDIT) ? instruction : row.getGoal() + "\n\n用户引导：" + instruction);
      approvals.invalidate(task, CANCELLED);
      mapper.steer(task, goal, session.digest());
      if (row.getStatus().equals(WAITING)) {
        mapper.requeue(task);
      }
    }
    // 3. 动作回执、任务状态与事件原子提交，重复操作不再次修改目标或预算。
    mapper.actionInsert(task, operation, kind, revision, instruction);
    TaskRow saved = requireTask(session.ownerId(), task);
    events.append(saved, TASK, new EventPayload(saved.view(), null, null));
    return saved.view();
  }

  @Override
  @Transactional
  public void reserveTool(ExecutionLease lease, String tool) {
    assertFence(lease);
    if (mapper.reserveTool(lease.runId()) != 1) {
      throw new BusinessException(ErrorCode.AGENT_BUDGET_EXHAUSTED);
    }
    mapper.activity(lease.taskId(), tool);
    TaskRow row = requireTask(lease.ownerId(), lease.taskId());
    events.append(row, ACTIVITY, new EventPayload(row.view(), null, null));
  }

  @Override
  @Transactional
  public void plan(ExecutionLease lease, String text) {
    assertFence(lease);
    if (text == null || text.isBlank() || text.getBytes(StandardCharsets.UTF_8).length > 32768) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    mapper.plan(lease.taskId(), text);
    TaskRow row = requireTask(lease.ownerId(), lease.taskId());
    events.append(row, ACTIVITY, new EventPayload(row.view(), null, null));
  }

  @Override
  @Transactional
  public void recordRead(ExecutionLease lease, String material, int offset, int end) {
    assertFence(lease);
    if (offset < 0
        || end < offset
        || mapper.recordRead(lease.taskId(), material, offset, end) != 1) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    TaskRow row = requireTask(lease.ownerId(), lease.taskId());
    events.append(row, ACTIVITY, new EventPayload(row.view(), null, null));
  }

  @Override
  @Transactional
  public void retryAnswer(ExecutionLease lease) {
    assertFence(lease);
    mapper.clearDraft(lease.taskId());
    TaskRow row = requireTask(lease.ownerId(), lease.taskId());
    events.append(row, ACTIVITY, new EventPayload(row.view(), null, null));
  }

  @Override
  @Transactional
  public void rubric(ExecutionLease lease, RubricCheck check) {
    assertFence(lease);
    mapper.rubric(lease.taskId(), JsonUtils.toJson(check));
    mapper.completionCheck(
        UUID.randomUUID().toString(), lease.taskId(), lease.runId(), JsonUtils.toJson(check));
  }

  @Override
  @Transactional
  public Optional<MaterialContent> material(ExecutionLease lease, String document) {
    assertFence(lease);
    return Optional.ofNullable(mapper.material(lease.taskId(), document)).map(MaterialRow::content);
  }

  @Override
  @Transactional
  public MaterialContent saveMaterial(ExecutionLease lease, MaterialContent material) {
    assertFence(lease);
    // 同来源优先复用原冻结材料；新增材料才计入数量和字节预算。
    MaterialRow duplicate = mapper.material(lease.taskId(), material.metadata().sourceId());
    if (duplicate != null) {
      return duplicate.content();
    }
    List<MaterialView> current = requireTask(lease.ownerId(), lease.taskId()).view().materials();
    ResearchPolicy.materialBudget(
        current.size() + 1,
        current.stream().mapToLong(MaterialView::byteSize).sum() + material.metadata().byteSize());
    // 材料与活动事件共同提交，正文转存继续使用该持久材料标识。
    mapper.materialInsert(lease.taskId(), lease.ownerId(), material);
    TaskRow row = requireTask(lease.ownerId(), lease.taskId());
    events.append(row, ACTIVITY, new EventPayload(row.view(), null, null));
    return mapper.material(lease.taskId(), material.metadata().sourceId()).content();
  }

  @Override
  @Transactional
  public MaterialContent materialBlob(ExecutionLease lease, String document, String asset) {
    assertFence(lease);
    MaterialRow material = mapper.material(lease.taskId(), document);
    if (material == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    // 上传在事务外完成；只有当前租约仍有效时才将冻结原文切换到稳定附件。
    mapper.materialBlob(lease.taskId(), material.id(), asset);
    return mapper.material(lease.taskId(), document).content();
  }

  @Override
  public MaterialContent readMaterial(String owner, String task, String id) {
    requireTask(owner, task);
    MaterialRow row = mapper.materialById(owner, task, id);
    if (row == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    return row.content();
  }

  private boolean waitingApproval(
      ExecutionLease lease, TaskRow task, boolean stopping, String blocker) {
    if (!stopping
        && "approval_required".equals(blocker)
        && approvals.pending(task.getId(), task.getGoalRevision())) {
      mapper.finishRun(lease.runId(), BLOCKED);
      mapper.finishTask(task.getId(), WAITING, null, null);
      TaskRow waiting = requireTask(lease.ownerId(), lease.taskId());
      events.append(waiting, "approval", new EventPayload(waiting.view(), null, null));
      return true;
    }
    if (stopping || blocker != null) {
      approvals.invalidate(task.getId(), CANCELLED);
    }
    return false;
  }

  private static String completionPolicy(TaskRow task) {
    return switch (task.getKind()) {
      case "research" -> "research_rubric_v1";
      case EDIT, "collect", "action" -> "business_receipt_rubric_v1";
      default -> "answer_presence_v1";
    };
  }

  private boolean editComplete(TaskRow task) {
    RubricCheck rubric =
        task.getRubric() == null ? null : JsonUtils.fromJson(task.getRubric(), RubricCheck.class);
    return rubric != null
        && rubric.passed()
        && !approvals.pending(task.getId(), task.getGoalRevision())
        && approvals.list(task.getId()).stream()
            .anyMatch(p -> p.getGoalRevision() == task.getGoalRevision() && p.getReceipt() != null);
  }

  private static boolean researchComplete(TaskRow task, String answer) {
    RubricCheck rubric =
        task.getRubric() == null ? null : JsonUtils.fromJson(task.getRubric(), RubricCheck.class);
    return !task.getPlan().isBlank()
        && !task.view().materials().isEmpty()
        && rubric != null
        && rubric.passed()
        && ResearchPolicy.citationsValid(
            answer,
            task.view().materials().stream()
                .filter(m -> m.readCharacters() > 0)
                .map(MaterialView::id)
                .collect(Collectors.toSet()));
  }

  private void assertFence(ExecutionLease lease) {
    // 固定先会话、再任务/执行的锁顺序，拒绝过期执行及旧目标修订写入。
    lockConversation(lease.ownerId(), lease.conversationId());
    if (!RUNNING.equals(mapper.fence(lease.runId(), lease.fencing()))
        || requireTask(lease.ownerId(), lease.taskId()).getGoalRevision() != lease.goalRevision()) {
      throw new BusinessException(ErrorCode.AGENT_LEASE_LOST);
    }
  }

  private ConversationView requireConversation(String owner, String id) {
    ConversationView c = mapper.conversation(owner, id);
    if (c == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    return c;
  }

  private TaskRow requireTask(String owner, String id) {
    TaskRow t = mapper.task(owner, id);
    if (t == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    return t;
  }

  private void lockConversation(String owner, String id) {
    if (mapper.lockConversation(owner, id) == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
  }
}
