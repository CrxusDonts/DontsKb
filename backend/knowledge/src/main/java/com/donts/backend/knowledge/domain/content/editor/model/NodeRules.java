package com.donts.backend.knowledge.domain.content.editor.model;

import com.donts.backend.common.error.BusinessException;
import com.donts.backend.common.error.ErrorCode;
import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;

/**
 * 节点组合使用的稳定原语；不按节点名称派发领域规则。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
public final class NodeRules {

  public static void fail() {
    throw new BusinessException(ErrorCode.INVALID_INPUT);
  }

  public static <T> List<T> immutable(List<T> values) {
    if (values != null && values.stream().anyMatch(value -> value == null)) {
      fail();
    }
    return values == null ? null : List.copyOf(values);
  }

  public static <T> FieldValue<List<T>> immutableField(FieldValue<List<T>> field) {
    requireField(field);
    return field.value() == null
        ? field
        : new FieldValue<>(field.present(), immutable(field.value()));
  }

  public static void requireField(FieldValue<?> field) {
    if (field == null) {
      fail();
    }
  }

  public static <T> T required(FieldValue<T> field) {
    requireField(field);
    if (!field.present() || field.value() == null) {
      fail();
    }
    return field.value();
  }

  public static <T> T defaulted(FieldValue<T> field, T fallback) {
    requireField(field);
    return field.present() ? field.value() : fallback;
  }

  public static void unicode(String text) {
    if (text == null
        || text.indexOf('\0') >= 0
        || !StandardCharsets.UTF_8.newEncoder().canEncode(text)) {
      fail();
    }
  }

  public static void string(String text, boolean allowEmpty, int maximum) {
    unicode(text);
    if ((!allowEmpty && text.isBlank()) || text.length() > maximum) {
      fail();
    }
  }

  public static void optionalString(FieldValue<String> field, int maximum) {
    requireField(field);
    if (field.value() != null) {
      string(field.value(), true, maximum);
    }
  }

  public static void integer(Number value, long minimum, long maximum) {
    if (value == null || value.longValue() < minimum || value.longValue() > maximum) {
      fail();
    }
  }

  public static void choice(String value, boolean nullable, Set<String> values) {
    if (!(value == null && nullable) && (value == null || !values.contains(value))) {
      fail();
    }
  }

  public static void uuid(String value) {
    if (value == null
        || !value.matches(
            "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}")) {
      fail();
    }
  }

  public static void blockId(FieldValue<String> field) {
    String value = required(field);
    if (!value.matches("[A-Za-z0-9_-]{1,64}")) {
      fail();
    }
  }

  public static void styles(List<EditorMark> marks, boolean inline) {
    if (marks == null) {
      return;
    }
    Set<String> names = new HashSet<>();
    for (EditorMark mark : marks) {
      if (!names.add(mark.type())) {
        fail();
      }
    }
    if ((!inline && !marks.isEmpty())
        || (names.contains(EditorMarkType.CODE.getCode()) && names.size() != 1)) {
      fail();
    }
  }

  public static void noText(String text) {
    if (text != null) {
      fail();
    }
  }

  public static void children(List<EditorNode> content, boolean required, Class<?> role) {
    if (required && (content == null || content.isEmpty())) {
      fail();
    }
    if (content != null) {
      for (EditorNode child : content) {
        if (!role.isInstance(child)) {
          fail();
        }
      }
    }
  }

  public static void leaf(List<EditorNode> content) {
    if (content != null && !content.isEmpty()) {
      fail();
    }
  }

  public static int length(FieldValue<String> field) {
    return field.value() == null ? 0 : field.value().length();
  }

  public static void appendChildren(EditorNode node, StringBuilder text, String separator) {
    boolean first = true;
    for (EditorNode child : node.children()) {
      if (!first) {
        text.append(separator);
      }
      child.appendPlainText(text);
      first = false;
    }
  }
}
