package com.donts.backend.capture.domain.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;

/**
 * 卡片局部更新意图；支持只修改用户标题、置顶或归档，并可选携带乐观锁修订。
 *
 * @param titleProvided 是否显式提供标题或清空标题
 * @param title         新标题，null 表示清空用户标题
 * @param pinned        可选置顶状态变更
 * @param archived      可选归档状态变更
 * @param baseRevision  可选乐观并发基准修订，null 表示服务端原子更新
 */
public record CapturePatch(
    boolean titleProvided, String title, Boolean pinned, Boolean archived, Long baseRevision) {
  public CapturePatch {
    if (!titleProvided && pinned == null && archived == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    title =
        titleProvided
            ? CaptureValidation.optionalText(title, CaptureValidation.MAX_TITLE_CODE_POINTS)
            : null;
    if (baseRevision != null && baseRevision < 1) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }
}
