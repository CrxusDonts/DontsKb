package com.donts.backend.knowledge.infrastructure.content.markdown;

import static com.donts.backend.knowledge.infrastructure.content.markdown.NativeMarkdownAdapter.ASSET_PREFIX;
import static com.donts.backend.knowledge.infrastructure.content.markdown.NativeMarkdownAdapter.RENDERER;
import static com.donts.backend.knowledge.infrastructure.content.markdown.NativeMarkdownAdapter.loss;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.content.TiptapAttributes;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.api.edit.MarkdownWarning;
import com.donts.backend.knowledge.application.exchange.dto.MarkdownExportResult;
import com.donts.backend.knowledge.domain.content.editor.model.EditorMark;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNodeType;
import com.donts.backend.knowledge.domain.content.editor.model.media.AssetImageNode;
import com.donts.backend.knowledge.domain.content.editor.model.media.AttachmentNode;
import com.donts.backend.knowledge.domain.content.editor.model.media.DiagramNode;
import com.donts.backend.knowledge.domain.content.editor.model.media.HtmlEmbedNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.HeadingNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.InternalLinkNode;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;
import org.commonmark.ext.gfm.strikethrough.Strikethrough;
import org.commonmark.ext.gfm.tables.TableBlock;
import org.commonmark.ext.gfm.tables.TableBody;
import org.commonmark.ext.gfm.tables.TableCell;
import org.commonmark.ext.gfm.tables.TableHead;
import org.commonmark.ext.gfm.tables.TableRow;
import org.commonmark.ext.task.list.items.TaskListItemMarker;
import org.commonmark.node.BlockQuote;
import org.commonmark.node.BulletList;
import org.commonmark.node.Code;
import org.commonmark.node.Document;
import org.commonmark.node.Emphasis;
import org.commonmark.node.FencedCodeBlock;
import org.commonmark.node.HardLineBreak;
import org.commonmark.node.Heading;
import org.commonmark.node.Image;
import org.commonmark.node.Link;
import org.commonmark.node.ListItem;
import org.commonmark.node.Node;
import org.commonmark.node.OrderedList;
import org.commonmark.node.Paragraph;
import org.commonmark.node.StrongEmphasis;
import org.commonmark.node.Text;
import org.commonmark.node.ThematicBreak;

