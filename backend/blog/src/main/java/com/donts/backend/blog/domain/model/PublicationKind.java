package com.donts.backend.blog.domain.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 博客发布预览与历史快照的目标种类。
 */
@Getter
@RequiredArgsConstructor
public enum PublicationKind {
  /**
   * 单篇文章发布或更新。
   */
  POST("post", "文章发布"),
  /**
   * 站点设置发布或更新。
   */
  SITE("site", "站点发布");

  /**
   * 协议与持久化快照使用的稳定小写编码。
   */
  private final String code;

  /**
   * 快照种类的中文说明。
   */
  private final String desc;

  /**
   * 解析快照中的发布种类编码。
   *
   * @param code 发布种类编码
   * @return 对应的发布种类枚举
   */
  public static PublicationKind fromCode(String code) {
    for (PublicationKind value : values()) {
      if (value.code.equals(code)) {
        return value;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
