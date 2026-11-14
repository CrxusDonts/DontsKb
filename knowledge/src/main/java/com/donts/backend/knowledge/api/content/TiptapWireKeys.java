package com.donts.backend.knowledge.api.content;

import lombok.AccessLevel;
import lombok.NoArgsConstructor;

/**
 * 原生正文 Tiptap 文档与节点 JSON 信封的固定结构字段名。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
public final class TiptapWireKeys {
  /**
   * 原生正文协议版本字段名。
   */
  public static final String SCHEMA_VERSION = "schemaVersion";

  /**
   * 节点或样式的类型编码字段名。
   */
  public static final String TYPE = "type";

  /**
   * 节点或样式的属性映射字段名。
   */
  public static final String ATTRS = "attrs";

  /**
   * 行内文本节点的字符内容字段名。
   */
  public static final String TEXT = "text";

  /**
   * 容器节点的子节点列表字段名。
   */
  public static final String CONTENT = "content";

  /**
   * 行内节点的样式数组字段名。
   */
  public static final String MARKS = "marks";
}
