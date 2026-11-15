package com.donts.backend.agent.infrastructure.engine.sandbox;

import com.donts.backend.agent.application.codeartifact.CodeArtifacts;
import com.donts.backend.agent.application.codeskill.dto.CodeSkillView;
import com.donts.backend.agent.application.sandbox.*;
import com.donts.backend.agent.application.sandbox.dto.*;
import com.donts.backend.agent.application.task.dto.CapabilitySnapshot;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.domain.task.model.TaskKind;
import com.donts.backend.agent.infrastructure.engine.AgentTool;
import com.donts.backend.agent.infrastructure.engine.HarnessFactory;
import com.donts.backend.agent.infrastructure.engine.TaskExecutionMiddleware;
import com.donts.backend.agent.infrastructure.sandbox.*;
import com.donts.backend.agent.infrastructure.sandbox.workspace.SandboxSkills;
import com.donts.backend.agent.infrastructure.sandbox.workspace.WorkspaceFiles;
import com.donts.backend.common.error.*;
import io.agentscope.core.model.Model;
import io.agentscope.core.skill.repository.AgentSkillRepository;
import io.agentscope.core.state.AgentStateStore;
import io.agentscope.core.tool.Toolkit;
import io.agentscope.harness.agent.HarnessAgent;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.CancellationException;
import java.util.function.BooleanSupplier;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

/**
 * 单任务沙箱装配与checkpoint时机；框架状态、业务回执和远端生命周期独立。
 */
@Component
@RequiredArgsConstructor
public class SandboxExecution {
  /**
   * 受控正式SDK桥接。
   */
  private final E2bSessionBridge bridge;

  /**
   * 输入与不可变作品投影。
   */
  private final WorkspaceFiles workspace;

  /**
   * 只有正式保存才可恢复。
   */
  private final WorkspaceCheckpoints checkpoints;

  /**
   * 沙箱任务的四个产品工具。
   */
  private final CodeArtifactTools tools;

  /**
   * 产品交付完成判定。
   */
  private final CodeArtifacts code;

  /**
   * 生命周期与安全归档失败事实。
   */
  private final SandboxRuns runs;

  /**
   * 固定个人技能的只读投影与撤销检查。
   */
  private final SandboxSkills skills;

  /**
   * 七天运行事实存证。
   */
  private final SandboxRunArchives runArchives;

  public DemandSandbox demand(ExecutionLease lease) {
    List<CodeSkillView> frozen = skills.freeze(lease);
    DemandSandbox demand =
        new DemandSandbox(
            () -> open(lease, frozen), skills.repository(lease, frozen), workspace.inputs(lease));
    demand.configureRecovery(session -> recover(lease, session));
    return demand;
  }

  public DemandSandbox demand(ExecutionLease lease, CapabilitySnapshot snapshot) {
    List<CodeSkillView> frozen = snapshot.skills();
    AgentSkillRepository repository = frozen.isEmpty() ? null : skills.repository(lease, frozen);
    DemandSandbox demand =
        new DemandSandbox(() -> open(lease, frozen), repository, snapshot.executionInputs());
    demand.configureRecovery(session -> recover(lease, session));
    return demand;
  }

