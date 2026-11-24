package com.donts.backend.agent.application.sandbox;

import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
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
import com.donts.backend.agent.application.sandbox.dto.WorkspaceOutputPage;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceOutputView;
import com.donts.backend.agent.application.sandbox.port.SandboxCommandStore;
import com.donts.backend.agent.application.sandbox.port.SandboxStore;
import com.donts.backend.agent.application.sandbox.port.WorkspaceOutputStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.OutputRef;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetApi.AssetDownload;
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
 * 沙箱工作区自动产物采集、版本化显式发布、按 OutputRef 回读与工作台只读聚合。
 */
@Service
@RequiredArgsConstructor
public class WorkspaceOutputs {
  /** 单文件大小上限 6 MiB。 */
  private static final int MAX_FILE_BYTES = 6 * 1024 * 1024;

  /** 单次任务最多同步文件数。 */
  private static final int MAX_FILES = 32;

  /** 产物文本分页读取默认字符数。 */
  private static final int DEFAULT_READ_LIMIT = 8000;

  /** 产物文本分页读取最大字符数。 */
  private static final int MAX_READ_LIMIT = 32000;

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

  /** 扩展名常量：JSON。 */
  private static final String EXT_JSON = "json";

  /** 扩展名常量：YAML。 */
  private static final String EXT_YAML = "yaml";

  /** 自动识别为脚本/源码的扩展名。 */
  private static final Set<String> SOURCE_EXTENSIONS =
      Set.of("py", "js", "cjs", "mjs", "ts", "sh", EXT_JSON, "yml", EXT_YAML, "txt", "sql", "css");

  /** 可安全按 UTF-8 文本分页回读的文件扩展名。 */
  private static final Set<String> TEXT_EXTENSIONS =
      Set.of(
          "html",
          "htm",
          "svg",
          "csv",
          "tsv",
          "md",
          "markdown",
          "py",
          "js",
          "cjs",
          "mjs",
          "ts",
          "sh",
          EXT_JSON,
          "yml",
          EXT_YAML,
          "txt",
          "sql",
          "css",
          "xml",
          "log");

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

  /** 租约围栏边界。 */
  private final TaskFence fence;

