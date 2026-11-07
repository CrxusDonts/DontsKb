package com.donts.backend.capture.domain.workflow.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

@Getter
@RequiredArgsConstructor
public enum CaptureBatchAction {
  /**
   * 保留材料并归档。
   */
  ARCHIVE("archive", "归档"),
  /**
   * 恢复归档前整理状态。
   */
  UNARCHIVE("unarchive", "解除归档"),
  /**
   * 移入回收站。
   */
  TRASH("trash", "回收"),
  /**
   * 从回收站恢复。
   */
  RESTORE("restore", "恢复"),
  /**
   * 添加活动页面关联，保留已有关系。
   */
  LINK("link", "关联页面");

  /**
   * 稳定的小写业务编码。
   */
  private final String code;

  /**
   * 批处理动作的中文含义。
   */
  private final String desc;

  public static CaptureBatchAction fromCode(String code) {
    for (CaptureBatchAction action : values()) {
      if (action.code.equals(code)) {
        return action;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
