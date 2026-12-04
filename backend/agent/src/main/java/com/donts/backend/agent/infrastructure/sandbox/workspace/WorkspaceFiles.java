package com.donts.backend.agent.infrastructure.sandbox.workspace;

import com.donts.backend.agent.application.material.MaterialContentReader;
import com.donts.backend.agent.application.material.dto.*;
import com.donts.backend.agent.application.material.port.TaskMaterialStore;
import com.donts.backend.agent.application.sandbox.dto.*;
import com.donts.backend.agent.application.sandbox.dto.WorkspaceInputNaming;
import com.donts.backend.agent.application.sandbox.port.SandboxStore;
import com.donts.backend.agent.application.task.dto.*;
import com.donts.backend.agent.application.task.port.TaskFence;
import com.donts.backend.agent.domain.task.service.ContentDigests;
import com.donts.backend.agent.infrastructure.sandbox.FencedSandbox;
import com.donts.backend.asset.api.*;
import com.donts.backend.asset.api.AssetApi.*;
import com.donts.backend.asset.api.placement.*;
import com.donts.backend.common.error.*;
import com.donts.backend.common.json.JsonUtils;
import com.donts.backend.knowledge.api.KnowledgeApi;
import com.donts.backend.knowledge.api.KnowledgeApi.DocumentSnapshot;
import com.donts.backend.knowledge.domain.content.editor.model.EditorAssetReference;
import com.donts.backend.knowledge.domain.content.editor.model.EditorAssetUsage;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import java.nio.charset.StandardCharsets;
import java.util.*;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;

/**
 * 明确授权的输入投影（可读文件名 + 文章内嵌图片 + 任务中途增量刷新）和固定版本装载；不遍历用户附件或源会话。
 */
@Component
public class WorkspaceFiles {
  /** 输入总字节上限 32 MiB。 */
  private static final long MAX_INPUT_BYTES = 33554432L;

  /** 单文件字节上限 6 MiB。 */
  private static final int MAX_FILE_BYTES = 6291456;

  /** 清单字段：路径。 */
  private static final String KEY_PATH = "path";

  /** 清单字段：私有资产标识。 */
  private static final String KEY_ASSET_ID = "assetId";

  /** 清单字段：原始文件名。 */
  private static final String KEY_FILE_NAME = "fileName";

  /** 清单字段：媒体类型。 */
  private static final String KEY_CONTENT_TYPE = "contentType";

  /** 清单字段：字节大小。 */
  private static final String KEY_SIZE = "size";

  /** 清单字段：SHA-256 摘要。 */
  private static final String KEY_SHA256 = "sha256";

  /** 清单字段：条目类型。 */
  private static final String KEY_KIND = "kind";

  /** 只读输入目录相对前缀。 */
  private static final String INPUTS_PREFIX = "inputs/";

  /** 输入清单文件在沙箱内的相对路径。 */
  private static final String MANIFEST_PATH = INPUTS_PREFIX + "manifest.json";

  /** 冻结任务授权与模板。 */
  private final SandboxStore options;

  /** 归属及字节完整性。 */
  private final ObjectProvider<AssetApi> assets;

  /** 输入存证也按产品目录幂等保存。 */
  private final ObjectProvider<AssetUploadApi> uploads;

  /** 当前任务租约围栏。 */
  private final TaskFence fence;

  /** 任务冻结材料存储。 */
  private final TaskMaterialStore materialStore;

  /** 内联/附件材料的统一校验。 */
  private final MaterialContentReader materials;

  /** 知识公开快照（用于同步挂载文档中的内嵌图片）。 */
  private final ObjectProvider<KnowledgeApi> knowledge;

  @Autowired
  public WorkspaceFiles(
      SandboxStore options,
      ObjectProvider<AssetApi> assets,
      ObjectProvider<AssetUploadApi> uploads,
      TaskFence fence,
      TaskMaterialStore materialStore,
      MaterialContentReader materials,
      ObjectProvider<KnowledgeApi> knowledge) {
    this.options = options;
    this.assets = assets;
    this.uploads = uploads;
    this.fence = fence;
    this.materialStore = materialStore;
    this.materials = materials;
    this.knowledge = knowledge;
  }

