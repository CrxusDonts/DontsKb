package com.donts.backend.agent.application.sandbox;

import com.donts.backend.agent.application.codeartifact.dto.CodeArtifactRef;
import com.donts.backend.agent.application.codeartifact.dto.CodeArtifactState;
import com.donts.backend.agent.application.codeartifact.dto.CodeArtifactVersion;
import com.donts.backend.agent.application.codeartifact.port.CodeArtifactStore;
import com.donts.backend.agent.application.sandbox.dto.ExecutionInputs;
import com.donts.backend.agent.application.sandbox.port.SandboxAvailability;
import com.donts.backend.agent.application.sandbox.port.SandboxTemplateResolver;
import com.donts.backend.asset.api.AssetApi;
import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.common.error.*;
import java.util.List;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Service;

/**
 * 接纳前的材料与固定作品版本归属检查；已接纳操作先由TaskStore精确回放。
 */
@Service
@RequiredArgsConstructor
public class SandboxAdmissions implements SandboxTemplateResolver {
  /**
   * 附件公开边界。
   */
  private final ObjectProvider<AssetApi> assets;

  /**
   * 已发布固定作品版本。
   */
  private final CodeArtifactStore versions;

  /**
   * 真实运行配置。
   */
  private final SandboxAvailability availability;

  public void validate(String owner, ExecutionInputs options) {
    AssetApi api = assets.getIfAvailable();
    if (api == null && !options.inputAssetIds().isEmpty()) {
      throw new BusinessException(ErrorCode.DEPENDENCY_UNAVAILABLE);
    }
    List<AssetView> inputs =
        options.inputAssetIds().isEmpty()
            ? List.of()
            : api.listOwned(owner, options.inputAssetIds());
    if (inputs.size() != options.inputAssetIds().size()) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    if (inputs.stream().anyMatch(f -> f.size() > 6291456)
        || inputs.stream().mapToLong(AssetView::size).sum() > 33554432) {
      throw new BusinessException(ErrorCode.PAYLOAD_TOO_LARGE);
    }
    if (options.reuse() != null) {
      requirePublishedVersion(owner, options.reuse());
    }
  }

  @Override
  public String template(String owner, String taskId, ExecutionInputs options) {
    String template = availability.taskTemplate(owner, taskId);
    template = template == null || template.isBlank() ? null : template;
    if (options.reuse() != null) {
      String required = requirePublishedVersion(owner, options.reuse()).manifest().templateId();
      if (template != null && !java.util.Objects.equals(template, required)) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
    }
    return template;
  }

  private CodeArtifactVersion requirePublishedVersion(String owner, CodeArtifactRef versionId) {
    CodeArtifactVersion version =
        versions
            .version(owner, versionId)
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
    if (!CodeArtifactState.PUBLISHED.getCode().equals(version.state())) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    return version;
  }
}
