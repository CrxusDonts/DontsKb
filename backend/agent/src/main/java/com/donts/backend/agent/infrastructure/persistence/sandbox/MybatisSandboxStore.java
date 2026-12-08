package com.donts.backend.agent.infrastructure.persistence.sandbox;

import com.donts.backend.agent.application.conversation.dto.EventPayload;
import com.donts.backend.agent.application.sandbox.dto.*;
import com.donts.backend.agent.application.sandbox.port.SandboxStore;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationMapper;
import com.donts.backend.agent.infrastructure.persistence.task.TaskBudgetLimitResolver;
import com.donts.backend.agent.infrastructure.persistence.task.TaskBudgetLimits;
import com.donts.backend.agent.infrastructure.persistence.task.TaskMapper;
import com.donts.backend.agent.infrastructure.persistence.task.TaskRow;
import com.donts.backend.common.error.*;
import com.donts.backend.common.json.JsonUtils;
import java.util.*;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/**
 * 产品快照行映射；决策与远端生命周期在应用层。
 */
@Repository
@RequiredArgsConstructor
public class MybatisSandboxStore implements SandboxStore {
  /**
   * 参与调用方短事务。
   */
  private final SandboxMapper mapper;

  /**
   * 查询任务与同事务追加事件所需投影。
   */
  private final TaskMapper tasks;

  /**
   * 固定先锁会话行，保持与任务状态变更相同的锁顺序。
   */
  private final ConversationMapper conversations;

  /**
   * 不在持久状态与SSE之间留下未通知窗口。
   */
  private final ConversationEvents events;

  @Override
  public void activate(String owner, String task, String template) {
    if (mapper.activate(owner, task, template) != 1) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
  }

  @Override
  public OptionalLong claimCleanup(String id) {
    Long token = mapper.claimCleanup(id);
    return token == null ? OptionalLong.empty() : OptionalLong.of(token);
  }

  @Override
  @Transactional(readOnly = true)
  public long remainingMillis(String owner, String task) {
    TaskBudgetLimits limits = TaskBudgetLimitResolver.resolve(tasks.findBudgetPolicyByTask(task));
    return Optional.ofNullable(mapper.remainingMillis(owner, task, limits.activeMillis()))
        .orElse(0L);
  }

  @Override
  public void admit(String owner, String task, ExecutionInputs options, String template) {
    if (mapper.admit(owner, task, JsonUtils.toJson(options), template) != 1) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
  }

  @Override
  public ExecutionInputs options(String owner, String task) {
    String data = mapper.options(owner, task);
    return data == null ? ExecutionInputs.empty() : JsonUtils.fromJson(data, ExecutionInputs.class);
  }

  @Override
  public String template(String owner, String task) {
    return mapper.template(owner, task);
  }

  @Override
  public int epoch(String owner, String task) {
    return Optional.ofNullable(mapper.epoch(owner, task)).orElse(0);
  }

  @Override
  public Optional<SandboxRun> activeOwner(String owner) {
    return read(mapper.activeOwner(owner));
  }

  @Override
  public Optional<SandboxRun> find(String owner, String id) {
    return read(mapper.find(owner, id));
  }

  @Override
  public Optional<SandboxRun> latest(String owner, String task) {
    return read(mapper.latest(owner, task));
  }

  @Override
  @Transactional
  public void insert(SandboxRun run) {
    // 1. 先锁所属会话，防止与任务状态提交并发交错。
    lock(run);
    // 2. 写入新沙箱运行记录并同事务追加沙箱状态事件。
    mapper.insert(
        run.id(),
        run.ownerId(),
        run.taskId(),
        run.agentRunId(),
        run.operationId(),
        run.status(),
        run.deadline(),
        JsonUtils.toJson(run),
        run.conversationId(),
        run.idleUntil(),
        run.allowInternet());
    event(run);
  }

  @Override
  @Transactional
  public boolean save(SandboxRun run, long revision) {
    // 按会话锁与乐观修订号提交沙箱运行状态变更，并在变化时追加 SSE 事件。
    lock(run);
    boolean changed =
        mapper.save(
                run.ownerId(),
                run.id(),
                run.status(),
                revision,
                JsonUtils.toJson(run),
                run.deadline(),
                run.idleUntil())
            == 1;
    if (changed) {
      event(run);
    }
    return changed;
  }

  @Override
  public List<SandboxRun> cleanupCandidates() {
    return mapper.cleanupCandidates().stream()
        .map(s -> JsonUtils.fromJson(s, SandboxRun.class))
        .toList();
  }

  @Override
  public Optional<TaskView> task(String owner, String task) {
    return Optional.ofNullable(tasks.task(owner, task)).map(TaskRow::view);
  }

  @Override
  public boolean isTaskSuperseded(String ownerId, String taskId) {
    return ownerId != null && taskId != null && mapper.isTaskSuperseded(ownerId, taskId);
  }

  private void lock(SandboxRun run) {
    TaskRow row = tasks.task(run.ownerId(), run.taskId());
    if (row == null
        || conversations.lockConversation(run.ownerId(), row.getConversationId()) == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
  }

  private void event(SandboxRun run) {
    TaskRow row = tasks.task(run.ownerId(), run.taskId());
    SandboxEventView metadata =
        SandboxEventView.builder()
            .kind(SandboxEventKind.STATE)
            .state(row.view().sandbox())
            .code(run.outcome())
            .build();
    EventPayload payload = EventPayload.builder().task(row.view()).sandbox(metadata).build();
    events.append(row, SandboxEventKind.STATE, payload);
  }

  private Optional<SandboxRun> read(String data) {
    return Optional.ofNullable(data).map(s -> JsonUtils.fromJson(s, SandboxRun.class));
  }
}
