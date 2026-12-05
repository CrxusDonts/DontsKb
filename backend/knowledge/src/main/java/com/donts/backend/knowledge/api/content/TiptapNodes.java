package com.donts.backend.knowledge.api.content;

import static com.donts.backend.knowledge.api.content.TiptapAttributeDecoder.*;
import static com.donts.backend.knowledge.api.content.TiptapAttributeEncoder.encode;

import com.donts.backend.knowledge.domain.content.editor.model.*;
import com.donts.backend.knowledge.domain.content.editor.model.layout.*;
import com.donts.backend.knowledge.domain.content.editor.model.list.*;
import com.donts.backend.knowledge.domain.content.editor.model.media.*;
import com.donts.backend.knowledge.domain.content.editor.model.table.*;
import com.donts.backend.knowledge.domain.content.editor.model.text.*;
import java.util.List;
import java.util.Map;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;

/**
 * 原生 Tiptap 协议与类型化节点之间的转换边界，不承担节点业务校验。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
public final class TiptapNodes {

  public static EditorNode node(
      String type,
      Map<String, Object> attrs,
      String text,
      List<EditorNode> content,
      List<EditorMark> marks) {
    return node(EditorNodeType.fromCode(type), attrs, text, content, marks);
  }

  public static EditorNode node(
      EditorNodeType type,
      Map<String, Object> attrs,
      String text,
      List<EditorNode> content,
      List<EditorMark> marks) {
    if (type == null) {
      throw invalid();
    }
    return switch (type) {
      case DOC -> new DocNode(emptyAttributes(attrs), text, content, marks);
      case PARAGRAPH -> new ParagraphNode(textBlockAttributes(attrs), text, content, marks);
      case HEADING -> new HeadingNode(headingAttributes(attrs), text, content, marks);
      case TEXT -> new TextNode(emptyAttributes(attrs), text, content, marks);
      case HARD_BREAK -> new HardBreakNode(emptyAttributes(attrs), text, content, marks);
      case INTERNAL_LINK ->
          new InternalLinkNode(internalLinkAttributes(attrs), text, content, marks);
      case BLOCKQUOTE -> new BlockquoteNode(blockAttributes(attrs), text, content, marks);
      case CODE_BLOCK -> new CodeBlockNode(codeBlockAttributes(attrs), text, content, marks);
      case HORIZONTAL_RULE -> new HorizontalRuleNode(blockAttributes(attrs), text, content, marks);
      case BULLET_LIST -> new BulletListNode(blockAttributes(attrs), text, content, marks);
      case ORDERED_LIST -> new OrderedListNode(orderedListAttributes(attrs), text, content, marks);
      case TASK_LIST -> new TaskListNode(blockAttributes(attrs), text, content, marks);
      case LIST_ITEM -> new ListItemNode(blockAttributes(attrs), text, content, marks);
      case TASK_ITEM -> new TaskItemNode(taskItemAttributes(attrs), text, content, marks);
      case CALLOUT -> new CalloutNode(calloutAttributes(attrs), text, content, marks);
      case DETAILS -> new DetailsNode(blockAttributes(attrs), text, content, marks);
      case DETAILS_SUMMARY ->
          new DetailsSummaryNode(textBlockAttributes(attrs), text, content, marks);
      case DETAILS_CONTENT -> new DetailsContentNode(blockAttributes(attrs), text, content, marks);
      case COLUMN -> new ColumnNode(blockAttributes(attrs), text, content, marks);
      case COLUMNS -> new ColumnsNode(columnsAttributes(attrs), text, content, marks);
      case TABLE_CELL -> new TableCellNode(cellAttributes(attrs), text, content, marks);
      case TABLE_HEADER -> new TableHeaderNode(cellAttributes(attrs), text, content, marks);
      case TABLE_ROW -> new TableRowNode(blockAttributes(attrs), text, content, marks);
      case TABLE -> new TableNode(blockAttributes(attrs), text, content, marks);
      case ATTACHMENT -> new AttachmentNode(attachmentAttributes(attrs), text, content, marks);
      case ASSET_IMAGE -> new AssetImageNode(assetImageAttributes(attrs), text, content, marks);
      case HTML_EMBED -> new HtmlEmbedNode(htmlEmbedAttributes(attrs), text, content, marks);
      case DIAGRAM -> new DiagramNode(diagramAttributes(attrs), text, content, marks);
    };
  }

  /**
   * 返回原生属性对象，保留协议中缺省属性对象与显式空对象的区别。
   *
   * @param node 已校验的类型化节点
   * @return 属性对象缺省时为 null；显式空对象返回空 Map，字段内显式 null 原样保留
   */
  public static Map<String, Object> attributes(EditorNode node) {
    if (node == null) {
      throw invalid();
    }
    return switch (node) {
      case DocNode value -> encode(value.attributes());
      case ParagraphNode value -> encode(value.attributes());
      case HeadingNode value -> encode(value.attributes());
      case TextNode value -> encode(value.attributes());
      case HardBreakNode value -> encode(value.attributes());
      case InternalLinkNode value -> encode(value.attributes());
      case BlockquoteNode value -> encode(value.attributes());
      case CodeBlockNode value -> encode(value.attributes());
      case HorizontalRuleNode value -> encode(value.attributes());
      case BulletListNode value -> encode(value.attributes());
      case OrderedListNode value -> encode(value.attributes());
      case TaskListNode value -> encode(value.attributes());
      case ListItemNode value -> encode(value.attributes());
      case TaskItemNode value -> encode(value.attributes());
      case CalloutNode value -> encode(value.attributes());
      case DetailsNode value -> encode(value.attributes());
      case DetailsSummaryNode value -> encode(value.attributes());
      case DetailsContentNode value -> encode(value.attributes());
      case ColumnNode value -> encode(value.attributes());
      case ColumnsNode value -> encode(value.attributes());
      case TableCellNode value -> encode(value.attributes());
      case TableHeaderNode value -> encode(value.attributes());
      case TableRowNode value -> encode(value.attributes());
      case TableNode value -> encode(value.attributes());
      case AttachmentNode value -> encode(value.attributes());
      case AssetImageNode value -> encode(value.attributes());
      case HtmlEmbedNode value -> encode(value.attributes());
      case DiagramNode value -> encode(value.attributes());
      default -> throw invalid();
    };
  }
}
