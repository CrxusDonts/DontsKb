package com.donts.backend.knowledge.api.edit;

import lombok.Getter;
import lombok.RequiredArgsConstructor;

/**
 * Markdown 交换与语义结构转换产出的非致命转换告警编码。
 */
@Getter
@RequiredArgsConstructor
public enum MarkdownWarningCode {
  /**
   * 部分原生结构或文字样式无法由 Markdown 无损表示。
   */
  LOSSY_FORMAT("lossy_format", "部分结构或文字样式无法由 Markdown 无损表示，已尽量保留文字"),

  /**
   * 代码围栏附带信息无法完整表示为原生语言标识时按文字保留。
   */
  FENCE_INFO_AS_TEXT("fence_info_as_text", "无法表示的代码围栏信息已保留为文字"),

  /**
   * 内联或块级 HTML 已保留为普通文字且不执行内容。
   */
  HTML_AS_TEXT("html_as_text", "HTML 已保留为普通文字，不执行其中内容"),

  /**
   * 不安全链接已移除目标并保留展示文字。
   */
  UNSAFE_LINK("unsafe_link", "无法安全表示的链接已移除目标并保留文字"),

  /**
   * 无法转换为独立附件块的资源链接已保留原 Markdown 文字。
   */
  ASSET_POSITION_AS_TEXT("asset_position_as_text", "资源链接无法表示为独立附件块，已保留原 Markdown 文字"),

  /**
   * 远程或普通图片链接已保留原 Markdown 文字而不拉取远程资源。
   */
  IMAGE_AS_TEXT("image_as_text", "图片已保留为原 Markdown 文字，不读取远程资源"),

  /**
   * 任务列表转换或拆解为普通块后已移除勾选状态。
   */
  TASK_CHECKED_STATE_REMOVED("TASK_CHECKED_STATE_REMOVED", "任务列表转换后不再保存勾选状态，项目正文及身份保留。");

  /**
   * 稳定告警编码（严格保留既有公开大小写约定）。
   */
  private final String code;

  /**
   * 默认中文说明。
   */
  private final String desc;

  /**
   * 构造使用默认中文说明的 {@link MarkdownWarning}。
   *
   * @return 告警值对象
   */
  public MarkdownWarning toWarning() {
    return new MarkdownWarning(code, desc);
  }

  /**
   * 构造保留细化上下文说明的 {@link MarkdownWarning}。
   *
   * @param customDesc 场景细化中文说明
   * @return 告警值对象
   */
  public MarkdownWarning toWarning(String customDesc) {
    return new MarkdownWarning(code, customDesc);
  }
}