  private void recover(ExecutionLease lease, E2bRunSession session) {
    try {
      session
          .sandbox()
          .checkpointForRecovery("renewal-recovery:" + lease.runId() + ":" + session.getRun().id());
      runs.authorize(lease, session.getRun().id());
      session.close();
      if (!com.donts.backend.agent.application.sandbox.dto.SandboxRunStatus.CLOSED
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

  public E2bRunSession open(ExecutionLease lease) {
    return open(lease, skills.freeze(lease));
  }

  private E2bRunSession open(ExecutionLease lease, List<CodeSkillView> frozen) {
    if (lease.kind() != TaskKind.AGENT) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    E2bRunSession session = bridge.open(lease);
    try {
      Optional<List<WorkspaceFile>> restored = checkpoints.restore(lease);
      workspace.importInputs(lease, session.sandbox());
      skills.project(lease, session, frozen);
      if (restored.isPresent()) {
        for (WorkspaceFile file : restored.get()) {
          session.sandbox().uploadFile(file.relativePath(), file.bytes());
        }
      } else {
        workspace.importReuse(lease, session.sandbox());
      }
      session.sandbox().bindCheckpoints(checkpoints);
      return session;
    } catch (Exception failure) {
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

  public HarnessAgent harness(
      Model model,
      AgentStateStore state,
      Toolkit toolkit,
      TaskExecutionMiddleware execution,
      ExecutionLease lease,
      DemandSandbox session,
      BooleanSupplier active,
      CapabilitySnapshot snapshot) {
    java.util.function.Consumer<io.agentscope.core.tool.ToolCallParam> afterLoad =
        call ->
            checkpoint(lease, session.session(), "after:" + call.getToolUseBlock().getId(), true);
    Toolkit attached = tools.attachV2(toolkit, lease, session, active, afterLoad);
    AssetArtifactDeliveryTarget target = new AssetArtifactDeliveryTarget(code, lease);
    AgentSkillRepository repository = session.getSkills();
    java.util.function.Consumer<io.agentscope.core.tool.ToolCallParam> beforeMutation =
        call -> {
          if (!active.getAsBoolean()) {
            throw new CancellationException();
          }
          if (!AgentTool.EXECUTE.getCode().equals(call.getToolUseBlock().getName())) {
            checkpoint(lease, session.session(), "after:" + call.getToolUseBlock().getId(), true);
          }
        };
    List<AgentSkillRepository> repositories = repository == null ? List.of() : List.of(repository);
    return HarnessFactory.sandboxAgent(
        model,
        state,
        attached,
        execution,
        session,
        target,
        beforeMutation,
        repositories,
        snapshot.toolNames(),
        snapshot.askToolNames());
  }

  public void authorize(ExecutionLease lease, DemandSandbox session) {
    session.throwIfFailed();
    session
        .current()
        .ifPresent(
            current -> {
              skills.authorize(lease, current);
              runs.authorize(lease, current.getRun().id());
            });
  }

  public void requireSettled(ExecutionLease lease) {
    code.requireSettled(lease);
  }

  public void finish(ExecutionLease lease, DemandSandbox session) {
    session.current().ifPresent(current -> finishStarted(lease, current));
  }

  private void finishStarted(ExecutionLease lease, E2bRunSession session) {
    try {
      runArchives.save(lease, session.getRun().id());
    } catch (RuntimeException unavailable) {
      runs.checkpointFailed(lease.ownerId(), session.getRun().id());
    }
    checkpoint(lease, session, "pause:" + lease.runId(), false);
  }

  private void checkpoint(
      ExecutionLease lease, E2bRunSession session, String operation, boolean required) {
    try {
      checkpoints.save(lease, session.getRun().id(), operation, session.sandbox().checkpoint());
    } catch (BusinessException denied) {
      if (Set.of(
              ErrorCode.AGENT_LEASE_LOST,
              ErrorCode.UNAUTHENTICATED,
              ErrorCode.AGENT_BUDGET_EXHAUSTED)
          .contains(denied.getCode())) {
        throw denied;
      }
      runs.checkpointFailed(lease.ownerId(), session.getRun().id());
      if (required) {
        throw new SandboxFailure(SandboxFailureCode.WORKSPACE_CHECKPOINT_FAILED);
      }
    } catch (Exception failed) {
      runs.checkpointFailed(lease.ownerId(), session.getRun().id());
      session.sandbox().recordFatal(failed);
      session.sandbox().throwIfFailed();
      if (required) {
        throw new SandboxFailure(SandboxFailureCode.WORKSPACE_CHECKPOINT_FAILED);
      }
    }
  }
}
