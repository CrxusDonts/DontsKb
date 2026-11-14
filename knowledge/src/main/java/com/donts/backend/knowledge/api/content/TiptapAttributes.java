package com.donts.backend.knowledge.api.content;

import com.donts.backend.knowledge.domain.content.editor.model.EditorMark;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;

/**
 * 原生正文协议的属性键，仅在格式转换边界使用；领域对象继续使用类型化属性。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
public final class TiptapAttributes {
  /**
   * 稳定块标识的协议字段名。
   */
  public static final String BLOCK_ID = "blockId";

  /**
   * 段落文字对齐的协议字段名。
   */
  public static final String TEXT_ALIGN = "textAlign";

  /**
   * 布局对齐的协议字段名。
   */
  public static final String ALIGNMENT = "alignment";

  /**
   * 宽度百分比的协议字段名。
   */
  public static final String WIDTH_PERCENT = "widthPercent";

  /**
   * 块高度的协议字段名。
   */
  public static final String BLOCK_HEIGHT = "blockHeight";

  /**
   * 私有资源标识的协议字段名。
   */
  public static final String ASSET_ID = "assetId";

  /**
   * 资源文件名的协议字段名。
   */
  public static final String FILENAME = "filename";

  /**
   * 资源媒体类型的协议字段名。
   */
  public static final String MIME_TYPE = "mimeType";

  /**
   * 资源字节长度的协议字段名。
   */
  public static final String SIZE = "size";

  /**
   * 替代文字的协议字段名。
   */
  public static final String ALT = "alt";

  /**
   * 资源说明的协议字段名。
   */
  public static final String CAPTION = "caption";

  /**
   * 标题或链接提示的协议字段名。
   */
  public static final String TITLE = "title";

  /**
   * 标题级别的协议字段名。
   */
  public static final String LEVEL = "level";

  /**
   * 代码语言的协议字段名。
   */
  public static final String LANGUAGE = "language";

  /**
   * 任务完成状态的协议字段名。
   */
  public static final String CHECKED = "checked";

  /**
   * 有序列表起始编号的协议字段名。
   */
  public static final String START = "start";

  /**
   * 有序列表编号样式的协议字段名。
   */
  public static final String LIST_TYPE = "type";

  /**
   * 提示块类型的协议字段名。
   */
  public static final String KIND = "kind";

  /**
   * 分栏比例的协议字段名。
   */
  public static final String RATIOS = "ratios";

  /**
   * 单元格跨列数的协议字段名。
   */
  public static final String COLSPAN = "colspan";

  /**
   * 单元格跨行数的协议字段名。
   */
  public static final String ROWSPAN = "rowspan";

  /**
   * 单元格各列宽度的协议字段名。
   */
  public static final String COLWIDTH = "colwidth";

  /**
   * 表格对齐的协议字段名。
   */
  public static final String ALIGN = "align";

  /**
   * 内部链接目标文档的协议字段名。
   */
  public static final String TARGET_DOCUMENT_ID = "targetDocumentId";

  /**
   * 内部链接目标块的协议字段名。
   */
  public static final String TARGET_BLOCK_ID = "targetBlockId";

  /**
   * 内部链接展示文字的协议字段名。
   */
  public static final String LABEL = "label";

  /**
   * 图表源文件资源的协议字段名。
   */
  public static final String SOURCE_ASSET_ID = "sourceAssetId";

  /**
   * 图表预览资源的协议字段名。
   */
  public static final String PREVIEW_ASSET_ID = "previewAssetId";

  /**
   * 嵌入内容高度的协议字段名。
   */
  public static final String HEIGHT = "height";

  /**
   * 是否声明依赖外部资源的协议字段名。
   */
  public static final String EXTERNAL_RESOURCES = "externalResources";

  /**
   * 链接目标的协议字段名。
   */
  public static final String HREF = EditorMark.HREF;

  /**
   * 链接打开方式的协议字段名。
   */
  public static final String TARGET = EditorMark.TARGET;

  /**
   * 链接关系的协议字段名。
   */
  public static final String REL = EditorMark.REL;

  /**
   * 链接样式类的协议字段名。
   */
  public static final String CSS_CLASS = EditorMark.CSS_CLASS;

  /**
   * 文字或背景颜色的协议字段名。
   */
  public static final String COLOR = EditorMark.COLOR;
}