  public WorkspaceFiles(
      SandboxStore options,
      ObjectProvider<AssetApi> assets,
      ObjectProvider<AssetUploadApi> uploads,
      TaskFence fence,
      TaskMaterialStore materialStore,
      MaterialContentReader materials) {
    this(options, assets, uploads, fence, materialStore, materials, null);
  }

  public ExecutionInputs inputs(RunLease lease) {
    return options.options(lease.ownerId(), lease.taskId());
  }

  public Set<String> importInputs(RunLease lease, FencedSandbox sandbox) throws Exception {
    fence.fenced(lease, () -> null);
    ExecutionInputs context = inputs(lease);
    List<Map<String, Object>> manifest = new ArrayList<>();
    Set<String> projectedMaterialIds = new LinkedHashSet<>();
    Set<String> usedAssetNames = new HashSet<>();
    Set<String> usedMaterialNames = new HashSet<>();
    List<WorkspaceFile> batch = new ArrayList<>();
    long[] total = {0L};
    for (MaterialView material : materialStore.materialViews(lease)) {
      Map<String, Object> entry = projectMaterial(lease, material, usedMaterialNames, total, batch);
      manifest.add(entry);
      projectedMaterialIds.add(material.id());
    }
    for (String id : context.inputAssetIds()) {
      AssetDownload input = assetApi().read(lease.ownerId(), id);
      byte[] bytes = input.bytes();
      total[0] += bytes.length;
      limit(total[0]);
      String fullPath =
          WorkspaceInputNaming.assetSandboxPath(id, input.metadata().fileName(), usedAssetNames);
      String relUnderInputs = stripInputsPrefix(fullPath);
      recordInput(lease, id, relUnderInputs, bytes, batch);
      Map<String, Object> row = new LinkedHashMap<>();
      row.put(KEY_PATH, fullPath);
      row.put(KEY_ASSET_ID, id);
      row.put(KEY_FILE_NAME, input.metadata().fileName());
      row.put(KEY_CONTENT_TYPE, input.metadata().contentType());
      row.put(KEY_SIZE, input.metadata().size());
      row.put(KEY_SHA256, input.metadata().sha256());
      row.put(KEY_KIND, "asset");
      manifest.add(row);
    }
    byte[] index = JsonUtils.toJson(manifest).getBytes(StandardCharsets.UTF_8);
    batch.add(new WorkspaceFile(MANIFEST_PATH, index));
    sandbox.projectReadOnlyBatch(batch);
    return projectedMaterialIds;
  }

  /**
   * 将任务中途新读取并冻结的文章/收集材料及其内嵌图片增量同步到运行中的沙箱 inputs/ 目录。
   */
  public List<Map<String, Object>> syncMaterials(
      RunLease lease,
      FencedSandbox sandbox,
      Set<String> projectedMaterialIds,
      Collection<String> filterIds)
      throws Exception {
    fence.fenced(lease, () -> null);
    List<MaterialView> allMaterials = materialStore.materialViews(lease);
    Set<String> filter = filterIds == null || filterIds.isEmpty() ? null : new HashSet<>(filterIds);
    List<MaterialView> pending =
        allMaterials.stream()
            .filter(m -> !projectedMaterialIds.contains(m.id()))
            .filter(
                m ->
                    filter == null
                        || filter.contains(m.id())
                        || (m.documentId() != null && filter.contains(m.documentId()))
                        || (m.captureId() != null && filter.contains(m.captureId())))
            .toList();
    if (pending.isEmpty()) {
      return List.of();
    }
    Set<String> usedMaterialNames = new HashSet<>();
    for (MaterialView existing : allMaterials) {
      if (projectedMaterialIds.contains(existing.id())) {
        WorkspaceInputNaming.materialSandboxPath(
            existing.id(),
            existing.documentId(),
            existing.captureId(),
            existing.title(),
            usedMaterialNames);
      }
    }
    long[] total = {estimateProjectedBytes(lease, allMaterials, projectedMaterialIds)};
    List<Map<String, Object>> newlyProjected = new ArrayList<>();
    List<WorkspaceFile> batch = new ArrayList<>();
    Set<String> stagedProjectedIds = new LinkedHashSet<>(projectedMaterialIds);
    for (MaterialView material : pending) {
      Map<String, Object> entry = projectMaterial(lease, material, usedMaterialNames, total, batch);
      newlyProjected.add(entry);
      stagedProjectedIds.add(material.id());
    }
    byte[] index = buildManifestBytes(lease, allMaterials, stagedProjectedIds);
    batch.add(new WorkspaceFile(MANIFEST_PATH, index));
    sandbox.projectReadOnlyBatch(batch);
    projectedMaterialIds.addAll(stagedProjectedIds);
    return List.copyOf(newlyProjected);
  }

