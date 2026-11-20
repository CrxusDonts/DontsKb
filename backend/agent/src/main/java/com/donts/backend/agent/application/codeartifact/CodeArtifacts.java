package com.donts.backend.agent.application.codeartifact;

import com.donts.backend.agent.application.codeartifact.dto.*;
import com.donts.backend.agent.application.codeartifact.port.CodeArtifactStore;
import com.donts.backend.agent.application.sandbox.dto.SandboxEventKind;
import com.donts.backend.agent.application.sandbox.dto.SandboxEventView;
import com.donts.backend.agent.application.sandbox.dto.SandboxExecutionStatus;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailure;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailureCode;
import com.donts.backend.agent.application.sandbox.dto.SandboxRun;
import com.donts.backend.agent.application.sandbox.dto.SandboxRunStatus;
import com.donts.backend.agent.application.sandbox.port.SandboxStore;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.port.FencedExecutionHistory;
import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.asset.api.AssetUploadApi;
import com.donts.backend.asset.api.placement.ArtifactFilePlacement;
import com.donts.backend.common.error.*;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.identity.api.ExecutionIdentity;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.time.Clock;
import java.util.*;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;

/**
 * 预留作品版本并发布；上传文件本身不等于发布。
 */
@Service
@RequiredArgsConstructor
public class CodeArtifacts {
  /**
   * 作品摘要使用的标准哈希算法。
   */
  private static final String SHA_256 = "SHA-256";

  /**
   * 提交前尚未结清的沙箱执行状态集合。
   */
  private static final Set<String> UNSETTLED_EXECUTION_STATUSES =
      Set.of(
          SandboxExecutionStatus.UNKNOWN.getCode(), SandboxExecutionStatus.DISPATCHING.getCode());

  /**
   * 在有效任务租约下执行短事务。
   */
  private final FencedExecutionHistory tasks;

  /**
   * 校验沙箱运行和授权状态。
   */
  private final SandboxStore sandboxes;

  /**
   * 保存作品版本与发布操作记录。
   */
  private final CodeArtifactStore store;

  /**
   * 不可变附件写入口。
   */
  private final ObjectProvider<AssetUploadApi> uploads;

  /**
   * 可替换时钟。
   */
  private final Clock clock;

  /**
   * 正式保存前重验原设备会话，不只依赖之前的工具中间件。
   */
  private final ExecutionIdentity identity;

  public static String hash(byte[] bytes) {
    try {
      return HexFormat.of().formatHex(MessageDigest.getInstance(SHA_256).digest(bytes));
    } catch (NoSuchAlgorithmException impossible) {
      throw new IllegalStateException(impossible);
    }
  }

  public CodeArtifactVersion reserve(
      ExecutionLease lease, CodeArtifactManifest manifest, String operation, Integer baseVersion) {
    CodeArtifactManifest frozen = freeze(lease, manifest);
    if (operation == null
        || operation.isBlank()
        || operation.length() > 200
        || baseVersion != null && baseVersion < 0) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String hash =
        hash(
            JsonUtils.toCanonicalJson(
                    Map.of(
                        "manifest", frozen, "baseVersion", baseVersion == null ? 0 : baseVersion))
                .getBytes(StandardCharsets.UTF_8));
    return tasks.fenced(lease, () -> reserveLocked(lease, frozen, operation, baseVersion, hash));
  }

