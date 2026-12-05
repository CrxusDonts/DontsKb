package com.donts.backend.knowledge.infrastructure.content.markdown;

import static com.donts.backend.knowledge.infrastructure.content.markdown.NativeMarkdownAdapter.*;

import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.content.TiptapAttributes;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.api.edit.MarkdownWarning;
import com.donts.backend.knowledge.api.edit.MarkdownWarningCode;
import com.donts.backend.knowledge.application.exchange.dto.MarkdownImportPlan;
import com.donts.backend.knowledge.application.exchange.dto.MarkdownImportResult;
import com.donts.backend.knowledge.domain.content.editor.model.EditorMark;
import com.donts.backend.knowledge.domain.content.editor.model.EditorMarkType;
import com.donts.backend.knowledge.domain.content.editor.model.EditorMediaTypes;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNodeType;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;
import org.commonmark.ext.gfm.strikethrough.Strikethrough;
import org.commonmark.ext.gfm.tables.TableBlock;
import org.commonmark.ext.gfm.tables.TableCell;
import org.commonmark.ext.task.list.items.TaskListItemMarker;
import org.commonmark.node.*;

/**
 * CommonMark 到原生正文的有界导入：预检资源需求，确认时解析可信元数据。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
final class NativeMarkdownImport {

  private static final Pattern ALERT_MARKER =
      Pattern.compile("^(?i)\\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)](.*)$", Pattern.DOTALL);

  static MarkdownImportPlan prepare(String source) {
    if (source == null
        || source.length() > 262_144
        || source.indexOf('\0') >= 0
        || !StandardCharsets.UTF_8.newEncoder().canEncode(source)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    CjkEmphasisNormalizer.Result normalized = CjkEmphasisNormalizer.normalize(source);
    Node parsed = PARSER.parse(normalized.normalized());
    ArrayDeque<Frame> pending = new ArrayDeque<>();
    pending.push(new Frame(parsed, 0));
    LinkedHashSet<String> ids = new LinkedHashSet<>();
    int count = 0;
    while (!pending.isEmpty()) {
      Frame frame = pending.pop();
      Node node = frame.node();
      if (++count > 50_000 || frame.depth() > 64) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      if (standaloneAsset(node)) {
        ids.add(destination(node).substring(ASSET_PREFIX.length()));
      }
      if (ids.size() > 100) {
        throw new BusinessException(ErrorCode.INVALID_INPUT);
      }
      for (Node child = node.getLastChild(); child != null; child = child.getPrevious()) {
        pending.push(new Frame(child, frame.depth() + 1));
      }
    }
    return new Plan(
        parsed, normalized.normalized(), normalized.insertedSentinel(), List.copyOf(ids));
  }

  private static List<EditorNode> blocks(Node parent, Context context) {
    List<EditorNode> result = new ArrayList<>();
    for (Node node = parent.getFirstChild(); node != null; node = node.getNext()) {
      // 库节点只在此边界派发；资源、表格、列表和代码各自完成整段转换。
      EditorNode converted =
          switch (node) {
            case TaskListItemMarker marker -> null;
            case Paragraph paragraph ->
                standaloneAsset(paragraph.getFirstChild())
                    ? resource(paragraph.getFirstChild(), context)
                    : block(EditorNodeType.PARAGRAPH, inlines(paragraph, List.of(), context));
            case TableBlock table -> table(table, context);
            case BulletList list -> list(list, context);
            case OrderedList list -> list(list, context);
            case BlockQuote quote -> blockQuoteOrCallout(quote, context);
            case Heading heading -> {
              Map<String, Object> attributes = attrs();
              attributes.put(TiptapAttributes.LEVEL, heading.getLevel());
              yield TiptapNodes.node(
                  EditorNodeType.HEADING,
                  attributes,
                  null,
                  inlines(heading, List.of(), context),
                  null);
            }
            case ThematicBreak rule -> block(EditorNodeType.HORIZONTAL_RULE, null);
            case FencedCodeBlock code ->
                codeBlock(code, code.getLiteral(), code.getInfo(), context);
            case IndentedCodeBlock code -> codeBlock(code, code.getLiteral(), null, context);
            default -> literalBlock(node, context);
          };
      if (converted != null) {
        result.add(converted);
      }
    }
    return result;
  }

  private static EditorNode blockQuoteOrCallout(BlockQuote quote, Context context) {
    List<EditorNode> children = blocks(quote, context);
    if (children.isEmpty()) {
      return block(EditorNodeType.BLOCKQUOTE, List.of(block(EditorNodeType.PARAGRAPH, List.of())));
    }
    EditorNode first = children.getFirst();
    if (first.type() == EditorNodeType.PARAGRAPH && !first.children().isEmpty()) {
      EditorNode firstInline = first.children().getFirst();
      if (firstInline.type() == EditorNodeType.TEXT
          && firstInline.styles().isEmpty()
          && firstInline.text() != null) {
        Matcher matcher = ALERT_MARKER.matcher(firstInline.text());
        if (matcher.matches()) {
          String remainder = matcher.group(2);
          boolean validSeparator =
              !remainder.isEmpty()
                  ? Character.isWhitespace(remainder.charAt(0))
                  : (first.children().size() == 1
                      || first.children().get(1).type() == EditorNodeType.HARD_BREAK);
          if (validSeparator) {
            String kind = mapAlertKind(matcher.group(1));
            String stripped = remainder.replaceFirst("^(?:[ \\t]*\\r?\\n|[ \\t]+)", "");
            List<EditorNode> updatedInlines = new ArrayList<>();
            int restIndex = 1;
            if (!stripped.isEmpty()) {
              updatedInlines.add(text(stripped, List.of()));
            } else if (first.children().size() > 1
                && first.children().get(1).type() == EditorNodeType.HARD_BREAK) {
              restIndex = 2;
            }
            for (int i = restIndex; i < first.children().size(); i++) {
              updatedInlines.add(first.children().get(i));
            }
            List<EditorNode> calloutChildren = new ArrayList<>();
            if (!updatedInlines.isEmpty() || children.size() == 1) {
              calloutChildren.add(block(EditorNodeType.PARAGRAPH, updatedInlines));
            }
            for (int i = 1; i < children.size(); i++) {
              calloutChildren.add(children.get(i));
            }
            Map<String, Object> attributes = attrs();
            attributes.put(TiptapAttributes.KIND, kind);
            return TiptapNodes.node(
                EditorNodeType.CALLOUT, attributes, null, calloutChildren, null);
          }
        }
      }
    }
    return block(EditorNodeType.BLOCKQUOTE, children);
  }

  private static String mapAlertKind(String alertType) {
    return switch (alertType.toUpperCase(Locale.ROOT)) {
      case "TIP", "IMPORTANT" -> "tip";
      case "WARNING", "CAUTION" -> "warning";
      default -> "note";
    };
  }

  private static EditorNode resource(Node resource, Context context) {
    String id = destination(resource).substring(ASSET_PREFIX.length());
    AssetView metadata = context.assets().get(id);
    if (metadata == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    boolean image = resource instanceof Image;
    if (image && !EditorMediaTypes.SUPPORTED_IMAGE_MIME_TYPES.contains(metadata.contentType())) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    Map<String, Object> attributes = attrs();
    attributes.put(TiptapAttributes.ASSET_ID, id);
    attributes.put(TiptapAttributes.FILENAME, metadata.fileName());
    attributes.put(TiptapAttributes.MIME_TYPE, metadata.contentType());
    attributes.put(TiptapAttributes.SIZE, metadata.size());
    StringBuilder label = new StringBuilder();
    for (EditorNode inline : inlines(resource, List.of(), context)) {
      label.append(inline.text() == null ? "\n" : inline.text());
    }
    attributes.put(TiptapAttributes.ALT, label.toString());
    String title =
        resource instanceof Image imageNode ? imageNode.getTitle() : ((Link) resource).getTitle();
    if (title != null && !title.isEmpty()) {
      loss(context.warnings());
    }
    return TiptapNodes.node(
        image ? EditorNodeType.ASSET_IMAGE : EditorNodeType.ATTACHMENT,
        attributes,
        null,
        null,
        null);
  }

  private static EditorNode table(TableBlock table, Context context) {
    List<EditorNode> rows = new ArrayList<>();
    for (Node section = table.getFirstChild(); section != null; section = section.getNext()) {
      for (Node row = section.getFirstChild(); row != null; row = row.getNext()) {
        List<EditorNode> cells = new ArrayList<>();
        for (Node rawCell = row.getFirstChild(); rawCell != null; rawCell = rawCell.getNext()) {
          TableCell cell = (TableCell) rawCell;
          Map<String, Object> attributes = attrs();
          attributes.put(TiptapAttributes.COLSPAN, 1);
          attributes.put(TiptapAttributes.ROWSPAN, 1);
          attributes.put(TiptapAttributes.COLWIDTH, null);
          attributes.put(
              TiptapAttributes.ALIGN,
              cell.getAlignment() == null
                  ? null
                  : cell.getAlignment().name().toLowerCase(Locale.ROOT));
          EditorNodeType cellType =
              cell.isHeader() ? EditorNodeType.TABLE_HEADER : EditorNodeType.TABLE_CELL;
          List<EditorNode> inlineContent = inlines(cell, List.of(), context);
          EditorNode paragraph = block(EditorNodeType.PARAGRAPH, inlineContent);
          EditorNode convertedCell =
              TiptapNodes.node(cellType, attributes, null, List.of(paragraph), null);
          cells.add(convertedCell);
        }
        rows.add(block(EditorNodeType.TABLE_ROW, cells));
      }
    }
    return block(EditorNodeType.TABLE, rows);
  }

  private static EditorNode list(Node list, Context context) {
    boolean tasks = false;
    boolean ordinary = false;
    for (Node item = list.getFirstChild(); item != null; item = item.getNext()) {
      if (item.getFirstChild() instanceof TaskListItemMarker) {
        tasks = true;
      } else {
        ordinary = true;
      }
    }
    if (tasks && ordinary) {
      loss(context.warnings());
    }
    List<EditorNode> items = new ArrayList<>();
    for (Node item = list.getFirstChild(); item != null; item = item.getNext()) {
      List<EditorNode> children = blocks(item, context);
      if (children.isEmpty() || children.getFirst().type() != EditorNodeType.PARAGRAPH) {
        children.addFirst(block(EditorNodeType.PARAGRAPH, List.of()));
      }
      Map<String, Object> itemAttributes = attrs();
      if (tasks) {
        itemAttributes.put(
            TiptapAttributes.CHECKED,
            item.getFirstChild() instanceof TaskListItemMarker marker && marker.isChecked());
      }
      items.add(
          TiptapNodes.node(
              tasks ? EditorNodeType.TASK_ITEM : EditorNodeType.LIST_ITEM,
              itemAttributes,
              null,
              children,
              null));
    }
    Map<String, Object> listAttributes = attrs();
    EditorNodeType type = EditorNodeType.BULLET_LIST;
    if (tasks) {
      type = EditorNodeType.TASK_LIST;
    } else if (list instanceof OrderedList ordered) {
      type = EditorNodeType.ORDERED_LIST;
      listAttributes.put(TiptapAttributes.START, ordered.getMarkerStartNumber());
    }
    return TiptapNodes.node(type, listAttributes, null, items, null);
  }

  private static EditorNode codeBlock(Node code, String literal, String info, Context context) {
    if (info != null && !info.isBlank() && !info.matches("[A-Za-z0-9_+#.-]{1,50}")) {
      warning(context, MarkdownWarningCode.FENCE_INFO_AS_TEXT);
      String originalSource = clean(source(code, context.source()), context);
      EditorNode sourceText = text(originalSource, List.of());
      return block(EditorNodeType.PARAGRAPH, List.of(sourceText));
    }
    Map<String, Object> attributes = attrs();
    attributes.put(TiptapAttributes.LANGUAGE, info == null || info.isBlank() ? null : info);
    return TiptapNodes.node(
        EditorNodeType.CODE_BLOCK,
        attributes,
        null,
        literal.isEmpty() ? null : List.of(text(literal, List.of())),
        null);
  }

  private static EditorNode literalBlock(Node node, Context context) {
    String literal =
        node instanceof HtmlBlock html
            ? clean(html.getLiteral().stripTrailing(), context)
            : clean(source(node, context.source()), context);
    if (node instanceof HtmlBlock) {
      warning(context, MarkdownWarningCode.HTML_AS_TEXT);
    }
    return literal.isEmpty()
        ? null
        : block(EditorNodeType.PARAGRAPH, List.of(text(literal, List.of())));
  }

  private static List<EditorNode> inlines(
      Node parent, List<EditorMark> inherited, Context context) {
    List<EditorNode> result = new ArrayList<>();
    for (Node node = parent.getFirstChild(); node != null; node = node.getNext()) {
      switch (node) {
        case Text literal -> {
          String cleaned = clean(literal.getLiteral(), context);
          if (!cleaned.isEmpty()) {
            result.add(text(cleaned, inherited));
          }
        }
        case SoftLineBreak lineBreak -> result.add(text("\n", inherited));
        case HardLineBreak lineBreak ->
            result.add(
                TiptapNodes.node(
                    EditorNodeType.HARD_BREAK,
                    null,
                    null,
                    null,
                    inherited.isEmpty() ? null : inherited));
        case Code code -> {
          if (!inherited.isEmpty()) {
            loss(context.warnings());
          }
          if (!code.getLiteral().isEmpty()) {
            result.add(
                text(
                    code.getLiteral(),
                    List.of(new EditorMark(EditorMarkType.CODE.getCode(), null))));
          }
        }
        case StrongEmphasis strong ->
            result.addAll(styledInlines(strong, inherited, EditorMarkType.BOLD, context));
        case Emphasis emphasis ->
            result.addAll(styledInlines(emphasis, inherited, EditorMarkType.ITALIC, context));
        case Strikethrough strike ->
            result.addAll(styledInlines(strike, inherited, EditorMarkType.STRIKE, context));
        case Link link -> {
          if (link.getDestination().startsWith(ASSET_PREFIX)) {
            String literal = inlineLiteral(link, context);
            if (!literal.isEmpty()) {
              result.add(text(literal, inherited));
            }
          } else {
            result.addAll(linkedInlines(link, inherited, context));
          }
        }
        default -> {
          String literal = inlineLiteral(node, context);
          if (!literal.isEmpty()) {
            result.add(text(literal, inherited));
          }
        }
      }
    }
    return mergeTextRuns(result);
  }

  private static List<EditorNode> styledInlines(
      Node node, List<EditorMark> inherited, EditorMarkType type, Context context) {
    List<EditorMark> marks = new ArrayList<>(inherited);
    if (marks.stream().noneMatch(mark -> type.getCode().equals(mark.type()))) {
      marks.add(new EditorMark(type.getCode(), null));
    }
    return inlines(node, marks, context);
  }

  private static List<EditorNode> linkedInlines(
      Link link, List<EditorMark> inherited, Context context) {
    List<EditorMark> marks = new ArrayList<>(inherited);
    try {
      Map<String, Object> attributes = new LinkedHashMap<>();
      attributes.put(TiptapAttributes.HREF, clean(link.getDestination(), context));
      attributes.put(TiptapAttributes.TITLE, clean(link.getTitle(), context));
      marks.add(new EditorMark(EditorMarkType.LINK.getCode(), attributes));
    } catch (BusinessException invalid) {
      warning(context, MarkdownWarningCode.UNSAFE_LINK);
    }
    return inlines(link, marks, context);
  }

  private static String inlineLiteral(Node node, Context context) {
    if ((node instanceof Image || node instanceof Link)
        && destination(node).startsWith(ASSET_PREFIX)) {
      warning(context, MarkdownWarningCode.ASSET_POSITION_AS_TEXT);
    } else if (node instanceof Image) {
      warning(context, MarkdownWarningCode.IMAGE_AS_TEXT);
    } else if (node instanceof HtmlInline html) {
      warning(context, MarkdownWarningCode.HTML_AS_TEXT);
      return clean(html.getLiteral(), context);
    }
    return clean(source(node, context.source()), context);
  }

  private static List<EditorNode> mergeTextRuns(List<EditorNode> result) {
    List<EditorNode> merged = new ArrayList<>();
    for (EditorNode inline : result) {
      if (!merged.isEmpty()
          && inline.type().equals(EditorNodeType.TEXT)
          && merged.getLast().type().equals(EditorNodeType.TEXT)
          && Set.copyOf(inline.styles()).equals(Set.copyOf(merged.getLast().styles()))) {
        EditorNode last = merged.removeLast();
        merged.add(text(last.text() + inline.text(), inline.styles()));
      } else {
        merged.add(inline);
      }
    }
    return merged;
  }

  private static EditorNode block(EditorNodeType type, List<EditorNode> children) {
    return TiptapNodes.node(type, attrs(), null, children, null);
  }

  private static EditorNode text(String literal, List<EditorMark> marks) {
    return TiptapNodes.node(
        EditorNodeType.TEXT, null, literal, null, marks.isEmpty() ? null : marks);
  }

  private static Map<String, Object> attrs() {
    Map<String, Object> attrs = new LinkedHashMap<>();
    attrs.put(TiptapAttributes.BLOCK_ID, UUID.randomUUID().toString());
    return attrs;
  }

  private static String destination(Node node) {
    return switch (node) {
      case Image image -> image.getDestination();
      case Link link -> link.getDestination();
      case null, default -> "";
    };
  }

  private static boolean standaloneAsset(Node node) {
    return node != null
        && (node instanceof Image || node instanceof Link)
        && node.getParent() instanceof Paragraph
        && node.getPrevious() == null
        && node.getNext() == null
        && destination(node)
            .matches(
                "asset:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}");
  }

  private static String source(Node node, String source) {
    List<SourceSpan> spans = node.getSourceSpans();
    return spans.isEmpty()
        ? RENDERER.render(node).stripTrailing()
        : source.substring(
            spans.getFirst().getInputIndex(),
            spans.getLast().getInputIndex() + spans.getLast().getLength());
  }

  private static String clean(String text, Context context) {
    if (!context.insertedSentinel() || text == null || text.isEmpty()) {
      return text;
    }
    return CjkEmphasisNormalizer.stripSentinels(text);
  }

  private static void warning(Context context, MarkdownWarningCode code) {
    context.warnings().putIfAbsent(code.getCode(), code.toWarning());
  }

  /**
   * 预算访问帧。
   *
   * @param node  当前AST节点
   * @param depth 根为零的深度
   */
  private record Frame(Node node, int depth) {}

  /**
   * 单次解析状态，所有元数据由应用归属查询后提供。
   *
   * @param source           规范化后的解析原文
   * @param insertedSentinel 预处理阶段是否插入过内部哨兵边界
   * @param assets           可信元数据
   * @param warnings         固定去重告警
   */
  private record Context(
      String source,
      boolean insertedSentinel,
      Map<String, AssetView> assets,
      Map<String, MarkdownWarning> warnings) {}

  /**
   * 适配器私有AST计划，应用不依赖CommonMark节点。
   *
   * @param parsed           经过预算限制的库AST
   * @param source           规范化后的解析原文
   * @param insertedSentinel 预处理阶段是否插入过内部哨兵边界
   * @param assetIds         首现顺序资源需求
   */
  private record Plan(Node parsed, String source, boolean insertedSentinel, List<String> assetIds)
      implements MarkdownImportPlan {
    @Override
    public MarkdownImportResult resolve(Map<String, AssetView> assets) {
      if (!assets.keySet().containsAll(assetIds)) {
        throw new BusinessException(ErrorCode.NOT_FOUND);
      }
      Context context = new Context(source, insertedSentinel, assets, new LinkedHashMap<>());
      List<EditorNode> blocks = blocks(parsed, context);
      if (blocks.isEmpty()) {
        blocks.add(block(EditorNodeType.PARAGRAPH, List.of()));
      }
      EditorNode editor = TiptapNodes.node(EditorNodeType.DOC, null, null, blocks, null);
      DocumentContent content = new DocumentContent(4, editor);
      List<MarkdownWarning> warnings = List.copyOf(context.warnings().values());
      return new MarkdownImportResult(content, warnings);
    }
  }
}
