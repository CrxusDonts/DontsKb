package com.donts.backend.capture.domain.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 收集箱列表视图筛选模式。
 */
@Getter
@RequiredArgsConstructor
public enum CaptureViewType {
  /**
   * 全部活跃（未归档且未进入回收站）卡片。
   */
  ALL("all", "全部"),
  /**
   * 活跃卡片按创建时间倒序，不优先展示置顶卡片。
   */
  RECENT("recent", "最近收集"),
  /**
   * 已置顶活跃卡片。
   */
  PINNED("pinned", "置顶"),
  /**
   * 已归档且未进入回收站的卡片。
   */
  ARCHIVED("archived", "归档"),
  /**
   * 回收站内的卡片。
   */
  TRASHED("trashed", "回收站"),
  /**
   * 从活跃卡片中随机漫步抽样。
   */
  RANDOM("random", "随机漫步");

  /**
   * 查询参数使用的稳定小写编码。
   */
  private final String code;

  /**
   * 视图的中文含义。
   */
  private final String desc;

  public static CaptureViewType fromCode(String code) {
    if (code == null || code.isBlank()) {
      return ALL;
    }
    for (CaptureViewType value : values()) {
      if (value.code.equals(code)) {
        return value;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
