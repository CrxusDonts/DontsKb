package com.donts.backend.agent.application.sandbox;

import com.donts.backend.agent.application.conversation.dto.OpenReferenceResult;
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
import com.donts.backend.agent.domain.task.service.TextPage;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetApi.AssetDownload;
import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.nio.charset.StandardCharsets;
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
   * 产物文本分页默认字节数。
   */
  private static final int DEFAULT_READ_LIMIT = 8000;

  /**
   * 首轮摘要的最大字符数。
   */
  private static final int MAX_EXCERPT_CHARS = 32000;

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
    return readPage(
        output,
        output.fileName(),
        output.contentType(),
        readOwnedAssetBytes(ownerId, output.assetId()),
        offset,
        limit,
        excerpt);
  }

  /** 按本任务冻结的文件清单解析，读取字节时由资产服务再次校验归属。 */
  OpenReferenceResult readInput(String owner, String task, String handle, int offset, int limit) {
    WorkspaceInputAssetView file = inputFiles(owner, task).get(handle);
    if (file == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    byte[] bytes = readOwnedAssetBytes(owner, file.assetId());
    WorkspaceOutputPage page =
        readPage(null, file.fileName(), file.contentType(), bytes, offset, limit, false);
    return OpenReferenceResult.builder()
        .handle(handle)
        .title(file.fileName())
        .status("input")
        .content(page.content())
        .offset(page.offset())
        .nextOffset(page.nextOffset())
        .hasMore(page.hasMore())
        .image(page.image())
        .diagnostic(page.diagnostic())
        .build();
  }

  private static WorkspaceOutputPage readPage(
      WorkspaceOutputView output,
      String fileName,
      String contentType,
      byte[] bytes,
      Integer offset,
      Integer limit,
      boolean excerpt) {
    if (!WorkspaceOutputClassifier.isTextFile(fileName, contentType, bytes)) {
      RasterImage image = RasterImage.supports(contentType) ? RasterImage.read(bytes) : null;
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
    if (excerpt && contentType != null && contentType.startsWith("text/html")) {
      text = Jsoup.parse(text).body().text();
    }
    int start = offset == null ? 0 : offset;
    int maximum = excerpt ? MAX_EXCERPT_CHARS : TextPage.MAX_READ_BYTES;
    int size = limit == null ? DEFAULT_READ_LIMIT : Math.min(limit, maximum);
    TextPage page = excerpt ? TextPage.chars(text, start, size) : TextPage.bytes(text, start, size);
    return WorkspaceOutputPage.builder()
        .output(output)
        .content(page.text())
        .offset(start)
        .nextOffset(page.nextOffset())
        .hasMore(page.hasMore())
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
    List<WorkspaceInputAssetView> inputAssets = List.copyOf(inputFiles(ownerId, taskId).values());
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

  private byte[] readOwnedAssetBytes(String ownerId, String assetId) {
    AssetApi api = assets.getIfAvailable();
    if (api == null) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    AssetDownload download = api.read(ownerId, assetId);
    byte[] bytes = download.bytes();
    if (bytes == null || bytes.length > WorkspaceOutputClassifier.MAX_FILE_BYTES) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    return bytes;
  }

  /** 清单和读取共用冻结序号。附件丢失时保留空位，不能让后一个文件接替其句柄。 */
  Map<String, WorkspaceInputAssetView> inputFiles(String ownerId, String taskId) {
    ExecutionInputs inputs = sandboxes.options(ownerId, taskId);
    if (inputs == null || inputs.inputAssetIds().isEmpty()) {
      return Map.of();
    }
    AssetApi api = assets.getIfAvailable();
    if (api == null) {
      return Map.of();
    }
    Map<String, AssetView> byId = new LinkedHashMap<>();
    for (AssetView asset : api.listOwned(ownerId, inputs.inputAssetIds())) {
      byId.put(asset.id(), asset);
    }
    Set<String> usedNames = new HashSet<>();
    Map<String, WorkspaceInputAssetView> views = new LinkedHashMap<>();
    int position = 0;
    for (String assetId : inputs.inputAssetIds()) {
      position++;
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
      views.put("input:" + position, item);
    }
    return views;
  }
}
