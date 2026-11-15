package com.donts.backend.knowledge.domain.content.editor.model;

import com.donts.backend.knowledge.domain.content.editor.service.EditorSchema;
import java.util.Map;

/**
 * 原生文字样式，属性按样式类型校验，不把链接或颜色降为字符串。
 *
 * @param type  样式编码
 * @param attrs 允许的属性，保留明确空值
 */
public record EditorMark(String type, Map<String, Object> attrs) {
  /**
   * 超链接目标地址属性键。
   */
  public static final String HREF = "href";

  /**
   * 超链接打开目标属性键。
   */
  public static final String TARGET = "target";

  /**
   * 超链接关系属性键。
   */
  public static final String REL = "rel";

  /**
   * 超链接样式类属性键。
   */
  public static final String CSS_CLASS = "class";

  /**
   * 超链接标题属性键。
   */
  public static final String TITLE = "title";

  /**
   * 文字颜色或高亮颜色属性键。
   */
  public static final String COLOR = "color";

  public EditorMark {
    attrs = EditorSchema.immutableAttributes(attrs);
    EditorSchema.validateMark(type, attrs);
  }

  /**
   * 解析当前行内样式对应的明确枚举类型。
   *
   * @return 样式枚举类型
   */
  public EditorMarkType typeEnum() {
    return EditorMarkType.fromCode(type);
  }

  /**
   * 链接标题是用户内容，计入全篇文字预算；href、颜色及HTML技术属性不计入。
   */
  public int ownTextLength() {
    if (attrs == null || !(attrs.get(TITLE) instanceof String title)) {
      return 0;
    }
    return title.length();
  }
}
