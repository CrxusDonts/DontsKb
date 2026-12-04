package com.donts.backend.common.sql;

import java.util.Locale;
import java.util.Objects;
import lombok.AccessLevel;
import lombok.NoArgsConstructor;

/**
 * SQL 模式匹配辅助工具，确保与 {@code ESCAPE '\'} 转义语义严格一致。
 */
@NoArgsConstructor(access = AccessLevel.PRIVATE)
public final class SqlPatterns {
  /**
   * 将字面查询词转换为小写 {@code LIKE ... ESCAPE '\'} 包含模式（形如 {@code %a\\b\%c\_d%}）。
   *
   * @param query 已校验的非空查询词
   * @return 转义并包裹前后通配符的小写模式字符串
   */
  public static String containsLike(String query) {
    Objects.requireNonNull(query, "query must not be null");
    String escaped =
        query
            .toLowerCase(Locale.ROOT)
            .replace("\\", "\\\\")
            .replace("%", "\\%")
            .replace("_", "\\_");
    return "%" + escaped + "%";
  }
}
