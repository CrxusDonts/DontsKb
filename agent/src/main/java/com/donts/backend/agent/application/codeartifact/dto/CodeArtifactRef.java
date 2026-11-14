package com.donts.backend.agent.application.codeartifact.dto;

import com.donts.backend.common.error.*;
import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.UUID;

/**
 * @param artifactId 本人作品标识
 * @param version    固定已发布版本
 */
@JsonInclude(JsonInclude.Include.ALWAYS)
public record CodeArtifactRef(String artifactId, int version) {
  public CodeArtifactRef {
    try {
      artifactId = UUID.fromString(artifactId).toString();
    } catch (RuntimeException invalid) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (version < 1) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }
}
