package com.donts.backend.blog.domain.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;

/**
 * 发布版本独立媒体清单，key与私有assetId不同。
 *
 * @param key             独立公开资源键，空值表示只保留不开放
 * @param assetId         私有资源标识
 * @param filename        下载文件名快照
 * @param mimeType        媒体类型快照
 * @param size            字节数快照
 * @param download        是否强制下载
 * @param downloadAllowed 是否由用户显式授权下载，与图片内联展示独立
 * @param role            image/download/cover/avatar/retained用途
 */
public record MediaBinding(
    String key,
    String assetId,
    String filename,
    String mimeType,
    long size,
    boolean download,
    boolean downloadAllowed,
    String role) {
  /**
   * 公开正文图片。
   */
  public static final String ROLE_IMAGE = "image";

  /**
   * 用户显式选择的下载资源。
   */
  public static final String ROLE_DOWNLOAD = "download";

  /**
   * 公开文章封面。
   */
  public static final String ROLE_COVER = "cover";

  /**
   * 公开站点头像。
   */
  public static final String ROLE_AVATAR = "avatar";

  /**
   * 版本保留但不开放的资源。
   */
  public static final String ROLE_RETAINED = "retained";

  public MediaBinding {
    if ((download && !downloadAllowed) || (key == null && (download || downloadAllowed))) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  /**
   * 只有具备公开键、允许内联的安全图片才能展示。
   */
  public boolean canDisplayImage() {
    return key != null && !download && PublishingRules.IMAGE_TYPES.contains(mimeType);
  }

  /**
   * 下载入口必须同时具备独立公开键与显式下载授权。
   */
  public boolean canDownload() {
    return key != null && downloadAllowed;
  }
}
