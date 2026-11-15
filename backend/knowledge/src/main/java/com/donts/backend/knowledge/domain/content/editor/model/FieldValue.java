package com.donts.backend.knowledge.domain.content.editor.model;

/**
 * 类型化属性的字段存在性，区分缺省字段和显式空值。
 *
 * @param present 原生属性对象是否包含此键
 * @param value   已解码的类型化值，允许显式 null
 */
public record FieldValue<T>(boolean present, T value) {
  public FieldValue {
    if (!present && value != null) {
      NodeRules.fail();
    }
  }

  public static <T> FieldValue<T> absent() {
    return new FieldValue<>(false, null);
  }

  public static <T> FieldValue<T> of(T value) {
    return new FieldValue<>(true, value);
  }
}
