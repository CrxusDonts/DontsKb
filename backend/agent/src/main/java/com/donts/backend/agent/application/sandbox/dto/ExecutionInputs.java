package com.donts.backend.agent.application.sandbox.dto;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.List;
import java.util.UUID;

/**
 * 任务挂载的只读本地上传资产输入。
 *
 * @param inputAssetIds 冻结输入资产 UUID 列表（最多 5 项）
 */
@JsonInclude(JsonInclude.Include.ALWAYS)
public record ExecutionInputs(List<String> inputAssetIds) {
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
    return new ExecutionInputs(List.of());
  }
}
