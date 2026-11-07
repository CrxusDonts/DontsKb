package com.donts.backend.knowledge.infrastructure.content.markdown;

import static com.donts.backend.knowledge.infrastructure.content.markdown.NativeMarkdownAdapter.ASSET_PREFIX;
import static com.donts.backend.knowledge.infrastructure.content.markdown.NativeMarkdownAdapter.PARSER;
import static com.donts.backend.knowledge.infrastructure.content.markdown.NativeMarkdownAdapter.RENDERER;
import static com.donts.backend.knowledge.infrastructure.content.markdown.NativeMarkdownAdapter.loss;

import com.donts.backend.asset.api.AssetApi.AssetView;
import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.api.content.TiptapAttributes;
import com.donts.backend.knowledge.api.content.TiptapNodes;
import com.donts.backend.knowledge.application.exchange.MarkdownImportPlan;
import com.donts.backend.knowledge.application.exchange.dto.MarkdownImportResult;
import com.donts.backend.knowledge.application.exchange.dto.MarkdownWarning;
import com.donts.backend.knowledge.domain.content.editor.model.EditorMark;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNodeType;
import com.donts.backend.knowledge.domain.content.model.DocumentContent;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;
import org.commonmark.ext.gfm.strikethrough.Strikethrough;
import org.commonmark.ext.gfm.tables.TableBlock;
import org.commonmark.ext.gfm.tables.TableCell;
import org.commonmark.ext.task.list.items.TaskListItemMarker;
import org.commonmark.node.BlockQuote;
import org.commonmark.node.BulletList;
import org.commonmark.node.Code;
import org.commonmark.node.Emphasis;
import org.commonmark.node.FencedCodeBlock;
import org.commonmark.node.HardLineBreak;
import org.commonmark.node.Heading;
import org.commonmark.node.HtmlBlock;
import org.commonmark.node.HtmlInline;
import org.commonmark.node.Image;
import org.commonmark.node.IndentedCodeBlock;
import org.commonmark.node.Link;
import org.commonmark.node.Node;
import org.commonmark.node.OrderedList;
import org.commonmark.node.Paragraph;
import org.commonmark.node.SoftLineBreak;
import org.commonmark.node.SourceSpan;
import org.commonmark.node.StrongEmphasis;
import org.commonmark.node.Text;
import org.commonmark.node.ThematicBreak;

