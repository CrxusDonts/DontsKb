package com.donts.backend.agent.infrastructure.engine.sandbox;

import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.model.TaskModelSelections;
import com.donts.backend.agent.application.sandbox.SandboxRunArchives;
import com.donts.backend.agent.application.sandbox.SandboxRuns;
import com.donts.backend.agent.application.sandbox.WorkspaceCheckpoints;
import com.donts.backend.agent.application.sandbox.WorkspaceOutputs;
import com.donts.backend.agent.application.sandbox.dto.ArchiveRestoreTarget;
import com.donts.backend.agent.application.sandbox.dto.CheckpointView;
import com.donts.backend.agent.application.sandbox.dto.SandboxCommand;
import com.donts.backend.agent.application.sandbox.dto.SandboxCommandView;
import com.donts.backend.agent.application.sandbox.dto.SandboxEventKind;
import com.donts.backend.agent.application.sandbox.dto.SandboxEventView;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailure;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailureCode;
import com.donts.backend.agent.application.sandbox.dto.SandboxRunStatus;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceFile;
import com.donts.backend.agent.application.sandbox.port.WorkspaceArchives;
import com.donts.backend.agent.application.skill.dto.FrozenSkill;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.application.task.port.TaskStore;
import com.donts.backend.agent.infrastructure.engine.AgentTool;
import com.donts.backend.agent.infrastructure.engine.HarnessFactory;
import com.donts.backend.agent.infrastructure.engine.TaskExecutionMiddleware;
import com.donts.backend.agent.infrastructure.engine.context.ContextCompactionMiddleware;
import com.donts.backend.agent.infrastructure.engine.observability.LangfuseAgentMiddleware;
import com.donts.backend.agent.infrastructure.sandbox.DemandSandbox;
import com.donts.backend.agent.infrastructure.sandbox.E2bRunSession;
import com.donts.backend.agent.infrastructure.sandbox.E2bSessionBridge;
import com.donts.backend.agent.infrastructure.sandbox.WorkspaceSnapshotOutcome;
import com.donts.backend.agent.infrastructure.sandbox.workspace.SandboxSkillProjector;
import com.donts.backend.agent.infrastructure.sandbox.workspace.WorkspaceFiles;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import io.agentscope.core.model.Model;
import io.agentscope.core.state.AgentStateStore;
import io.agentscope.core.tool.ToolCallParam;
import io.agentscope.core.tool.Toolkit;
import io.agentscope.harness.agent.HarnessAgent;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CancellationException;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.BooleanSupplier;
import java.util.function.Consumer;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import reactor.core.scheduler.Schedulers;

/**
 * 单任务沙箱装配与checkpoint时机；框架状态、业务回执和远端生命周期独立。
 */
@Slf4j
@Component
public class SandboxExecution {
  /** 受控正式SDK桥接。 */
  private final E2bSessionBridge bridge;

  /** 输入材料与图片只读投影。 */
  private final WorkspaceFiles workspace;

  /** 只有正式保存才可恢复。 */
  private final WorkspaceCheckpoints checkpoints;

  /** 生命周期与安全归档失败事实。 */
  private final SandboxRuns runs;

  /** 冻结技能的只读工作区投影器。 */
  private final SandboxSkillProjector skillProjector;

  /** 七天运行事实存证。 */
  private final SandboxRunArchives runArchives;

  /** 工作区自动产物同步。 */
  private final WorkspaceOutputs workspaceOutputs;

  /** 工作区归档解包器。 */
  private final WorkspaceArchives archives;

  /** 工作台与材料同步增强工具。 */
  private final WorkspaceSandboxTools workspaceTools;

  /** 任务租约隔离围栏。 */
  private final TaskFence fence;

  /** 命令执行事件推送。 */
  private final ExecutionHistoryStore history;

  /** 任务存储端口（用于幂等持久化已激活技能，测试可为空）。 */
  private final ObjectProvider<TaskStore> taskStore;

  /** 当前会话模型视觉能力查询（用于 read_file 图片返回判定，测试可为空）。 */
  private final ObjectProvider<TaskModelSelections> modelSelections;

