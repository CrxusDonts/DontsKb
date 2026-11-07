package com.donts.backend.knowledge.domain.content.editor.model.layout;

import com.donts.backend.knowledge.domain.content.editor.model.BlockNode;
import com.donts.backend.knowledge.domain.content.editor.model.EditorMark;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNodeType;
import com.donts.backend.knowledge.domain.content.editor.model.NodeRules;
import com.donts.backend.knowledge.domain.content.editor.model.text.BlockAttributes;
import java.util.List;

/**
 * details 原生节点，构造时即保证自身直接结构合法。
 *
 * @param attributes 类型化原生属性；null 保留属性对象缺省。
 * @param text 原生文本字段，仅文字节点允许非空。
 * @param content 原生有序子节点，保留缺省与空集合。
 * @param marks 原生样式集合，保留缺省与空集合。
 */
public record DetailsNode(
    BlockAttributes attributes, String text, List<EditorNode> content, List<EditorMark> marks)
    implements BlockNode {
  public DetailsNode {
    content = NodeRules.immutable(content);
    marks = NodeRules.immutable(marks);
    NodeRules.styles(marks, false);
    if (attributes == null) {
      NodeRules.fail();
    }
    NodeRules.noText(text);
    if (content == null
        || content.size() != 2
        || !(content.getFirst() instanceof DetailsSummaryNode)
        || !(content.getLast() instanceof DetailsContentNode)) {
      NodeRules.fail();
    }
  }

  @Override
  public EditorNodeType type() {
    return EditorNodeType.DETAILS;
  }

  @Override
  public String blockId() {
    return attributes.blockId().value();
  }
}