  private long estimateProjectedBytes(
      RunLease lease, List<MaterialView> allMaterials, Set<String> projectedMaterialIds) {
    long bytes = 0L;
    for (MaterialView material : allMaterials) {
      if (projectedMaterialIds.contains(material.id())) {
        bytes += Math.max(0L, material.byteSize());
        if (material.documentId() != null) {
          for (Map<String, Object> image :
              describeDocumentImages(lease, material.documentId(), "inputs/documents/tmp.md")) {
            Object size = image.get(KEY_SIZE);
            if (size instanceof Number n) {
              bytes += Math.max(0L, n.longValue());
            }
          }
        }
      }
    }
    ExecutionInputs context = inputs(lease);
    AssetApi api = assets.getIfAvailable();
    if (api != null && !context.inputAssetIds().isEmpty()) {
      for (AssetView view : api.listOwned(lease.ownerId(), context.inputAssetIds())) {
        bytes += Math.max(0L, view.size());
      }
    }
    return bytes;
  }

  private List<Map<String, Object>> describeDocumentImages(
      RunLease lease, String documentId, String materialSandboxPath) {
    KnowledgeApi knowledgeApi = knowledge == null ? null : knowledge.getIfAvailable();
    AssetApi assetApi = assets.getIfAvailable();
    if (knowledgeApi == null || assetApi == null) {
      return List.of();
    }
    DocumentSnapshot snapshot;
    try {
      snapshot = knowledgeApi.readSnapshot(lease.ownerId(), documentId);
    } catch (BusinessException unavailable) {
      return List.of();
    }
    List<EditorAssetReference> refs = collectImageRefs(snapshot.content().editor());
    if (refs.isEmpty()) {
      return List.of();
    }
    List<String> distinctIds = refs.stream().map(EditorAssetReference::assetId).distinct().toList();
    Map<String, AssetView> owned = new LinkedHashMap<>();
    for (AssetView view : assetApi.listOwned(lease.ownerId(), distinctIds)) {
      owned.put(view.id(), view);
    }
    Set<String> usedImageNames = new HashSet<>();
    List<Map<String, Object>> result = new ArrayList<>();
    for (String assetId : distinctIds) {
      AssetView meta = owned.get(assetId);
      if (meta == null || meta.size() > MAX_FILE_BYTES) {
        continue;
      }
      String imgPath =
          WorkspaceInputNaming.documentImageSandboxPath(
              materialSandboxPath, assetId, meta.fileName(), usedImageNames);
      result.add(
          Map.of(
              KEY_PATH,
              imgPath,
              KEY_ASSET_ID,
              assetId,
              KEY_FILE_NAME,
              meta.fileName(),
              KEY_CONTENT_TYPE,
              meta.contentType(),
              KEY_SIZE,
              meta.size()));
    }
    return List.copyOf(result);
  }

