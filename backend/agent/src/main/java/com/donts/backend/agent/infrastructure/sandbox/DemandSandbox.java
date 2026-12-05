package com.donts.backend.agent.infrastructure.sandbox;

import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailure;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.infrastructure.sandbox.shared.WorkspacePaths;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.skill.repository.AgentSkillRepository;
import io.agentscope.extensions.sandbox.e2b.E2bSandboxState;
import io.agentscope.harness.agent.sandbox.*;
import java.io.InputStream;
import java.time.Duration;
import java.util.Collections;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.CancellationException;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicReference;
import java.util.concurrent.locks.ReentrantLock;
import java.util.function.BiConsumer;
import java.util.function.Consumer;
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

  /** 避免恢复与门面 I/O 交错，等待可响应取消。 */
  private final ReentrantLock ioGate = new ReentrantLock();

  /** 串行化慢创建与异常恢复，不持状态锁跨越远端 E2B 调用。 */
  private final ReentrantLock sessionCreateGate = new ReentrantLock();

  /** 仅保护内存状态读写与切换，确保 close 不被远端创建阻塞。 */
  private final Object stateLock = new Object();

  /**
   * 唯一实际会话，不持久化连接秘密。
   */
  private volatile E2bRunSession session;

  /**
   * 首次启动失败不可隐式重试。
   */
  private final AtomicReference<RuntimeException> failure = new AtomicReference<>();

  /**
   * 生命周期关闭标记，避免框架与产品重复回收。
   */
  private volatile boolean closed;

  /** 当前运行会话已投影进 inputs/ 的冻结材料 ID 集合（用于中途增量同步）。 */
  private final Set<String> projectedMaterialIds = ConcurrentHashMap.newKeySet();

  /** 当前会话通过技能读取工具实际触发过的技能名称集合。 */
  private final Set<String> activatedSkillNames = ConcurrentHashMap.newKeySet();

  public Set<String> projectedMaterialIds() {
    return projectedMaterialIds;
  }

  /** 返回当前任务会话已访问过的技能名称只读视图。 */
  public Set<String> activatedSkillNames() {
    return Collections.unmodifiableSet(activatedSkillNames);
  }

  public DemandSandbox(Supplier<E2bRunSession> factory) {
    this(factory, null, ExecutionInputs.empty());
  }

  /** 只有产品完成原实例检查点和关闭后才允许更换。 */
  private Consumer<E2bRunSession> recovery;

  /** 活跃沙箱会话产生新访问技能时的按需挂载回调。 */
  private volatile BiConsumer<E2bRunSession, String> skillActivation;

  /**
   * 设置受产品围栏保护的原实例回收和检查点流程。
   *
   * @param handler 恢复时处理原会话
   */
  public void configureRecovery(Consumer<E2bRunSession> handler) {
    recovery = Objects.requireNonNull(handler);
  }

  /**
   * 设置活跃沙箱会话产生按需技能挂载请求时的回调。
   *
   * @param handler 接收当前活跃会话与技能名称的回调
   */
  public void configureSkillActivation(BiConsumer<E2bRunSession, String> handler) {
    skillActivation = Objects.requireNonNull(handler);
  }

  /**
   * 记录模型通过工具访问的技能；仅在已有活跃沙箱会话时在 I/O 门控下触发挂载回调，绝不隐式创建远端实例。
   *
   * @param skillName 被访问的技能名称
   */
  public void notifySkillAccessed(String skillName) {
    if (skillName == null || skillName.isBlank()) {
      return;
    }
    activatedSkillNames.add(skillName);
    BiConsumer<E2bRunSession, String> handler = skillActivation;
    if (handler == null) {
      return;
    }
    synchronized (stateLock) {
      if (closed || session == null || failure.get() != null) {
        return;
      }
    }
    enterIo();
    try {
      E2bRunSession current;
      synchronized (stateLock) {
        if (closed || session == null || failure.get() != null) {
          return;
        }
        current = session;
      }
      handler.accept(current, skillName);
    } catch (RuntimeException ignored) {
      /* 会话并发关闭或按需挂载失败时不阻断技能读取工具继续返回。 */
    } finally {
      ioGate.unlock();
    }
  }

  public E2bRunSession session() {
    if (Thread.currentThread().isInterrupted()) {
      CancellationException cancelled = new CancellationException();
      failure.compareAndSet(null, cancelled);
      throw failure.get();
    }
    checkOpenAndHealthy();
    enterCreateGate();
    try {
      E2bRunSession current = currentOpenAndHealthy();
      if (current != null && recovery != null) {
        current = checkHealthOrRecover(current);
      }
      if (current == null) {
        current = createAndPublishSession();
      }
      return current;
    } finally {
      sessionCreateGate.unlock();
    }
  }

  private void checkOpenAndHealthy() {
    synchronized (stateLock) {
      if (closed) {
        throw new CancellationException();
      }
      RuntimeException latched = failure.get();
      if (latched != null) {
        throw latched;
      }
    }
  }

  private E2bRunSession currentOpenAndHealthy() {
    synchronized (stateLock) {
      if (closed) {
        throw new CancellationException();
      }
      RuntimeException latched = failure.get();
      if (latched != null) {
        throw latched;
      }
      return session;
    }
  }

  private E2bRunSession checkHealthOrRecover(E2bRunSession current) {
    try {
      current.sandbox().throwIfFailed();
      return current;
    } catch (SandboxFailure failed) {
      if (!current.sandbox().hasRenewalFailure()) {
        throw failed;
      }
      try {
        recovery.accept(current);
      } catch (RuntimeException recoveryFailure) {
        failure.compareAndSet(null, recoveryFailure);
        throw failure.get();
      }
      synchronized (stateLock) {
        if (session == current) {
          session = null;
        }
      }
      return null;
    }
  }

  private E2bRunSession createAndPublishSession() {
    checkOpenAndHealthy();
    E2bRunSession created;
    try {
      created = factory.get();
    } catch (RuntimeException failed) {
      synchronized (stateLock) {
        if (closed) {
          throw new CancellationException();
        }
      }
      failure.compareAndSet(null, failed);
      throw failure.get();
    }
    boolean published = false;
    RuntimeException latched = null;
    synchronized (stateLock) {
      if (!closed) {
        RuntimeException existingFailure = failure.get();
        if (existingFailure != null) {
          latched = existingFailure;
        } else {
          session = created;
          published = true;
        }
      }
    }
    if (published) {
      BiConsumer<E2bRunSession, String> activation = skillActivation;
      if (activation != null && !activatedSkillNames.isEmpty()) {
        for (String skillName : List.copyOf(activatedSkillNames)) {
          synchronized (stateLock) {
            if (closed || session != created || failure.get() != null) {
              break;
            }
          }
          try {
            activation.accept(created, skillName);
          } catch (RuntimeException ignored) {
            /* 与打开并发触发的按需补挂失败不阻断已发布会话。 */
          }
        }
      }
      return created;
    }
    if (created != null) {
      created.close();
    }
    if (latched != null) {
      throw latched;
    }
    throw new CancellationException();
  }

  private void enterCreateGate() {
    try {
      sessionCreateGate.lockInterruptibly();
    } catch (InterruptedException interrupted) {
      Thread.currentThread().interrupt();
      CancellationException cancelled = new CancellationException();
      failure.compareAndSet(null, cancelled);
      throw failure.get();
    }
  }

  public ManagedSandbox materialize() {
    enterIo();
    try {
      session();
      return this;

    } finally {
      ioGate.unlock();
    }
  }

  public Optional<E2bRunSession> current() {
    return Optional.ofNullable(session);
  }

  /**
   * 判断按需沙箱自身是否已发生不可恢复的致命故障（启动失败或远端沙箱记录致命异常）。
   *
   * @return 发生致命沙箱故障时返回 true
   */
  public boolean hasFatalFailure() {
    if (failure.get() != null) {
      return true;
    }
    E2bRunSession current = session;
    return current != null && current.sandbox().hasFatalFailure();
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

  /** 正常结束时将活跃沙箱转入会话热保持，跳过关闭时的远端终止。 */
  public boolean parkIdle(RunLease lease, Duration idleTtl) {
    E2bRunSession target;
    synchronized (stateLock) {
      if (closed || session == null || failure.get() != null) {
        return false;
      }
      closed = true;
      target = session;
      session = null;
    }
    boolean parked = false;
    try {
      parked = target.detachForIdle(lease, idleTtl);
      return parked;
    } finally {
      if (!parked) {
        target.close();
      }
    }
  }

  @Override
  public void close() {
    E2bRunSession toClose;
    synchronized (stateLock) {
      if (closed) {
        return;
      }
      closed = true;
      toClose = session;
    }
    if (toClose != null) {
      toClose.close();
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
    enterIo();
    try {
      return session().sandbox().exec(context, command, timeout);

    } finally {
      ioGate.unlock();
    }
  }

  @Override
  public boolean supportsFileTransfer(String path) {
    return true;
  }

  @Override
  public void uploadFile(String path, byte[] bytes) throws Exception {
    enterIo();
    try {
      session().sandbox().uploadFile(path, bytes);

    } finally {
      ioGate.unlock();
    }
  }

  @Override
  public byte[] downloadFile(String path) throws Exception {
    enterIo();
    try {
      return session().sandbox().downloadFile(path);

    } finally {
      ioGate.unlock();
    }
  }

  private void enterIo() {
    try {
      ioGate.lockInterruptibly();
    } catch (InterruptedException interrupted) {
      Thread.currentThread().interrupt();
      CancellationException cancelled = new CancellationException();
      failure.compareAndSet(null, cancelled);
      throw failure.get();
    }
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
    RuntimeException latched = failure.get();
    if (latched != null) {
      throw latched;
    }
    if (session != null) {
      try {
        session.sandbox().throwIfFailed();
      } catch (SandboxFailure failed) {
        if (recovery == null || !session.sandbox().hasRenewalFailure()) {
          throw failed;
        }
        enterIo();
        try {
          session();
        } finally {
          ioGate.unlock();
        }
      }
    }
  }
}
