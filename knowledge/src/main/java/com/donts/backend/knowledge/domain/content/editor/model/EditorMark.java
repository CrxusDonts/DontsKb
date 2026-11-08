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
  public EditorMark {
    attrs = EditorSchema.immutableAttributes(attrs);
    EditorSchema.validateMark(type, attrs);
  }

  /**
   * 链接标题是用户内容，计入全篇文字预算；href、颜色及HTML技术属性不计入。
   */
  public int ownTextLength() {
    if (attrs == null || !(attrs.get("title") instanceof String title)) {
      return 0;
    }
    return title.length();
  }
}