  public SandboxExecution(
      E2bSessionBridge bridge,
      WorkspaceFiles workspace,
      WorkspaceCheckpoints checkpoints,
      SandboxRuns runs,
      SandboxSkillProjector skillProjector,
      SandboxRunArchives runArchives,
      WorkspaceOutputs workspaceOutputs,
      WorkspaceArchives archives,
      WorkspaceSandboxTools workspaceTools,
      TaskFence fence,
      ExecutionHistoryStore history) {
    this(
        bridge,
        workspace,
        checkpoints,
        runs,
        skillProjector,
        runArchives,
        workspaceOutputs,
        archives,
        workspaceTools,
        fence,
        history,
        null,
        null);
  }

  @Autowired
  public SandboxExecution(
      E2bSessionBridge bridge,
      WorkspaceFiles workspace,
      WorkspaceCheckpoints checkpoints,
      SandboxRuns runs,
      SandboxSkillProjector skillProjector,
      SandboxRunArchives runArchives,
      WorkspaceOutputs workspaceOutputs,
      WorkspaceArchives archives,
      WorkspaceSandboxTools workspaceTools,
      TaskFence fence,
      ExecutionHistoryStore history,
      ObjectProvider<TaskStore> taskStore,
      ObjectProvider<TaskModelSelections> modelSelections) {
    this.bridge = bridge;
    this.workspace = workspace;
    this.checkpoints = checkpoints;
    this.runs = runs;
    this.skillProjector = skillProjector;
    this.runArchives = runArchives;
    this.workspaceOutputs = workspaceOutputs;
    this.archives = archives;
    this.workspaceTools = workspaceTools;
    this.fence = fence;
    this.history = history;
    this.taskStore = taskStore;
    this.modelSelections = modelSelections;
  }

  public DemandSandbox demand(RunLease lease, CapabilitySnapshot snapshot) {
    return demand(lease, snapshot, Set.of());
  }

  /**
   * 构造按需沙箱门面，预灌任务已持久化激活技能并绑定按需挂载与激活落库回调。
   *
   * @param lease 当前运行租约
   * @param snapshot 冻结能力快照
   * @param persistedActivatedSkills 从 {@code agent_tasks.activated_skills} 恢复的已激活技能名集合
   * @return 按需沙箱门面
   */
  public DemandSandbox demand(
      RunLease lease, CapabilitySnapshot snapshot, Set<String> persistedActivatedSkills) {
    List<FrozenSkill> frozen = snapshot.skills();
    AtomicReference<DemandSandbox> ref = new AtomicReference<>();
    Set<String> mountedSkills = ConcurrentHashMap.newKeySet();
    DemandSandbox demand =
        new DemandSandbox(
            () ->
                open(
                    lease,
                    frozen,
                    ref.get() == null ? null : ref.get().projectedMaterialIds(),
                    ref.get() == null ? Set.of() : ref.get().activatedSkillNames(),
                    mountedSkills),
            null,
            snapshot.executionInputs());
    ref.set(demand);
    demand.seedActivatedSkills(persistedActivatedSkills);
    demand.configureRecovery(session -> recover(lease, session));
    demand.configureSkillPersistence(
        skillName -> {
          TaskStore store = taskStore == null ? null : taskStore.getIfAvailable();
          if (store != null) {
            store.recordActivatedSkill(lease, skillName);
          }
        });
    if (skillProjector != null && !frozen.isEmpty()) {
      demand.configureSkillActivation(
          (activeSession, skillName) ->
              mountActivatedSkill(lease, activeSession, frozen, skillName, mountedSkills));
    }
    return demand;
  }

  private void mountActivatedSkill(
      RunLease lease,
      E2bRunSession activeSession,
      List<FrozenSkill> frozen,
      String skillName,
      Set<String> mountedSkills) {
    if (skillProjector == null || activeSession == null || skillName == null) {
      return;
    }
    FrozenSkill target = null;
    for (FrozenSkill item : frozen) {
      if (skillName.equals(item.name())) {
        target = item;
        break;
      }
    }
    if (target == null || !target.hasFiles() || !mountedSkills.add(skillName)) {
      return;
    }
    try {
      skillProjector.mountSingle(lease, activeSession, target);
    } catch (Exception failed) {
      mountedSkills.remove(skillName);
      log.warn(
          "On-demand skill mount failed: taskId={}, skillName={}, cause={}",
          lease.taskId(),
          skillName,
          failed.getClass().getSimpleName());
    }
  }

