package com.donts.backend.knowledge.application.content;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.FieldValue;
import com.donts.backend.knowledge.domain.content.editor.model.layout.CalloutAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.layout.CalloutNode;
import com.donts.backend.knowledge.domain.content.editor.model.layout.ColumnNode;
import com.donts.backend.knowledge.domain.content.editor.model.layout.ColumnsAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.layout.ColumnsNode;
import com.donts.backend.knowledge.domain.content.editor.model.layout.DetailsContentNode;
import com.donts.backend.knowledge.domain.content.editor.model.layout.DetailsNode;
import com.donts.backend.knowledge.domain.content.editor.model.layout.DetailsSummaryNode;
import com.donts.backend.knowledge.domain.content.editor.model.list.BulletListNode;
import com.donts.backend.knowledge.domain.content.editor.model.list.ListItemNode;
import com.donts.backend.knowledge.domain.content.editor.model.list.OrderedListAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.list.OrderedListNode;
import com.donts.backend.knowledge.domain.content.editor.model.list.TaskItemAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.list.TaskItemNode;
import com.donts.backend.knowledge.domain.content.editor.model.list.TaskListNode;
import com.donts.backend.knowledge.domain.content.editor.model.media.AssetImageAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.media.AssetImageNode;
import com.donts.backend.knowledge.domain.content.editor.model.media.AttachmentAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.media.AttachmentNode;
import com.donts.backend.knowledge.domain.content.editor.model.media.DiagramAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.media.DiagramNode;
import com.donts.backend.knowledge.domain.content.editor.model.media.HtmlEmbedAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.media.HtmlEmbedNode;
import com.donts.backend.knowledge.domain.content.editor.model.table.CellAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.table.TableCellNode;
import com.donts.backend.knowledge.domain.content.editor.model.table.TableHeaderNode;
import com.donts.backend.knowledge.domain.content.editor.model.table.TableNode;
import com.donts.backend.knowledge.domain.content.editor.model.table.TableRowNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.BlockAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.text.BlockquoteNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.CodeBlockAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.text.CodeBlockNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.DocNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.HardBreakNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.HeadingAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.text.HeadingNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.HorizontalRuleNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.InternalLinkNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.ParagraphNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.TextBlockAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.text.TextNode;
import java.util.List;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;

