package com.donts.backend.knowledge.api.content;

import static com.donts.backend.knowledge.api.content.TiptapAttributes.*;

import com.donts.backend.knowledge.domain.content.editor.model.FieldValue;
import com.donts.backend.knowledge.domain.content.editor.model.NodeRules;
import com.donts.backend.knowledge.domain.content.editor.model.layout.CalloutAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.layout.ColumnsAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.list.OrderedListAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.list.TaskItemAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.media.AssetImageAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.media.AttachmentAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.media.DiagramAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.media.HtmlEmbedAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.table.CellAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.text.BlockAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.text.CodeBlockAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.text.EmptyAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.text.HeadingAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.text.InternalLinkAttributes;
import com.donts.backend.knowledge.domain.content.editor.model.text.TextBlockAttributes;
import java.math.BigDecimal;
import java.math.BigInteger;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;

/**
 * 原生 Tiptap 协议属性 {@code Map} 到领域类型化属性对象的严格解码器。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
final class TiptapAttributeDecoder {
  static EmptyAttributes emptyAttributes(Map<String, Object> attrs) {
    keys(attrs, Set.of());
    return attrs == null ? null : new EmptyAttributes();
  }

  static BlockAttributes blockAttributes(Map<String, Object> attrs) {
    keys(attrs, Set.of(BLOCK_ID));
    return attrs == null ? null : new BlockAttributes(field(attrs, BLOCK_ID, String.class));
  }

  static TextBlockAttributes textBlockAttributes(Map<String, Object> attrs) {
    keys(attrs, Set.of(BLOCK_ID, TEXT_ALIGN));
    return attrs == null
        ? null
        : new TextBlockAttributes(
            field(attrs, BLOCK_ID, String.class), field(attrs, TEXT_ALIGN, String.class));
  }

  static HeadingAttributes headingAttributes(Map<String, Object> attrs) {
    keys(attrs, Set.of(BLOCK_ID, TEXT_ALIGN, LEVEL));
    return attrs == null
        ? null
        : new HeadingAttributes(
            field(attrs, BLOCK_ID, String.class),
            field(attrs, TEXT_ALIGN, String.class),
            integerField(attrs, LEVEL));
  }

  static CodeBlockAttributes codeBlockAttributes(Map<String, Object> attrs) {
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

  static InternalLinkAttributes internalLinkAttributes(Map<String, Object> attrs) {
    keys(attrs, Set.of(TARGET_DOCUMENT_ID, TARGET_BLOCK_ID, LABEL));
    return attrs == null
        ? null
        : new InternalLinkAttributes(
            field(attrs, TARGET_DOCUMENT_ID, String.class),
            field(attrs, TARGET_BLOCK_ID, String.class),
            field(attrs, LABEL, String.class));
  }

  static OrderedListAttributes orderedListAttributes(Map<String, Object> attrs) {
    keys(attrs, Set.of(BLOCK_ID, START, LIST_TYPE));
    return attrs == null
        ? null
        : new OrderedListAttributes(
            field(attrs, BLOCK_ID, String.class),
            integerField(attrs, START),
            field(attrs, LIST_TYPE, String.class));
  }

  static TaskItemAttributes taskItemAttributes(Map<String, Object> attrs) {
    keys(attrs, Set.of(BLOCK_ID, CHECKED));
    return attrs == null
        ? null
        : new TaskItemAttributes(
            field(attrs, BLOCK_ID, String.class), field(attrs, CHECKED, Boolean.class));
  }

  static CalloutAttributes calloutAttributes(Map<String, Object> attrs) {
    keys(attrs, Set.of(BLOCK_ID, KIND));
    return attrs == null
        ? null
        : new CalloutAttributes(
            field(attrs, BLOCK_ID, String.class), field(attrs, KIND, String.class));
  }

  static ColumnsAttributes columnsAttributes(Map<String, Object> attrs) {
    keys(attrs, Set.of(BLOCK_ID, RATIOS));
    return attrs == null
        ? null
        : new ColumnsAttributes(field(attrs, BLOCK_ID, String.class), numbers(attrs, RATIOS));
  }

  static CellAttributes cellAttributes(Map<String, Object> attrs) {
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

  static AttachmentAttributes attachmentAttributes(Map<String, Object> attrs) {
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

  static AssetImageAttributes assetImageAttributes(Map<String, Object> attrs) {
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

  static HtmlEmbedAttributes htmlEmbedAttributes(Map<String, Object> attrs) {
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

  static DiagramAttributes diagramAttributes(Map<String, Object> attrs) {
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

  static RuntimeException invalid() {
    NodeRules.fail();
    throw new AssertionError("不可达");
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
}