  private CodeArtifactManifest freeze(ExecutionLease lease, CodeArtifactManifest manifest) {
    String template = sandboxes.template(lease.ownerId(), lease.taskId());
    if (manifest.files().stream().anyMatch(f -> f.asset() != null)
        || manifest.templateId() != null && !manifest.templateId().equals(template)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return manifest.toBuilder().templateId(template).build();
  }

  private CodeArtifactVersion reserveLocked(
      ExecutionLease lease,
      CodeArtifactManifest manifest,
      String operation,
      Integer base,
      String hash) {
    authorize(lease);
    Optional<CodeArtifactVersion> duplicate =
        store.operation(lease.ownerId(), lease.taskId(), operation);
    if (duplicate.isPresent()) {
      if (!hash.equals(store.operationHash(lease.ownerId(), lease.taskId(), operation))) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      return duplicate.get();
    }
    Optional<CodeArtifactVersion> active =
        store.active(lease.ownerId(), lease.taskId(), lease.goalRevision());
    if (active.isPresent()) {
      if (!hash.equals(active.get().manifestHash())) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      store.bindOperation(lease.ownerId(), lease.taskId(), operation, hash, active.get().id());
      return active.get();
    }
    String artifact = manifest.artifactId();
    int baseline = base == null ? 0 : base;
    if (artifact == null) {
      if (baseline != 0) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      artifact = UUID.randomUUID().toString();
      store.create(new CodeArtifactHeader(artifact, lease.ownerId(), manifest.title(), 0, 0));
    } else {
      CodeArtifactHeader header =
          store
              .header(lease.ownerId(), artifact, true)
              .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
      if (base == null || baseline > header.latestVersion()) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
    }
    int version = store.allocate(lease.ownerId(), artifact);
    CodeArtifactVersion reserved =
        CodeArtifactVersion.builder()
            .id(UUID.randomUUID().toString())
            .ownerId(lease.ownerId())
            .taskId(lease.taskId())
            .conversationId(lease.conversationId())
            .runId(lease.runId())
            .goalRevision(lease.goalRevision())
            .artifactId(artifact)
            .version(version)
            .baseVersion(baseline)
            .manifest(manifest)
            .manifestHash(hash)
            .files(manifest.files())
            .state(CodeArtifactState.PREPARING.getCode())
            .executionStatus(SandboxExecutionStatus.NOT_RUN.getCode())
            .createdAt(clock.instant())
            .build();
    store.insert(reserved);
    store.bindOperation(lease.ownerId(), lease.taskId(), operation, hash, reserved.id());
    return reserved;
  }

  public CodeArtifactVersion get(String owner, CodeArtifactRef ref) {
    CodeArtifactVersion version =
        store.version(owner, ref).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    if (!CodeArtifactState.PUBLISHED.getCode().equals(version.state())) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    return version;
  }

  public AssetView receive(ExecutionLease lease, String draftId, String path, byte[] bytes) {
    if (bytes == null || bytes.length > 6291456) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    String digest = hash(bytes);
    CodeArtifactVersion draft = tasks.fenced(lease, () -> writable(lease, draftId));
    CodeArtifactFile file = declared(draft, path);
    if (file.expectedSha256() != null && !file.expectedSha256().equals(digest)) {
      throw new SandboxFailure(SandboxFailureCode.CODE_FILE_DIGEST_MISMATCH);
    }
    if (file.asset() != null) {
      if (!file.asset().sha256().equals(digest)) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      return file.asset();
    }
    budget(draft, path, bytes.length);
    String operation =
        UUID.nameUUIDFromBytes(
                (draft.id() + ":" + file.role().getCode() + ":" + file.relativePath())
                    .getBytes(StandardCharsets.UTF_8))
            .toString();
    ArtifactFilePlacement placement =
        new ArtifactFilePlacement(
            draft.artifactId(), draft.version(), file.role().area(), file.relativePath());
    String name = file.relativePath().substring(file.relativePath().lastIndexOf('/') + 1);
    AssetUploadApi uploader = uploads.getIfAvailable();
    if (uploader == null) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    AssetView uploaded =
        uploader.uploadOnce(lease.ownerId(), operation, placement, name, mediaType(name), bytes);
    return tasks.fenced(
        lease,
        () -> {
          CodeArtifactVersion current = writable(lease, draftId);
          CodeArtifactFile expected = declared(current, path);
          if (expected.asset() != null && !expected.asset().equals(uploaded)) {
            throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
          }
          budget(current, path, uploaded.size());
          CodeArtifactFile received = expected.received(uploaded);
          List<CodeArtifactFile> files =
              current.files().stream()
                  .map(f -> f.workspacePath().equals(path) ? received : f)
                  .toList();
          CodeArtifactVersion next = current.toBuilder().files(files).build();
          store.file(lease.ownerId(), draftId, received);
          store.save(next);
          return uploaded;
        });
  }

  public CodeArtifactReceipt commit(ExecutionLease lease, String draftId) {
    CodeArtifactReceipt receipt =
        tasks.fenced(
            lease,
            () -> {
              CodeArtifactVersion draft = owned(lease, draftId);
              if (CodeArtifactState.PUBLISHED.getCode().equals(draft.state())) {
                return draft.receipt();
              }
              if (!CodeArtifactState.PREPARING.getCode().equals(draft.state())
                  || draft.files().stream().anyMatch(f -> f.asset() == null)) {
                throw new SandboxFailure(SandboxFailureCode.CODE_ARTIFACT_INCOMPLETE);
              }
              if (!store.advance(
                  lease.ownerId(),
                  draft.artifactId(),
                  draft.baseVersion(),
                  draft.version(),
                  draft.manifest().title())) {
                CodeArtifactVersion conflict =
                    draft.toBuilder().state(CodeArtifactState.CONFLICT.getCode()).build();
                store.save(conflict);
                versionConflict(lease);
                return null;
              }
              String execution =
                  sandboxes
                      .latest(lease.ownerId(), lease.taskId())
                      .map(r -> r.executionStatus())
                      .orElse(SandboxExecutionStatus.NOT_RUN.getCode());
              if (UNSETTLED_EXECUTION_STATUSES.contains(execution)) {
                throw new SandboxFailure(SandboxFailureCode.SANDBOX_COMMAND_UNKNOWN);
              }
              String operation =
                  UUID.nameUUIDFromBytes(("publish:" + draft.id()).getBytes(StandardCharsets.UTF_8))
                      .toString();
              CodeArtifactReceipt saved =
                  new CodeArtifactReceipt(
                      operation,
                      draft.artifactId(),
                      draft.version(),
                      lease.taskId(),
                      clock.instant());
              CodeArtifactVersion published =
                  draft.toBuilder()
                      .state(CodeArtifactState.PUBLISHED.getCode())
                      .executionStatus(execution)
                      .receipt(saved)
                      .build();
              store.save(published);
              SandboxEventView event =
                  new SandboxEventView(
                      SandboxEventKind.READY, null, CodeArtifactSummary.of(published), null, null);
              tasks.sandboxEvent(lease, event);
              return saved;
            });
    if (receipt == null) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    return receipt;
  }

  public Optional<CodeArtifactVersion> active(ExecutionLease lease) {
    return tasks.fenced(
        lease, () -> store.active(lease.ownerId(), lease.taskId(), lease.goalRevision()));
  }

  public List<CodeArtifactVersion> find(String owner, String query, int limit) {
    if (query == null || query.length() > 200 || limit < 1 || limit > 50) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return store.list(owner, query, "", limit);
  }

  /**
   * 从任务已持久化的工作区不可变资产一键发布正式代码作品版本，按 operationId 幂等。
   */
  @org.springframework.transaction.annotation.Transactional
  public CodeArtifactSummary promoteFromWorkspace(
      String ownerId,
      String taskId,
      String conversationId,
      long goalRevision,
      String templateId,
      String executionStatus,
      String operationId,
      CodeArtifactManifest manifest,
      List<CodeArtifactFile> deliveredFiles) {
    if (operationId == null
        || operationId.isBlank()
        || templateId == null
        || templateId.isBlank()
        || deliveredFiles == null
        || deliveredFiles.isEmpty()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    try {
      UUID.fromString(operationId);
    } catch (IllegalArgumentException invalid) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    CodeArtifactManifest frozen = manifest.toBuilder().templateId(templateId).build();
    String hash =
        hash(
            JsonUtils.toCanonicalJson(Map.of("promote", frozen, "operationId", operationId))
                .getBytes(StandardCharsets.UTF_8));
    Optional<CodeArtifactVersion> duplicate = store.operation(ownerId, taskId, operationId);
    if (duplicate.isPresent()) {
      if (!hash.equals(store.operationHash(ownerId, taskId, operationId))) {
        throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
      }
      return CodeArtifactSummary.of(duplicate.get());
    }
    String artifactId = UUID.randomUUID().toString();
    store.create(new CodeArtifactHeader(artifactId, ownerId, frozen.title(), 0, 0));
    int version = store.allocate(ownerId, artifactId);
    String draftId = UUID.randomUUID().toString();
    String normalizedExec =
        SandboxExecutionStatus.SUCCEEDED.getCode().equals(executionStatus)
                || SandboxExecutionStatus.FAILED.getCode().equals(executionStatus)
            ? executionStatus
            : SandboxExecutionStatus.NOT_RUN.getCode();
    String receiptOp =
        UUID.nameUUIDFromBytes(("publish:" + draftId).getBytes(StandardCharsets.UTF_8)).toString();
    CodeArtifactReceipt receipt =
        new CodeArtifactReceipt(receiptOp, artifactId, version, taskId, clock.instant());
    CodeArtifactVersion published =
        CodeArtifactVersion.builder()
            .id(draftId)
            .ownerId(ownerId)
            .taskId(taskId)
            .conversationId(conversationId)
            .runId(taskId)
            .goalRevision(goalRevision)
            .artifactId(artifactId)
            .version(version)
            .baseVersion(0)
            .manifest(frozen)
            .manifestHash(hash)
            .files(deliveredFiles)
            .state(CodeArtifactState.PUBLISHED.getCode())
            .executionStatus(normalizedExec)
            .receipt(receipt)
            .createdAt(clock.instant())
            .build();
    store.insert(published);
    for (CodeArtifactFile file : deliveredFiles) {
      store.file(ownerId, draftId, file);
    }
    if (!store.advance(ownerId, artifactId, 0, version, frozen.title())) {
      throw new BusinessException(ErrorCode.REVISION_CONFLICT);
    }
    store.bindOperation(ownerId, taskId, operationId, hash, draftId);
    return CodeArtifactSummary.of(published);
  }

  public void requireSettled(ExecutionLease lease) {
    List<CodeArtifactVersion> current =
        store.task(lease.ownerId(), lease.taskId()).stream()
            .filter(v -> v.goalRevision() == lease.goalRevision())
            .toList();
    Map<String, CodeArtifactVersion> latest = new HashMap<>();
    for (CodeArtifactVersion version : current) {
      latest.merge(
          version.artifactId(),
          version,
          (left, right) -> left.version() > right.version() ? left : right);
    }
    if (latest.values().stream()
        .anyMatch(v -> CodeArtifactState.CONFLICT.getCode().equals(v.state()))) {
      throw new SandboxFailure(SandboxFailureCode.CODE_VERSION_CONFLICT);
    }
    if (latest.values().stream()
        .anyMatch(v -> !CodeArtifactState.PUBLISHED.getCode().equals(v.state()))) {
      throw new SandboxFailure(SandboxFailureCode.CODE_ARTIFACT_INCOMPLETE);
    }
  }

  private void versionConflict(ExecutionLease lease) {
    SandboxEventView event =
        new SandboxEventView(
            SandboxEventKind.FAILED,
            null,
            null,
            null,
            SandboxFailureCode.CODE_VERSION_CONFLICT.getCode());
    tasks.sandboxEvent(lease, event);
  }

  private void authorize(ExecutionLease lease) {
    if (!identity.isActive(
        new ExecutionIdentity.SessionReference(lease.ownerId(), lease.sessionDigest()))) {
      throw new BusinessException(ErrorCode.UNAUTHENTICATED);
    }
    SandboxRun run =
        sandboxes
            .latest(lease.ownerId(), lease.taskId())
            .orElseThrow(() -> new BusinessException(ErrorCode.AGENT_LEASE_LOST));
    if (!SandboxRunStatus.RUNNING.getCode().equals(run.status())
        || !lease.ownerId().equals(run.ownerId())
        || !lease.taskId().equals(run.taskId())
        || !lease.runId().equals(run.agentRunId())
        || lease.goalRevision() != run.goalRevision()
        || lease.fencing() != run.fencing()
        || run.deadline() == null
        || !run.deadline().isAfter(clock.instant())) {
      throw new BusinessException(ErrorCode.AGENT_LEASE_LOST);
    }
  }

  private CodeArtifactVersion owned(ExecutionLease lease, String id) {
    authorize(lease);
    CodeArtifactVersion draft =
        store
            .find(lease.ownerId(), id)
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    if (!draft.taskId().equals(lease.taskId()) || draft.goalRevision() != lease.goalRevision()) {
      throw new BusinessException(ErrorCode.AGENT_LEASE_LOST);
    }
    return draft;
  }

  private CodeArtifactVersion writable(ExecutionLease lease, String id) {
    CodeArtifactVersion draft = owned(lease, id);
    if (!CodeArtifactState.PREPARING.getCode().equals(draft.state())) {
      throw new BusinessException(ErrorCode.OPERATION_CONFLICT);
    }
    return draft;
  }

  private CodeArtifactFile declared(CodeArtifactVersion draft, String path) {
    return draft.files().stream()
        .filter(f -> f.workspacePath().equals(path))
        .findFirst()
        .orElseThrow(() -> new SandboxFailure(SandboxFailureCode.CODE_FILE_NOT_DECLARED));
  }

  private void budget(CodeArtifactVersion draft, String replacing, long size) {
    long total =
        size
            + draft.files().stream()
                .filter(f -> !f.workspacePath().equals(replacing) && f.asset() != null)
                .mapToLong(f -> f.asset().size())
                .sum();
    if (total > 33554432) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
  }

  private String mediaType(String name) {
    String extension = name.substring(name.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
    return switch (extension) {
      case "png" -> MediaType.IMAGE_PNG_VALUE;
      case "jpg", "jpeg" -> MediaType.IMAGE_JPEG_VALUE;
      case "pdf" -> MediaType.APPLICATION_PDF_VALUE;
      case "json" -> MediaType.APPLICATION_JSON_VALUE;
      case "py", "js", "cjs", "mjs", "ts", "txt", "md", "csv", "html", "svg", "yml", "yaml" ->
          MediaType.TEXT_PLAIN_VALUE;
      default -> MediaType.APPLICATION_OCTET_STREAM_VALUE;
    };
  }
}