  /** 执行轨迹与受控沙箱事件存储。 */
  private final ExecutionHistoryStore history;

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
      RunLease lease, String sandboxRunId, List<WorkspaceFile> files) {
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
          upsertFile(
              lease, sandboxRunId, relative, role, SOURCE_AUTO, file.bytes(), null, uploader);
      saved.ifPresent(synced::add);
    }
    return List.copyOf(synced);
  }

  /**
   * 模型调用 publish_workspace_output 主动将沙箱文件推送到右侧工作台「产物」视图。
   */
  public WorkspaceOutputView publishExplicit(
      RunLease lease, String sandboxRunId, String sandboxPath, byte[] bytes) {
    return publishExplicit(lease, sandboxRunId, sandboxPath, bytes, null);
  }

  /**
   * 显式发布版本化工作区产物，可绑定上一版本产物标识以记录演化谱系。
   */
  public WorkspaceOutputView publishExplicit(
      RunLease lease,
      String sandboxRunId,
      String sandboxPath,
      byte[] bytes,
      String parentOutputId) {
    if (bytes == null || bytes.length > MAX_FILE_BYTES) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    AssetUploadApi uploader = uploads.getIfAvailable();
    if (uploader == null) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    String relative = normalizeWorkspaceRelative(sandboxPath);
    return upsertFile(
            lease,
            sandboxRunId,
            relative,
            ROLE_OUTPUT,
            SOURCE_EXPLICIT,
            bytes,
            parentOutputId,
            uploader)
        .orElseGet(
            () ->
                store
                    .findByPath(lease.ownerId(), lease.taskId(), lease.goalRevision(), relative)
                    .orElseThrow());
  }

  /**
   * 按可信账号与强类型 OutputRef 查找已发布产物元数据，供跨任务引用与恢复校验使用。
   */
  public Optional<WorkspaceOutputView> findByRef(String ownerId, OutputRef ref) {
    if (ownerId == null || ownerId.isBlank() || ref == null) {
      return Optional.empty();
    }
    return store
        .findById(ownerId, ref.sourceTaskId(), ref.outputId())
        .or(() -> store.findById(ownerId, ref.outputId()));
  }

  /**
   * 按 OutputRef 校验归属与版本后分页读取文本产物内容，二进制产物返回明确诊断不输出乱码。
   */
  public WorkspaceOutputPage readContent(
      String ownerId, OutputRef ref, Integer offset, Integer limit) {
    // 1. 校验账号归属与产物存在性，并核对请求版本/摘要是否已更新。
    WorkspaceOutputView output =
        findByRef(ownerId, ref).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    StringBuilder diagnostic = new StringBuilder();
    if (output.version() != ref.version()) {
      diagnostic
          .append("当前产物已更新至 v")
          .append(output.version())
          .append("（引用指向 v")
          .append(ref.version())
          .append("）。");
    } else if (ref.sha256() != null && !ref.sha256().equalsIgnoreCase(output.sha256())) {
      diagnostic.append("产物摘要与引用记录不一致，已返回最新持久化版本。");
    }
    // 2. 读取私有资产字节并核对大小上限。
    byte[] bytes = readOwnedAssetBytes(ownerId, output);
    if (!isTextOutput(output, bytes)) {
      String binaryNote =
          diagnostic.isEmpty()
              ? "该产物为二进制文件（" + output.contentType() + "），请结合路径或在沙箱中检查。"
              : diagnostic + "该产物为二进制文件（" + output.contentType() + "）。";
      return WorkspaceOutputPage.builder()
          .output(output)
          .content("")
          .offset(0)
          .nextOffset(0)
          .hasMore(false)
          .binary(true)
          .diagnostic(binaryNote)
          .build();
    }
    // 3. 安全解码 UTF-8 并按字符范围分页切片，避免截断代理对。
    String text = new String(bytes, StandardCharsets.UTF_8);
    int safeOffset = offset == null ? 0 : Math.max(0, Math.min(offset, text.length()));
    int safeLimit =
        limit == null ? DEFAULT_READ_LIMIT : Math.max(1, Math.min(limit, MAX_READ_LIMIT));
    int end = Math.min(text.length(), safeOffset + safeLimit);
    if (end < text.length()
        && end > safeOffset
        && Character.isHighSurrogate(text.charAt(end - 1))) {
      end--;
    }
    String slice = text.substring(safeOffset, end);
    boolean hasMore = end < text.length();
    String note = diagnostic.isEmpty() ? null : diagnostic.toString();
    return WorkspaceOutputPage.builder()
        .output(output)
        .content(slice)
        .offset(safeOffset)
        .nextOffset(end)
        .hasMore(hasMore)
        .binary(false)
        .diagnostic(note)
        .build();
  }

  /**
   * 按 OutputRef 读取已发布产物的原始不可变字节，供后续任务恢复到新沙箱工作区继续迭代修改。
   */
  public byte[] readBytes(String ownerId, OutputRef ref) {
    WorkspaceOutputView output =
        findByRef(ownerId, ref).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    return readOwnedAssetBytes(ownerId, output);
  }

  /** 读取单任务右侧工作台完整快照（输入、产物、文件树与终端命令）。 */
  public TaskWorkspaceView readWorkspace(String ownerId, String taskId) {
    TaskView task =
        sandboxes
            .task(ownerId, taskId)
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    SandboxTaskView sandboxView = task.sandbox();
    if (sandboxView == null) {
      SandboxRun latestRun = sandboxes.latest(ownerId, taskId).orElse(null);
      if (latestRun != null) {
        sandboxView =
            SandboxTaskView.builder()
                .status(latestRun.status())
                .outcome(latestRun.outcome())
                .resumable(latestRun.checkpointId() != null)
                .deadline(latestRun.deadline())
                .executionStatus(latestRun.executionStatus())
                .allowInternet(latestRun.allowInternet())
                .idleUntil(latestRun.idleUntil())
                .build();
      }
    }
    List<WorkspaceInputAssetView> inputAssets = resolveInputAssets(ownerId, taskId);
    List<WorkspaceOutputView> outputs = task.workspaceOutputs();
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
      RunLease lease,
      String sandboxRunId,
      String relativePath,
      String role,
      String sourceKind,
      byte[] bytes,
      String parentOutputId,
      AssetUploadApi uploader) {
    // 1. 计算内容摘要并查询同路径已有版本，未变更时跳过重复上传与版本号递增。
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
    int nextVersion =
        existing
            .map(prev -> prev.sha256().equals(sha256) ? prev.version() : prev.version() + 1)
            .orElse(1);
    String resolvedParentId =
        parentOutputId != null && !parentOutputId.isBlank()
            ? parentOutputId.strip()
            : existing.map(WorkspaceOutputView::parentOutputId).orElse(null);
    // 2. 在数据库事务外幂等上传不可变产物字节到私有资产服务。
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
            .version(nextVersion)
            .parentOutputId(resolvedParentId)
            .build();
    // 3. 在租约围栏内同事务持久化产物记录并广播受控工作区产物事件。
    fence.fenced(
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
          history.sandboxEvent(lease, event);
          return null;
        });
    return Optional.of(view);
  }

  private byte[] readOwnedAssetBytes(String ownerId, WorkspaceOutputView output) {
    AssetApi api = assets.getIfAvailable();
    if (api == null) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    AssetDownload download = api.read(ownerId, output.assetId());
    byte[] bytes = download.bytes();
    if (bytes == null || bytes.length > MAX_FILE_BYTES) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    return bytes;
  }

  private static boolean isTextOutput(WorkspaceOutputView output, byte[] bytes) {
    String mime = output.contentType() == null ? "" : output.contentType().toLowerCase(Locale.ROOT);
    boolean mimeText =
        mime.startsWith("text/")
            || mime.contains(EXT_JSON)
            || mime.contains("xml")
            || mime.contains("javascript")
            || mime.contains(EXT_YAML);
    if (!mimeText) {
      int dot = output.relativePath().lastIndexOf('.');
      if (dot <= 0 || dot == output.relativePath().length() - 1) {
        return false;
      }
      String ext = output.relativePath().substring(dot + 1).toLowerCase(Locale.ROOT);
      if (!TEXT_EXTENSIONS.contains(ext)) {
        return false;
      }
    }
    int probeLength = Math.min(bytes.length, 4096);
    for (int i = 0; i < probeLength; i++) {
      if (bytes[i] == 0) {
        return false;
      }
    }
    return true;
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
