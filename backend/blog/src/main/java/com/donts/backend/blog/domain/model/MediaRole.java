package com.donts.backend.blog.domain.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 公开发布快照中绑定资源的用途角色。
 */
@Getter
@RequiredArgsConstructor
public enum MediaRole {
  /**
   * 正文内直接展示的安全图片。
   */
  IMAGE("image", "正文图片"),
  /**
   * 仅允许作为附件下载的资源。
   */
  DOWNLOAD("download", "下载附件"),
  /**
   * 文章封面图片。
   */
  COVER("cover", "文章封面"),
  /**
   * 站点作者头像图片。
   */
  AVATAR("avatar", "站点头像"),
  /**
   * 声明保留但未对公开访客开放下载或展示的资源。
   */
  RETAINED("retained", "保留未公开资源");

  /**
   * 快照 JSON 中记录的稳定小写编码。
   */
  private final String code;

  /**
   * 媒体角色的中文说明。
   */
  private final String desc;

  /**
   * 解析资源绑定记录中的角色编码。
   *
   * @param code 媒体角色编码
   * @return 对应的媒体角色枚举
   */
  public static MediaRole fromCode(String code) {
    for (MediaRole value : values()) {
      if (value.code.equals(code)) {
        return value;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
