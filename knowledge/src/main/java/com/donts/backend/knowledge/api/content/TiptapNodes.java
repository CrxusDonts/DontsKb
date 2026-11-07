package com.donts.backend.knowledge.api.content;

import static com.donts.backend.knowledge.api.content.TiptapAttributes.ALIGN;
import static com.donts.backend.knowledge.api.content.TiptapAttributes.ALIGNMENT;
import static com.donts.backend.knowledge.api.content.TiptapAttributes.ALT;
import static com.donts.backend.knowledge.api.content.TiptapAttributes.ASSET_ID;
import static com.donts.backend.knowledge.api.content.TiptapAttributes.BLOCK_HEIGHT;
import static com.donts.backend.knowledge.api.content.TiptapAttributes.BLOCK_ID;
import static com.donts.backend.knowledge.api.content.TiptapAttributes.CAPTION;
import static com.donts.backend.knowledge.api.content.TiptapAttributes.CHECKED;
import static com.donts.backend.knowledge.api.content.TiptapAttributes.COLSPAN;
import static com.donts.backend.knowledge.api.content.TiptapAttributes.COLWIDTH;
import static com.donts.backend.knowledge.api.content.TiptapAttributes.EXTERNAL_RESOURCES;
import static com.donts.backend.knowledge.api.content.TiptapAttributes.FILENAME;
import static com.donts.backend.knowledge.api.content.TiptapAttributes.HEIGHT;
import static com.donts.backend.knowledge.api.content.TiptapAttributes.KIND;
import static com.donts.backend.knowledge.api.content.TiptapAttributes.LABEL;
import static com.donts.backend.knowledge.api.content.TiptapAttributes.LANGUAGE;
import static com.donts.backend.knowledge.api.content.TiptapAttributes.LEVEL;
import static com.donts.backend.knowledge.api.content.TiptapAttributes.LIST_TYPE;
import static com.donts.backend.knowledge.api.content.TiptapAttributes.MIME_TYPE;
import static com.donts.backend.knowledge.api.content.TiptapAttributes.PREVIEW_ASSET_ID;
import static com.donts.backend.knowledge.api.content.TiptapAttributes.RATIOS;
import static com.donts.backend.knowledge.api.content.TiptapAttributes.ROWSPAN;
import static com.donts.backend.knowledge.api.content.TiptapAttributes.SIZE;
import static com.donts.backend.knowledge.api.content.TiptapAttributes.SOURCE_ASSET_ID;
import static com.donts.backend.knowledge.api.content.TiptapAttributes.START;
import static com.donts.backend.knowledge.api.content.TiptapAttributes.TARGET_BLOCK_ID;
import static com.donts.backend.knowledge.api.content.TiptapAttributes.TARGET_DOCUMENT_ID;
import static com.donts.backend.knowledge.api.content.TiptapAttributes.TEXT_ALIGN;
import static com.donts.backend.knowledge.api.content.TiptapAttributes.TITLE;
import static com.donts.backend.knowledge.api.content.TiptapAttributes.WIDTH_PERCENT;

