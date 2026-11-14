package com.donts.backend.agent.application.sandbox.dto;

import com.donts.backend.agent.application.codeartifact.dto.CodeArtifactRef;
import com.donts.backend.common.error.*;
import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.*;

/**
 * @param inputAssetIds 冻结输入
 * @param reuse         固定复用版本
 */
@JsonInclude(JsonInclude.Include.ALWAYS)
public record ExecutionInputs(List<String> inputAssetIds, CodeArtifactRef reuse) {
  public ExecutionInputs {
    try {
      inputAssetIds =
          inputAssetIds == null
              ? List.of()
              : inputAssetIds.stream()
                  .map(id -> UUID.fromString(id).toString())
                  .distinct()
                  .sorted()
                  .toList();
    } catch (RuntimeException invalid) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    if (inputAssetIds.size() > 5) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  public static ExecutionInputs empty() {
    return new ExecutionInputs(List.of(), null);
  }
}
