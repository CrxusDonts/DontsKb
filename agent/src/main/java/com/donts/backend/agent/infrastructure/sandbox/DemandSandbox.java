package com.donts.backend.agent.infrastructure.sandbox;

import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.infrastructure.sandbox.shared.WorkspacePaths;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.skill.repository.AgentSkillRepository;
import io.agentscope.extensions.sandbox.e2b.E2bSandboxState;
import io.agentscope.harness.agent.sandbox.*;
import java.io.InputStream;
import java.util.Optional;
import java.util.concurrent.CancellationException;
import java.util.function.Supplier;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 框架构建与状态读取不启动远端；首次实际I/O单次创建，失败锁存、关闭不创建。
 */
@RequiredArgsConstructor
public final class DemandSandbox implements ManagedSandbox {
  /**
   * 受产品围栏保护的初始化与材料恢复。
   */
  private final Supplier<E2bRunSession> factory;

  /**
   * 模型读取的冻结技能目录，不触发远端创建。
   */
  @Getter private final AgentSkillRepository skills;

  /**
   * 用户冻结选择的材料，交给模型时不初始化执行环境。
   */
  @Getter private final ExecutionInputs inputs;

  /**
   * 唯一实际会话，不持久化连接秘密。
   */
  private volatile E2bRunSession session;

  /**
   * 首次启动失败不可隐式重试。
   */
  private volatile RuntimeException failure;

  /**
   * 生命周期关闭标记，避免框架与产品重复回收。
   */
  private volatile boolean closed;

  public DemandSandbox(Supplier<E2bRunSession> factory) {
    this(factory, null, ExecutionInputs.empty());
  }

  public synchronized E2bRunSession session() {
    if (closed || Thread.currentThread().isInterrupted()) {
      throw new CancellationException();
    }
    if (failure != null) {
      throw failure;
    }
    if (session == null) {
      try {
        session = factory.get();
      } catch (RuntimeException failed) {
        failure = failed;
        throw failed;
      }
    }
    return session;
  }

  public FencedSandbox materialize() {
    return session().sandbox();
  }

  public Optional<E2bRunSession> current() {
    return Optional.ofNullable(session);
  }

  @Override
  public void start() {}

  @Override
  public void stop() {
    close();
  }

  @Override
  public void shutdown() {
    close();
  }

  @Override
  public synchronized void close() {
    if (!closed) {
      closed = true;
      if (session != null) {
        session.close();
      }
    }
  }

  @Override
  public boolean isRunning() {
    return !closed;
  }

  @Override
  public SandboxState getState() {
    if (session != null) {
      return session.sandbox().getState();
    }
    E2bSandboxState state = new E2bSandboxState();
    state.setWorkspaceRoot(WorkspacePaths.ROOT);
    state.setWorkspaceRootReady(true);
    WorkspaceSpec workspace = new WorkspaceSpec();
    workspace.setRoot(WorkspacePaths.ROOT);
    state.setWorkspaceSpec(workspace);
    return state;
  }

  @Override
  public ExecResult exec(RuntimeContext context, String command, Integer timeout) throws Exception {
    return session().sandbox().exec(context, command, timeout);
  }

  @Override
  public boolean supportsFileTransfer(String path) {
    return true;
  }

  @Override
  public void uploadFile(String path, byte[] bytes) throws Exception {
    session().sandbox().uploadFile(path, bytes);
  }

  @Override
  public byte[] downloadFile(String path) throws Exception {
    return session().sandbox().downloadFile(path);
  }

  @Override
  public InputStream persistWorkspace() {
    throw new UnsupportedOperationException("Use product checkpoints");
  }

  @Override
  public void hydrateWorkspace(InputStream archive) {
    throw new UnsupportedOperationException("Use validated product checkpoints");
  }

  @Override
  public void recordFatal(Throwable error) {
    if (session != null) {
      session.sandbox().recordFatal(error);
    }
  }

  @Override
  public void throwIfFailed() {
    if (failure != null) {
      throw failure;
    }
    if (session != null) {
      session.sandbox().throwIfFailed();
    }
  }
}
