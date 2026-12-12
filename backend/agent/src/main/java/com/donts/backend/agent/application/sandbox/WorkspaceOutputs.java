package com.donts.backend.agent.application.sandbox;

import com.donts.backend.agent.application.conversation.dto.OpenReferenceResult;
import com.donts.backend.agent.application.execution.port.ExecutionHistoryStore;
import com.donts.backend.agent.application.sandbox.dto.SandboxEventKind;
import com.donts.backend.agent.application.sandbox.dto.SandboxEventView;
import com.donts.backend.agent.application.sandbox.dto.TaskWorkspaceView;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceFile;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceInputAssetView;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceInputNaming;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceOutputPage;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceOutputView;
import com.donts.backend.agent.application.sandbox.port.SandboxCommandStore;
import com.donts.backend.agent.application.sandbox.port.SandboxStore;
import com.donts.backend.agent.application.sandbox.port.WorkspaceOutputStore;
import com.donts.backend.agent.application.task.dto.RunLease;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.model.OutputRef;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.asset.api.AssetUploadApi;
import com.donts.backend.asset.api.placement.TaskFileArea;
import com.donts.backend.asset.api.placement.TaskFilePlacement;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.apache.commons.io.FilenameUtils;
import org.apache.commons.lang3.StringUtils;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.util.CollectionUtils;

/**
 * 沙箱工作区自动产物采集、版本化显式发布、按 OutputRef 回读与工作台只读聚合。
 */
@Service
public class WorkspaceOutputs {
  /**
   * 单次任务最多同步文件数。
   */
  private static final int MAX_FILES = 32;

  /**
   * 角色编码：交付产物。
   */
  public static final String ROLE_OUTPUT = "output";

  /**
   * 角色编码：脚本源码。
   */
  public static final String ROLE_SOURCE = "source";

  /**
   * 采集来源：自动扫描。
   */
  public static final String SOURCE_AUTO = "auto_scan";

  /**
   * 采集来源：工具显式发布。
   */
  public static final String SOURCE_EXPLICIT = "explicit";

  /**
   * 工作区产物仓储。
   */
  private final WorkspaceOutputStore store;

  /**
   * 租约围栏边界。
   */
  private final TaskFence fence;

  /**
   * 执行轨迹与受控沙箱事件存储。
   */
  private final ExecutionHistoryStore history;

  /**
   * 幂等资产上传接口。
   */
  private final ObjectProvider<AssetUploadApi> uploads;

  /**
   * 可信时钟。
   */
  private final Clock clock;

  /**
   * 产物回读与工作台快照聚合协作者。
   */
  private final WorkspaceOutputReader reader;

  @Autowired
  public WorkspaceOutputs(
      WorkspaceOutputStore store,
      SandboxStore sandboxes,
      SandboxCommandStore commands,
      TaskFence fence,
      ExecutionHistoryStore history,
      ObjectProvider<AssetApi> assets,
      ObjectProvider<AssetUploadApi> uploads,
      Clock clock) {
    this.store = store;
    this.fence = fence;
    this.history = history;
    this.uploads = uploads;
    this.clock = clock;
    this.reader = new WorkspaceOutputReader(store, sandboxes, commands, assets);
  }

