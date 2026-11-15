package com.donts.backend.agent.infrastructure.sandbox.workspace;

import com.donts.backend.agent.application.codeartifact.CodeArtifacts;
import com.donts.backend.agent.application.codeartifact.dto.*;
import com.donts.backend.agent.application.material.MaterialContentReader;
import com.donts.backend.agent.application.material.dto.*;
import com.donts.backend.agent.application.sandbox.dto.*;
import com.donts.backend.agent.application.sandbox.port.SandboxStore;
import com.donts.backend.agent.application.task.dto.*;
import com.donts.backend.agent.application.task.port.FencedTaskMaterials;
import com.donts.backend.agent.infrastructure.sandbox.FencedSandbox;
import com.donts.backend.agent.infrastructure.sandbox.ManagedSandbox;
import com.donts.backend.asset.api.*;
import com.donts.backend.asset.api.AssetApi.*;
import com.donts.backend.asset.api.placement.*;
import com.donts.backend.common.error.*;
import com.donts.backend.common.json.JsonUtils;
import java.nio.charset.StandardCharsets;
import java.util.*;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;

/**
 * 明确授权的输入投影和固定版本装载；不遍历用户附件或源会话。
 */
@Component
@RequiredArgsConstructor
public class WorkspaceFiles {
  /**
   * 冻结任务授权与模板。
   */
  private final SandboxStore options;

  /**
   * 本人正式版本。
   */
  private final CodeArtifacts code;

  /**
   * 归属及字节完整性。
   */
  private final ObjectProvider<AssetApi> assets;

  /**
   * 输入存证也按产品目录幂等保存。
   */
  private final ObjectProvider<AssetUploadApi> uploads;

  /**
   * 当前任务围栏与冻结材料。
   */
  private final FencedTaskMaterials tasks;

  /**
   * 内联/附件材料的统一校验。
   */
  private final MaterialContentReader materials;

  public ExecutionInputs inputs(ExecutionLease lease) {
    return options.options(lease.ownerId(), lease.taskId());
  }

  public void importInputs(ExecutionLease lease, FencedSandbox sandbox) throws Exception {
    tasks.fenced(lease, () -> null);
    ExecutionInputs context = inputs(lease);
    List<Map<String, Object>> manifest = new ArrayList<>();
    long total = 0;
    for (MaterialView material : tasks.materialViews(lease)) {
      MaterialContent frozen = tasks.readMaterial(lease.ownerId(), lease.taskId(), material.id());
      byte[] bytes = materials.content(lease.ownerId(), frozen).getBytes(StandardCharsets.UTF_8);
      total += bytes.length;
      limit(total);
      String path = "materials/" + material.id() + "/content.txt";
      input(lease, sandbox, material.id(), path, bytes);
      manifest.add(
          Map.of(
              "path",
              path,
              "title",
              material.title(),
              "sha256",
              material.sha256(),
              "kind",
              "material"));
    }
    for (String id : context.inputAssetIds()) {
      AssetDownload input = assetApi().read(lease.ownerId(), id);
      byte[] bytes = input.bytes();
      total += bytes.length;
      limit(total);
      String path = "assets/" + id + "/content";
      input(lease, sandbox, id, path, bytes);
      manifest.add(
          Map.of(
              "path",
              path,
              "fileName",
              input.metadata().fileName(),
              "sha256",
              input.metadata().sha256(),
              "kind",
              "asset"));
    }
    byte[] index = JsonUtils.toJson(manifest).getBytes(StandardCharsets.UTF_8);
    sandbox.projectReadOnly("inputs/manifest.json", index);
  }

  public void importReuse(ExecutionLease lease, FencedSandbox sandbox) throws Exception {
    ExecutionInputs context = inputs(lease);
    if (context.reuse() != null) {
      load(lease, sandbox, context.reuse());
    }
  }

  private void input(
      ExecutionLease lease, FencedSandbox sandbox, String id, String path, byte[] bytes)
      throws Exception {
    String operation =
        UUID.nameUUIDFromBytes(
                (lease.taskId() + ":" + id + ":" + CodeArtifacts.hash(bytes))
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
    tasks.fenced(lease, () -> null);
    sandbox.projectReadOnly("inputs/" + path, bytes);
  }

  public CodeArtifactVersion load(ExecutionLease lease, ManagedSandbox sandbox, CodeArtifactRef ref)
      throws Exception {
    CodeArtifactVersion version = tasks.fenced(lease, () -> code.get(lease.ownerId(), ref));
    if (!Objects.equals(
        options.template(lease.ownerId(), lease.taskId()), version.manifest().templateId())) {
      throw new SandboxFailure(SandboxFailureCode.CODE_TEMPLATE_MISMATCH);
    }
    long total = 0;
    for (CodeArtifactFile file : version.files()) {
      if (file.asset() == null) {
        throw new SandboxFailure(SandboxFailureCode.CODE_FILE_MISSING);
      }
      AssetDownload data = assetApi().read(lease.ownerId(), file.asset().id());
      byte[] bytes = data.bytes();
      total += bytes.length;
      limit(total);
      if (bytes.length > 6291456
          || !CodeArtifacts.hash(bytes).equals(file.asset().sha256())
          || bytes.length != file.asset().size()) {
        throw new SandboxFailure(SandboxFailureCode.CODE_FILE_DIGEST_MISMATCH);
      }
      sandbox.uploadFile(file.workspacePath(), bytes);
    }
    return version;
  }

  private AssetApi assetApi() {
    AssetApi api = assets.getIfAvailable();
    if (api == null) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    return api;
  }

  private void limit(long total) {
    if (total > 33554432) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
  }
}
