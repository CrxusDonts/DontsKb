package com.donts.backend.agent.infrastructure.sandbox;

import com.donts.backend.agent.application.sandbox.SandboxCommands;
import com.donts.backend.agent.application.sandbox.SandboxRuns;
import com.donts.backend.agent.application.sandbox.dto.*;
import com.donts.backend.agent.application.sandbox.port.SandboxStore;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.infrastructure.sandbox.e2b.E2bExecutionSession;
import com.donts.backend.agent.infrastructure.sandbox.e2b.E2bRuntime;
import com.donts.backend.agent.infrastructure.sandbox.shared.SandboxSessionSpec;
import io.agentscope.harness.agent.sandbox.*;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

/**
 * 只接正式2.0.4 SDK，创建单次派发，connect严禁SDK重建。
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class E2bSessionBridge {
  /**
   * 后端固定配置。
   */
  private final E2bRuntime runtime;

  /**
   * 产品授权与运行账本。
   */
  private final SandboxRuns runs;

  /**
   * 任务冻结上下文。
   */
  private final SandboxStore store;

  /**
   * 加密和解密完整 SDK 状态。
   */
  private final SandboxStateVault vault;

  /**
   * 执行派发与精确回放。
   */
  private final SandboxCommands commands;

  public E2bRunSession open(ExecutionLease lease) {
    SandboxRun run = runs.begin(lease);
    boolean create = SandboxRunStatus.CREATING.getCode().equals(run.status());
    if (create && !runs.dispatching(lease, run.id())) {
      throw new SandboxFailure(SandboxFailureCode.SANDBOX_CREATION_UNKNOWN);
    }
    if (!create && !SandboxRunStatus.RUNNING.getCode().equals(run.status())) {
      throw new SandboxFailure(SandboxFailureCode.SANDBOX_CREATION_UNKNOWN);
    }
    boolean firstHandoff = run.reusedFromRunId() != null;
    String decryptRunId = firstHandoff ? run.reusedFromRunId() : run.id();
    E2bExecutionSession session = null;
    try {
      SandboxSessionSpec spec =
          SandboxSessionSpec.builder()
              .ownerId(run.ownerId())
              .credentialVersion(run.credentialVersion())
              .operationId(run.operationId())
              .templateId(run.templateId())
              .deadline(run.taskDeadline() == null ? run.deadline() : run.taskDeadline())
              .mayCreate(create)
              .serializedState(
                  create ? null : vault.open(run.ownerId(), decryptRunId, run.sealedState()))
              .allowInternet(run.allowInternet())
              .build();
      session = runtime.prepare(spec);
      session.start();
      String sealed = vault.seal(run.ownerId(), run.id(), session.serializeState());
      runs.confirmedConnection(
          lease, run.id(), session.remoteId(), sealed, session.verifiedEndAt());
      SandboxRun saved;
      runs.running(lease, run.id());
      Sandbox admin = session.projector();
      if (firstHandoff) {
        ExecResult reset =
            admin.exec(
                null,
                "rm -rf /home/user/workspace/inputs && install -d -o root -g root -m 0555 /home/user/workspace/inputs",
                15);
        if (!reset.ok()) {
          throw new SandboxFailure(SandboxFailureCode.WORKSPACE_PROJECTION_INVALID);
        }
      }
      saved =
          runs.confirmedConnection(
              lease, run.id(), session.remoteId(), sealed, session.verifiedEndAt());
      E2bWorkspaceFiles files =
          new E2bWorkspaceFiles(session.getSandbox(), session.files(6291456), admin);
      FencedSandbox fenced =
          new FencedSandbox(session.getSandbox(), lease, saved, runs, files, commands);
      E2bRunSession result = new E2bRunSession(fenced, saved, runs, session, firstHandoff);
      result.startRenewal(lease);
      return result;
    } catch (Exception failed) {
      log.warn(
          "E2B session open failed: taskId={}, sandboxRunId={}, cause={}",
          lease.taskId(),
          run.id(),
          failed.getClass().getSimpleName());
      try {
        if (session != null && session.remoteId() != null) {
          runs.created(run, session.remoteId(), null);
        }
      } finally {
        if (session != null) {
          session.close(
              () ->
                  runs.requestClose(
                      run.ownerId(),
                      run.id(),
                      SandboxFailureCode.SANDBOX_START_UNCONFIRMED.getCode()));
        } else {
          runs.requestClose(
              run.ownerId(), run.id(), SandboxFailureCode.SANDBOX_START_UNCONFIRMED.getCode());
        }
      }
      throw new SandboxFailure(SandboxFailureCode.SANDBOX_START_UNCONFIRMED);
    }
  }
}
