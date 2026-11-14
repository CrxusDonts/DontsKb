package com.donts.backend.agent.application.sandbox;

import com.donts.backend.agent.application.codeartifact.CodeArtifacts;
import com.donts.backend.agent.application.sandbox.dto.*;
import com.donts.backend.agent.application.sandbox.port.*;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.FencedExecutionHistory;
import com.donts.backend.asset.api.*;
import com.donts.backend.asset.api.placement.*;
import com.donts.backend.common.error.*;
import java.nio.charset.StandardCharsets;
import java.time.*;
import java.util.*;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Service;

/**
 * S3检查点准备与fenced发布分离；未知上传沿原操作核实，失败不宣称可恢复。
 */
@Service
@Slf4j
@RequiredArgsConstructor
public class WorkspaceCheckpoints {
  /**
   * 归档临时对象文件名。
   */
  private static final String ARCHIVE_FILE_NAME = "workspace.tar";

  /**
   * 归档临时对象 MIME 类型。
   */
  private static final String ARCHIVE_MEDIA_TYPE = "application/x-tar";

  /**
   * 产品围栏事务。
   */
  private final FencedExecutionHistory tasks;

  /**
   * 本次执行绑定。
   */
  private final SandboxStore sandboxes;

  /**
   * 检查点元数据。
   */
  private final CheckpointStore store;

  /**
   * 专用临时对象边界。
   */
  private final ObjectProvider<AssetMaintenanceApi> assets;

  /**
   * 完整解包前校验。
   */
  private final WorkspaceArchives archives;

  /**
   * 七天期限时钟。
   */
  private final Clock clock;

  /** 命令回执必须有可恢复的后快照。 */
  private final SandboxCommandStore commands;

  public CheckpointView save(ExecutionLease lease, String runId, String operation, byte[] bytes) {
    archives.unpack(bytes);
    String digest = CodeArtifacts.hash(bytes);
    CheckpointView reserved =
        tasks.fenced(lease, () -> reserve(lease, runId, operation, digest, bytes.length));
    if (CheckpointState.SAVED.getCode().equals(reserved.state())) {
      return reserved;
    }
    TaskFilePlacement placement =
        new TaskFilePlacement(
            lease.conversationId(),
            lease.taskId(),
            TaskFileArea.SNAPSHOTS,
            reserved.id(),
            ARCHIVE_FILE_NAME);
    TemporaryAssetView temporary =
        maintenance()
            .putTemporary(
                lease.ownerId(),
                reserved.id(),
                placement,
                ARCHIVE_FILE_NAME,
                ARCHIVE_MEDIA_TYPE,
                bytes);
    if (!TemporaryAssetState.STORED.getCode().equals(temporary.state())
        || !temporary.sha256().equals(digest)) {
      throw new SandboxFailure(SandboxFailureCode.WORKSPACE_CHECKPOINT_EXPIRED);
    }
    CheckpointView received =
        reserved.toBuilder()
            .temporaryObjectId(temporary.id())
            .expiresAt(temporary.expiresAt())
            .build();
    store.save(received);
    return tasks.fenced(
        lease,
        () -> {
          SandboxRun run = bound(lease, runId);
          CheckpointView saved =
              received.toBuilder().state(CheckpointState.SAVED.getCode()).build();
          store.save(saved);
          SandboxRun next =
              run.toBuilder().checkpointId(saved.id()).revision(run.revision() + 1).build();
          if (!sandboxes.save(next, run.revision())) {
            throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
          }
          SandboxEventView event =
              new SandboxEventView(SandboxEventKind.CHECKPOINT, null, null, saved.id(), null);
          tasks.sandboxEvent(lease, event);
          return saved;
        });
  }

  private CheckpointView reserve(
      ExecutionLease lease, String runId, String operation, String digest, long size) {
    SandboxRun run = bound(lease, runId);
    Optional<CheckpointView> duplicate =
        store.operation(lease.ownerId(), lease.taskId(), operation);
    if (duplicate.isPresent()) {
      CheckpointView saved = duplicate.get();
      if (!saved.sha256().equals(digest)
          || saved.goalRevision() != lease.goalRevision()
          || !saved.sandboxRunId().equals(runId)) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      return saved;
    }
    CheckpointView pending =
        CheckpointView.builder()
            .id(UUID.randomUUID().toString())
            .ownerId(lease.ownerId())
            .taskId(lease.taskId())
            .sandboxRunId(runId)
            .agentRunId(lease.runId())
            .goalRevision(lease.goalRevision())
            .fencing(lease.fencing())
            .templateId(run.templateId())
            .operationId(operation)
            .sha256(digest)
            .size(size)
            .state(CheckpointState.PREPARING.getCode())
            .createdAt(clock.instant())
            .expiresAt(clock.instant().plus(Duration.ofDays(7)))
            .build();
    store.insert(pending);
    return pending;
  }

  public void requireCommandCheckpoint(ExecutionLease lease, String callId) {
    tasks.fenced(
        lease,
        () -> {
          CheckpointView latest =
              store
                  .latest(lease.ownerId(), lease.taskId(), lease.goalRevision())
                  .orElseThrow(
                      () ->
                          new SandboxFailure(SandboxFailureCode.WORKSPACE_CHECKPOINT_UNAVAILABLE));
          requireCommandCheckpoint(lease, callId, latest);
          return null;
        });
  }

