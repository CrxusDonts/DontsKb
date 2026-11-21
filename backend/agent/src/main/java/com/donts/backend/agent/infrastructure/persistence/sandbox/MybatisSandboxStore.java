package com.donts.backend.agent.infrastructure.persistence.sandbox;

import com.donts.backend.agent.application.conversation.dto.EventPayload;
import com.donts.backend.agent.application.sandbox.dto.*;
import com.donts.backend.agent.application.sandbox.port.SandboxStore;
import com.donts.backend.agent.infrastructure.persistence.conversation.ConversationEvents;
import com.donts.backend.agent.infrastructure.persistence.task.AgentMapper;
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
   * 与运行状态同事务追加产品事件。
   */
  private final AgentMapper tasks;

  /**
   * 不在持久状态与SSE之间留下未通知窗口。
   */
  private final ConversationEvents events;

  public void activate(String owner, String task, String template) {
    if (mapper.activate(owner, task, template) != 1) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
  }

  public OptionalLong claimCleanup(String id) {
    Long token = mapper.claimCleanup(id);
    return token == null ? OptionalLong.empty() : OptionalLong.of(token);
  }

  public long remainingMillis(String owner, String task) {
    return Optional.ofNullable(mapper.remainingMillis(owner, task)).orElse(0L);
  }

  public void admit(String owner, String task, ExecutionInputs options, String template) {
    mapper.admit(owner, task, JsonUtils.toJson(options), template);
  }

  public ExecutionInputs options(String owner, String task) {
    String data = mapper.options(owner, task);
    return data == null ? ExecutionInputs.empty() : JsonUtils.fromJson(data, ExecutionInputs.class);
  }

  public String template(String owner, String task) {
    return mapper.template(owner, task);
  }

  public int epoch(String owner, String task) {
    return Optional.ofNullable(mapper.epoch(owner, task)).orElse(0);
  }

  public Optional<SandboxRun> activeOwner(String owner) {
    return read(mapper.activeOwner(owner));
  }

  public Optional<SandboxRun> find(String owner, String id) {
    return read(mapper.find(owner, id));
  }

  public Optional<SandboxRun> latest(String owner, String task) {
    return read(mapper.latest(owner, task));
  }

  @Transactional
  public void insert(SandboxRun run) {
    lock(run);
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

  @Transactional
  public boolean save(SandboxRun run, long revision) {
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

  public List<SandboxRun> cleanupCandidates() {
    return mapper.cleanupCandidates().stream()
        .map(s -> JsonUtils.fromJson(s, SandboxRun.class))
        .toList();
  }

  @Override
  public Optional<com.donts.backend.agent.application.task.dto.TaskView> task(
      String owner, String task) {
    return Optional.ofNullable(tasks.task(owner, task)).map(TaskRow::view);
  }

  private void lock(SandboxRun run) {
    TaskRow row = tasks.task(run.ownerId(), run.taskId());
    if (row == null || tasks.lockConversation(run.ownerId(), row.getConversationId()) == null) {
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