  /**
   * 利用 checkpoint 已解包的工作区文件列表零额外远端开销地同步产物到私有存储与工作台。
   */
  public List<WorkspaceOutputView> syncFromArchive(
      RunLease lease, String sandboxRunId, List<WorkspaceFile> files) {
    if (CollectionUtils.isEmpty(files)) {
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
      if (file.bytes().length > WorkspaceOutputClassifier.MAX_FILE_BYTES) {
        continue;
      }
      String relative;
      try {
        relative = WorkspaceOutputClassifier.normalizeWorkspaceRelative(file.relativePath());
      } catch (BusinessException ignored) {
        continue;
      }
      String role = WorkspaceOutputClassifier.classifyRole(relative);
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
    if (bytes == null || bytes.length > WorkspaceOutputClassifier.MAX_FILE_BYTES) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    AssetUploadApi uploader = uploads.getIfAvailable();
    if (uploader == null) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    String relative = WorkspaceOutputClassifier.normalizeWorkspaceRelative(sandboxPath);
    return upsertFile(
            lease,
            sandboxRunId,
            relative,
            ROLE_OUTPUT,
            SOURCE_EXPLICIT,
            bytes,
            parentOutputId,
            uploader)
        .orElseThrow();
  }

  /**
   * 按可信账号与强类型 OutputRef 查找已发布产物元数据，供跨任务引用与恢复校验使用。
   */
  public Optional<WorkspaceOutputView> findByRef(String ownerId, OutputRef ref) {
    return reader.findByRef(ownerId, ref);
  }

  /**
   * 按 OutputRef 校验归属与版本后分页读取文本产物内容，二进制产物返回明确诊断不输出乱码。
   */
  public WorkspaceOutputPage readContent(
      String ownerId, OutputRef ref, Integer offset, Integer limit) {
    return reader.readContent(ownerId, ref, offset, limit, false);
  }

  /** 为模型提供有界正文摘要或完整的有界图片，HTML 只提取可读文字。 */
  public WorkspaceOutputPage readExcerpt(String ownerId, OutputRef ref, int limit) {
    return reader.readContent(ownerId, ref, 0, limit, true);
  }

  /** 返回只在当前任务内解析的附件清单。 */
  public Map<String, WorkspaceInputAssetView> inputFiles(RunLease lease) {
    fence.assertActive(lease);
    return reader.inputFiles(lease.ownerId(), lease.taskId());
  }

  /** 只读取用户交给本次任务的附件，不创建远端工作区。 */
  public OpenReferenceResult readInput(RunLease lease, String handle, int offset, int limit) {
    fence.assertActive(lease);
    OpenReferenceResult result =
        reader.readInput(lease.ownerId(), lease.taskId(), handle, offset, limit);
    fence.assertActive(lease);
    return result;
  }

  /** 读取单任务右侧工作台完整快照（输入、产物、文件树与终端命令）。 */
  public TaskWorkspaceView readWorkspace(String ownerId, String taskId) {
    return reader.readWorkspace(ownerId, taskId);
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
    String sha256 = ContentDigests.sha256(bytes);
    WorkspaceOutputView observed =
        store
            .findByPath(lease.ownerId(), lease.taskId(), lease.goalRevision(), relativePath)
            .filter(output -> sha256.equals(output.sha256()))
            .orElse(null);
    String fileName = FilenameUtils.getName(relativePath);
    String mediaType = WorkspaceInputNaming.mediaType(fileName);
    String assetId;
    long size;
    if (observed == null) {
      AssetView uploaded =
          uploadFile(lease, relativePath, fileName, mediaType, sha256, bytes, uploader);
      assetId = uploaded.id();
      size = uploaded.size();
    } else {
      assetId = observed.assetId();
      size = observed.size();
    }
    String parentId = StringUtils.stripToNull(parentOutputId);
    WorkspaceOutputView candidate =
        WorkspaceOutputView.builder()
            .relativePath(relativePath)
            .workspacePath(relativePath)
            .fileName(fileName)
            .role(role)
            .contentType(mediaType)
            .size(size)
            .sha256(sha256)
            .assetId(assetId)
            .sourceKind(sourceKind)
            .parentOutputId(parentId)
            .build();
    return fence.fenced(lease, () -> saveVersion(lease, sandboxRunId, candidate));
  }

  private AssetView uploadFile(
      RunLease lease,
      String relativePath,
      String fileName,
      String mediaType,
      String sha256,
      byte[] bytes,
      AssetUploadApi uploader) {
    // 在数据库事务外按路径和内容摘要幂等上传。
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
    return uploader.uploadOnce(lease.ownerId(), operationId, placement, fileName, mediaType, bytes);
  }

  private Optional<WorkspaceOutputView> saveVersion(
      RunLease lease, String sandboxRunId, WorkspaceOutputView candidate) {
    // 上传期间同路径可能已被发布。持有会话锁后再决定写入版本。
    WorkspaceOutputView current =
        store
            .findByPath(
                lease.ownerId(), lease.taskId(), lease.goalRevision(), candidate.relativePath())
            .orElse(null);
    boolean sameContent = current != null && current.sha256().equals(candidate.sha256());
    if (sameContent && SOURCE_AUTO.equals(candidate.sourceKind())) {
      return Optional.empty();
    }
    if (sameContent && SOURCE_EXPLICIT.equals(current.sourceKind())) {
      return Optional.of(current);
    }

    int previousVersion = current == null ? 0 : current.version();
    Instant now = clock.instant();
    WorkspaceOutputView content = sameContent ? current : candidate;
    WorkspaceOutputView view =
        content.toBuilder()
            .id(current == null ? UUID.randomUUID().toString() : current.id())
            .role(candidate.role())
            .sourceKind(candidate.sourceKind())
            .createdAt(current == null ? now : current.createdAt())
            .updatedAt(now)
            .version(sameContent ? previousVersion : Math.incrementExact(previousVersion))
            .parentOutputId(candidate.parentOutputId())
            .build();
    WorkspaceOutputView saved =
        store.upsert(
            lease.ownerId(),
            lease.conversationId(),
            lease.taskId(),
            lease.goalRevision(),
            sandboxRunId,
            view);
    SandboxEventView event =
        SandboxEventView.builder().kind(SandboxEventKind.WORKSPACE_OUTPUT).output(saved).build();
    history.sandboxEvent(lease, event);
    return Optional.of(saved);
  }
}
