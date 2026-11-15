package com.donts.backend.agent.application.codeartifact.dto;

import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.asset.api.placement.PlacementPaths;
import com.donts.backend.common.error.*;
import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.Locale;
import java.util.Set;

/**
 * @param role           文件角色
 * @param relativePath   作品目录内相对位置
 * @param workspacePath  工作区内已声明普通文件
 * @param expectedSha256 可选预期摘要
 * @param asset          交付后正式字节回执，模型输入必须为空
 */
@JsonInclude(JsonInclude.Include.ALWAYS)
public record CodeArtifactFile(
    CodeFileRole role,
    String relativePath,
    String workspacePath,
    String expectedSha256,
    AssetView asset) {
  public CodeArtifactFile {
    try {
      relativePath = PlacementPaths.path(relativePath);
      workspacePath = PlacementPaths.path(workspacePath);
    } catch (IllegalArgumentException invalid) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (role == null || expectedSha256 != null && !expectedSha256.matches("[0-9a-f]{64}")) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    for (String part : (relativePath + "/" + workspacePath).toLowerCase(Locale.ROOT).split("/")) {
      if (part.startsWith(".env")
          || Set.of(".ssh", ".npmrc", ".aws", "id_rsa", "id_ed25519", "agent-model.env")
              .contains(part)) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
    }
    if (workspacePath.startsWith("inputs/") || workspacePath.startsWith("skills/")) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  public CodeArtifactFile received(AssetView receipt) {
    return new CodeArtifactFile(role, relativePath, workspacePath, expectedSha256, receipt);
  }
}