  private byte[] buildManifestBytes(
      RunLease lease, List<MaterialView> allMaterials, Set<String> projectedMaterialIds) {
    List<Map<String, Object>> manifest = new ArrayList<>();
    Set<String> usedMaterialNames = new HashSet<>();
    for (MaterialView material : allMaterials) {
      if (!projectedMaterialIds.contains(material.id())) {
        continue;
      }
      String fullPath =
          WorkspaceInputNaming.materialSandboxPath(
              material.id(),
              material.documentId(),
              material.captureId(),
              material.title(),
              usedMaterialNames);
      Map<String, Object> row = new LinkedHashMap<>();
      row.put(KEY_PATH, fullPath);
      row.put("materialId", material.id());
      if (material.documentId() != null) {
        row.put("documentId", material.documentId());
        List<Map<String, Object>> images =
            describeDocumentImages(lease, material.documentId(), fullPath);
        if (!images.isEmpty()) {
          row.put("images", images);
        }
      }
      if (material.captureId() != null) {
        row.put("captureId", material.captureId());
      }
      row.put("title", material.title());
      row.put(KEY_SHA256, material.sha256());
      row.put(KEY_KIND, "material");
      manifest.add(row);
    }
    ExecutionInputs context = inputs(lease);
    AssetApi api = assets.getIfAvailable();
    if (api != null && !context.inputAssetIds().isEmpty()) {
      Map<String, AssetView> owned = new LinkedHashMap<>();
      for (AssetView view : api.listOwned(lease.ownerId(), context.inputAssetIds())) {
        owned.put(view.id(), view);
      }
      Set<String> usedAssetNames = new HashSet<>();
      for (String id : context.inputAssetIds()) {
        AssetView meta = owned.get(id);
        if (meta == null) {
          continue;
        }
        String fullPath =
            WorkspaceInputNaming.assetSandboxPath(id, meta.fileName(), usedAssetNames);
        Map<String, Object> row = new LinkedHashMap<>();
        row.put(KEY_PATH, fullPath);
        row.put(KEY_ASSET_ID, id);
        row.put(KEY_FILE_NAME, meta.fileName());
        row.put(KEY_CONTENT_TYPE, meta.contentType());
        row.put(KEY_SIZE, meta.size());
        row.put(KEY_SHA256, meta.sha256());
        row.put(KEY_KIND, "asset");
        manifest.add(row);
      }
    }
    return JsonUtils.toJson(manifest).getBytes(StandardCharsets.UTF_8);
  }

  private Map<String, Object> projectMaterial(
      RunLease lease,
      MaterialView material,
      Set<String> usedMaterialNames,
      long[] total,
      List<WorkspaceFile> batch) {
    MaterialContent frozen =
        materialStore.readMaterial(lease.ownerId(), lease.taskId(), material.id());
    byte[] bytes = materials.content(lease.ownerId(), frozen).getBytes(StandardCharsets.UTF_8);
    total[0] += bytes.length;
    limit(total[0]);
    String fullPath =
        WorkspaceInputNaming.materialSandboxPath(
            material.id(),
            material.documentId(),
            material.captureId(),
            material.title(),
            usedMaterialNames);
    recordInput(lease, material.id(), stripInputsPrefix(fullPath), bytes, batch);
    List<Map<String, Object>> images =
        material.documentId() != null
            ? projectDocumentImages(lease, material.documentId(), fullPath, total, batch)
            : List.of();
    Map<String, Object> row = new LinkedHashMap<>();
    row.put(KEY_PATH, fullPath);
    row.put("materialId", material.id());
    if (material.documentId() != null) {
      row.put("documentId", material.documentId());
    }
    if (material.captureId() != null) {
      row.put("captureId", material.captureId());
    }
    row.put("title", material.title());
    row.put(KEY_SHA256, material.sha256());
    row.put(KEY_KIND, "material");
    if (!images.isEmpty()) {
      row.put("images", images);
    }
    return row;
  }