/**
 * CommonMark 到原生正文的有界导入：预检资源需求，确认时解析可信元数据。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
final class NativeMarkdownImport {
  /**
   * 图片用途仍只识别安全元数据类型，不声称解码文件内容。
   */
  private static final Set<String> IMAGES =
      Set.of("image/png", "image/jpeg", "image/gif", "image/webp", "image/avif");

  static MarkdownImportPlan prepare(String source) {
    if (source == null
        || source.length() > 262_144
        || source.indexOf('\0') >= 0
        || !StandardCharsets.UTF_8.newEncoder().canEncode(source)) {
      throw new BusinessException(ErrorCode.INVALID_INPUT);
    }
    Node parsed = PARSER.parse(source);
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
    return new Plan(parsed, source, List.copyOf(ids));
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
            case BlockQuote quote -> {
              List<EditorNode> children = blocks(quote, context);
              yield block(
                  EditorNodeType.BLOCKQUOTE,
                  children.isEmpty()
                      ? List.of(block(EditorNodeType.PARAGRAPH, List.of()))
                      : children);
            }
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

  private static EditorNode resource(Node resource, Context context) {
    String id = destination(resource).substring(ASSET_PREFIX.length());
    AssetView metadata = context.assets().get(id);
    if (metadata == null) {
      throw new BusinessException(ErrorCode.NOT_FOUND);
    }
    boolean image = resource instanceof Image;
    if (image && !IMAGES.contains(metadata.contentType())) {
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
          cells.add(
              TiptapNodes.node(
                  cell.isHeader() ? EditorNodeType.TABLE_HEADER : EditorNodeType.TABLE_CELL,
                  attributes,
                  null,
                  List.of(block(EditorNodeType.PARAGRAPH, inlines(cell, List.of(), context))),
                  null));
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
      warning(context, "fence_info_as_text", "无法表示的代码围栏信息已保留为文字");
      return block(
          EditorNodeType.PARAGRAPH, List.of(text(source(code, context.source()), List.of())));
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
            ? html.getLiteral().stripTrailing()
            : source(node, context.source());
    if (node instanceof HtmlBlock) {
      warning(context, "html_as_text", "HTML 已保留为普通文字，不执行其中内容");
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
          if (!literal.getLiteral().isEmpty()) {
            result.add(text(literal.getLiteral(), inherited));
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
            result.add(text(code.getLiteral(), List.of(new EditorMark("code", null))));
          }
        }
        case StrongEmphasis strong ->
            result.addAll(styledInlines(strong, inherited, "bold", context));
        case Emphasis emphasis ->
            result.addAll(styledInlines(emphasis, inherited, "italic", context));
        case Strikethrough strike ->
            result.addAll(styledInlines(strike, inherited, "strike", context));
        case Link link -> {
          if (link.getDestination().startsWith(ASSET_PREFIX)) {
            result.add(text(inlineLiteral(link, context), inherited));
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
      Node node, List<EditorMark> inherited, String name, Context context) {
    List<EditorMark> marks = new ArrayList<>(inherited);
    if (marks.stream().noneMatch(mark -> mark.type().equals(name))) {
      marks.add(new EditorMark(name, null));
    }
    return inlines(node, marks, context);
  }

  private static List<EditorNode> linkedInlines(
      Link link, List<EditorMark> inherited, Context context) {
    List<EditorMark> marks = new ArrayList<>(inherited);
    try {
      Map<String, Object> attributes = new LinkedHashMap<>();
      attributes.put(TiptapAttributes.HREF, link.getDestination());
      attributes.put(TiptapAttributes.TITLE, link.getTitle());
      marks.add(new EditorMark("link", attributes));
    } catch (BusinessException invalid) {
      warning(context, "unsafe_link", "无法安全表示的链接已移除目标并保留文字");
    }
    return inlines(link, marks, context);
  }

  private static String inlineLiteral(Node node, Context context) {
    if ((node instanceof Image || node instanceof Link)
        && destination(node).startsWith(ASSET_PREFIX)) {
      warning(context, "asset_position_as_text", "资源链接无法表示为独立附件块，已保留原 Markdown 文字");
    } else if (node instanceof Image) {
      warning(context, "image_as_text", "图片已保留为原 Markdown 文字，不读取远程资源");
    } else if (node instanceof HtmlInline html) {
      warning(context, "html_as_text", "HTML 已保留为普通文字，不执行其中内容");
      return html.getLiteral();
    }
    return source(node, context.source());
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

  private static void warning(Context context, String code, String desc) {
    context.warnings().putIfAbsent(code, new MarkdownWarning(code, desc));
  }

  /**
   * 预算访问帧。
   * @param node 当前AST节点
   * @param depth 根为零的深度
   */
  private record Frame(Node node, int depth) {}

  /**
   * 单次解析状态，所有元数据由应用归属查询后提供。
   * @param source 原文
   * @param assets 可信元数据
   * @param warnings 固定去重告警
   */
  private record Context(
      String source, Map<String, AssetView> assets, Map<String, MarkdownWarning> warnings) {}

  /**
   * 适配器私有AST计划，应用不依赖CommonMark节点。
   * @param parsed 经过预算限制的库AST
   * @param source 原文
   * @param assetIds 首现顺序资源需求
   */
  private record Plan(Node parsed, String source, List<String> assetIds)
      implements MarkdownImportPlan {
    @Override
    public MarkdownImportResult resolve(List<AssetView> metadata) {
      Map<String, AssetView> assets = new HashMap<>();
      for (AssetView asset : metadata) {
        assets.put(asset.id(), asset);
      }
      if (assets.size() != assetIds.size()
          || metadata.size() != assetIds.size()
          || !assets.keySet().containsAll(assetIds)) {
        throw new BusinessException(ErrorCode.NOT_FOUND);
      }
      Context context = new Context(source, assets, new LinkedHashMap<>());
      List<EditorNode> blocks = blocks(parsed, context);
      if (blocks.isEmpty()) {
        blocks.add(block(EditorNodeType.PARAGRAPH, List.of()));
      }
      return new MarkdownImportResult(
          new DocumentContent(4, TiptapNodes.node(EditorNodeType.DOC, null, null, blocks, null)),
          List.copyOf(context.warnings().values()));
    }
  }
}
