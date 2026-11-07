package com.donts.backend.knowledge.domain.content.editor.model.text;

import com.donts.backend.knowledge.domain.content.editor.model.EditorMark;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNodeType;
import com.donts.backend.knowledge.domain.content.editor.model.InlineNode;
import com.donts.backend.knowledge.domain.content.editor.model.NodeRules;
import java.util.List;

/**
 * hardBreak 原生节点，构造时即保证自身直接结构合法。
 *
 * @param attributes 类型化原生属性；null 保留属性对象缺省。
 * @param text 原生文本字段，仅文字节点允许非空。
 * @param content 原生有序子节点，保留缺省与空集合。
 * @param marks 原生样式集合，保留缺省与空集合。
 */
public record HardBreakNode(
    EmptyAttributes attributes, String text, List<EditorNode> content, List<EditorMark> marks)
    implements InlineNode {
  public HardBreakNode() {
    this(null, null, null, null);
  }

  public HardBreakNode {
    content = NodeRules.immutable(content);
    marks = NodeRules.immutable(marks);
    NodeRules.styles(marks, true);
    NodeRules.noText(text);
    NodeRules.leaf(content);
  }

  @Override
  public EditorNodeType type() {
    return EditorNodeType.HARD_BREAK;
  }

  @Override
  public void appendPlainText(StringBuilder text) {
    text.append('\n');
  }
}
