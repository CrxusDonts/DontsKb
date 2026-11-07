package com.donts.backend.knowledge.domain.content.editor.model;

import java.util.List;

/**
 * 原生编辑器节点；具体对象承担自身结构、属性、文本和资源语义。
 */
public interface EditorNode {
  EditorNodeType type();

  List<EditorNode> content();

  List<EditorMark> marks();

  String text();

  default List<EditorNode> children() {
    return content() == null ? List.of() : content();
  }

  default List<EditorMark> styles() {
    return marks() == null ? List.of() : marks();
  }

  default String blockId() {
    return null;
  }

  default int ownTextLength() {
    return 0;
  }

  default List<EditorAssetReference> localAssetReferences() {
    return List.of();
  }

  default void appendPlainText(StringBuilder text) {
    NodeRules.appendChildren(this, text, "\n");
  }
}