/**
 * 纯类型化 {@link EditorNode} 块身份与子节点重写工具，避免 Markdown 草稿或编辑编译回退到动态属性 Map。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
public final class TypedNodeBlockIds {
  /**
   * 按具体节点类型复制节点，替换为新的子节点集合并在块节点上写入指定 {@code blockId}。
   *
   * @param node 原类型化节点
   * @param blockId 目标 {@code blockId}（对无块身份的根与行内节点忽略）
   * @param content 重写后的子节点集合
   * @return 校验合法的新类型化节点
   */
  public static EditorNode withBlockId(EditorNode node, String blockId, List<EditorNode> content) {
    return switch (node) {
      case DocNode value -> new DocNode(value.attributes(), value.text(), content, value.marks());
      case TextNode value -> new TextNode(value.attributes(), value.text(), content, value.marks());
      case HardBreakNode value ->
          new HardBreakNode(value.attributes(), value.text(), content, value.marks());
      case InternalLinkNode value ->
          new InternalLinkNode(value.attributes(), value.text(), content, value.marks());
      case ParagraphNode value ->
          new ParagraphNode(
              textBlockAttrs(value.attributes(), blockId), value.text(), content, value.marks());
      case HeadingNode value ->
          new HeadingNode(
              headingAttrs(value.attributes(), blockId), value.text(), content, value.marks());
      case BlockquoteNode value ->
          new BlockquoteNode(blockAttrs(blockId), value.text(), content, value.marks());
      case CodeBlockNode value ->
          new CodeBlockNode(
              codeBlockAttrs(value.attributes(), blockId), value.text(), content, value.marks());
      case HorizontalRuleNode value ->
          new HorizontalRuleNode(blockAttrs(blockId), value.text(), content, value.marks());
      case BulletListNode value ->
          new BulletListNode(blockAttrs(blockId), value.text(), content, value.marks());
      case OrderedListNode value ->
          new OrderedListNode(
              orderedListAttrs(value.attributes(), blockId), value.text(), content, value.marks());
      case TaskListNode value ->
          new TaskListNode(blockAttrs(blockId), value.text(), content, value.marks());
      case ListItemNode value ->
          new ListItemNode(blockAttrs(blockId), value.text(), content, value.marks());
      case TaskItemNode value ->
          new TaskItemNode(
              taskItemAttrs(value.attributes(), blockId), value.text(), content, value.marks());
      case CalloutNode value ->
          new CalloutNode(
              calloutAttrs(value.attributes(), blockId), value.text(), content, value.marks());
      case DetailsNode value ->
          new DetailsNode(blockAttrs(blockId), value.text(), content, value.marks());
      case DetailsSummaryNode value ->
          new DetailsSummaryNode(
              textBlockAttrs(value.attributes(), blockId), value.text(), content, value.marks());
      case DetailsContentNode value ->
          new DetailsContentNode(blockAttrs(blockId), value.text(), content, value.marks());
      case ColumnNode value ->
          new ColumnNode(blockAttrs(blockId), value.text(), content, value.marks());
      case ColumnsNode value ->
          new ColumnsNode(
              columnsAttrs(value.attributes(), blockId), value.text(), content, value.marks());
      case TableCellNode value ->
          new TableCellNode(
              cellAttrs(value.attributes(), blockId), value.text(), content, value.marks());
      case TableHeaderNode value ->
          new TableHeaderNode(
              cellAttrs(value.attributes(), blockId), value.text(), content, value.marks());
      case TableRowNode value ->
          new TableRowNode(blockAttrs(blockId), value.text(), content, value.marks());
      case TableNode value ->
          new TableNode(blockAttrs(blockId), value.text(), content, value.marks());
      case AttachmentNode value ->
          new AttachmentNode(
              attachmentAttrs(value.attributes(), blockId), value.text(), content, value.marks());
      case AssetImageNode value ->
          new AssetImageNode(
              assetImageAttrs(value.attributes(), blockId), value.text(), content, value.marks());
      case HtmlEmbedNode value ->
          new HtmlEmbedNode(
              htmlEmbedAttrs(value.attributes(), blockId), value.text(), content, value.marks());
      case DiagramNode value ->
          new DiagramNode(
              diagramAttrs(value.attributes(), blockId), value.text(), content, value.marks());
      default -> throw new BusinessException(ErrorCode.INVALID_INPUT);
    };
  }

  private static BlockAttributes blockAttrs(String blockId) {
    return new BlockAttributes(FieldValue.of(blockId));
  }

  private static TextBlockAttributes textBlockAttrs(TextBlockAttributes attrs, String blockId) {
    FieldValue<String> textAlign = attrs == null ? FieldValue.absent() : attrs.textAlign();
    return new TextBlockAttributes(FieldValue.of(blockId), textAlign);
  }

  private static HeadingAttributes headingAttrs(HeadingAttributes attrs, String blockId) {
    FieldValue<String> textAlign = attrs == null ? FieldValue.absent() : attrs.textAlign();
    FieldValue<Integer> level = attrs == null ? FieldValue.absent() : attrs.level();
    return new HeadingAttributes(FieldValue.of(blockId), textAlign, level);
  }

  private static CodeBlockAttributes codeBlockAttrs(CodeBlockAttributes attrs, String blockId) {
    if (attrs == null) {
      return new CodeBlockAttributes(
          FieldValue.of(blockId),
          FieldValue.absent(),
          FieldValue.absent(),
          FieldValue.absent(),
          FieldValue.absent());
    }
    return new CodeBlockAttributes(
        FieldValue.of(blockId),
        attrs.language(),
        attrs.widthPercent(),
        attrs.alignment(),
        attrs.blockHeight());
  }

  private static OrderedListAttributes orderedListAttrs(
      OrderedListAttributes attrs, String blockId) {
    if (attrs == null) {
      return new OrderedListAttributes(
          FieldValue.of(blockId), FieldValue.absent(), FieldValue.absent());
    }
    return new OrderedListAttributes(FieldValue.of(blockId), attrs.start(), attrs.type());
  }

  private static TaskItemAttributes taskItemAttrs(TaskItemAttributes attrs, String blockId) {
    FieldValue<Boolean> checked = attrs == null ? FieldValue.absent() : attrs.checked();
    return new TaskItemAttributes(FieldValue.of(blockId), checked);
  }

  private static CalloutAttributes calloutAttrs(CalloutAttributes attrs, String blockId) {
    if (attrs == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return new CalloutAttributes(FieldValue.of(blockId), attrs.kind());
  }

  private static ColumnsAttributes columnsAttrs(ColumnsAttributes attrs, String blockId) {
    if (attrs == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return new ColumnsAttributes(FieldValue.of(blockId), attrs.ratios());
  }

  private static CellAttributes cellAttrs(CellAttributes attrs, String blockId) {
    if (attrs == null) {
      return new CellAttributes(
          FieldValue.of(blockId),
          FieldValue.absent(),
          FieldValue.absent(),
          FieldValue.absent(),
          FieldValue.absent());
    }
    return new CellAttributes(
        FieldValue.of(blockId), attrs.colspan(), attrs.rowspan(), attrs.colwidth(), attrs.align());
  }

  private static AttachmentAttributes attachmentAttrs(AttachmentAttributes attrs, String blockId) {
    if (attrs == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return new AttachmentAttributes(
        FieldValue.of(blockId),
        attrs.assetId(),
        attrs.filename(),
        attrs.mimeType(),
        attrs.size(),
        attrs.alt());
  }

  private static AssetImageAttributes assetImageAttrs(AssetImageAttributes attrs, String blockId) {
    if (attrs == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return new AssetImageAttributes(
        FieldValue.of(blockId),
        attrs.assetId(),
        attrs.filename(),
        attrs.mimeType(),
        attrs.size(),
        attrs.alt(),
        attrs.widthPercent(),
        attrs.alignment(),
        attrs.blockHeight());
  }

  private static HtmlEmbedAttributes htmlEmbedAttrs(HtmlEmbedAttributes attrs, String blockId) {
    if (attrs == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return new HtmlEmbedAttributes(
        FieldValue.of(blockId),
        attrs.assetId(),
        attrs.filename(),
        attrs.mimeType(),
        attrs.size(),
        attrs.title(),
        attrs.caption(),
        attrs.height(),
        attrs.externalResources(),
        attrs.widthPercent(),
        attrs.alignment(),
        attrs.blockHeight());
  }

  private static DiagramAttributes diagramAttrs(DiagramAttributes attrs, String blockId) {
    if (attrs == null) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    return new DiagramAttributes(
        FieldValue.of(blockId),
        attrs.sourceAssetId(),
        attrs.previewAssetId(),
        attrs.title(),
        attrs.widthPercent(),
        attrs.alignment(),
        attrs.blockHeight());
  }
}
