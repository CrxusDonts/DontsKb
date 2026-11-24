package com.donts.backend.agent.domain.task.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;

/**
 * 指向特定任务中已冻结材料的稳定引用，用于跨任务按原版本分页回读。
 *
 * @param sourceTaskId 材料最初冻结所在的来源任务标识
 * @param materialId 冻结材料标识
 * @param sha256 冻结正文 UTF-8 字节的 SHA-256 摘要，可为空
 */
public record MaterialRef(String sourceTaskId, String materialId, String sha256)
    implements WorkRef {
  public MaterialRef {
    if (sourceTaskId == null
        || sourceTaskId.isBlank()
        || materialId == null
        || materialId.isBlank()) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    sourceTaskId = sourceTaskId.strip();
    materialId = materialId.strip();
    sha256 = sha256 == null || sha256.isBlank() ? null : sha256.strip();
  }

  @Override
  public String refType() {
    return WorkRefType.MATERIAL.getCode();
  }

  @Override
  public String objectKey() {
    return sourceTaskId + ":" + materialId;
  }

  @Override
  public WorkRefType type() {
    return WorkRefType.MATERIAL;
  }
}
