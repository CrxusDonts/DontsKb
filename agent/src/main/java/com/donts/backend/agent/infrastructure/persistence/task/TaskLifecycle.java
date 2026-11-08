package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.conversation.dto.EventPayload;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.dto.RubricCheck;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.domain.task.model.ConversationExchange;
import com.donts.backend.agent.domain.task.model.HistoryWindow;
import com.donts.backend.agent.domain.task.model.TaskKind;
import com.donts.backend.agent.domain.task.service.ResearchPolicy;
import com.donts.backend.agent.domain.task.service.TaskPolicy;
import com.donts.backend.agent.infrastructure.persistence.approval.ApprovalMapper;
import com.donts.backend.agent.infrastructure.persistence.approval.ProposalRow;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.ExecutionIdentity.SessionReference;
import java.util.*;
import java.util.function.Supplier;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;

/** 任务状态、回执完成判定和租约锁顺序的持久化内部协作者；事务由公开存储门面维持。 */
@RequiredArgsConstructor
final class TaskLifecycle {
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

  private static String completionPolicy(TaskRow task) {
    TaskKind.requireResolved(task.getKind());
    return switch (task.getKind()) {
      case "research" -> "research_rubric_v1";
      case EDIT, "collect", "action" -> "business_receipt_rubric_v1";
      default -> "answer_presence_v1";
    };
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
    List<TaskRow> previousTasks = mapper.tasks(conversation);
    List<ConversationExchange> completedExchanges =
        previousTasks.stream()
            .filter(t -> t.getStatus().equals("completed") && t.getAnswer() != null)
            .map(t -> new ConversationExchange(t.getId(), t.getGoal(), t.getAnswer()))
            .toList();
    HistoryWindow history = HistoryWindow.freeze(completedExchanges);
    // 3. 执行记录、预算周期与状态事件在本事务中共同提交。
    String historyJson = JsonUtils.toJson(history.exchanges());
    mapper.run(
        run,
        row.getId(),
        fence,
        historyJson,
        history.omitted(),
        row.getBudgetEpoch(),
        row.getGoalRevision(),
        row.getPartialText());
    TaskRow saved = requireTask(row.getOwnerId(), row.getId());
    events.append(saved, TASK, new EventPayload(saved.view(), null, null));
    ExecutionLease lease =
        ExecutionLease.builder()
            .runId(run)
            .taskId(row.getId())
            .conversationId(conversation)
            .ownerId(row.getOwnerId())
            .sessionDigest(row.getSessionDigest())
            .fencing(fence)
            .goal(row.getGoal())
            .goalRevision(row.getGoalRevision())
            .modelId(row.getModelId())
            .modelVersion(row.getModelVersion())
            .history(history)
            .kind(row.getKind())
            .previousOutput(row.getPartialText())
            .build();
    return Optional.of(lease);
  }

  public boolean heartbeat(ExecutionLease lease) {
    lockConversation(lease.ownerId(), lease.conversationId());
    // 在会话锁下核对当前执行、租约截止和目标修订，再续租或进入收尾。
    String state = mapper.fence(lease.runId(), lease.fencing());
    return RUNNING.equals(state)
        && requireTask(lease.ownerId(), lease.taskId()).getGoalRevision() == lease.goalRevision()
        && mapper.heartbeat(lease.runId()) == 1;
  }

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
    if (valid) {
      TaskKind.requireResolved(task.getKind());
    }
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
      Map<String, Object> completionEvidence =
          Map.of(
              "revision",
              lease.goalRevision(),
              "deterministic",
              true,
              "policy",
              completionPolicy(task),
              "rubric",
              task.getRubric() == null ? "not_required" : task.getRubric());
      String evidenceJson = JsonUtils.toJson(completionEvidence);
      mapper.result(lease.taskId(), lease.goalRevision(), answer, evidenceJson);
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

  public <T> T fenced(ExecutionLease lease, Supplier<T> work) {
    // 会话锁与租约校验持续覆盖整个回调，框架状态写入不能脱离本事务。
    assertFence(lease);
    return work.get();
  }

  public TaskView steer(
      SessionReference session, String task, String operation, long revision, String instruction) {
    return action(session, task, operation, revision, "steer", instruction);
  }

  public TaskView edit(
      SessionReference session, String task, String operation, long revision, String goal) {
    return action(session, task, operation, revision, EDIT, goal);
  }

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
    List<ProposalRow> proposals = approvals.list(task);
    if (proposals.stream().anyMatch(p -> Set.of("executing", "unknown").contains(p.getStatus()))) {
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

  public void rubric(ExecutionLease lease, RubricCheck check) {
    assertFence(lease);
    String rubricJson = JsonUtils.toJson(check);
    mapper.rubric(lease.taskId(), rubricJson);
    String completionId = UUID.randomUUID().toString();
    String completionJson = JsonUtils.toJson(check);
    mapper.completionCheck(completionId, lease.taskId(), lease.runId(), completionJson);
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

  private boolean editComplete(TaskRow task) {
    RubricCheck rubric =
        task.getRubric() == null ? null : JsonUtils.fromJson(task.getRubric(), RubricCheck.class);
    if (rubric == null
        || !rubric.passed()
        || approvals.pending(task.getId(), task.getGoalRevision())) {
      return false;
    }
    List<ProposalRow> proposals = approvals.list(task.getId());
    return proposals.stream()
        .anyMatch(p -> p.getGoalRevision() == task.getGoalRevision() && p.getReceipt() != null);
  }

  void assertFence(ExecutionLease lease) {
    // 固定先会话、再任务/执行的锁顺序，拒绝过期执行及旧目标修订写入。
    lockConversation(lease.ownerId(), lease.conversationId());
    if (!RUNNING.equals(mapper.fence(lease.runId(), lease.fencing()))
        || requireTask(lease.ownerId(), lease.taskId()).getGoalRevision() != lease.goalRevision()) {
      throw new BusinessException(ErrorCode.AGENT_LEASE_LOST);
    }
  }

  TaskRow requireTask(String owner, String id) {
    TaskRow t = mapper.task(owner, id);
    if (t == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    return t;
  }

  void lockConversation(String owner, String id) {
    if (mapper.lockConversation(owner, id) == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
  }
}
