package com.donts.backend.knowledge.domain.content.editor.model.text;

import com.donts.backend.knowledge.domain.content.editor.model.BlockNode;
import com.donts.backend.knowledge.domain.content.editor.model.EditorMark;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNodeType;
import com.donts.backend.knowledge.domain.content.editor.model.FieldValue;
import com.donts.backend.knowledge.domain.content.editor.model.InlineNode;
import com.donts.backend.knowledge.domain.content.editor.model.NodeRules;
import java.util.List;

/**
 * heading 原生节点，构造时即保证自身直接结构合法。
 *
 * @param attributes 类型化原生属性；null 保留属性对象缺省。
 * @param text 原生文本字段，仅文字节点允许非空。
 * @param content 原生有序子节点，保留缺省与空集合。
 * @param marks 原生样式集合，保留缺省与空集合。
 */
public record HeadingNode(
    HeadingAttributes attributes, String text, List<EditorNode> content, List<EditorMark> marks)
    implements BlockNode {
  public HeadingNode(String blockId, int level, List<EditorNode> content) {
    this(
        new HeadingAttributes(FieldValue.of(blockId), FieldValue.absent(), FieldValue.of(level)),
        null,
        content,
        null);
  }

  public HeadingNode {
    content = NodeRules.immutable(content);
    marks = NodeRules.immutable(marks);
    NodeRules.styles(marks, false);
    if (attributes == null) {
      NodeRules.fail();
    }
    NodeRules.noText(text);
    NodeRules.children(content, false, InlineNode.class);
  }

  @Override
  public EditorNodeType type() {
    return EditorNodeType.HEADING;
  }

  /**
   * 返回语义标题级别；协议缺省仍保持缺省，不补写属性键。
   */
  public int level() {
    return NodeRules.defaulted(attributes.level(), 1);
  }

  @Override
  public String blockId() {
    return attributes.blockId().value();
  }

  @Override
  public void appendPlainText(StringBuilder text) {
    NodeRules.appendChildren(this, text, "");
  }
}
