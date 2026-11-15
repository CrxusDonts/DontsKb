package com.donts.backend.agent.infrastructure.persistence.task;

import com.donts.backend.agent.application.approval.dto.ProposalStatus;
import com.donts.backend.agent.application.conversation.dto.ConversationEventKind;
import com.donts.backend.agent.application.conversation.dto.EventPayload;
import com.donts.backend.agent.application.material.dto.MaterialView;
import com.donts.backend.agent.application.model.dto.ModelView;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailureCode;
import com.donts.backend.agent.application.task.ExecutionPolicies;
import com.donts.backend.agent.application.task.dto.AgentExecutionOutcome;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.dto.RubricCheck;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.domain.task.model.HistoryWindow;
import com.donts.backend.agent.domain.task.model.TaskActionKind;
import com.donts.backend.agent.domain.task.model.TaskBlockerCode;
import com.donts.backend.agent.domain.task.model.TaskKind;
import com.donts.backend.agent.domain.task.model.TaskStatus;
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

/**
 * 任务状态、回执完成判定和租约锁顺序的持久化内部协作者；事务由公开存储门面维持。
 */
@RequiredArgsConstructor
final class TaskLifecycle {
  /**
   * 写入类任务共用的完成度复核策略标识。
   */
  private static final String WRITE_RUBRIC_POLICY = "business_receipt_rubric_v1";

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

  /** executionPolicies 的可信配置或持久化入口。 */
  private final ExecutionPolicies executionPolicies;

  /** 延迟访问会话模型选择，避免运行存储和选择事务的依赖环。 */
  private Supplier<com.donts.backend.agent.application.model.TaskModelSelections> modelSelections;

  void setModelSelections(
      Supplier<com.donts.backend.agent.application.model.TaskModelSelections> selections) {
    this.modelSelections = selections;
  }

  /** 提交后通知本进程的队列调度器。 */
  private com.donts.backend.agent.infrastructure.execution.task.TaskQueueSignal queueSignal;

  void setTaskQueueSignal(
      com.donts.backend.agent.infrastructure.execution.task.TaskQueueSignal signal) {
    this.queueSignal = signal;
  }

  /** 原子冻结当前目标的只读会话事实。 */
  private com.donts.backend.agent.application.conversation.ConversationWorkingSet workingSets;

  void setWorkingSets(
      com.donts.backend.agent.application.conversation.ConversationWorkingSet workingSets) {
    this.workingSets = workingSets;
  }

