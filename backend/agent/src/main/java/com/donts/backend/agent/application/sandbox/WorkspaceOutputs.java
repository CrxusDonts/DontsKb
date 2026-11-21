package com.donts.backend.agent.application.sandbox;

import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.sandbox.dto.SandboxCommandView;
import com.donts.backend.agent.application.sandbox.dto.SandboxEventKind;
import com.donts.backend.agent.application.sandbox.dto.SandboxEventView;
import com.donts.backend.agent.application.sandbox.dto.SandboxRun;
import com.donts.backend.agent.application.sandbox.dto.SandboxTaskView;
import com.donts.backend.agent.application.sandbox.dto.TaskWorkspaceView;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceFile;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceFileEntryView;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceInputAssetView;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceInputNaming;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceOutputView;
import com.donts.backend.agent.application.sandbox.port.SandboxCommandStore;
import com.donts.backend.agent.application.sandbox.port.SandboxStore;
import com.donts.backend.agent.application.sandbox.port.WorkspaceOutputStore;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.application.task.port.FencedExecutionHistory;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.asset.api.AssetUploadApi;
import com.donts.backend.asset.api.placement.PlacementPaths;
import com.donts.backend.asset.api.placement.TaskFileArea;
import com.donts.backend.asset.api.placement.TaskFilePlacement;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Service;

/**
 * 沙箱工作区自动产物采集、显式发布与工作台只读聚合。
 */
@Service
@RequiredArgsConstructor
public class WorkspaceOutputs {
  /** 单文件大小上限 6 MiB。 */
  private static final int MAX_FILE_BYTES = 6 * 1024 * 1024;

  /** 单次任务最多同步文件数。 */
  private static final int MAX_FILES = 32;

  /** 自动识别为主要交付物的扩展名。 */
  private static final Set<String> OUTPUT_EXTENSIONS =
      Set.of(
          "html",
          "htm",
          "png",
          "jpg",
          "jpeg",
          "webp",
          "gif",
          "svg",
          "csv",
          "tsv",
          "pdf",
          "xlsx",
          "docx",
          "pptx",
          "md",
          "markdown");

  /** 自动识别为脚本/源码的扩展名。 */
  private static final Set<String> SOURCE_EXTENSIONS =
      Set.of("py", "js", "cjs", "mjs", "ts", "sh", "json", "yml", "yaml", "txt", "sql", "css");

  /** 禁止采集的敏感路径段。 */
  private static final Set<String> SECRET_SEGMENTS =
      Set.of(".ssh", ".aws", ".npmrc", "id_rsa", "id_ed25519", "agent-model.env");

  /** 角色编码：交付产物。 */
  public static final String ROLE_OUTPUT = "output";

  /** 角色编码：脚本源码。 */
  public static final String ROLE_SOURCE = "source";

  /** 采集来源：自动扫描。 */
  public static final String SOURCE_AUTO = "auto_scan";

  /** 采集来源：工具显式发布。 */
  public static final String SOURCE_EXPLICIT = "explicit";

  /** 工作区产物仓储。 */
  private final WorkspaceOutputStore store;

  /** 沙箱运行账本与任务上下文。 */
  private final SandboxStore sandboxes;

  /** 沙箱命令账本。 */
  private final SandboxCommandStore commands;

  /** 租约保护与事件追加。 */
  private final FencedExecutionHistory tasks;

  /** 私有资产读取接口。 */
  private final ObjectProvider<AssetApi> assets;

  /** 幂等资产上传接口。 */
  private final ObjectProvider<AssetUploadApi> uploads;

  /** 可信时钟。 */
  private final Clock clock;

  /**
   * 利用 checkpoint 已解包的工作区文件列表零额外远端开销地同步产物到私有存储与工作台。
   */
  public List<WorkspaceOutputView> syncFromArchive(
      ExecutionLease lease, String sandboxRunId, List<WorkspaceFile> files) {
    if (files == null || files.isEmpty()) {
      return List.of();
    }
    AssetUploadApi uploader = uploads.getIfAvailable();
    if (uploader == null) {
      return List.of();
    }
    List<WorkspaceOutputView> synced = new ArrayList<>();
    int count = 0;
    for (WorkspaceFile file : files) {
      if (count >= MAX_FILES || file == null || file.bytes() == null) {
        break;
      }
      if (file.bytes().length > MAX_FILE_BYTES) {
        continue;
      }
      String relative;
      try {
        relative = normalizeWorkspaceRelative(file.relativePath());
      } catch (BusinessException ignored) {
        continue;
      }
      String role = classifyRole(relative);
      if (role == null) {
        continue;
      }
      count++;
      Optional<WorkspaceOutputView> saved =
          upsertFile(lease, sandboxRunId, relative, role, SOURCE_AUTO, file.bytes(), uploader);
      saved.ifPresent(synced::add);
    }
    return List.copyOf(synced);
  }

