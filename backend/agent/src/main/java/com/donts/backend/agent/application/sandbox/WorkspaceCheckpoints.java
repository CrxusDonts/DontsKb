package com.donts.backend.agent.application.sandbox;

import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.sandbox.dto.*;
import com.donts.backend.agent.application.sandbox.port.*;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.asset.api.*;
import com.donts.backend.asset.api.placement.*;
import com.donts.backend.common.error.*;
import java.nio.charset.StandardCharsets;
import java.time.*;
import java.util.*;
import java.util.function.Supplier;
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

  /** 命令前置检查点操作前缀（用于拒绝旧版命令前快照冒充完成后状态）。 */
  private static final String BEFORE_OPERATION_PREFIX = "before:";

  /** 命令后置检查点操作前缀。 */
  private static final String AFTER_OPERATION_PREFIX = "after:";

  /**
   * 产品围栏事务。
   */
  private final TaskFence fence;

  /**
   * 受控沙箱事件存储。
   */
  private final ExecutionHistoryStore history;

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

  /** 远端稳定指纹匹配时不生成新归档；旧记录与不匹配时调用 snapshot 正常保存。 */
  public CheckpointView saveBeforeWithFingerprint(
      RunLease lease,
      String runId,
      String operation,
      String fingerprint,
      Supplier<byte[]> snapshot) {
    return saveWithFingerprint(lease, runId, operation, fingerprint, snapshot);
  }

  /** 指纹命中同实例最近有效检查点时仅新增逻辑元数据并复用原对象，不重复打包或下载。 */
  public CheckpointView saveWithFingerprint(
      RunLease lease,
      String runId,
      String operation,
      String fingerprint,
      Supplier<byte[]> snapshot) {
    if (fingerprint == null || !fingerprint.matches("[0-9a-f]{64}")) {
      return save(lease, runId, operation, snapshot.get());
    }
    String activeCallId = activeCallIdFor(operation);
    Optional<CheckpointView> candidate =
        fence.fenced(lease, () -> reusable(lease, runId, activeCallId));
    if (candidate.isEmpty() || !fingerprint.equals(candidate.get().contentFingerprint())) {
      return save(lease, runId, operation, snapshot.get());
    }
    CheckpointView prior = candidate.get();
    Optional<CheckpointView> reused =
        fence.fenced(lease, () -> reuse(lease, runId, operation, prior, activeCallId));
    return reused.orElseGet(() -> save(lease, runId, operation, snapshot.get()));
  }

  private static String activeCallIdFor(String operation) {
    if (operation != null
        && operation.startsWith(AFTER_OPERATION_PREFIX)
        && operation.length() > AFTER_OPERATION_PREFIX.length()) {
      return operation.substring(AFTER_OPERATION_PREFIX.length());
    }
    return null;
  }

  private Optional<CheckpointView> reusable(RunLease lease, String runId, String activeCallId) {
    bound(lease, runId);
    for (SandboxCommand cmd : commands.run(lease.ownerId(), runId)) {
      if (activeCallId != null && activeCallId.equals(cmd.callId())) {
        continue;
      }
      if (cmd.exitCode() == null
          || !Set.of(SandboxCommandState.SUCCEEDED.getCode(), SandboxCommandState.FAILED.getCode())
              .contains(cmd.state())) {
        return Optional.empty();
      }
    }
    return store
        .latest(lease.ownerId(), lease.taskId(), lease.goalRevision())
        .filter(
            view ->
                CheckpointState.SAVED.getCode().equals(view.state())
                    && Objects.equals(view.sandboxRunId(), runId)
                    && view.temporaryObjectId() != null
                    && view.expiresAt().isAfter(clock.instant()));
  }

  private Optional<CheckpointView> reuse(
      RunLease lease, String runId, String operation, CheckpointView prior, String activeCallId) {
    Optional<CheckpointView> live = reusable(lease, runId, activeCallId);
    if (live.isEmpty()
        || !live.get().id().equals(prior.id())
        || !live.get().expiresAt().equals(prior.expiresAt())) {
      return Optional.empty();
    }
    CheckpointView reserved =
        reserve(lease, runId, operation, prior.sha256(), prior.size(), prior.contentFingerprint());
    if (CheckpointState.SAVED.getCode().equals(reserved.state())) {
      return Optional.of(reserved);
    }
    CheckpointView saved =
        reserved.toBuilder()
            .temporaryObjectId(prior.temporaryObjectId())
            .expiresAt(prior.expiresAt())
            .state(CheckpointState.SAVED.getCode())
            .build();
    store.save(saved);
    SandboxRun run = bound(lease, runId);
    SandboxRun next = run.toBuilder().checkpointId(saved.id()).revision(run.revision() + 1).build();
    if (!sandboxes.save(next, run.revision())) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    SandboxEventView event =
        SandboxEventView.builder()
            .kind(SandboxEventKind.CHECKPOINT)
            .checkpointId(saved.id())
            .build();
    history.sandboxEvent(lease, event);
    return Optional.of(saved);
  }

  public CheckpointView save(RunLease lease, String runId, String operation, byte[] bytes) {
    String fingerprint = WorkspaceFingerprint.of(archives.unpack(bytes));
    String digest = ContentDigests.sha256(bytes);
    CheckpointView reserved =
        fence.fenced(
            lease, () -> reserve(lease, runId, operation, digest, bytes.length, fingerprint));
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
    return fence.fenced(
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
              SandboxEventView.builder()
                  .kind(SandboxEventKind.CHECKPOINT)
                  .checkpointId(saved.id())
                  .build();
          history.sandboxEvent(lease, event);
          return saved;
        });
  }

  private CheckpointView reserve(
      RunLease lease,
      String runId,
      String operation,
      String digest,
      long size,
      String fingerprint) {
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
            .contentFingerprint(fingerprint)
            .size(size)
            .state(CheckpointState.PREPARING.getCode())
            .createdAt(clock.instant())
            .expiresAt(clock.instant().plus(Duration.ofDays(7)))
            .build();
    store.insert(pending);
    return pending;
  }

  public void requireCommandCheckpoint(RunLease lease, String callId) {
    fence.fenced(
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
      RunLease lease, SandboxCommand command, CheckpointView latest) {
    if (!CheckpointState.SAVED.getCode().equals(latest.state())
        || latest.goalRevision() != lease.goalRevision()
        || latest.expiresAt() == null
        || !latest.expiresAt().isAfter(clock.instant())
        || latest.createdAt() == null
        || (latest.operationId() != null
            && latest.operationId().startsWith(BEFORE_OPERATION_PREFIX))) {
      throw new SandboxFailure(SandboxFailureCode.WORKSPACE_CHECKPOINT_UNAVAILABLE);
    }
    Optional<CheckpointView> explicitAfter =
        store.operation(lease.ownerId(), lease.taskId(), AFTER_OPERATION_PREFIX + command.callId());
    if (explicitAfter.isPresent()) {
      CheckpointView after = explicitAfter.get();
      if (!CheckpointState.SAVED.getCode().equals(after.state())
          || after.goalRevision() != lease.goalRevision()
          || !after.expiresAt().isAfter(clock.instant())
          || !Objects.equals(after.templateId(), latest.templateId())
          || after.createdAt() == null
          || after.createdAt().isAfter(latest.createdAt())
          || (after.createdAt().equals(latest.createdAt()) && !after.id().equals(latest.id()))) {
        throw new SandboxFailure(SandboxFailureCode.WORKSPACE_CHECKPOINT_UNAVAILABLE);
      }
      return;
    }
    // 回合级 Checkpoint 模型：无需逐命令 after:<callId>，只要存在命令完成时刻之后保存的检查点即可安全恢复。
    if (command.finishedAt() != null && latest.createdAt().isBefore(command.finishedAt())) {
      throw new SandboxFailure(SandboxFailureCode.WORKSPACE_CHECKPOINT_UNAVAILABLE);
    }
  }

  private void requireCommandCheckpoint(RunLease lease, String callId, CheckpointView latest) {
    SandboxCommand synthetic = SandboxCommand.builder().callId(callId).build();
    requireCommandCheckpoint(lease, synthetic, latest);
  }

  private Optional<CheckpointView> recoverable(RunLease lease) {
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
            command,
            latest.orElseThrow(
                () -> new SandboxFailure(SandboxFailureCode.WORKSPACE_CHECKPOINT_UNAVAILABLE)));
      }
      if (page.size() < 80) {
        return latest;
      }
    }
  }

  /**
   * 对完整归档中经校验的实际文件内容计算指纹。
   *
   * @param archive 受限归档
   * @return 内容指纹
   */
  public String fingerprintArchive(byte[] archive) {
    return WorkspaceFingerprint.of(archives.unpack(archive));
  }

  /**
   * 按当前围栏拒绝未核实命令和缺失后快照。
   *
   * @param lease 当前执行租约
   */
  public void assertRecoverySafe(RunLease lease) {
    fence.fenced(lease, () -> recoverable(lease));
  }

  /** 为开启出网权限的沙箱准备短时只读预签名工作区归档恢复目标。 */
  public Optional<ArchiveRestoreTarget> preparePresignedRestore(RunLease lease) {
    Optional<CheckpointView> resolved = resolveRestorableCheckpoint(lease);
    if (resolved.isEmpty()) {
      return Optional.empty();
    }
    CheckpointView view = resolved.get();
    if (view.temporaryObjectId() == null
        || view.size() <= 0
        || view.size() > 6_291_456L
        || view.sha256() == null
        || view.sha256().isBlank()) {
      return Optional.empty();
    }
    Optional<AssetApi.PresignedDownload> presigned;
    try {
      presigned =
          maintenance()
              .presignTemporaryRead(
                  lease.ownerId(), view.temporaryObjectId(), Duration.ofSeconds(60));
    } catch (BusinessException unavailable) {
      if (unavailable.getCode() == ErrorCode.NOT_FOUND) {
        throw new SandboxFailure(SandboxFailureCode.WORKSPACE_CHECKPOINT_UNAVAILABLE);
      }
      throw unavailable;
    }
    if (presigned.isEmpty()) {
      return Optional.empty();
    }
    AssetApi.PresignedDownload download = presigned.get();
    if (download.size() != view.size() || !download.sha256().equalsIgnoreCase(view.sha256())) {
      throw new SandboxFailure(SandboxFailureCode.WORKSPACE_CHECKPOINT_INVALID);
    }
    return Optional.of(new ArchiveRestoreTarget(download.url(), view.size(), view.sha256()));
  }

  public Optional<List<WorkspaceFile>> restore(RunLease lease) {
    Optional<CheckpointView> resolved = resolveRestorableCheckpoint(lease);
    if (resolved.isEmpty()) {
      return Optional.empty();
    }
    CheckpointView view = resolved.get();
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
    if (bytes.length != view.size() || !ContentDigests.sha256(bytes).equals(view.sha256())) {
      throw new SandboxFailure(SandboxFailureCode.WORKSPACE_CHECKPOINT_INVALID);
    }
    return Optional.of(archives.unpack(bytes));
  }

  private Optional<CheckpointView> resolveRestorableCheckpoint(RunLease lease) {
    Optional<CheckpointView> latest = fence.fenced(lease, () -> recoverable(lease));
    if (latest.isEmpty()) {
      return Optional.empty();
    }
    CheckpointView view = latest.get();
    if (!CheckpointState.SAVED.getCode().equals(view.state())
        || !view.expiresAt().isAfter(clock.instant())) {
      throw new SandboxFailure(SandboxFailureCode.WORKSPACE_CHECKPOINT_EXPIRED);
    }
    if (!Objects.equals(view.templateId(), sandboxes.template(lease.ownerId(), lease.taskId()))) {
      throw new SandboxFailure(SandboxFailureCode.WORKSPACE_CHECKPOINT_INVALID);
    }
    return Optional.of(view);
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

  private SandboxRun bound(RunLease lease, String id) {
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