/**
 * 原生正文到 CommonMark 的导出，显式保留可读文字与不能无损表达的告警。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
final class NativeMarkdownExport {
  static MarkdownExportResult render(EditorNode editor) {
    Map<String, MarkdownWarning> warnings = new LinkedHashMap<>();
    Node ast = export(editor, warnings, false);
    return new MarkdownExportResult(RENDERER.render(ast), List.copyOf(warnings.values()));
  }

  private static Node export(
      EditorNode node, Map<String, MarkdownWarning> warnings, boolean siblings) {
    return switch (node.type()) {
      case DOC -> container(node, new Document(), warnings);
      case PARAGRAPH, DETAILS_SUMMARY -> {
        if (node.children().isEmpty() && siblings) {
          loss(warnings);
        }
        yield container(node, new Paragraph(), warnings);
      }
      case HEADING -> {
        Heading heading = new Heading();
        heading.setLevel(((HeadingNode) node).level());
        yield container(node, heading, warnings);
      }
      case BLOCKQUOTE, CALLOUT -> {
        if (node.type() == EditorNodeType.CALLOUT) {
          loss(warnings);
        }
        yield container(node, new BlockQuote(), warnings);
      }
      case BULLET_LIST, TASK_LIST, ORDERED_LIST, LIST_ITEM, TASK_ITEM -> list(node, warnings);
      case HORIZONTAL_RULE -> container(node, new ThematicBreak(), warnings);
      case HARD_BREAK -> {
        if (!node.styles().isEmpty()) {
          loss(warnings);
        }
        yield new HardLineBreak();
      }
      case TEXT -> exportText(node, warnings);
      case INTERNAL_LINK -> internalLink((InternalLinkNode) node, warnings);
      case CODE_BLOCK -> codeBlock(node, warnings);
      case ASSET_IMAGE, ATTACHMENT, HTML_EMBED, DIAGRAM -> resource(node, warnings);
      case TABLE -> exportTable(node, warnings);
      case DETAILS, DETAILS_CONTENT, COLUMNS, COLUMN -> {
        loss(warnings);
        yield container(node, new Document(), warnings);
      }
      default -> throw new BusinessException(ErrorCode.INVALID_INPUT);
    };
  }

  private static Node list(EditorNode node, Map<String, MarkdownWarning> warnings) {
    Node output =
        switch (node.type()) {
          case BULLET_LIST, TASK_LIST -> new BulletList();
          case ORDERED_LIST -> {
            OrderedList list = new OrderedList();
            list.setMarkerStartNumber(((Number) value(node, TiptapAttributes.START, 1)).intValue());
            if (attribute(node, TiptapAttributes.LIST_TYPE) != null) {
              loss(warnings);
            }
            yield list;
          }
          case LIST_ITEM, TASK_ITEM -> {
            ListItem item = new ListItem();
            if (node.type() == EditorNodeType.TASK_ITEM) {
              item.appendChild(
                  new TaskListItemMarker(
                      Boolean.TRUE.equals(attribute(node, TiptapAttributes.CHECKED))));
            }
            yield item;
          }
          default -> throw new BusinessException(ErrorCode.INVALID_INPUT);
        };
    return container(node, output, warnings);
  }

  private static Node internalLink(
      InternalLinkNode internalLink, Map<String, MarkdownWarning> warnings) {
    String href = "/documents/" + internalLink.attributes().targetDocumentId().value();
    if (internalLink.attributes().targetBlockId().value() != null) {
      href +=
          "?block="
              + URLEncoder.encode(
                  internalLink.attributes().targetBlockId().value(), StandardCharsets.UTF_8);
    }
    Link link = new Link(href, null);
    link.appendChild(new Text(internalLink.attributes().label().value()));
    loss(warnings);
    return link;
  }

  private static Node codeBlock(EditorNode node, Map<String, MarkdownWarning> warnings) {
    FencedCodeBlock code = new FencedCodeBlock();
    code.setInfo((String) attribute(node, TiptapAttributes.LANGUAGE));
    StringBuilder text = new StringBuilder();
    for (EditorNode child : node.children()) {
      text.append(child.text());
    }
    if (!text.isEmpty() && text.charAt(text.length() - 1) != '\n') {
      loss(warnings);
    }
    code.setLiteral(text.toString());
    layout(node, warnings);
    return code;
  }

  private static Node resource(EditorNode node, Map<String, MarkdownWarning> warnings) {
    Paragraph paragraph = new Paragraph();
    String id;
    String label;
    switch (node) {
      case DiagramNode diagram -> {
        loss(warnings);
        label = diagram.attributes().title().value();
        label = label == null ? "图表" : label;
        id = diagram.attributes().sourceAssetId().value();
        if (id == null) {
          paragraph.appendChild(new Text(label));
          return paragraph;
        }
      }
      case AssetImageNode assetImage -> {
        id = assetImage.attributes().assetId().value();
        label = assetImage.attributes().alt().value();
        label = label == null ? assetImage.attributes().filename().value() : label;
      }
      case HtmlEmbedNode embed -> {
        loss(warnings);
        id = embed.attributes().assetId().value();
        String caption = embed.attributes().caption().value();
        label =
            embed.attributes().title().value()
                + '\n'
                + (caption == null ? "" : caption)
                + '\n'
                + embed.attributes().filename().value();
      }
      case AttachmentNode attachment -> {
        id = attachment.attributes().assetId().value();
        label = attachment.attributes().alt().value();
        label = label == null ? attachment.attributes().filename().value() : label;
      }
      default -> throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    Node resource =
        node.type() == EditorNodeType.ASSET_IMAGE
            ? new Image(ASSET_PREFIX + id, null)
            : new Link(ASSET_PREFIX + id, null);
    resource.appendChild(new Text(label));
    paragraph.appendChild(resource);
    if (node instanceof DiagramNode diagram
        && diagram.attributes().previewAssetId().value() != null) {
      paragraph.appendChild(new Text(" "));
      Image preview = new Image(ASSET_PREFIX + diagram.attributes().previewAssetId().value(), null);
      preview.appendChild(new Text(label));
      paragraph.appendChild(preview);
    }
    layout(node, warnings);
    return paragraph;
  }

  private static Node container(
      EditorNode node, Node output, Map<String, MarkdownWarning> warnings) {
    layout(node, warnings);
    List<EditorNode> children = node.children();
    boolean inline =
        Set.of(EditorNodeType.PARAGRAPH, EditorNodeType.HEADING, EditorNodeType.DETAILS_SUMMARY)
            .contains(node.type());
    // 先合并连续同样式文本，避免 CommonMark 把相邻标记边界解释为新的语法。
    List<EditorNode> exportChildren = inline ? coalesceTextRuns(children) : children;
    for (int index = 0; index < exportChildren.size(); index++) {
      EditorNode child = exportChildren.get(index);
      // Tiptap列表项的首个空段落可仅承担结构角色，后续媒体块不因此被误报内容丢失。
      boolean structuralStarter =
          index == 0
              && (node.type().equals(EditorNodeType.LIST_ITEM)
                  || node.type().equals(EditorNodeType.TASK_ITEM))
              && child.type().equals(EditorNodeType.PARAGRAPH)
              && child.children().isEmpty();
      if (structuralStarter && children.size() > 1) {
        continue;
      }
      Node converted = export(child, warnings, children.size() > 1 && !structuralStarter);
      appendConvertedChild(output, converted, inline);
    }
    return output;
  }

  private static List<EditorNode> coalesceTextRuns(List<EditorNode> children) {
    List<EditorNode> result = new ArrayList<>();
    int index = 0;
    while (index < children.size()) {
      EditorNode child = children.get(index++);
      if (child.type() == EditorNodeType.TEXT) {
        StringBuilder run = new StringBuilder(child.text());
        Set<EditorMark> styles = Set.copyOf(child.styles());
        while (index < children.size()
            && children.get(index).type() == EditorNodeType.TEXT
            && styles.equals(Set.copyOf(children.get(index).styles()))) {
          run.append(children.get(index).text());
          index++;
        }
        result.add(text(run.toString(), child.styles()));
      } else {
        result.add(child);
      }
    }
    return result;
  }

  private static void appendConvertedChild(Node output, Node converted, boolean inline) {
    if (converted instanceof Document) {
      // Markdown 没有这些容器的原生语法，按原顺序提升其子节点并保留可读内容。
      while (converted.getFirstChild() != null) {
        Node nested = converted.getFirstChild();
        nested.unlink();
        output.appendChild(nested);
      }
    } else if (inline) {
      appendShared(output, converted);
    } else {
      output.appendChild(converted);
    }
  }

  private static Node exportText(EditorNode node, Map<String, MarkdownWarning> warnings) {
    Node result = new Text(node.text());
    if (node.styles().stream().anyMatch(mark -> mark.type().equals("code"))) {
      Code code = new Code();
      code.setLiteral(node.text());
      if (node.text().contains("\n") || node.text().contains("\r")) {
        loss(warnings);
      }
      return code;
    }
    for (String name :
        List.of("strike", "italic", "bold", "link", "underline", "highlight", "textColor")) {
      EditorMark mark =
          node.styles().stream()
              .filter(style -> style.type().equals(name))
              .findFirst()
              .orElse(null);
      if (mark == null) {
        continue;
      }
      boolean unsupported = Set.of("underline", "highlight", "textColor").contains(name);
      boolean unsafeWhitespace = !name.equals("link") && !node.text().strip().equals(node.text());
      if (unsupported || unsafeWhitespace) {
        loss(warnings);
      } else {
        Node wrapper =
            switch (name) {
              case "strike" -> new Strikethrough("~~");
              case "italic" -> new Emphasis();
              case "bold" -> new StrongEmphasis();
              default ->
                  new Link(
                      (String) mark.attrs().get(TiptapAttributes.HREF),
                      (String) mark.attrs().get(TiptapAttributes.TITLE));
            };
        wrapper.appendChild(result);
        result = wrapper;
      }
    }
    return result;
  }

  private static Node exportTable(EditorNode table, Map<String, MarkdownWarning> warnings) {
    List<EditorNode> rows = table.children();
    if (!simpleTable(rows, warnings)) {
      loss(warnings);
      return flattenTable(rows, warnings);
    }
    TableBlock output = new TableBlock();
    TableHead head = new TableHead();
    TableBody body = new TableBody();
    output.appendChild(head);
    output.appendChild(body);
    for (int index = 0; index < rows.size(); index++) {
      TableRow row = new TableRow();
      (index == 0 ? head : body).appendChild(row);
      for (EditorNode cell : rows.get(index).children()) {
        TableCell converted = new TableCell();
        converted.setHeader(index == 0);
        converted.setWidth(3);
        if (attribute(cell, TiptapAttributes.ALIGN) instanceof String align) {
          converted.setAlignment(TableCell.Alignment.valueOf(align.toUpperCase(Locale.ROOT)));
        }
        Node paragraph = export(cell.children().getFirst(), warnings, false);
        while (paragraph.getFirstChild() != null) {
          Node child = paragraph.getFirstChild();
          child.unlink();
          converted.appendChild(child);
        }
        row.appendChild(converted);
      }
    }
    return output;
  }

  private static boolean simpleTable(List<EditorNode> rows, Map<String, MarkdownWarning> warnings) {
    boolean simple = true;
    for (int row = 0; row < rows.size(); row++) {
      for (EditorNode cell : rows.get(row).children()) {
        if (((Number) value(cell, TiptapAttributes.COLSPAN, 1)).intValue() != 1
            || ((Number) value(cell, TiptapAttributes.ROWSPAN, 1)).intValue() != 1
            || cell.children().size() != 1
            || !cell.children().getFirst().type().equals(EditorNodeType.PARAGRAPH)
            || (row == 0 && !cell.type().equals(EditorNodeType.TABLE_HEADER))
            || (row > 0 && !cell.type().equals(EditorNodeType.TABLE_CELL))) {
          simple = false;
        }
        if (attribute(cell, TiptapAttributes.COLWIDTH) != null) {
          loss(warnings);
        }
      }
    }
    return simple;
  }

  private static Node flattenTable(List<EditorNode> rows, Map<String, MarkdownWarning> warnings) {
    Document flattened = new Document();
    for (EditorNode row : rows) {
      for (EditorNode cell : row.children()) {
        for (EditorNode child : cell.children()) {
          flattened.appendChild(export(child, warnings, true));
        }
      }
    }
    return flattened;
  }

  private static void appendShared(Node parent, Node next) {
    Node previous = parent.getLastChild();
    boolean same =
        (previous instanceof StrongEmphasis && next instanceof StrongEmphasis)
            || (previous instanceof Emphasis && next instanceof Emphasis)
            || (previous instanceof Strikethrough && next instanceof Strikethrough)
            || (previous instanceof Link a
                && next instanceof Link b
                && a.getDestination().equals(b.getDestination())
                && Objects.equals(a.getTitle(), b.getTitle()));
    if (!same) {
      parent.appendChild(next);
      return;
    }
    while (next.getFirstChild() != null) {
      Node child = next.getFirstChild();
      child.unlink();
      appendShared(previous, child);
    }
  }

  private static void layout(EditorNode node, Map<String, MarkdownWarning> warnings) {
    if ((attribute(node, TiptapAttributes.TEXT_ALIGN) != null
            && !attribute(node, TiptapAttributes.TEXT_ALIGN).equals("left"))
        || (attribute(node, TiptapAttributes.WIDTH_PERCENT) != null
            && ((Number) attribute(node, TiptapAttributes.WIDTH_PERCENT)).intValue() != 100)
        || (attribute(node, TiptapAttributes.ALIGNMENT) != null
            && !attribute(node, TiptapAttributes.ALIGNMENT).equals("left"))
        || attribute(node, TiptapAttributes.BLOCK_HEIGHT) != null) {
      loss(warnings);
    }
  }

  private static EditorNode text(String literal, List<EditorMark> marks) {
    return TiptapNodes.node(
        EditorNodeType.TEXT, null, literal, null, marks.isEmpty() ? null : marks);
  }

  private static Object value(EditorNode node, String field, Object fallback) {
    Object value = attribute(node, field);
    return value == null ? fallback : value;
  }

  private static Object attribute(EditorNode node, String name) {
    Map<String, Object> attributes = TiptapNodes.attributes(node);
    return attributes == null ? null : attributes.get(name);
  }
}
