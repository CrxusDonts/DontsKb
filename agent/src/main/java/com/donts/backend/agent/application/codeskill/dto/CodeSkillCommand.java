package com.donts.backend.agent.application.codeskill.dto;

import com.donts.backend.agent.application.codeartifact.dto.CodeArtifactRef;
import com.donts.backend.asset.api.placement.PlacementPaths;
import com.donts.backend.common.error.*;
import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.UUID;
import lombok.Builder;

/**
 * @param operationId  用户显式发布的操作
 * @param baseRevision 已知技能修订，首次为0
 * @param artifact     本人已发布固定版本
 * @param name         稳定技能名
 * @param description  用途
 * @param entrypoint   固定版本内的源码入口
 * @param parameters   参数和输入说明，无额外权限
 */
@Builder(toBuilder = true)
@JsonInclude(JsonInclude.Include.ALWAYS)
public record CodeSkillCommand(
    String operationId,
    long baseRevision,
    CodeArtifactRef artifact,
    String name,
    String description,
    String entrypoint,
    String parameters) {
  public CodeSkillCommand {
    try {
      UUID.fromString(operationId);
      entrypoint = PlacementPaths.path(entrypoint);
    } catch (RuntimeException invalid) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (baseRevision < 0
        || artifact == null
        || name == null
        || !name.matches("[a-z][a-z0-9-]{0,62}")
        || description == null
        || description.isBlank()
        || description.length() > 1000
        || parameters == null
        || parameters.length() > 2000) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }
}
