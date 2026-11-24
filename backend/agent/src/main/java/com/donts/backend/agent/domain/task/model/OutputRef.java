package com.donts.backend.agent.domain.task.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;

/**
 * 指向沙箱工作区已持久化文件产物精确版本的引用，支持按版本回读与恢复到新工作区继续修改。
 *
 * @param sourceTaskId 产物生成的来源任务标识
 * @param outputId 工作区产物记录标识
 * @param version 产物正整数版本号
 * @param sha256 产物字节的 SHA-256 摘要，可为空
 * @param relativePath 产物相对工作区路径，可为空
 */
public record OutputRef(
    String sourceTaskId, String outputId, int version, String sha256, String relativePath)
    implements WorkRef {
  public OutputRef {
    if (sourceTaskId == null
        || sourceTaskId.isBlank()
        || outputId == null
        || outputId.isBlank()
        || version < 1) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    sourceTaskId = sourceTaskId.strip();
    outputId = outputId.strip();
    sha256 = sha256 == null || sha256.isBlank() ? null : sha256.strip();
    relativePath = relativePath == null || relativePath.isBlank() ? null : relativePath.strip();
  }

  @Override
  public String refType() {
    return WorkRefType.OUTPUT.getCode();
  }

  @Override
  public String objectKey() {
    return outputId + ":v" + version;
  }

  @Override
  public WorkRefType type() {
    return WorkRefType.OUTPUT;
  }
}
