package com.donts.backend.knowledge.domain.content.edit;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.layout.CalloutNode;
import com.donts.backend.knowledge.domain.content.editor.model.layout.ColumnNode;
import com.donts.backend.knowledge.domain.content.editor.model.layout.ColumnsNode;
import com.donts.backend.knowledge.domain.content.editor.model.layout.DetailsContentNode;
import com.donts.backend.knowledge.domain.content.editor.model.layout.DetailsNode;
import com.donts.backend.knowledge.domain.content.editor.model.layout.DetailsSummaryNode;
import com.donts.backend.knowledge.domain.content.editor.model.list.BulletListNode;
import com.donts.backend.knowledge.domain.content.editor.model.list.ListItemNode;
import com.donts.backend.knowledge.domain.content.editor.model.list.OrderedListNode;
import com.donts.backend.knowledge.domain.content.editor.model.list.TaskItemNode;
import com.donts.backend.knowledge.domain.content.editor.model.list.TaskListNode;
import com.donts.backend.knowledge.domain.content.editor.model.media.AssetImageNode;
import com.donts.backend.knowledge.domain.content.editor.model.media.AttachmentNode;
import com.donts.backend.knowledge.domain.content.editor.model.media.DiagramNode;
import com.donts.backend.knowledge.domain.content.editor.model.media.HtmlEmbedNode;
import com.donts.backend.knowledge.domain.content.editor.model.table.TableCellNode;
import com.donts.backend.knowledge.domain.content.editor.model.table.TableHeaderNode;
import com.donts.backend.knowledge.domain.content.editor.model.table.TableNode;
import com.donts.backend.knowledge.domain.content.editor.model.table.TableRowNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.BlockquoteNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.CodeBlockNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.DocNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.HardBreakNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.HeadingNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.HorizontalRuleNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.InternalLinkNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.ParagraphNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.TextNode;
import java.util.List;
import java.util.Set;

/**
 * 以具体类型复制节点与原有属性，避免把类型化属性退回动态属性集合。
 */
final class TypedNodeCopies {
  /**
   * 暂存树接受的封闭原生节点集合，拒绝自定义EditorNode绕过节点自身规则。
   */
  private static final Set<Class<?>> SUPPORTED =
      Set.of(
          DetailsSummaryNode.class,
          ColumnsNode.class,
          DetailsContentNode.class,
          CalloutNode.class,
          DetailsNode.class,
          ColumnNode.class,
          TableRowNode.class,
          TableHeaderNode.class,
          TableCellNode.class,
          TableNode.class,
          TaskListNode.class,
          TaskItemNode.class,
          OrderedListNode.class,
          ListItemNode.class,
          BulletListNode.class,
          BlockquoteNode.class,
          HorizontalRuleNode.class,
          DocNode.class,
          InternalLinkNode.class,
          HeadingNode.class,
          ParagraphNode.class,
          CodeBlockNode.class,
          TextNode.class,
          HardBreakNode.class,
          DiagramNode.class,
          AssetImageNode.class,
          AttachmentNode.class,
          HtmlEmbedNode.class);

  private TypedNodeCopies() {}

  static void requireSupported(EditorNode node) {
    if (!SUPPORTED.contains(node.getClass())) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
  }

  static EditorNode copy(EditorNode node, List<EditorNode> content) {
    return switch (node) {
      case DetailsSummaryNode value ->
          new DetailsSummaryNode(value.attributes(), value.text(), content, value.marks());
      case ColumnsNode value ->
          new ColumnsNode(value.attributes(), value.text(), content, value.marks());
      case DetailsContentNode value ->
          new DetailsContentNode(value.attributes(), value.text(), content, value.marks());
      case CalloutNode value ->
          new CalloutNode(value.attributes(), value.text(), content, value.marks());
      case DetailsNode value ->
          new DetailsNode(value.attributes(), value.text(), content, value.marks());
      case ColumnNode value ->
          new ColumnNode(value.attributes(), value.text(), content, value.marks());
      case TableRowNode value ->
          new TableRowNode(value.attributes(), value.text(), content, value.marks());
      case TableHeaderNode value ->
          new TableHeaderNode(value.attributes(), value.text(), content, value.marks());
      case TableCellNode value ->
          new TableCellNode(value.attributes(), value.text(), content, value.marks());
      case TableNode value ->
          new TableNode(value.attributes(), value.text(), content, value.marks());
      case TaskListNode value ->
          new TaskListNode(value.attributes(), value.text(), content, value.marks());
      case TaskItemNode value ->
          new TaskItemNode(value.attributes(), value.text(), content, value.marks());
      case OrderedListNode value ->
          new OrderedListNode(value.attributes(), value.text(), content, value.marks());
      case ListItemNode value ->
          new ListItemNode(value.attributes(), value.text(), content, value.marks());
      case BulletListNode value ->
          new BulletListNode(value.attributes(), value.text(), content, value.marks());
      case BlockquoteNode value ->
          new BlockquoteNode(value.attributes(), value.text(), content, value.marks());
      case HorizontalRuleNode value ->
          new HorizontalRuleNode(value.attributes(), value.text(), content, value.marks());
      case DocNode value -> new DocNode(value.attributes(), value.text(), content, value.marks());
      case InternalLinkNode value ->
          new InternalLinkNode(value.attributes(), value.text(), content, value.marks());
      case HeadingNode value ->
          new HeadingNode(value.attributes(), value.text(), content, value.marks());
      case ParagraphNode value ->
          new ParagraphNode(value.attributes(), value.text(), content, value.marks());
      case CodeBlockNode value ->
          new CodeBlockNode(value.attributes(), value.text(), content, value.marks());
      case TextNode value -> new TextNode(value.attributes(), value.text(), content, value.marks());
      case HardBreakNode value ->
          new HardBreakNode(value.attributes(), value.text(), content, value.marks());
      case DiagramNode value ->
          new DiagramNode(value.attributes(), value.text(), content, value.marks());
      case AssetImageNode value ->
          new AssetImageNode(value.attributes(), value.text(), content, value.marks());
      case AttachmentNode value ->
          new AttachmentNode(value.attributes(), value.text(), content, value.marks());
      case HtmlEmbedNode value ->
          new HtmlEmbedNode(value.attributes(), value.text(), content, value.marks());
      default -> throw new BusinessException(ErrorCode.INVALID_INPUT);
    };
  }
}
