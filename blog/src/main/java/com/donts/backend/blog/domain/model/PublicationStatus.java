package com.donts.backend.blog.domain.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 博客文章及站点的发布生命周期状态，对外与持久化统一使用稳定编码。
 */
@Getter
@RequiredArgsConstructor
public enum PublicationStatus {
  /**
   * 仅存在草稿配置，尚未公开发布。
   */
  UNPUBLISHED("unpublished", "未发布"),
  /**
   * 已有公开可见的当前发布版本。
   */
  PUBLISHED("published", "已发布"),
  /**
   * 曾公开发布但已主动撤回。
   */
  WITHDRAWN("withdrawn", "已撤回");

  /**
   * 协议、查询与持久化使用的稳定小写编码。
   */
  private final String code;

  /**
   * 发布状态的中文说明。
   */
  private final String desc;

  /**
   * 解析外部输入或持久化回执中的发布状态编码。
   *
   * @param code 发布状态编码
   * @return 对应的发布状态枚举
   */
  public static PublicationStatus fromCode(String code) {
    for (PublicationStatus value : values()) {
      if (value.code.equals(code)) {
        return value;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
