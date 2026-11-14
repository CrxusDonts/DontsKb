package com.donts.backend.agent.infrastructure.engine.checkpoint;

import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.domain.task.model.TaskKind;
import io.agentscope.core.state.AgentState;
import io.agentscope.core.state.AgentStateStore;
import io.agentscope.core.state.State;
import io.agentscope.core.state.VersionedState;
import java.util.EnumSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import lombok.RequiredArgsConstructor;

/**
 * JDBC 独立提交。框架会话按task稳定保存；调用仍必须匹配当前run，写入受其fencing约束。
 */
@RequiredArgsConstructor
public class FencedAgentStateStore implements AgentStateStore {
  /**
   * 实际框架状态存储，所有写入均在当前租约隔离检查后委托。
   */
  private final AgentStateStore delegate;

  /**
   * 保存任务进度，并管理执行租约和预算。
   */
  private final TaskStore tasks;

  /**
   * 当前执行的可信身份、目标修订和租约。
   */
  private final ExecutionLease lease;

  /**
   * 框架保存前重验本次执行致命故障，避免普通工具错误覆盖未知命令事实。
   */
  private final Runnable executionGuard;

  public FencedAgentStateStore(AgentStateStore delegate, TaskStore tasks, ExecutionLease lease) {
    this(delegate, tasks, lease, () -> {});
  }

  /**
   * 编辑目标修订后的旧ASK只能审计，不能在新意图中复活；同修订继续仍复用原断点。
   */
  public static String checkpointId(ExecutionLease lease) {
    return EnumSet.of(TaskKind.AGENT, TaskKind.EDIT, TaskKind.COLLECT, TaskKind.ACTION)
                .contains(lease.requireKind())
            && lease.goalRevision() > 1
        ? lease.taskId() + ":goal:" + lease.goalRevision()
        : lease.taskId();
  }

  private void scope(String user, String session) {
    if (!lease.ownerId().equals(user) || !lease.runId().equals(session)) {
      throw new IllegalArgumentException("Invalid execution scope");
    }
  }

  @Override
  public void save(String u, String s, String k, State v) {
    scope(u, s);
    // 核对run作用域后，在权威租约隔离范围内写入稳定任务检查点。
    tasks.fenced(
        lease,
        () -> {
          executionGuard.run();
          delegate.save(u, checkpointId(lease), k, v);
          return null;
        });
  }

  @Override
  public void save(String u, String s, String k, List<? extends State> v) {
    scope(u, s);
    tasks.fenced(
        lease,
        () -> {
          executionGuard.run();
          delegate.save(u, checkpointId(lease), k, v);
          return null;
        });
  }

  @Override
  public boolean supportsVersioning() {
    return delegate.supportsVersioning();
  }

  @Override
  public long saveIfVersion(String u, String s, String k, State v, long version) {
    scope(u, s);
    return tasks.fenced(
        lease,
        () -> {
          executionGuard.run();
          return delegate.saveIfVersion(u, checkpointId(lease), k, v, version);
        });
  }

  @Override
  public <T extends State> VersionedState<T> getVersioned(
      String u, String s, String k, Class<T> t) {
    scope(u, s);
    VersionedState<T> saved = delegate.getVersioned(u, checkpointId(lease), k, t);
    return new VersionedState<>(rebind(saved.value(), t), saved.version());
  }

  @Override
  public <T extends State> Optional<T> get(String u, String s, String k, Class<T> t) {
    scope(u, s);
    Optional<T> saved = delegate.get(u, checkpointId(lease), k, t);
    return saved.map(value -> rebind(value, t));
  }

  @Override
  public <T extends State> List<T> getList(String u, String s, String k, Class<T> t) {
    scope(u, s);
    return delegate.getList(u, checkpointId(lease), k, t);
  }

  @Override
  public boolean exists(String u, String s) {
    scope(u, s);
    return delegate.exists(u, checkpointId(lease));
  }

  private <T extends State> T rebind(T value, Class<T> type) {
    if (!(value instanceof AgentState state)) {
      return value;
    }
    // 恢复时只重绑本次运行身份，保留框架上下文；旧run不因此获得写入权限。
    AgentState current =
        AgentState.builder()
            .userId(lease.ownerId())
            .sessionId(lease.runId())
            .summary(state.getSummary())
            .context(state.getContext())
            .replyId(state.getReplyId())
            .curIter(state.getCurIter())
            .shutdownInterrupted(state.isShutdownInterrupted())
            .permissionContext(state.getPermissionContext())
            .toolContext(state.getToolContext())
            .tasksContext(state.getTasksContext())
            .planModeContext(state.getPlanModeContext())
            .build();
    return type.cast(current);
  }

  @Override
  public void delete(String u, String s) {
    throw new UnsupportedOperationException("Execution cannot delete state");
  }

  @Override
  public Set<String> listSessionIds(String u) {
    return Set.of();
  }
}
