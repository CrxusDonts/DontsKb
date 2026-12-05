package com.donts.backend.knowledge.api.content;

import static com.donts.backend.knowledge.api.content.TiptapAttributes.*;

import com.donts.backend.knowledge.domain.content.editor.model.FieldValue;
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
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;

/**
 * 领域类型化属性对象到原生 Tiptap 协议属性 {@code Map} 的编码器，保留缺省对象与显式空值区别。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
final class TiptapAttributeEncoder {
  static Map<String, Object> encode(EmptyAttributes attrs) {
    if (attrs == null) {
      // null 表示协议中缺失 attrs，空 Map 会额外输出 attrs:{}，不能互换。
      return null;
    }
    Map<String, Object> result = new LinkedHashMap<>();
    return Collections.unmodifiableMap(result);
  }

  static Map<String, Object> encode(BlockAttributes attrs) {
    if (attrs == null) {
      return null;
    }
    Map<String, Object> result = new LinkedHashMap<>();
    put(result, BLOCK_ID, attrs.blockId());
    return Collections.unmodifiableMap(result);
  }

  static Map<String, Object> encode(TextBlockAttributes attrs) {
    if (attrs == null) {
      // null 表示协议中缺失 attrs，空 Map 会额外输出 attrs:{}，不能互换。
      return null;
    }
    Map<String, Object> result = new LinkedHashMap<>();
    put(result, BLOCK_ID, attrs.blockId());
    put(result, TEXT_ALIGN, attrs.textAlign());
    return Collections.unmodifiableMap(result);
  }

  static Map<String, Object> encode(HeadingAttributes attrs) {
    if (attrs == null) {
      return null;
    }
    Map<String, Object> result = new LinkedHashMap<>();
    put(result, BLOCK_ID, attrs.blockId());
    put(result, TEXT_ALIGN, attrs.textAlign());
    put(result, LEVEL, attrs.level());
    return Collections.unmodifiableMap(result);
  }

  static Map<String, Object> encode(CodeBlockAttributes attrs) {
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

  static Map<String, Object> encode(InternalLinkAttributes attrs) {
    if (attrs == null) {
      return null;
    }
    Map<String, Object> result = new LinkedHashMap<>();
    put(result, TARGET_DOCUMENT_ID, attrs.targetDocumentId());
    put(result, TARGET_BLOCK_ID, attrs.targetBlockId());
    put(result, LABEL, attrs.label());
    return Collections.unmodifiableMap(result);
  }

  static Map<String, Object> encode(OrderedListAttributes attrs) {
    if (attrs == null) {
      return null;
    }
    Map<String, Object> result = new LinkedHashMap<>();
    put(result, BLOCK_ID, attrs.blockId());
    put(result, START, attrs.start());
    put(result, LIST_TYPE, attrs.type());
    return Collections.unmodifiableMap(result);
  }

  static Map<String, Object> encode(TaskItemAttributes attrs) {
    if (attrs == null) {
      return null;
    }
    Map<String, Object> result = new LinkedHashMap<>();
    put(result, BLOCK_ID, attrs.blockId());
    put(result, CHECKED, attrs.checked());
    return Collections.unmodifiableMap(result);
  }

  static Map<String, Object> encode(CalloutAttributes attrs) {
    if (attrs == null) {
      return null;
    }
    Map<String, Object> result = new LinkedHashMap<>();
    put(result, BLOCK_ID, attrs.blockId());
    put(result, KIND, attrs.kind());
    return Collections.unmodifiableMap(result);
  }

  static Map<String, Object> encode(ColumnsAttributes attrs) {
    if (attrs == null) {
      return null;
    }
    Map<String, Object> result = new LinkedHashMap<>();
    put(result, BLOCK_ID, attrs.blockId());
    put(result, RATIOS, attrs.ratios());
    return Collections.unmodifiableMap(result);
  }

  static Map<String, Object> encode(CellAttributes attrs) {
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

  static Map<String, Object> encode(AttachmentAttributes attrs) {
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

  static Map<String, Object> encode(AssetImageAttributes attrs) {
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

  static Map<String, Object> encode(HtmlEmbedAttributes attrs) {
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

  static Map<String, Object> encode(DiagramAttributes attrs) {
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

  private static void put(Map<String, Object> attrs, String key, FieldValue<?> field) {
    if (field.present()) {
      attrs.put(key, field.value());
    }
  }
}
