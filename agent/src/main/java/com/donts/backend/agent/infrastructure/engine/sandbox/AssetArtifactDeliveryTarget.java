package com.donts.backend.agent.infrastructure.engine.sandbox;

import com.donts.backend.agent.application.codeartifact.CodeArtifacts;
import com.donts.backend.agent.application.codeartifact.dto.*;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailure;
import com.donts.backend.agent.application.sandbox.dto.SandboxFailureCode;
import com.donts.backend.agent.application.task.dto.ExecutionLease;
import com.donts.backend.agent.infrastructure.sandbox.shared.WorkspacePaths;
import com.donts.backend.common.error.BusinessException;
import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.harness.agent.artifact.*;
import lombok.RequiredArgsConstructor;

/**
 * 框架交付只是分文件归档，只有产品commit回执才代表发布。
 */
@RequiredArgsConstructor
public final class AssetArtifactDeliveryTarget implements ArtifactDeliveryTarget {
  /**
   * 正式资产写入用例。
   */
  private final CodeArtifacts code;

  /**
   * 目标任务可信上下文。
   */
  private final ExecutionLease lease;

  @Override
  public ArtifactDeliveryResult deliver(RuntimeContext context, ArtifactDeliveryRequest request) {
    if (context == null
        || !lease.ownerId().equals(context.getUserId())
        || !lease.runId().equals(context.getSessionId())) {
      return ArtifactDeliveryResult.fail(SandboxFailureCode.SANDBOX_CONTEXT_MISSING.getCode());
    }
    if (request.force()) {
      return ArtifactDeliveryResult.fail(SandboxFailureCode.IMMUTABLE_FILE_NO_FORCE.getCode());
    }
    try {
      String path = WorkspacePaths.relative(request.filePath());
      String name = path.substring(path.lastIndexOf('/') + 1);
      if (!name.equals(request.fileName())) {
        return ArtifactDeliveryResult.fail(SandboxFailureCode.CODE_FILE_NAME_FROZEN.getCode());
      }
      CodeArtifactVersion draft =
          code.active(lease)
              .orElseThrow(
                  () -> new SandboxFailure(SandboxFailureCode.PREPARE_CODE_ARTIFACT_FIRST));
      code.receive(lease, draft.id(), path, request.content());
      return ArtifactDeliveryResult.success("文件已归档；须commit_code_artifact才能保存为正式作品版本。");
    } catch (BusinessException invalid) {
      return ArtifactDeliveryResult.fail(invalid.getCode().getCode());
    } catch (SandboxFailure invalid) {
      return ArtifactDeliveryResult.fail(invalid.getCode());
    }
  }
}