import com.donts.backend.knowledge.domain.content.editor.model.EditorMark;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNode;
import com.donts.backend.knowledge.domain.content.editor.model.EditorNodeType;
import com.donts.backend.knowledge.domain.content.editor.model.FieldValue;
import com.donts.backend.knowledge.domain.content.editor.model.NodeRules;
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
import com.donts.backend.knowledge.domain.content.editor.model.text.EmptyAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.text.HardBreakNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.HeadingAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.text.HeadingNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.HorizontalRuleNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.InternalLinkAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.text.InternalLinkNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.ParagraphNode;
import com.donts.backend.knowledge.domain.content.editor.model.text.TextBlockAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.text.TextNode;
import java.math.BigDecimal;
import java.math.BigInteger;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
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
      case DocNode value -> attributes(value.attributes());
      case ParagraphNode value -> attributes(value.attributes());
      case HeadingNode value -> attributes(value.attributes());
      case TextNode value -> attributes(value.attributes());
      case HardBreakNode value -> attributes(value.attributes());
      case InternalLinkNode value -> attributes(value.attributes());
      case BlockquoteNode value -> attributes(value.attributes());
      case CodeBlockNode value -> attributes(value.attributes());
      case HorizontalRuleNode value -> attributes(value.attributes());
      case BulletListNode value -> attributes(value.attributes());
      case OrderedListNode value -> attributes(value.attributes());
      case TaskListNode value -> attributes(value.attributes());
      case ListItemNode value -> attributes(value.attributes());
      case TaskItemNode value -> attributes(value.attributes());
      case CalloutNode value -> attributes(value.attributes());
      case DetailsNode value -> attributes(value.attributes());
      case DetailsSummaryNode value -> attributes(value.attributes());
      case DetailsContentNode value -> attributes(value.attributes());
      case ColumnNode value -> attributes(value.attributes());
      case ColumnsNode value -> attributes(value.attributes());
      case TableCellNode value -> attributes(value.attributes());
      case TableHeaderNode value -> attributes(value.attributes());
      case TableRowNode value -> attributes(value.attributes());
      case TableNode value -> attributes(value.attributes());
      case AttachmentNode value -> attributes(value.attributes());
      case AssetImageNode value -> attributes(value.attributes());
      case HtmlEmbedNode value -> attributes(value.attributes());
      case DiagramNode value -> attributes(value.attributes());
      default -> throw invalid();
    };
  }

  private static EmptyAttributes emptyAttributes(Map<String, Object> attrs) {
    keys(attrs, Set.of());
    return attrs == null ? null : new EmptyAttributes();
  }

  private static Map<String, Object> attributes(EmptyAttributes attrs) {
    if (attrs == null) {
      return Collections.emptyMap();
    }
    Map<String, Object> result = new LinkedHashMap<>();
    return Collections.unmodifiableMap(result);
  }

  private static BlockAttributes blockAttributes(Map<String, Object> attrs) {
    keys(attrs, Set.of(BLOCK_ID));
    return attrs == null ? null : new BlockAttributes(field(attrs, BLOCK_ID, String.class));
  }

  private static Map<String, Object> attributes(BlockAttributes attrs) {
    if (attrs == null) {
      return null;
    }
    Map<String, Object> result = new LinkedHashMap<>();
    put(result, BLOCK_ID, attrs.blockId());
    return Collections.unmodifiableMap(result);
  }

  private static TextBlockAttributes textBlockAttributes(Map<String, Object> attrs) {
    keys(attrs, Set.of(BLOCK_ID, TEXT_ALIGN));
    return attrs == null
        ? null
        : new TextBlockAttributes(
            field(attrs, BLOCK_ID, String.class), field(attrs, TEXT_ALIGN, String.class));
  }

  private static Map<String, Object> attributes(TextBlockAttributes attrs) {
    if (attrs == null) {
      return Collections.emptyMap();
    }
    Map<String, Object> result = new LinkedHashMap<>();
    put(result, BLOCK_ID, attrs.blockId());
    put(result, TEXT_ALIGN, attrs.textAlign());
    return Collections.unmodifiableMap(result);
  }

  private static HeadingAttributes headingAttributes(Map<String, Object> attrs) {
    keys(attrs, Set.of(BLOCK_ID, TEXT_ALIGN, LEVEL));
    return attrs == null
        ? null
        : new HeadingAttributes(
            field(attrs, BLOCK_ID, String.class),
            field(attrs, TEXT_ALIGN, String.class),
            integerField(attrs, LEVEL));
  }

  private static Map<String, Object> attributes(HeadingAttributes attrs) {
    if (attrs == null) {
      return null;
    }
    Map<String, Object> result = new LinkedHashMap<>();
    put(result, BLOCK_ID, attrs.blockId());
    put(result, TEXT_ALIGN, attrs.textAlign());
    put(result, LEVEL, attrs.level());
    return Collections.unmodifiableMap(result);
  }

  private static CodeBlockAttributes codeBlockAttributes(Map<String, Object> attrs) {
    keys(attrs, Set.of(BLOCK_ID, LANGUAGE, WIDTH_PERCENT, ALIGNMENT, BLOCK_HEIGHT));
    return attrs == null
        ? null
        : new CodeBlockAttributes(
            field(attrs, BLOCK_ID, String.class),
            field(attrs, LANGUAGE, String.class),
            integerField(attrs, WIDTH_PERCENT),
            field(attrs, ALIGNMENT, String.class),
            integerField(attrs, BLOCK_HEIGHT));
  }

  private static Map<String, Object> attributes(CodeBlockAttributes attrs) {
    if (attrs == null) {
      return null;
    }
    Map<String, Object> result = new LinkedHashMap<>();
    put(result, BLOCK_ID, attrs.blockId());
    put(result, LANGUAGE, attrs.language());
    put(result, WIDTH_PERCENT, attrs.widthPercent());
    put(result, ALIGNMENT, attrs.alignment());
    put(result, BLOCK_HEIGHT, attrs.blockHeight());
    return Collections.unmodifiableMap(result);
  }

  private static InternalLinkAttributes internalLinkAttributes(Map<String, Object> attrs) {
    keys(attrs, Set.of(TARGET_DOCUMENT_ID, TARGET_BLOCK_ID, LABEL));
    return attrs == null
        ? null
        : new InternalLinkAttributes(
            field(attrs, TARGET_DOCUMENT_ID, String.class),
            field(attrs, TARGET_BLOCK_ID, String.class),
            field(attrs, LABEL, String.class));
  }

  private static Map<String, Object> attributes(InternalLinkAttributes attrs) {
    if (attrs == null) {
      return null;
    }
    Map<String, Object> result = new LinkedHashMap<>();
    put(result, TARGET_DOCUMENT_ID, attrs.targetDocumentId());
    put(result, TARGET_BLOCK_ID, attrs.targetBlockId());
    put(result, LABEL, attrs.label());
    return Collections.unmodifiableMap(result);
  }

  private static OrderedListAttributes orderedListAttributes(Map<String, Object> attrs) {
    keys(attrs, Set.of(BLOCK_ID, START, LIST_TYPE));
    return attrs == null
        ? null
        : new OrderedListAttributes(
            field(attrs, BLOCK_ID, String.class),
            integerField(attrs, START),
            field(attrs, LIST_TYPE, String.class));
  }

  private static Map<String, Object> attributes(OrderedListAttributes attrs) {
    if (attrs == null) {
      return null;
    }
    Map<String, Object> result = new LinkedHashMap<>();
    put(result, BLOCK_ID, attrs.blockId());
    put(result, START, attrs.start());
    put(result, LIST_TYPE, attrs.type());
    return Collections.unmodifiableMap(result);
  }

  private static TaskItemAttributes taskItemAttributes(Map<String, Object> attrs) {
    keys(attrs, Set.of(BLOCK_ID, CHECKED));
    return attrs == null
        ? null
        : new TaskItemAttributes(
            field(attrs, BLOCK_ID, String.class), field(attrs, CHECKED, Boolean.class));
  }

  private static Map<String, Object> attributes(TaskItemAttributes attrs) {
    if (attrs == null) {
      return null;
    }
    Map<String, Object> result = new LinkedHashMap<>();
    put(result, BLOCK_ID, attrs.blockId());
    put(result, CHECKED, attrs.checked());
    return Collections.unmodifiableMap(result);
  }

  private static CalloutAttributes calloutAttributes(Map<String, Object> attrs) {
    keys(attrs, Set.of(BLOCK_ID, KIND));
    return attrs == null
        ? null
        : new CalloutAttributes(
            field(attrs, BLOCK_ID, String.class), field(attrs, KIND, String.class));
  }

  private static Map<String, Object> attributes(CalloutAttributes attrs) {
    if (attrs == null) {
      return null;
    }
    Map<String, Object> result = new LinkedHashMap<>();
    put(result, BLOCK_ID, attrs.blockId());
    put(result, KIND, attrs.kind());
    return Collections.unmodifiableMap(result);
  }

  private static ColumnsAttributes columnsAttributes(Map<String, Object> attrs) {
    keys(attrs, Set.of(BLOCK_ID, RATIOS));
    return attrs == null
        ? null
        : new ColumnsAttributes(field(attrs, BLOCK_ID, String.class), numbers(attrs, RATIOS));
  }

  private static Map<String, Object> attributes(ColumnsAttributes attrs) {
    if (attrs == null) {
      return null;
    }
    Map<String, Object> result = new LinkedHashMap<>();
    put(result, BLOCK_ID, attrs.blockId());
    put(result, RATIOS, attrs.ratios());
    return Collections.unmodifiableMap(result);
  }

  private static CellAttributes cellAttributes(Map<String, Object> attrs) {
    keys(attrs, Set.of(BLOCK_ID, COLSPAN, ROWSPAN, COLWIDTH, ALIGN));
    return attrs == null
        ? null
        : new CellAttributes(
            field(attrs, BLOCK_ID, String.class),
            integerField(attrs, COLSPAN),
            integerField(attrs, ROWSPAN),
            integers(attrs, COLWIDTH),
            field(attrs, ALIGN, String.class));
  }

  private static Map<String, Object> attributes(CellAttributes attrs) {
    if (attrs == null) {
      return null;
    }
    Map<String, Object> result = new LinkedHashMap<>();
    put(result, BLOCK_ID, attrs.blockId());
    put(result, COLSPAN, attrs.colspan());
    put(result, ROWSPAN, attrs.rowspan());
    put(result, COLWIDTH, attrs.colwidth());
    put(result, ALIGN, attrs.align());
    return Collections.unmodifiableMap(result);
  }

  private static AttachmentAttributes attachmentAttributes(Map<String, Object> attrs) {
    keys(attrs, Set.of(BLOCK_ID, ASSET_ID, FILENAME, MIME_TYPE, SIZE, ALT));
    return attrs == null
        ? null
        : new AttachmentAttributes(
            field(attrs, BLOCK_ID, String.class),
            field(attrs, ASSET_ID, String.class),
            field(attrs, FILENAME, String.class),
            field(attrs, MIME_TYPE, String.class),
            longField(attrs, SIZE),
            field(attrs, ALT, String.class));
  }

  private static Map<String, Object> attributes(AttachmentAttributes attrs) {
    if (attrs == null) {
      return null;
    }
    Map<String, Object> result = new LinkedHashMap<>();
    put(result, BLOCK_ID, attrs.blockId());
    put(result, ASSET_ID, attrs.assetId());
    put(result, FILENAME, attrs.filename());
    put(result, MIME_TYPE, attrs.mimeType());
    put(result, SIZE, attrs.size());
    put(result, ALT, attrs.alt());
    return Collections.unmodifiableMap(result);
  }

  private static AssetImageAttributes assetImageAttributes(Map<String, Object> attrs) {
    keys(
        attrs,
        Set.of(
            BLOCK_ID,
            ASSET_ID,
            FILENAME,
            MIME_TYPE,
            SIZE,
            ALT,
            WIDTH_PERCENT,
            ALIGNMENT,
            BLOCK_HEIGHT));
    return attrs == null
        ? null
        : new AssetImageAttributes(
            field(attrs, BLOCK_ID, String.class),
            field(attrs, ASSET_ID, String.class),
            field(attrs, FILENAME, String.class),
            field(attrs, MIME_TYPE, String.class),
            longField(attrs, SIZE),
            field(attrs, ALT, String.class),
            integerField(attrs, WIDTH_PERCENT),
            field(attrs, ALIGNMENT, String.class),
            integerField(attrs, BLOCK_HEIGHT));
  }

  private static Map<String, Object> attributes(AssetImageAttributes attrs) {
    if (attrs == null) {
      return null;
    }
    Map<String, Object> result = new LinkedHashMap<>();
    put(result, BLOCK_ID, attrs.blockId());
    put(result, ASSET_ID, attrs.assetId());
    put(result, FILENAME, attrs.filename());
    put(result, MIME_TYPE, attrs.mimeType());
    put(result, SIZE, attrs.size());
    put(result, ALT, attrs.alt());
    put(result, WIDTH_PERCENT, attrs.widthPercent());
    put(result, ALIGNMENT, attrs.alignment());
    put(result, BLOCK_HEIGHT, attrs.blockHeight());
    return Collections.unmodifiableMap(result);
  }

  private static HtmlEmbedAttributes htmlEmbedAttributes(Map<String, Object> attrs) {
    keys(
        attrs,
        Set.of(
            BLOCK_ID,
            ASSET_ID,
            FILENAME,
            MIME_TYPE,
            SIZE,
            TITLE,
            CAPTION,
            HEIGHT,
            EXTERNAL_RESOURCES,
            WIDTH_PERCENT,
            ALIGNMENT,
            BLOCK_HEIGHT));
    return attrs == null
        ? null
        : new HtmlEmbedAttributes(
            field(attrs, BLOCK_ID, String.class),
            field(attrs, ASSET_ID, String.class),
            field(attrs, FILENAME, String.class),
            field(attrs, MIME_TYPE, String.class),
            longField(attrs, SIZE),
            field(attrs, TITLE, String.class),
            field(attrs, CAPTION, String.class),
            integerField(attrs, HEIGHT),
            field(attrs, EXTERNAL_RESOURCES, Boolean.class),
            integerField(attrs, WIDTH_PERCENT),
            field(attrs, ALIGNMENT, String.class),
            integerField(attrs, BLOCK_HEIGHT));
  }

  private static Map<String, Object> attributes(HtmlEmbedAttributes attrs) {
    if (attrs == null) {
      return null;
    }
    Map<String, Object> result = new LinkedHashMap<>();
    put(result, BLOCK_ID, attrs.blockId());
    put(result, ASSET_ID, attrs.assetId());
    put(result, FILENAME, attrs.filename());
    put(result, MIME_TYPE, attrs.mimeType());
    put(result, SIZE, attrs.size());
    put(result, TITLE, attrs.title());
    put(result, CAPTION, attrs.caption());
    put(result, HEIGHT, attrs.height());
    put(result, EXTERNAL_RESOURCES, attrs.externalResources());
    put(result, WIDTH_PERCENT, attrs.widthPercent());
    put(result, ALIGNMENT, attrs.alignment());
    put(result, BLOCK_HEIGHT, attrs.blockHeight());
    return Collections.unmodifiableMap(result);
  }

  private static DiagramAttributes diagramAttributes(Map<String, Object> attrs) {
    keys(
        attrs,
        Set.of(
            BLOCK_ID,
            SOURCE_ASSET_ID,
            PREVIEW_ASSET_ID,
            TITLE,
            WIDTH_PERCENT,
            ALIGNMENT,
            BLOCK_HEIGHT));
    return attrs == null
        ? null
        : new DiagramAttributes(
            field(attrs, BLOCK_ID, String.class),
            field(attrs, SOURCE_ASSET_ID, String.class),
            field(attrs, PREVIEW_ASSET_ID, String.class),
            field(attrs, TITLE, String.class),
            integerField(attrs, WIDTH_PERCENT),
            field(attrs, ALIGNMENT, String.class),
            integerField(attrs, BLOCK_HEIGHT));
  }

  private static Map<String, Object> attributes(DiagramAttributes attrs) {
    if (attrs == null) {
      return null;
    }
    Map<String, Object> result = new LinkedHashMap<>();
    put(result, BLOCK_ID, attrs.blockId());
    put(result, SOURCE_ASSET_ID, attrs.sourceAssetId());
    put(result, PREVIEW_ASSET_ID, attrs.previewAssetId());
    put(result, TITLE, attrs.title());
    put(result, WIDTH_PERCENT, attrs.widthPercent());
    put(result, ALIGNMENT, attrs.alignment());
    put(result, BLOCK_HEIGHT, attrs.blockHeight());
    return Collections.unmodifiableMap(result);
  }

  private static void keys(Map<String, Object> attrs, Set<String> allowed) {
    if (attrs != null
        && (attrs.keySet().stream().anyMatch(Objects::isNull)
            || !allowed.containsAll(attrs.keySet()))) {
      throw invalid();
    }
  }

  private static <T> FieldValue<T> field(Map<String, Object> attrs, String key, Class<T> type) {
    if (!attrs.containsKey(key)) {
      return FieldValue.absent();
    }
    Object value = attrs.get(key);
    if (value != null && !type.isInstance(value)) {
      throw invalid();
    }
    return FieldValue.of(type.cast(value));
  }

  private static FieldValue<Integer> integerField(Map<String, Object> attrs, String key) {
    if (!attrs.containsKey(key)) {
      return FieldValue.absent();
    }
    Object value = attrs.get(key);
    if (value == null) {
      return FieldValue.of(null);
    }
    long number = integral(value);
    if (number < Integer.MIN_VALUE || number > Integer.MAX_VALUE) {
      throw invalid();
    }
    return FieldValue.of((int) number);
  }

  private static FieldValue<Long> longField(Map<String, Object> attrs, String key) {
    if (!attrs.containsKey(key)) {
      return FieldValue.absent();
    }
    return FieldValue.of(attrs.get(key) == null ? null : integral(attrs.get(key)));
  }

  private static long integral(Object value) {
    if (!(value instanceof Byte
        || value instanceof Short
        || value instanceof Integer
        || value instanceof Long)) {
      throw invalid();
    }
    return ((Number) value).longValue();
  }

  private static FieldValue<List<Integer>> integers(Map<String, Object> attrs, String key) {
    if (!attrs.containsKey(key)) {
      return FieldValue.absent();
    }
    if (attrs.get(key) == null) {
      return FieldValue.of(null);
    }
    if (!(attrs.get(key) instanceof List<?> values)) {
      throw invalid();
    }
    List<Integer> result = new ArrayList<>();
    for (Object value : values) {
      long number = integral(value);
      if (number < Integer.MIN_VALUE || number > Integer.MAX_VALUE) {
        throw invalid();
      }
      result.add((int) number);
    }
    return FieldValue.of(List.copyOf(result));
  }

  private static FieldValue<List<Number>> numbers(Map<String, Object> attrs, String key) {
    if (!attrs.containsKey(key)) {
      return FieldValue.absent();
    }
    if (attrs.get(key) == null) {
      return FieldValue.of(null);
    }
    if (!(attrs.get(key) instanceof List<?> values)) {
      throw invalid();
    }
    List<Number> result = new ArrayList<>();
    for (Object value : values) {
      if (!(value instanceof Byte
          || value instanceof Short
          || value instanceof Integer
          || value instanceof Long
          || value instanceof Float
          || value instanceof Double
          || value instanceof BigDecimal
          || value instanceof BigInteger)) {
        throw invalid();
      }
      result.add((Number) value);
    }
    return FieldValue.of(List.copyOf(result));
  }

  private static void put(Map<String, Object> attrs, String key, FieldValue<?> field) {
    if (field.present()) {
      attrs.put(key, field.value());
    }
  }

  private static RuntimeException invalid() {
    NodeRules.fail();
    throw new AssertionError("不可达");
  }
}
