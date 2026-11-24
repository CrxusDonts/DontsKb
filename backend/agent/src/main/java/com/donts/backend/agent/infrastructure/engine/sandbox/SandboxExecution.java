package com.donts.backend.agent.infrastructure.engine.sandbox;

import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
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
import com.donts.backend.agent.infrastructure.engine.AgentTool;
import com.donts.backend.agent.infrastructure.engine.HarnessFactory;
import com.donts.backend.agent.infrastructure.engine.TaskExecutionMiddleware;
import com.donts.backend.agent.infrastructure.sandbox.DemandSandbox;
import com.donts.backend.agent.infrastructure.sandbox.E2bRunSession;
import com.donts.backend.agent.infrastructure.sandbox.E2bSessionBridge;
import com.donts.backend.agent.infrastructure.sandbox.WorkspaceSnapshotOutcome;
import com.donts.backend.agent.infrastructure.sandbox.workspace.SandboxSkillProjector;
import com.donts.backend.agent.infrastructure.sandbox.workspace.WorkspaceFiles;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import io.agentscope.core.model.Model;
import io.agentscope.core.skill.repository.AgentSkillRepository;
import io.agentscope.core.state.AgentStateStore;
import io.agentscope.core.tool.Toolkit;
import io.agentscope.harness.agent.HarnessAgent;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.CancellationException;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.BooleanSupplier;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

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
      ExecutionHistoryStore history) {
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
  }

  public SandboxExecution(
      E2bSessionBridge bridge,
      WorkspaceFiles workspace,
      WorkspaceCheckpoints checkpoints,
      SandboxRuns runs,
      SandboxSkillProjector skillProjector,
      SandboxRunArchives runArchives) {
    this(
        bridge,
        workspace,
        checkpoints,
        runs,
        skillProjector,
        runArchives,
        null,
        null,
        null,
        null,
        null);
  }

  public DemandSandbox demand(RunLease lease) {
    AtomicReference<DemandSandbox> ref = new AtomicReference<>();
    Set<String> mountedSkills = ConcurrentHashMap.newKeySet();
    DemandSandbox demand =
        new DemandSandbox(
            () ->
                open(
                    lease,
                    List.of(),
                    ref.get() == null ? null : ref.get().projectedMaterialIds(),
                    ref.get() == null ? Set.of() : ref.get().activatedSkillNames(),
                    mountedSkills),
            null,
            workspace.inputs(lease));
    ref.set(demand);
    demand.configureRecovery(session -> recover(lease, session));
    return demand;
  }

  public DemandSandbox demand(RunLease lease, CapabilitySnapshot snapshot) {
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
    demand.configureRecovery(session -> recover(lease, session));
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
    if (target == null || !mountedSkills.add(skillName)) {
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

  public E2bRunSession open(RunLease lease) {
    return open(lease, List.of(), null, Set.of(), null);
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
      if (skillProjector != null && (!frozen.isEmpty() || session.isReused())) {
        if (mountedSkills != null) {
          mountedSkills.clear();
        }
        Set<String> mounted =
            skillProjector.projectInitial(lease, session, frozen, activatedSkillNames);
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
    java.util.function.Consumer<byte[]> afterArchive =
        archive -> {
          if (workspaceOutputs != null && archives != null && archive != null) {
            workspaceOutputs.syncFromArchive(
                lease, session.getRun().id(), archives.unpack(archive));
          }
        };
    java.util.function.Consumer<SandboxCommand> onCommand =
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
    return harness(model, state, toolkit, execution, lease, session, active, snapshot, List.of());
  }

  public HarnessAgent harness(
      Model model,
      AgentStateStore state,
      Toolkit toolkit,
      TaskExecutionMiddleware execution,
      RunLease lease,
      DemandSandbox session,
      BooleanSupplier active,
      CapabilitySnapshot snapshot,
      List<AgentSkillRepository> skillRepositories) {
    WorkspaceSandboxTools effectiveWorkspaceTools = workspaceTools;
    if (effectiveWorkspaceTools == null
        && (snapshot.toolNames().contains(AgentTool.PUBLISH_WORKSPACE_OUTPUT.getCode())
            || snapshot.toolNames().contains(AgentTool.SYNC_MATERIALS_TO_SANDBOX.getCode())
            || snapshot.toolNames().contains(AgentTool.INSPECT_SANDBOX_IMAGE.getCode()))) {
      effectiveWorkspaceTools =
          new WorkspaceSandboxTools(
              workspaceOutputs, workspace, reactor.core.scheduler.Schedulers.boundedElastic());
    }
    if (effectiveWorkspaceTools != null) {
      effectiveWorkspaceTools.attach(toolkit, lease, session, active, snapshot.toolNames());
    }
    java.util.function.Consumer<io.agentscope.core.tool.ToolCallParam> beforeMutation =
        call -> {
          if (!active.getAsBoolean()) {
            throw new CancellationException();
          }
          if (AgentTool.EXECUTE.getCode().equals(call.getToolUseBlock().getName())) {
            session
                .current()
                .ifPresent(
                    current -> {
                      try {
                        workspace.syncMaterials(
                            lease, current.sandbox(), session.projectedMaterialIds(), null);
                      } catch (Exception ignored) {
                        /* 增量材料同步失败不阻断已授权命令执行。 */
                      }
                    });
          } else {
            checkpoint(lease, session.session(), "after:" + call.getToolUseBlock().getId(), true);
          }
        };
    List<AgentSkillRepository> repositories =
        skillRepositories == null ? List.of() : List.copyOf(skillRepositories);
    return HarnessFactory.sandboxAgent(
        model, state, toolkit, execution, session, beforeMutation, repositories, snapshot);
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
