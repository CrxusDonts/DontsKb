package com.donts.backend.knowledge.domain.content.editor.model;

import java.util.Set;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;

/**
 * 原生正文和跨模块媒体的受支持媒体类型契约。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
public final class EditorMediaTypes {
  /**
   * 原生图片块与外置发布图片共用的媒体类型白名单。
   */
  public static final Set<String> SUPPORTED_IMAGE_MIME_TYPES =
      Set.of("image/png", "image/jpeg", "image/gif", "image/webp", "image/avif");

  /**
   * HTML 嵌入块允许的媒体类型。
   */
  public static final String HTML_MIME_TYPE = "text/html";

  /**
   * 图表源文件允许的纯文本媒体类型。
   */
  public static final String PLAIN_TEXT_MIME_TYPE = "text/plain";

  /**
   * 图表预览图允许的 PNG 图片媒体类型。
   */
  public static final String PNG_MIME_TYPE = "image/png";
}