  private List<Map<String, Object>> projectDocumentImages(
      RunLease lease,
      String documentId,
      String materialSandboxPath,
      long[] total,
      List<WorkspaceFile> batch) {
    KnowledgeApi knowledgeApi = knowledge == null ? null : knowledge.getIfAvailable();
    AssetApi assetApi = assets.getIfAvailable();
    if (knowledgeApi == null || assetApi == null) {
      return List.of();
    }
    DocumentSnapshot snapshot;
    try {
      snapshot = knowledgeApi.readSnapshot(lease.ownerId(), documentId);
    } catch (BusinessException unavailable) {
      return List.of();
    }
    List<EditorAssetReference> refs = collectImageRefs(snapshot.content().editor());
    if (refs.isEmpty()) {
      return List.of();
    }
    Set<String> seenAssetIds = new LinkedHashSet<>();
    Set<String> usedImageNames = new HashSet<>();
    List<Map<String, Object>> projected = new ArrayList<>();
    for (EditorAssetReference ref : refs) {
      if (!seenAssetIds.add(ref.assetId())) {
        continue;
      }
      AssetDownload download;
      try {
        download = assetApi.read(lease.ownerId(), ref.assetId());
      } catch (BusinessException unavailable) {
        continue;
      }
      byte[] imgBytes = download.bytes();
      if (imgBytes == null
          || imgBytes.length > MAX_FILE_BYTES
          || total[0] + imgBytes.length > MAX_INPUT_BYTES) {
        continue;
      }
      total[0] += imgBytes.length;
      String imgPath =
          WorkspaceInputNaming.documentImageSandboxPath(
              materialSandboxPath, ref.assetId(), download.metadata().fileName(), usedImageNames);
      batch.add(new WorkspaceFile(imgPath, imgBytes));
      projected.add(
          Map.of(
              KEY_PATH,
              imgPath,
              KEY_ASSET_ID,
              ref.assetId(),
              KEY_FILE_NAME,
              download.metadata().fileName(),
              KEY_CONTENT_TYPE,
              download.metadata().contentType(),
              KEY_SIZE,
              download.metadata().size()));
    }
    return List.copyOf(projected);
  }

  private static List<EditorAssetReference> collectImageRefs(EditorNode root) {
    List<EditorAssetReference> result = new ArrayList<>();
    if (root == null) {
      return result;
    }
    ArrayDeque<EditorNode> stack = new ArrayDeque<>();
    stack.push(root);
    while (!stack.isEmpty()) {
      EditorNode node = stack.pop();
      for (EditorAssetReference ref : node.localAssetReferences()) {
        if (ref.usage() == EditorAssetUsage.IMAGE) {
          result.add(ref);
        }
      }
      List<EditorNode> children = node.children();
      for (int i = children.size() - 1; i >= 0; i--) {
        stack.push(children.get(i));
      }
    }
    return result;
  }

  private static String stripInputsPrefix(String fullPath) {
    return fullPath.startsWith(INPUTS_PREFIX)
        ? fullPath.substring(INPUTS_PREFIX.length())
        : fullPath;
  }

  private void recordInput(
      RunLease lease, String id, String path, byte[] bytes, List<WorkspaceFile> batch) {
    String operation =
        UUID.nameUUIDFromBytes(
                (lease.taskId() + ":" + id + ":" + ContentDigests.sha256(bytes))
                    .getBytes(StandardCharsets.UTF_8))
            .toString();
    TaskFilePlacement placement =
        new TaskFilePlacement(
            lease.conversationId(), lease.taskId(), TaskFileArea.INPUTS, id, "content");
    AssetUploadApi uploader = uploads.getIfAvailable();
    if (uploader == null) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    uploader.uploadOnce(
        lease.ownerId(),
        operation,
        placement,
        "content",
        MediaType.APPLICATION_OCTET_STREAM_VALUE,
        bytes);
    fence.fenced(lease, () -> null);
    batch.add(new WorkspaceFile(INPUTS_PREFIX + path, bytes));
  }

  private AssetApi assetApi() {
    AssetApi api = assets.getIfAvailable();
    if (api == null) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    return api;
  }

  private void limit(long total) {
    if (total > MAX_INPUT_BYTES) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
  }
}