  /**
   * 模型调用 publish_workspace_output 主动将沙箱文件推送到右侧工作台「产物」视图。
   */
  public WorkspaceOutputView publishExplicit(
      ExecutionLease lease, String sandboxRunId, String sandboxPath, byte[] bytes) {
    if (bytes == null || bytes.length > MAX_FILE_BYTES) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    AssetUploadApi uploader = uploads.getIfAvailable();
    if (uploader == null) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    String relative = normalizeWorkspaceRelative(sandboxPath);
    return upsertFile(lease, sandboxRunId, relative, ROLE_OUTPUT, SOURCE_EXPLICIT, bytes, uploader)
        .orElseGet(
            () ->
                store
                    .findByPath(lease.ownerId(), lease.taskId(), lease.goalRevision(), relative)
                    .orElseThrow());
  }

  /** 读取单任务右侧工作台完整快照（输入、产物、文件树与终端命令）。 */
  public TaskWorkspaceView readWorkspace(String ownerId, String taskId) {
    TaskView task =
        sandboxes
            .task(ownerId, taskId)
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    SandboxRun latestRun = sandboxes.latest(ownerId, taskId).orElse(null);
    SandboxTaskView sandboxView =
        task.sandbox() != null
            ? task.sandbox()
            : latestRun == null
                ? null
                : SandboxTaskView.builder()
                    .status(latestRun.status())
                    .outcome(latestRun.outcome())
                    .resumable(latestRun.checkpointId() != null)
                    .deadline(latestRun.deadline())
                    .executionStatus(latestRun.executionStatus())
                    .allowInternet(latestRun.allowInternet())
                    .idleUntil(latestRun.idleUntil())
                    .build();
    List<WorkspaceInputAssetView> inputAssets = resolveInputAssets(ownerId, taskId);
    List<WorkspaceOutputView> outputs = store.list(ownerId, taskId, task.goalRevision());
    List<WorkspaceFileEntryView> files =
        outputs.stream()
            .sorted(Comparator.comparing(WorkspaceOutputView::relativePath))
            .map(
                out ->
                    WorkspaceFileEntryView.builder()
                        .relativePath(out.relativePath())
                        .workspacePath(out.workspacePath())
                        .fileName(out.fileName())
                        .size(out.size())
                        .contentType(out.contentType())
                        .role(out.role())
                        .assetId(out.assetId())
                        .build())
            .toList();
    List<SandboxCommandView> commandViews =
        commands.goal(ownerId, taskId, task.goalRevision(), 0).stream()
            .map(SandboxCommandView::of)
            .toList();
    return TaskWorkspaceView.builder()
        .taskId(taskId)
        .goalRevision(task.goalRevision())
        .sandbox(sandboxView)
        .inputAssets(inputAssets)
        .outputs(outputs)
        .files(files)
        .commands(commandViews)
        .build();
  }

