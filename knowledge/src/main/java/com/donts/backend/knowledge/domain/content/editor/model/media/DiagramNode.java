package com.donts.backend.knowledge.domain.content.editor.model.media;

import com.donts.backend.knowledge.domain.content.editor.model.BlockNode;
import com.donts.backend.knowledge.domain.content.editor.model.EditorAssetReference;
import com.donts.backend.knowledge.domain.content.editor.model.EditorAssetUsage;
import com.donts.backend.knowledge.domain.content.editor.model.EditorMark;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNodeType;
import com.donts.backend.knowledge.domain.content.editor.model.NodeRules;
import java.util.List;

/**
 * diagram 原生节点，构造时即保证自身直接结构合法。
 *
 * @param attributes 类型化原生属性；null 保留属性对象缺省。
 * @param text 原生文本字段，仅文字节点允许非空。
 * @param content 原生有序子节点，保留缺省与空集合。
 * @param marks 原生样式集合，保留缺省与空集合。
 */
public record DiagramNode(
    DiagramAttributes attributes, String text, List<EditorNode> content, List<EditorMark> marks)
    implements BlockNode {
  public DiagramNode {
    content = NodeRules.immutable(content);
    marks = NodeRules.immutable(marks);
    NodeRules.styles(marks, false);
    if (attributes == null) {
      NodeRules.fail();
    }
    NodeRules.noText(text);
    NodeRules.leaf(content);
  }

  @Override
  public EditorNodeType type() {
    return EditorNodeType.DIAGRAM;
  }

  @Override
  public String blockId() {
    return attributes.blockId().value();
  }

  @Override
  public int ownTextLength() {
    return NodeRules.length(attributes.title());
  }

  @Override
  public void appendPlainText(StringBuilder text) {
    text.append(NodeRules.defaulted(attributes.title(), "图表"));
  }

  @Override
  public List<EditorAssetReference> localAssetReferences() {
    if (attributes.sourceAssetId().value() == null) {
      return List.of();
    }
    return List.of(
        new EditorAssetReference(
            attributes.sourceAssetId().value(),
            blockId(),
            EditorAssetUsage.DIAGRAM_SOURCE,
            null,
            null,
            null),
        new EditorAssetReference(
            attributes.previewAssetId().value(),
            blockId(),
            EditorAssetUsage.DIAGRAM_PREVIEW,
            null,
            null,
            null));
  }
}