  private static String completionPolicy(TaskRow task) {
    TaskKind kind = TaskKind.fromCode(task.getKind());
    return switch (kind) {
      case RESEARCH -> "research_rubric_v1";
      case EDIT, COLLECT, ACTION -> WRITE_RUBRIC_POLICY;
      case AGENT, ANSWER -> "answer_presence_v1";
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
    TaskStatus currentStatus = TaskStatus.fromCode(row.getStatus());
    if (EnumSet.of(TaskStatus.QUEUED, TaskStatus.WAITING_CONFIRMATION, TaskStatus.BLOCKED)
        .contains(currentStatus)) {
      approvals.invalidate(id, TaskStatus.CANCELLED.getCode());
      mapper.invalidateCode(id, row.getGoalRevision());
      mapper.finishTask(id, TaskStatus.CANCELLED.getCode(), null, null);
    } else if (currentStatus == TaskStatus.RUNNING) {
      mapper.stopping(id);
    } else {
      return row.view();
    }
    TaskRow saved = requireTask(owner, id);
    events.append(saved, ConversationEventKind.TASK, new EventPayload(saved.view(), null, null));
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
    HistoryWindow history =
        com.donts.backend.agent.application.conversation.ConversationHistory.freeze(
            previousTasks.stream()
                .filter(task -> !task.getId().equals(row.getId()))
                .map(this::historyView)
                .toList());
    com.donts.backend.agent.application.conversation.dto.ConversationContextSnapshot workingSet =
        null;
    if (workingSets != null) {
      com.donts.backend.agent.application.conversation.dto.FrozenConversationContext context =
          workingSets.freezeForTask(
              row.getOwnerId(), conversation, row.getId(), row.getGoalRevision(), history);
      history = context.history();
      workingSet = context.workingSet();
    }
    // 3. 执行记录、预算周期与状态事件在本事务中共同提交。
    String historyJson = JsonUtils.toJson(history.exchanges());
    String previousOutput =
        mapper.latestStreamText(row.getOwnerId(), row.getId(), row.getGoalRevision());
    mapper.run(
        run,
        row.getId(),
        fence,
        historyJson,
        history.omitted(),
        row.getBudgetEpoch(),
        row.getGoalRevision(),
        previousOutput == null ? "" : previousOutput);
    TaskRow saved = requireTask(row.getOwnerId(), row.getId());
    events.append(saved, ConversationEventKind.TASK, new EventPayload(saved.view(), null, null));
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
            .workingSet(workingSet)
            .kind(TaskKind.fromCode(row.getKind()))
            .previousOutput(previousOutput == null ? "" : previousOutput)
            .policy(
                executionPolicies
                    .find(row.getOwnerId(), row.getId(), row.getBudgetEpoch())
                    .orElseThrow(
                        () -> new IllegalStateException("Missing current execution policy")))
            .build();
    return Optional.of(lease);
  }

  public boolean heartbeat(ExecutionLease lease) {
    lockConversation(lease.ownerId(), lease.conversationId());
    // 在会话锁下核对当前执行、租约截止和目标修订，再续租或进入收尾。
    String state = mapper.fence(lease.runId(), lease.fencing());
    return TaskStatus.RUNNING.getCode().equals(state)
        && requireTask(lease.ownerId(), lease.taskId()).getGoalRevision() == lease.goalRevision()
        && mapper.heartbeat(lease.runId()) == 1;
  }

  public void finish(ExecutionLease lease, String answer, String blocker) {
    finish(lease, answer, blocker, null);
  }

  public void finish(ExecutionLease lease, AgentExecutionOutcome outcome) {
    Objects.requireNonNull(outcome, "outcome");
    String blocker =
        outcome.goalSatisfied()
            ? outcome.blocker()
            : outcome.blocker() == null
                ? TaskBlockerCode.COMPLETION_CHECK_FAILED.getCode()
                : outcome.blocker();
    finish(lease, outcome.answer(), blocker, outcome);
  }

  private void finish(
      ExecutionLease lease, String answer, String blocker, AgentExecutionOutcome outcome) {
    lockConversation(lease.ownerId(), lease.conversationId());
    String state = mapper.fence(lease.runId(), lease.fencing());
    if (state == null) {
      return;
    }
    new StreamMessages(mapper, events).close(lease);
    TaskRow task = requireTask(lease.ownerId(), lease.taskId());
    boolean stopping = TaskStatus.fromCode(state) == TaskStatus.STOPPING;
    // 目标已被引导修改时只结束旧执行并重新排队，不提交旧目标结果。
    if (!stopping && task.getGoalRevision() != lease.goalRevision()) {
      mapper.finishRun(lease.runId(), TaskStatus.BLOCKED.getCode());
      mapper.requeue(lease.taskId());
      TaskRow next = requireTask(lease.ownerId(), lease.taskId());
      events.append(next, ConversationEventKind.TASK, new EventPayload(next.view(), null, null));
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
      TaskKind kind = TaskKind.fromCode(task.getKind());
      if (kind == TaskKind.AGENT) {
        valid =
            ResearchPolicy.currentCitationsValid(
                answer,
                task.view().materials().stream()
                    .filter(material -> material.readCharacters() > 0)
                    .map(MaterialView::id)
                    .collect(Collectors.toSet()));
      } else if (EnumSet.of(TaskKind.EDIT, TaskKind.COLLECT, TaskKind.ACTION).contains(kind)) {
        valid = editComplete(task);
      } else if (kind == TaskKind.RESEARCH) {
        valid = researchComplete(task, answer);
      }
    }
    valid = codeComplete(task, valid);
    TaskStatus status =
        stopping ? TaskStatus.CANCELLED : valid ? TaskStatus.COMPLETED : TaskStatus.BLOCKED;
    String reason =
        stopping ? null : valid ? null : blocker != null ? blocker : completionFailure(task);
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
    mapper.finishRun(lease.runId(), status.getCode());
    if (outcome != null) {
      AgentExecutionOutcome authoritative = new AgentExecutionOutcome(answer, valid, reason);
      mapper.executionOutcome(lease.taskId(), JsonUtils.toJson(authoritative));
    }
    mapper.finishTask(lease.taskId(), status.getCode(), valid ? answer : null, reason);
    TaskRow saved = requireTask(lease.ownerId(), lease.taskId());
    events.append(
        saved,
        valid
            ? ConversationEventKind.RESULT
            : reason != null ? ConversationEventKind.ERROR : ConversationEventKind.TASK,
        new EventPayload(saved.view(), null, reason));
  }

  public void recoverExpired() {
    // 1. 先使过期提案失效并阻塞等待中的任务，不继续执行未经确认的操作。
    for (String id : approvals.expiredTasks()) {
      TaskRow original = mapper.findTask(id);
      lockConversation(original.getOwnerId(), original.getConversationId());
      if (TaskStatus.fromCode(requireTask(original.getOwnerId(), id).getStatus())
          != TaskStatus.WAITING_CONFIRMATION) {
        continue;
      }
      approvals.invalidate(id, ProposalStatus.EXPIRED.getCode());
      mapper.finishTask(id, TaskStatus.BLOCKED.getCode(), null, "proposal_expired");
      TaskRow saved = requireTask(original.getOwnerId(), id);
      events.append(
          saved,
          ConversationEventKind.APPROVAL,
          new EventPayload(saved.view(), null, saved.getBlocker()));
    }
    // 2. 重新检查执行租约；只终止确认过期的执行，不重放结果未知的请求。
    for (String id : mapper.expired()) {
      TaskRow original = mapper.findTask(id);
      // 所有写路径按会话、任务、执行顺序取锁。
      if (original == null) {
        continue;
      }
      lockConversation(original.getOwnerId(), original.getConversationId());
      original = mapper.lockTask(id);
      TaskStatus status =
          TaskStatus.fromCode(original.getStatus()) == TaskStatus.STOPPING
              ? TaskStatus.CANCELLED
              : TaskStatus.BLOCKED;
      if (mapper.expire(id, status.getCode()) == 0) {
        continue;
      }
      StreamMessages streamMessages = new StreamMessages(mapper, events);
      streamMessages.close(original.getOwnerId(), id, original.getConversationId());
      approvals.invalidate(id, TaskStatus.CANCELLED.getCode());
      mapper.finishTask(
          id,
          status.getCode(),
          null,
          status == TaskStatus.BLOCKED ? TaskBlockerCode.EXECUTION_INTERRUPTED.getCode() : null);
      TaskRow saved = requireTask(original.getOwnerId(), id);
      events.append(
          saved,
          ConversationEventKind.TASK,
          new EventPayload(saved.view(), null, saved.getBlocker()));
    }
  }

  public <T> T fenced(ExecutionLease lease, Supplier<T> work) {
    // 会话锁与租约校验持续覆盖整个回调，框架状态写入不能脱离本事务。
    assertFence(lease);
    return work.get();
  }

  public TaskView steer(
      SessionReference session, String task, String operation, long revision, String instruction) {
    return action(session, task, operation, revision, TaskActionKind.STEER, instruction);
  }

  public TaskView edit(
      SessionReference session, String task, String operation, long revision, String goal) {
    return action(session, task, operation, revision, TaskActionKind.EDIT, goal);
  }

  public TaskView resume(SessionReference session, String task, String operation, long revision) {
    return action(session, task, operation, revision, TaskActionKind.RESUME, null);
  }

  private TaskView action(
      SessionReference session,
      String task,
      String operation,
      long revision,
      TaskActionKind kind,
      String instruction) {
    // 1. 在会话锁内核对动作幂等记录、目标修订与当前状态。
    TaskRow original = requireTask(session.ownerId(), task);
    lockConversation(session.ownerId(), original.getConversationId());
    TaskRow row = requireTask(session.ownerId(), task);
    ActionRow duplicate = mapper.action(task, operation);
    if (duplicate != null) {
      if (!duplicate.kind().equals(kind.getCode())
          || duplicate.baseRevision() != revision
          || !Objects.equals(duplicate.instruction(), instruction)) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      return row.view();
    }
    List<ProposalRow> proposals = approvals.list(task);
    if (proposals.stream()
        .anyMatch(
            p ->
                EnumSet.of(ProposalStatus.EXECUTING, ProposalStatus.UNKNOWN)
                    .contains(ProposalStatus.fromCode(p.getStatus())))) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    TaskStatus currentStatus = TaskStatus.fromCode(row.getStatus());
    boolean validState =
        switch (kind) {
          case STEER ->
              EnumSet.of(TaskStatus.RUNNING, TaskStatus.WAITING_CONFIRMATION)
                  .contains(currentStatus);
          case EDIT -> currentStatus == TaskStatus.QUEUED;
          case RESUME -> currentStatus == TaskStatus.BLOCKED;
        };
    if (row.getGoalRevision() != revision || !validState) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    // 2. 恢复显式开启新预算周期；编辑或引导变更目标并使旧提案失效。
    if (kind == TaskActionKind.RESUME) {
      mapper.authorize(task, session.digest());
      com.donts.backend.agent.application.model.TaskModelSelections selections =
          modelSelections.get();
      ModelView binding = selections.existingBindingForSession(session, row.getConversationId());
      com.donts.backend.agent.application.model.dto.ModelExecutionOptions initialOptions =
          selections.initialOptions(session.ownerId(), row.getConversationId());
      executionPolicies.forNewEpoch(
          session.ownerId(), task, row.getBudgetEpoch() + 1, binding, initialOptions);
      mapper.requeue(task);
    } else {
      String goal =
          TaskPolicy.goal(
              kind == TaskActionKind.EDIT
                  ? instruction
                  : row.getGoal() + "\n\n用户引导：" + instruction);
      approvals.invalidate(task, TaskStatus.CANCELLED.getCode());
      mapper.invalidateCode(task, row.getGoalRevision());
      StreamMessages streamMessages = new StreamMessages(mapper, events);
      streamMessages.close(session.ownerId(), task, row.getConversationId());
      mapper.steer(task, goal, session.digest());
      if (currentStatus == TaskStatus.WAITING_CONFIRMATION) {
        mapper.requeue(task);
      }
    }
    // 3. 动作回执、任务状态与事件原子提交，重复操作不再次修改目标或预算。
    if ((kind == TaskActionKind.RESUME || currentStatus == TaskStatus.WAITING_CONFIRMATION)
        && queueSignal != null) {
      queueSignal.afterCommitWake();
    }
    mapper.actionInsert(task, operation, kind.getCode(), revision, instruction);
    TaskRow saved = requireTask(session.ownerId(), task);
    events.append(saved, ConversationEventKind.TASK, new EventPayload(saved.view(), null, null));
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

  private boolean codeComplete(TaskRow task, boolean valid) {
    return valid && mapper.pendingCode(task.getId(), task.getGoalRevision()) == 0;
  }

  private String completionFailure(TaskRow task) {
    return mapper.pendingCode(task.getId(), task.getGoalRevision()) > 0
        ? SandboxFailureCode.CODE_ARTIFACT_INCOMPLETE.getCode()
        : TaskBlockerCode.COMPLETION_CHECK_FAILED.getCode();
  }

  private boolean waitingApproval(
      ExecutionLease lease, TaskRow task, boolean stopping, String blocker) {
    if (!stopping
        && TaskBlockerCode.APPROVAL_REQUIRED.getCode().equals(blocker)
        && approvals.pending(task.getId(), task.getGoalRevision())) {
      mapper.finishRun(lease.runId(), TaskStatus.BLOCKED.getCode());
      mapper.finishTask(task.getId(), TaskStatus.WAITING_CONFIRMATION.getCode(), null, null);
      TaskRow waiting = requireTask(lease.ownerId(), lease.taskId());
      events.append(
          waiting, ConversationEventKind.APPROVAL, new EventPayload(waiting.view(), null, null));
      return true;
    }
    if (stopping || blocker != null) {
      approvals.invalidate(task.getId(), TaskStatus.CANCELLED.getCode());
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

  StreamFenceRow streamFence(ExecutionLease lease) {
    lockConversation(lease.ownerId(), lease.conversationId());
    StreamFenceRow row = mapper.streamFence(lease);
    if (row == null) {
      throw new BusinessException(ErrorCode.AGENT_LEASE_LOST);
    }
    return row;
  }

  private TaskView historyView(TaskRow row) {
    TaskView view = row.view();
    String latest = mapper.latestStreamText(row.getOwnerId(), row.getId(), row.getGoalRevision());
    TaskView.TaskViewBuilder builder = view.toBuilder();
    return builder.currentText(latest == null ? "" : latest).build();
  }

  void assertFence(ExecutionLease lease) {
    // 固定先会话、再任务/执行的锁顺序，拒绝过期执行及旧目标修订写入。
    lockConversation(lease.ownerId(), lease.conversationId());
    if (!TaskStatus.RUNNING.getCode().equals(mapper.fence(lease.runId(), lease.fencing()))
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