  private Optional<WorkspaceOutputView> upsertFile(
      ExecutionLease lease,
      String sandboxRunId,
      String relativePath,
      String role,
      String sourceKind,
      byte[] bytes,
      AssetUploadApi uploader) {
    String sha256 = ContentDigests.sha256(bytes);
    Optional<WorkspaceOutputView> existing =
        store.findByPath(lease.ownerId(), lease.taskId(), lease.goalRevision(), relativePath);
    if (existing.isPresent()
        && existing.get().sha256().equals(sha256)
        && (SOURCE_AUTO.equals(sourceKind)
            || SOURCE_EXPLICIT.equals(existing.get().sourceKind()))) {
      return Optional.empty();
    }
    String fileName =
        relativePath.contains("/")
            ? relativePath.substring(relativePath.lastIndexOf('/') + 1)
            : relativePath;
    String mediaType = WorkspaceInputNaming.mediaType(fileName);
    String outputId =
        existing.map(WorkspaceOutputView::id).orElseGet(() -> UUID.randomUUID().toString());
    String slotId =
        UUID.nameUUIDFromBytes(
                (lease.taskId() + ":" + lease.goalRevision() + ":" + relativePath + ":" + sha256)
                    .getBytes(StandardCharsets.UTF_8))
            .toString();
    String operationId =
        UUID.nameUUIDFromBytes(("workspace-output:" + slotId).getBytes(StandardCharsets.UTF_8))
            .toString();
    TaskFilePlacement placement =
        new TaskFilePlacement(
            lease.conversationId(), lease.taskId(), TaskFileArea.OUTPUTS, slotId, relativePath);
    AssetView uploaded =
        uploader.uploadOnce(lease.ownerId(), operationId, placement, fileName, mediaType, bytes);
    Instant now = clock.instant();
    WorkspaceOutputView view =
        WorkspaceOutputView.builder()
            .id(outputId)
            .relativePath(relativePath)
            .workspacePath(relativePath)
            .fileName(fileName)
            .role(role)
            .contentType(mediaType)
            .size(uploaded.size())
            .sha256(uploaded.sha256())
            .assetId(uploaded.id())
            .sourceKind(
                existing
                    .map(WorkspaceOutputView::sourceKind)
                    .filter(SOURCE_EXPLICIT::equals)
                    .orElse(sourceKind))
            .createdAt(existing.map(WorkspaceOutputView::createdAt).orElse(now))
            .updatedAt(now)
            .build();
    tasks.fenced(
        lease,
        () -> {
          store.upsert(
              lease.ownerId(),
              lease.conversationId(),
              lease.taskId(),
              lease.goalRevision(),
              sandboxRunId,
              view);
          SandboxEventView event =
              SandboxEventView.builder()
                  .kind(SandboxEventKind.WORKSPACE_OUTPUT)
                  .output(view)
                  .build();
          tasks.sandboxEvent(lease, event);
          return null;
        });
    return Optional.of(view);
  }

  private List<WorkspaceInputAssetView> resolveInputAssets(String ownerId, String taskId) {
    ExecutionInputs inputs = sandboxes.options(ownerId, taskId);
    if (inputs == null || inputs.inputAssetIds().isEmpty()) {
      return List.of();
    }
    AssetApi api = assets.getIfAvailable();
    if (api == null) {
      return List.of();
    }
    Map<String, AssetView> byId = new LinkedHashMap<>();
    for (AssetView asset : api.listOwned(ownerId, inputs.inputAssetIds())) {
      byId.put(asset.id(), asset);
    }
    Set<String> usedNames = new HashSet<>();
    List<WorkspaceInputAssetView> views = new ArrayList<>();
    for (String assetId : inputs.inputAssetIds()) {
      AssetView asset = byId.get(assetId);
      if (asset == null) {
        continue;
      }
      String sandboxPath =
          WorkspaceInputNaming.assetSandboxPath(asset.id(), asset.fileName(), usedNames);
      WorkspaceInputAssetView item =
          WorkspaceInputAssetView.builder()
              .assetId(asset.id())
              .fileName(asset.fileName())
              .contentType(asset.contentType())
              .size(asset.size())
              .sha256(asset.sha256())
              .sandboxPath(sandboxPath)
              .build();
      views.add(item);
    }
    return List.copyOf(views);
  }

  private static String normalizeWorkspaceRelative(String raw) {
    if (raw == null || raw.isBlank()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    String stripped =
        raw.startsWith("/home/user/workspace/")
            ? raw.substring("/home/user/workspace/".length())
            : raw;
    String path;
    try {
      path = PlacementPaths.path(stripped);
    } catch (IllegalArgumentException invalid) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (path.equals("inputs")
        || path.startsWith("inputs/")
        || path.equals("skills")
        || path.startsWith("skills/")) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    for (String segment : path.split("/")) {
      String lower = segment.toLowerCase(Locale.ROOT);
      if (lower.startsWith(".env") || SECRET_SEGMENTS.contains(lower)) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
    }
    return path;
  }

  private static String classifyRole(String relativePath) {
    if (relativePath.startsWith("outputs/")) {
      return ROLE_OUTPUT;
    }
    int dot = relativePath.lastIndexOf('.');
    if (dot <= 0 || dot == relativePath.length() - 1) {
      return null;
    }
    String ext = relativePath.substring(dot + 1).toLowerCase(Locale.ROOT);
    if (OUTPUT_EXTENSIONS.contains(ext)) {
      return ROLE_OUTPUT;
    }
    if (SOURCE_EXTENSIONS.contains(ext)) {
      return ROLE_SOURCE;
    }
    return null;
  }
}