  private void recover(RunLease lease, E2bRunSession session) {
    try {
      session
          .sandbox()
          .checkpointForRecovery("renewal-recovery:" + lease.runId() + ":" + session.getRun().id());
      runs.authorize(lease, session.getRun().id());
      session.close();
      if (!SandboxRunStatus.CLOSED
          .getCode()
          .equals(runs.require(lease.ownerId(), session.getRun().id()).status())) {
        throw new SandboxFailure(SandboxFailureCode.SANDBOX_STATE_CONFLICT);
      }
    } catch (RuntimeException failed) {
      throw failed;
    } catch (Exception failed) {
      throw new SandboxFailure(SandboxFailureCode.WORKSPACE_CHECKPOINT_FAILED);
    }
  }

  private E2bRunSession open(
      RunLease lease,
      List<FrozenSkill> frozen,
      Set<String> projectedMaterialIds,
      Set<String> activatedSkillNames,
      Set<String> mountedSkills) {
    if (checkpoints != null) {
      checkpoints.assertRecoverySafe(lease);
    }
    long startedNanos = System.nanoTime();
    String stage = "bridge";
    E2bRunSession session = bridge.open(lease);
    try {
      stage = "restore";
      Optional<ArchiveRestoreTarget> presignedRestore =
          session.sandbox().allowInternet()
              ? checkpoints.preparePresignedRestore(lease)
              : Optional.empty();
      if (presignedRestore.isPresent()) {
        session.sandbox().restoreArchive(presignedRestore.get());
      } else {
        Optional<List<WorkspaceFile>> restored = checkpoints.restore(lease);
        if (restored.isPresent()) {
          for (WorkspaceFile file : restored.get()) {
            session.sandbox().uploadFile(file.relativePath(), file.bytes());
          }
        }
      }
      stage = "inputs";
      Set<String> projected = workspace.importInputs(lease, session.sandbox());
      if (projectedMaterialIds != null && projected != null) {
        projectedMaterialIds.clear();
        projectedMaterialIds.addAll(projected);
      }
      stage = "skills";
      if (skillProjector != null && (!frozen.isEmpty() || !session.isReused())) {
        if (mountedSkills != null) {
          mountedSkills.clear();
        }
        Set<String> mounted =
            skillProjector.projectInitial(
                lease, session, frozen, activatedSkillNames, !session.isReused());
        if (mountedSkills != null && mounted != null) {
          mountedSkills.addAll(mounted);
        }
      }
      session.sandbox().bindCheckpoints(checkpoints);
      bindOutputSync(lease, session);
      return session;
    } catch (Exception failure) {
      long elapsedMs = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - startedNanos);
      log.warn(
          "SandboxExecution open failed: taskId={}, sandboxRunId={}, stage={}, elapsedMs={}, cause={}",
          lease.taskId(),
          session.getRun() == null ? null : session.getRun().id(),
          stage,
          elapsedMs,
          describeOpenFailure(failure));
      session.close();
      if (failure instanceof BusinessException business) {
        throw business;
      }
      if (failure instanceof SandboxFailure sandbox) {
        throw sandbox;
      }
      throw new SandboxFailure(SandboxFailureCode.WORKSPACE_RESTORE_FAILED);
    }
  }

  private static String describeOpenFailure(Throwable failure) {
    if (failure instanceof SandboxFailure sandboxFailure) {
      return "SandboxFailure:" + sandboxFailure.getCode();
    }
    if (failure instanceof BusinessException business) {
      return "BusinessException:" + business.getCode().getCode();
    }
    Throwable root = failure;
    for (int depth = 0; root.getCause() != null && root.getCause() != root && depth < 32; depth++) {
      root = root.getCause();
    }
    return root.getClass().getSimpleName();
  }

  private void bindOutputSync(RunLease lease, E2bRunSession session) {
    if (workspaceOutputs == null && history == null) {
      return;
    }
    Consumer<byte[]> afterArchive =
        archive -> {
          if (workspaceOutputs != null && archives != null && archive != null) {
            workspaceOutputs.syncFromArchive(
                lease, session.getRun().id(), archives.unpack(archive));
          }
        };
    Consumer<SandboxCommand> onCommand =
        cmd -> {
          if (history != null && fence != null && cmd != null) {
            fence.fenced(
                lease,
                () -> {
                  SandboxEventView event =
                      SandboxEventView.builder()
                          .kind(SandboxEventKind.SANDBOX_COMMAND)
                          .command(SandboxCommandView.of(cmd))
                          .build();
                  history.sandboxEvent(lease, event);
                  return null;
                });
          }
        };
    session.sandbox().bindOutputSync(afterArchive, onCommand);
  }

  public HarnessAgent harness(
      Model model,
      AgentStateStore state,
      Toolkit toolkit,
      TaskExecutionMiddleware execution,
      RunLease lease,
      DemandSandbox session,
      BooleanSupplier active,
      CapabilitySnapshot snapshot) {
    return harness(model, state, toolkit, execution, null, null, lease, session, active, snapshot);
  }

  public HarnessAgent harness(
      Model model,
      AgentStateStore state,
      Toolkit toolkit,
      TaskExecutionMiddleware execution,
      ContextCompactionMiddleware compaction,
      LangfuseAgentMiddleware tracing,
      RunLease lease,
      DemandSandbox session,
      BooleanSupplier active,
      CapabilitySnapshot snapshot) {
    WorkspaceSandboxTools effectiveWorkspaceTools = workspaceTools;
    if (effectiveWorkspaceTools == null
        && snapshot.toolNames().contains(AgentTool.PUBLISH_OUTPUT.getCode())) {
      effectiveWorkspaceTools =
          new WorkspaceSandboxTools(workspaceOutputs, Schedulers.boundedElastic());
    }
    if (effectiveWorkspaceTools != null) {
      effectiveWorkspaceTools.attach(toolkit, lease, session, active, snapshot.toolNames());
    }
    if (execution != null) {
      execution.onSandboxBatchComplete(
          () -> checkpointAndSyncOutputs(lease, session, "turn:" + UUID.randomUUID()));
    }
    Consumer<ToolCallParam> beforeSandboxIo =
        call -> {
          if (!active.getAsBoolean()) {
            throw new CancellationException();
          }
          syncMaterialsQuietly(lease, session);
        };
    SandboxToolBindings.BindingConfig bindingConfig =
        SandboxToolBindings.BindingConfig.builder()
            .sandbox(session)
            .frozenSkills(snapshot.skills())
            .beforeSandboxIo(beforeSandboxIo)
            .fatal(session::recordFatal)
            .checkFatal(session::throwIfFailed)
            .visionSupported(() -> supportsVision(lease))
            .build();
    return HarnessFactory.sandboxAgent(
        model, state, toolkit, execution, compaction, tracing, session, bindingConfig, snapshot);
  }

  /**
   * 回合批次结束后执行 1 次基于内容指纹的增量 Checkpoint 并自动同步 {@code outputs/} 产物。
   *
   * @param lease 当前运行租约
   * @param session 按需沙箱门面
   * @param operation 本次检查点稳定操作标识
   */
  public void checkpointAndSyncOutputs(RunLease lease, DemandSandbox session, String operation) {
    if (session == null || session.hasFatalFailure()) {
      return;
    }
    session
        .current()
        .ifPresent(
            current -> {
              if (current.sandbox().hasFatalFailure()) {
                return;
              }
              byte[] archive = checkpoint(lease, current, operation, false);
              if (archive != null && workspaceOutputs != null && archives != null) {
                try {
                  workspaceOutputs.syncFromArchive(
                      lease, current.getRun().id(), archives.unpack(archive));
                } catch (RuntimeException ignored) {
                  /* 回合末产物同步失败不阻断已完成的工具批次。 */
                }
              }
            });
  }

  private void syncMaterialsQuietly(RunLease lease, DemandSandbox session) {
    if (workspace == null || session == null) {
      return;
    }
    session
        .current()
        .ifPresent(
            current -> {
              try {
                workspace.syncMaterials(
                    lease, current.sandbox(), session.projectedMaterialIds(), null);
              } catch (Exception ignored) {
                /* 静默材料同步失败不阻断已授权沙箱工具执行。 */
              }
            });
  }

  private boolean supportsVision(RunLease lease) {
    TaskModelSelections selections =
        modelSelections == null ? null : modelSelections.getIfAvailable();
    return selections == null || selections.supportsVision(lease);
  }

  public void authorize(RunLease lease, DemandSandbox session) {
    session.throwIfFailed();
    session.current().ifPresent(current -> runs.authorize(lease, current.getRun().id()));
  }

  public void finish(RunLease lease, DemandSandbox session) {
    session.current().ifPresent(current -> finishStarted(lease, current));
  }

  private void finishStarted(RunLease lease, E2bRunSession session) {
    try {
      runArchives.save(lease, session.getRun().id());
    } catch (RuntimeException unavailable) {
      runs.checkpointFailed(lease.ownerId(), session.getRun().id());
    }
    if (session.sandbox().hasFatalFailure()) {
      return;
    }
    byte[] archive = checkpoint(lease, session, "pause:" + lease.runId(), false);
    if (archive != null && workspaceOutputs != null && archives != null) {
      try {
        workspaceOutputs.syncFromArchive(lease, session.getRun().id(), archives.unpack(archive));
      } catch (RuntimeException ignored) {
        /* 最终自动产物同步失败不阻断任务收尾。 */
      }
    }
  }

  private byte[] checkpoint(
      RunLease lease, E2bRunSession session, String operation, boolean required) {
    try {
      WorkspaceSnapshotOutcome outcome = session.sandbox().checkpointIfChanged(false);
      if (outcome != null && outcome.archive() == null) {
        CheckpointView saved =
            checkpoints.saveWithFingerprint(
                lease,
                session.getRun().id(),
                operation,
                outcome.fingerprint(),
                () -> {
                  try {
                    return session.sandbox().checkpoint();
                  } catch (Exception failure) {
                    throw new IllegalStateException("Workspace checkpoint unavailable", failure);
                  }
                });
        if (saved != null && saved.contentFingerprint() != null) {
          session.sandbox().markSavedFingerprint(saved.contentFingerprint());
        }
        return null;
      }
      byte[] archive = outcome != null ? outcome.archive() : session.sandbox().checkpoint();
      CheckpointView saved = checkpoints.save(lease, session.getRun().id(), operation, archive);
      if (saved != null && saved.contentFingerprint() != null) {
        session.sandbox().markSavedFingerprint(saved.contentFingerprint());
      }
      return archive;
    } catch (BusinessException denied) {
      if (Set.of(
              ErrorCode.AGENT_LEASE_LOST,
              ErrorCode.UNAUTHENTICATED,
              ErrorCode.AGENT_BUDGET_EXHAUSTED)
          .contains(denied.getCode())) {
        throw denied;
      }
      log.warn(
          "SandboxExecution checkpoint failed: taskId={}, runId={}, operation={}, errorCode={}",
          lease.taskId(),
          session.getRun().id(),
          operation,
          denied.getCode().getCode());
      runs.checkpointFailed(lease.ownerId(), session.getRun().id());
      if (required) {
        throw new SandboxFailure(SandboxFailureCode.WORKSPACE_CHECKPOINT_FAILED);
      }
      return null;
    } catch (Exception failed) {
      String cause =
          failed instanceof SandboxFailure sandboxFailure
              ? sandboxFailure.getCode()
              : failed.getClass().getSimpleName();
      log.warn(
          "SandboxExecution checkpoint failed: taskId={}, runId={}, operation={}, cause={}",
          lease.taskId(),
          session.getRun().id(),
          operation,
          cause);
      runs.checkpointFailed(lease.ownerId(), session.getRun().id());
      session.sandbox().recordFatal(failed);
      session.sandbox().throwIfFailed();
      if (required) {
        throw new SandboxFailure(SandboxFailureCode.WORKSPACE_CHECKPOINT_FAILED);
      }
      return null;
    }
  }
}
