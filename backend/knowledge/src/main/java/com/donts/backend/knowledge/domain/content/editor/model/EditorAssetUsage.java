package com.donts.backend.knowledge.domain.content.editor.model;

import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * 原生正文资源用途，各用途由应用层执行不同媒体规则。
 */
@Getter
@RequiredArgsConstructor
public enum EditorAssetUsage {
  /**
   * 正文图片。
   */
  IMAGE("image", "正文图片"),
  /**
   * 通用文件。
   */
  ATTACHMENT("attachment", "文件附件"),
  /**
   * 独立沙箱展示的 HTML 作品。
   */
  HTML_EMBED("html_embed", "HTML作品"),
  /**
   * 可继续编辑的图表源文件。
   */
  DIAGRAM_SOURCE("diagram_source", "图表源文件"),
  /**
   * 图表的 PNG 预览。
   */
  DIAGRAM_PREVIEW("diagram_preview", "图表预览");

  /**
   * 稳定用途编码。
   */
  private final String code;

  /**
   * 用途中文说明。
   */
  private final String desc;
}
