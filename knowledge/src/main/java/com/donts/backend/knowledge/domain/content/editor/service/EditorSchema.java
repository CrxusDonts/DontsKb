package com.donts.backend.knowledge.domain.content.editor.service;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import com.donts.backend.knowledge.domain.content.model.ContentLinkRules;
import java.nio.charset.StandardCharsets;
import java.util.*;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;

/**
 * 当前编辑器样式属性规则；节点规则由各具体节点对象承担。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
public final class EditorSchema {
  /**
   * 原生文字颜色mark。
   */
  private static final String TEXT_COLOR = "textColor";

  /**
   * 原生高亮mark。
   */
  private static final String HIGHLIGHT = "highlight";

  /**
   * 文字颜色和高亮共用的原生样式属性键。
   */
  private static final String COLOR = "color";

  /**
   * 固定文字颜色调色板，与现编辑器值保持一致。
   */
  private static final Set<String> TEXT_COLORS =
      Set.of("#66645f", "#a52f36", "#975112", "#326b46", "#245ea8", "#7945a0");

  /**
   * 固定高亮背景调色板。
   */
  private static final Set<String> BACKGROUND_COLORS =
      Set.of("#e8e6e1", "#f8dfe0", "#fae8cf", "#dcecdf", "#dce9fa", "#eddff5");

  /**
   * 返回当前原生规则实际使用的不可变调色板，不允许能力说明另建宽松颜色集合。
   */
  public static Set<String> allowedColors(String mark) {
    return switch (mark) {
      case TEXT_COLOR -> TEXT_COLORS;
      case HIGHLIGHT -> BACKGROUND_COLORS;
      default -> throw new BusinessException(ErrorCode.INVALID_INPUT);
    };
  }

  public static Map<String, Object> immutableAttributes(Map<String, Object> attributes) {
    if (attributes == null) {
      return null;
    }
    Map<String, Object> copy = new LinkedHashMap<>();
    for (Map.Entry<String, Object> entry : attributes.entrySet()) {
      Object value = entry.getValue();
      // 当前全部mark属性都是字符串或显式null，不保留节点时代已不再使用的通用JSON容器。
      if (entry.getKey() == null || (value != null && !(value instanceof String))) {
        fail();
      }
      copy.put(entry.getKey(), value);
    }
    return Collections.unmodifiableMap(copy);
  }

  public static void validateMark(String type, Map<String, Object> attrs) {
    Map<String, Object> values = attrs == null ? Map.of() : attrs;
    Set<String> allowed =
        switch (type == null ? "" : type) {
          case "bold", "italic", "strike", "underline", "code" -> Set.of();
          case HIGHLIGHT, TEXT_COLOR -> Set.of(COLOR);
          case "link" -> Set.of("href", "target", "rel", "class", "title");
          default -> throw new BusinessException(ErrorCode.INVALID_INPUT);
        };
    if (!allowed.containsAll(values.keySet())) {
      fail();
    }
    if (type.equals(TEXT_COLOR)) {
      choice(values.get(COLOR), false, TEXT_COLORS);
    }
    if (type.equals(HIGHLIGHT)) {
      choice(values.get(COLOR), true, BACKGROUND_COLORS);
    }
    if (type.equals("link")) {
      if (!(values.get("href") instanceof String href) || !safeHref(href)) {
        fail();
      }
      choice(values.get("target"), true, Set.of("_blank", "_self", "_parent", "_top"));
      for (String field : List.of("rel", "class", "title")) {
        if (values.get(field) != null) {
          string(values.get(field), true, 2048);
        }
      }
    }
  }

  private static boolean safeHref(String href) {
    if (ContentLinkRules.isSafeHref(href)) {
      return true;
    }
    // Internal block links preserve the existing query contract without broadening arbitrary
    // relative URLs.
    int query = href.indexOf("?block=");
    return query > 0
        && ContentLinkRules.isSafeHref(href.substring(0, query))
        && href.length() <= 2048
        && !href.substring(query + 7).isEmpty()
        && href.codePoints()
            .noneMatch(value -> Character.isWhitespace(value) || Character.isISOControl(value));
  }

  public static String string(Object value, boolean allowEmpty, int maximum) {
    if (!(value instanceof String text)) {
      fail();
    }
    String text = (String) value;
    validUnicode(text);
    if ((!allowEmpty && text.isBlank()) || text.length() > maximum) {
      fail();
    }
    return text;
  }

  private static void choice(Object value, boolean nullable, Set<String> allowed) {
    if (value == null && nullable) {
      return;
    }
    if (!(value instanceof String) || !allowed.contains(value)) {
      fail();
    }
  }

  public static void validUnicode(String text) {
    if (text.indexOf('\0') >= 0 || !StandardCharsets.UTF_8.newEncoder().canEncode(text)) {
      fail();
    }
  }

  public static void fail() {
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }
}
