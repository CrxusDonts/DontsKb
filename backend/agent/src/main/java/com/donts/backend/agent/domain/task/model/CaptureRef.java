package com.donts.backend.agent.domain.task.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;

/**
 * 指向收集模块卡片及其观察修订的引用。
 *
 * @param captureId 收集卡片标识
 * @param revision 关联时的卡片修订号（0 表示尚未读取具体修订）
 */
public record CaptureRef(String captureId, long revision) implements WorkRef {
  public CaptureRef {
    if (captureId == null || captureId.isBlank() || revision < 0) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    captureId = captureId.strip();
  }

  @Override
  public String refType() {
    return WorkRefType.CAPTURE.getCode();
  }

  @Override
  public String objectKey() {
    return captureId + ":r" + revision;
  }

  @Override
  public WorkRefType type() {
    return WorkRefType.CAPTURE;
  }
}