  private void requireCommandCheckpoint(
      ExecutionLease lease, String callId, CheckpointView latest) {
    CheckpointView after =
        store
            .operation(lease.ownerId(), lease.taskId(), "after:" + callId)
            .orElseThrow(
                () -> new SandboxFailure(SandboxFailureCode.WORKSPACE_CHECKPOINT_UNAVAILABLE));
    if (!CheckpointState.SAVED.getCode().equals(after.state())
        || !CheckpointState.SAVED.getCode().equals(latest.state())
        || after.goalRevision() != lease.goalRevision()
        || !after.expiresAt().isAfter(clock.instant())
        || !latest.expiresAt().isAfter(clock.instant())
        || !Objects.equals(after.templateId(), latest.templateId())
        || after.createdAt() == null
        || latest.createdAt() == null
        || after.createdAt().isAfter(latest.createdAt())
        || (after.createdAt().equals(latest.createdAt()) && !after.id().equals(latest.id()))) {
      throw new SandboxFailure(SandboxFailureCode.WORKSPACE_CHECKPOINT_UNAVAILABLE);
    }
  }

  private Optional<CheckpointView> recoverable(ExecutionLease lease) {
    Optional<CheckpointView> latest =
        store.latest(lease.ownerId(), lease.taskId(), lease.goalRevision());
    for (int offset = 0; ; offset = Math.addExact(offset, 80)) {
      List<SandboxCommand> page =
          commands.goal(lease.ownerId(), lease.taskId(), lease.goalRevision(), offset);
      for (SandboxCommand command : page) {
        if (command.exitCode() == null
            || !Set.of(
                    SandboxCommandState.SUCCEEDED.getCode(), SandboxCommandState.FAILED.getCode())
                .contains(command.state())) {
          throw new SandboxFailure(SandboxFailureCode.SANDBOX_COMMAND_UNKNOWN);
        }
        requireCommandCheckpoint(
            lease,
            command.callId(),
            latest.orElseThrow(
                () -> new SandboxFailure(SandboxFailureCode.WORKSPACE_CHECKPOINT_UNAVAILABLE)));
      }
      if (page.size() < 80) {
        return latest;
      }
    }
  }

  public Optional<List<WorkspaceFile>> restore(ExecutionLease lease) {
    Optional<CheckpointView> latest = tasks.fenced(lease, () -> recoverable(lease));
    if (latest.isEmpty()) {
      return Optional.empty();
    }
    CheckpointView view = latest.get();
    if (!CheckpointState.SAVED.getCode().equals(view.state())
        || !view.expiresAt().isAfter(clock.instant())) {
      throw new SandboxFailure(SandboxFailureCode.WORKSPACE_CHECKPOINT_EXPIRED);
    }
    if (!Objects.equals(view.templateId(), sandboxes.template(lease.ownerId(), lease.taskId()))) {
      throw new SandboxFailure(SandboxFailureCode.CODE_TEMPLATE_MISMATCH);
    }
    AssetApi.AssetDownload data;
    try {
      data = maintenance().readTemporary(lease.ownerId(), view.temporaryObjectId());
    } catch (BusinessException unavailable) {
      if (unavailable.getCode() == ErrorCode.NOT_FOUND) {
        throw new SandboxFailure(SandboxFailureCode.WORKSPACE_CHECKPOINT_UNAVAILABLE);
      }
      throw unavailable;
    }
    byte[] bytes = data.bytes();
    if (bytes.length != view.size() || !CodeArtifacts.hash(bytes).equals(view.sha256())) {
      throw new SandboxFailure(SandboxFailureCode.WORKSPACE_CHECKPOINT_INVALID);
    }
    return Optional.of(archives.unpack(bytes));
  }

  public void expireDue() {
    if (assets.getIfAvailable() == null) {
      return;
    }
    maintenance().expireDue();
    for (CheckpointView view : store.expired()) {
      if (!store.claimExpiration(view)) {
        continue;
      }
      try {
        expire(view);
      } catch (RuntimeException unavailable) {
        store.deferExpiration(view);
        log.warn("Workspace checkpoint expiration deferred: {}", view.id());
      }
    }
  }

  private void expire(CheckpointView view) {
    String temporaryId = view.temporaryObjectId();
    if (temporaryId == null) {
      temporaryId =
          maintenance()
              .recoverTemporary(view.ownerId(), view.id())
              .map(TemporaryAssetView::id)
              .orElse(null);
    }
    if (temporaryId != null) {
      String operation =
          UUID.nameUUIDFromBytes(("expire:" + view.id()).getBytes(StandardCharsets.UTF_8))
              .toString();
      maintenance().expireTemporary(view.ownerId(), operation, temporaryId);
    }
    CheckpointView expired = view.toBuilder().state(CheckpointState.EXPIRED.getCode()).build();
    store.save(expired);
  }

  private AssetMaintenanceApi maintenance() {
    AssetMaintenanceApi api = assets.getIfAvailable();
    if (api == null) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    return api;
  }

  private SandboxRun bound(ExecutionLease lease, String id) {
    SandboxRun run =
        sandboxes
            .find(lease.ownerId(), id)
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    if (!run.agentRunId().equals(lease.runId())
        || run.goalRevision() != lease.goalRevision()
        || run.fencing() != lease.fencing()
        || !SandboxRunStatus.RUNNING.getCode().equals(run.status())) {
      throw new BusinessException(ErrorCode.AGENT_LEASE_LOST);
    }
    return run;
  }
}
