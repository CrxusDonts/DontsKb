package com.donts.backend.knowledge.domain.content.editor.model.text;

import com.donts.backend.knowledge.domain.content.editor.model.BlockNode;
import com.donts.backend.knowledge.domain.content.editor.model.EditorMark;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNodeType;
import com.donts.backend.knowledge.domain.content.editor.model.NodeRules;
import java.util.List;

/**
 * codeBlock 原生节点，构造时即保证自身直接结构合法。
 *
 * @param attributes 类型化原生属性；null 保留属性对象缺省。
 * @param text 原生文本字段，仅文字节点允许非空。
 * @param content 原生有序子节点，保留缺省与空集合。
 * @param marks 原生样式集合，保留缺省与空集合。
 */
public record CodeBlockNode(
    CodeBlockAttributes attributes, String text, List<EditorNode> content, List<EditorMark> marks)
    implements BlockNode {
  public CodeBlockNode {
    content = NodeRules.immutable(content);
    marks = NodeRules.immutable(marks);
    NodeRules.styles(marks, false);
    if (attributes == null) {
      NodeRules.fail();
    }
    NodeRules.noText(text);
    NodeRules.children(content, false, TextNode.class);
    for (EditorNode child : content == null ? List.<EditorNode>of() : content) {
      if (!child.styles().isEmpty()) {
        NodeRules.fail();
      }
    }
  }

  @Override
  public EditorNodeType type() {
    return EditorNodeType.CODE_BLOCK;
  }

  @Override
  public String blockId() {
    return attributes.blockId().value();
  }

  @Override
  public int ownTextLength() {
    return NodeRules.length(attributes.language());
  }

  @Override
  public void appendPlainText(StringBuilder text) {
    NodeRules.appendChildren(this, text, "");
  }
}
