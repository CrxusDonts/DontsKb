package com.donts.backend.agent.application.sandbox;

import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.sandbox.dto.OutputImage;
import com.donts.backend.agent.application.sandbox.dto.RasterImage;
import com.donts.backend.agent.application.sandbox.dto.SandboxCommandView;
import com.donts.backend.agent.application.sandbox.dto.SandboxRun;
import com.donts.backend.agent.application.sandbox.dto.SandboxTaskView;
import com.donts.backend.agent.application.sandbox.dto.TaskWorkspaceView;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceFileEntryView;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceInputAssetView;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceInputNaming;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceOutputPage;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceOutputView;
import com.donts.backend.agent.application.sandbox.port.SandboxCommandStore;
import com.donts.backend.agent.application.sandbox.port.SandboxStore;
import com.donts.backend.agent.application.sandbox.port.WorkspaceOutputStore;
import com.donts.backend.agent.application.task.dto.TaskView;
import com.donts.backend.agent.domain.task.model.OutputRef;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetApi.AssetDownload;
import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.jsoup.Jsoup;
import org.springframework.beans.factory.ObjectProvider;

/**
 * 工作区产物按引用查询、文本分页/图片回读与右侧工作台只读聚合协作者（非 Spring Bean，由 {@link WorkspaceOutputs} 持有）。
 */
@RequiredArgsConstructor
final class WorkspaceOutputReader {
  /**
   * 产物文本分页读取默认字符数。
   */
  private static final int DEFAULT_READ_LIMIT = 8000;

  /**
   * 产物文本分页读取最大字符数。
   */
  private static final int MAX_READ_LIMIT = 32000;

  /**
   * 工作区产物仓储。
   */
  private final WorkspaceOutputStore store;

  /**
   * 沙箱运行账本与任务上下文。
   */
  private final SandboxStore sandboxes;

  /**
   * 沙箱命令账本。
   */
  private final SandboxCommandStore commands;

  /**
   * 私有资产读取接口。
   */
  private final ObjectProvider<AssetApi> assets;

  /** 按可信账号与强类型 OutputRef 查找已发布产物元数据，供跨任务引用与恢复校验使用。 */
  Optional<WorkspaceOutputView> findByRef(String ownerId, OutputRef ref) {
    if (StringUtils.isBlank(ownerId) || ref == null) {
      return Optional.empty();
    }
    return store
        .findByVersion(ownerId, ref.sourceTaskId(), ref.outputId(), ref.version())
        .filter(output -> ref.sha256() == null || ref.sha256().equalsIgnoreCase(output.sha256()));
  }

  /** 按 OutputRef 校验归属与版本后分页读取文本产物内容，或返回受控图片与二进制诊断。 */
  WorkspaceOutputPage readContent(
      String ownerId, OutputRef ref, Integer offset, Integer limit, boolean excerpt) {
    WorkspaceOutputView output =
        findByRef(ownerId, ref).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    byte[] bytes = readOwnedAssetBytes(ownerId, output);
    if (!WorkspaceOutputClassifier.isTextOutput(output, bytes)) {
      RasterImage image =
          RasterImage.supports(output.contentType()) ? RasterImage.read(bytes) : null;
      return WorkspaceOutputPage.builder()
          .output(output)
          .content("")
          .offset(0)
          .nextOffset(0)
          .hasMore(false)
          .binary(true)
          .image(image == null ? null : new OutputImage(image.mime(), bytes))
          .diagnostic(image == null ? "此文件没有可直接读取的文本或图片内容。" : null)
          .build();
    }

    // 按字符范围分页，避免截断 UTF-16 代理对。
    String text = new String(bytes, StandardCharsets.UTF_8);
    if (excerpt && output.contentType() != null && output.contentType().startsWith("text/html")) {
      text = Jsoup.parse(text).body().text();
    }
    int safeOffset = offset == null ? 0 : Math.clamp(offset, 0, text.length());
    int safeLimit = limit == null ? DEFAULT_READ_LIMIT : Math.clamp(limit, 1, MAX_READ_LIMIT);
    int end = Math.min(text.length(), safeOffset + safeLimit);
    if (end < text.length()
        && end > safeOffset
        && Character.isHighSurrogate(text.charAt(end - 1))) {
      end--;
    }
    String slice = text.substring(safeOffset, end);
    boolean hasMore = end < text.length();
    return WorkspaceOutputPage.builder()
        .output(output)
        .content(slice)
        .offset(safeOffset)
        .nextOffset(end)
        .hasMore(hasMore)
        .binary(false)
        .build();
  }

  /** 读取单任务右侧工作台完整快照（输入、产物、文件树与终端命令）。 */
  TaskWorkspaceView readWorkspace(String ownerId, String taskId) {
    TaskView task =
        sandboxes
            .task(ownerId, taskId)
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    SandboxTaskView sandboxView = resolveSandboxView(ownerId, taskId, task);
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

  private SandboxTaskView resolveSandboxView(String ownerId, String taskId, TaskView task) {
    if (task.sandbox() != null) {
      return task.sandbox();
    }
    SandboxRun latestRun = sandboxes.latest(ownerId, taskId).orElse(null);
    if (latestRun == null) {
      return null;
    }
    return SandboxTaskView.builder()
        .status(latestRun.status())
        .outcome(latestRun.outcome())
        .resumable(latestRun.checkpointId() != null)
        .deadline(latestRun.deadline())
        .executionStatus(latestRun.executionStatus())
        .allowInternet(latestRun.allowInternet())
        .idleUntil(latestRun.idleUntil())
        .build();
  }

  private byte[] readOwnedAssetBytes(String ownerId, WorkspaceOutputView output) {
    AssetApi api = assets.getIfAvailable();
    if (api == null) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    AssetDownload download = api.read(ownerId, output.assetId());
    byte[] bytes = download.bytes();
    if (bytes == null || bytes.length > WorkspaceOutputClassifier.MAX_FILE_BYTES) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    return bytes;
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
}
