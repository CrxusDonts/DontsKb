package com.donts.backend.blog.domain.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 博客正文转换时产生的警告，供作者查看。
 */
@Getter
@RequiredArgsConstructor
public enum ProjectionWarning {
  /**
   * 指向未公开文档的内部链接已降级为纯文本。
   */
  PRIVATE_LINK_AS_TEXT("private_link_as_text", "私有内部链接降级为文本"),
  /**
   * 未公开或禁止公开展示的资源已降级为纯文本或隐藏。
   */
  RESOURCE_NOT_PUBLIC("resource_not_public", "未公开资源降级为文本"),
  /**
   * 历史投影使用的下载提示，保留已冻结快照的告警语义。
   */
  HTML_DOWNLOAD_ONLY("html_download_only", "HTML作品仅开放下载"),
  /** 离线公开作品引用了原文中允许加载的外部资源。 */
  HTML_EXTERNAL_RESOURCES_BLOCKED("html_external_resources_blocked", "HTML作品的外部资源不会加载");

  /**
   * 协议与快照中序列化的稳定小写编码。
   */
  private final String code;

  /**
   * 降级警告的中文说明。
   */
  private final String desc;

  /**
   * 解析投影警告编码。
   *
   * @param code 警告编码
   * @return 对应的投影警告枚举
   */
  public static ProjectionWarning fromCode(String code) {
    for (ProjectionWarning value : values()) {
      if (value.code.equals(code)) {
        return value;
      }
    }
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
