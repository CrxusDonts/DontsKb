package com.donts.backend.capture.domain.workflow.model;

import com.donts.backend.capture.domain.model.CaptureAction;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 收集批处理动作，涵盖状态流转与页面关联，不依赖枚举名称。
 */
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

  /**
   * 映射为卡片单卡生命周期动作；仅页面关联动作没有对应单卡流转。
   *
   * @return 对应的单卡状态动作
   */
  public CaptureAction toCaptureAction() {
    return switch (this) {
      case ARCHIVE -> CaptureAction.ARCHIVE;
      case UNARCHIVE -> CaptureAction.UNARCHIVE;
      case TRASH -> CaptureAction.TRASH;
      case RESTORE -> CaptureAction.RESTORE;
      case LINK -> throw new BusinessException(ErrorCode.INVALID_INPUT);
    };
  }

  public static CaptureBatchAction fromCode(String code) {
    for (CaptureBatchAction action : values()) {
      if (action.code.equals(code)) {
        return action;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
