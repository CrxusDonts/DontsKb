package com.donts.backend.agent.application.content;

import com.donts.backend.common.json.JsonUtils;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.apache.commons.lang3.StringUtils;

/**
 * 同步校验受控富内容块（{@code dontskb-chart} / {@code dontskb-metrics} / {@code dontskb-timeline} /
 * {@code dontskb-tabs} / {@code dontskb-mindmap}）的 JSON 与大纲结构合法性。
 */
final class RichBlockValidator {
  /** 允许的图表类型集合。 */
  private static final Set<String> CHART_TYPES = Set.of("bar", "horizontal-bar", "line", "pie");

  /** 允许使用多系列 categories/series 模式的图表类型集合。 */
  private static final Set<String> MULTI_SERIES_TYPES = Set.of("bar", "line");

  /** 允许的指标趋势取值集合。 */
  private static final Set<String> METRIC_TRENDS = Set.of("up", "down", "neutral");

  /** 允许的指标列数集合。 */
  private static final Set<Integer> METRIC_COLUMNS = Set.of(2, 3, 4);

  /** 允许的时间线状态取值集合。 */
  private static final Set<String> TIMELINE_STATUSES = Set.of("done", "active", "upcoming");

  /** 允许的思维导图布局取值集合。 */
  private static final Set<String> MINDMAP_LAYOUTS = Set.of("right", "left", "both");

  /** 受控图表块语言名。 */
  private static final String LANG_CHART = "dontskb-chart";

  /** 受控指标卡语言名。 */
  private static final String LANG_METRICS = "dontskb-metrics";

  /** 受控时间线语言名。 */
  private static final String LANG_TIMELINE = "dontskb-timeline";

  /** 受控标签页语言名。 */
  private static final String LANG_TABS = "dontskb-tabs";

  /** 受控思维导图语言名。 */
  private static final String LANG_MINDMAP = "dontskb-mindmap";

  /** JSON Pointer 列表项前缀。 */
  private static final String PATH_ITEMS_PREFIX = "/items/";

  /** 行号定位前缀。 */
  private static final String LOC_LINE_PREFIX = "line:";

  /** JSON 字段名常量。 */
  private static final String FIELD_TYPE = "type";

  /** JSON 字段名常量：items。 */
  private static final String FIELD_ITEMS = "items";

  /** JSON 字段名常量：label。 */
  private static final String FIELD_LABEL = "label";

  /** JSON 字段名常量：title。 */
  private static final String FIELD_TITLE = "title";

  /** JSON 字段名常量：value。 */
  private static final String FIELD_VALUE = "value";

  /** 错误码：富块结构非法。 */
  static final String CODE_INVALID_RICH_BLOCK = "invalid_rich_block";

  private RichBlockValidator() {}

  /**
   * 校验指定语言标识的受控富块正文；若非受控富块语言直接返回 null，合法返回 null，非法返回诊断错误。
   *
   * @param language 代码块语言名
   * @param body 代码块正文
   * @return 校验错误，合法或非受控语言时返回 null
   */
  static ValidationError validate(String language, String body) {
    if (StringUtils.isBlank(language)) {
      return null;
    }
    return switch (language.strip().toLowerCase(Locale.ROOT)) {
      case LANG_CHART -> validateChart(body);
      case LANG_METRICS -> validateMetrics(body);
      case LANG_TIMELINE -> validateTimeline(body);
      case LANG_TABS -> validateTabs(body);
      case LANG_MINDMAP -> validateMindmap(body);
      default -> null;
    };
  }

  private static ValidationError validateChart(String body) {
    Map<?, ?> root = parseJsonObject(body, LANG_CHART);
    if (root == null) {
      return error(LANG_CHART, "/", "dontskb-chart 必须是严格 JSON 对象（双引号键、无注释与尾逗号）。");
    }
    Object rawType = root.get(FIELD_TYPE);
    if (!(rawType instanceof String chartType) || !CHART_TYPES.contains(chartType)) {
      return error(
          LANG_CHART, "/type", "dontskb-chart 的 type 必须为 bar / horizontal-bar / line / pie 之一。");
    }
    boolean hasData = root.containsKey("data");
    boolean hasSeries = root.containsKey("categories") || root.containsKey("series");
    if (hasData == hasSeries) {
      return error(LANG_CHART, "/data", "dontskb-chart 必须且只能提供 data 或 categories+series 之一。");
    }
    if (hasData) {
      return validateChartData(root.get("data"));
    }
    if (!MULTI_SERIES_TYPES.contains(chartType)) {
      return error(LANG_CHART, "/series", "仅 bar 与 line 支持 categories + series 多系列格式。");
    }
    return validateChartSeries(root.get("categories"), root.get("series"));
  }

  private static ValidationError validateChartData(Object rawData) {
    if (!(rawData instanceof List<?> list) || list.isEmpty() || list.size() > 24) {
      return error(LANG_CHART, "/data", "dontskb-chart 的 data 必须为非空数组（1–24 项）。");
    }
    for (int i = 0; i < list.size(); i++) {
      if (!(list.get(i) instanceof Map<?, ?> item)
          || !isNonBlankString(item.get(FIELD_LABEL))
          || !(item.get(FIELD_VALUE) instanceof Number)) {
        return error(
            LANG_CHART, "/data/" + i, "dontskb-chart.data[" + i + "] 必须包含非空字符串 label 与数值 value。");
      }
    }
    return null;
  }

  private static ValidationError validateChartSeries(Object rawCategories, Object rawSeries) {
    if (!(rawCategories instanceof List<?> categories)
        || categories.isEmpty()
        || categories.size() > 24) {
      return error(LANG_CHART, "/categories", "dontskb-chart 的 categories 必须为非空数组（1–24 项）。");
    }
    if (categories.stream().anyMatch(v -> !isNonBlankString(v))) {
      return error(LANG_CHART, "/categories", "分类必须是非空字符串。");
    }
    if (!(rawSeries instanceof List<?> series) || series.isEmpty() || series.size() > 6) {
      return error(LANG_CHART, "/series", "dontskb-chart 的 series 必须为非空数组（1–6 项）。");
    }
    for (int i = 0; i < series.size(); i++) {
      if (!(series.get(i) instanceof Map<?, ?> entry)
          || !isNonBlankString(entry.get("name"))
          || !(entry.get("values") instanceof List<?> values)
          || values.size() != categories.size()
          || values.stream().anyMatch(v -> !(v instanceof Number))) {
        return error(
            LANG_CHART,
            "/series/" + i,
            "dontskb-chart.series[" + i + "] 必须含非空 name 及与 categories 等长的数值数组 values。");
      }
    }
    return null;
  }

  private static ValidationError validateMetrics(String body) {
    Map<?, ?> root = parseJsonObject(body, LANG_METRICS);
    if (root == null) {
      return error(LANG_METRICS, "/", "dontskb-metrics 必须是严格 JSON 对象。");
    }
    if (root.containsKey("columns")
        && (!(root.get("columns") instanceof Number num)
            || num.doubleValue() != num.intValue()
            || !METRIC_COLUMNS.contains(num.intValue()))) {
      return error(LANG_METRICS, "/columns", "dontskb-metrics 的 columns 仅支持 2 / 3 / 4。");
    }
    if (!(root.get(FIELD_ITEMS) instanceof List<?> items) || items.isEmpty() || items.size() > 12) {
      return error(LANG_METRICS, "/items", "dontskb-metrics 必须提供非空 items 数组（1–12 项）。");
    }
    for (int i = 0; i < items.size(); i++) {
      if (!(items.get(i) instanceof Map<?, ?> item)
          || !isNonBlankString(item.get(FIELD_LABEL))
          || (!(item.get(FIELD_VALUE) instanceof Number)
              && !isNonBlankString(item.get(FIELD_VALUE)))) {
        return error(
            LANG_METRICS,
            PATH_ITEMS_PREFIX + i,
            "dontskb-metrics.items[" + i + "] 必须包含非空 label 与 value。");
      }
      if (item.get("trend") != null
          && (!(item.get("trend") instanceof String trend) || !METRIC_TRENDS.contains(trend))) {
        return error(
            LANG_METRICS,
            PATH_ITEMS_PREFIX + i + "/trend",
            "dontskb-metrics.items[" + i + "].trend 仅支持 up / down / neutral。");
      }
    }
    return null;
  }

  private static ValidationError validateTimeline(String body) {
    Map<?, ?> root = parseJsonObject(body, LANG_TIMELINE);
    if (root == null) {
      return error(LANG_TIMELINE, "/", "dontskb-timeline 必须是严格 JSON 对象。");
    }
    if (!(root.get(FIELD_ITEMS) instanceof List<?> items) || items.isEmpty() || items.size() > 20) {
      return error(LANG_TIMELINE, "/items", "dontskb-timeline 必须提供非空 items 数组（1–20 项）。");
    }
    for (int i = 0; i < items.size(); i++) {
      if (!(items.get(i) instanceof Map<?, ?> item) || !isNonBlankString(item.get(FIELD_TITLE))) {
        return error(
            LANG_TIMELINE,
            PATH_ITEMS_PREFIX + i,
            "dontskb-timeline.items[" + i + "] 必须包含非空字符串 title。");
      }
      if (item.get("status") != null
          && (!(item.get("status") instanceof String status)
              || !TIMELINE_STATUSES.contains(status))) {
        return error(
            LANG_TIMELINE,
            PATH_ITEMS_PREFIX + i + "/status",
            "dontskb-timeline.items[" + i + "].status 仅支持 done / active / upcoming。");
      }
    }
    return null;
  }

  private static ValidationError validateTabs(String body) {
    Map<?, ?> root = parseJsonObject(body, LANG_TABS);
    if (root == null) {
      return error(LANG_TABS, "/", "dontskb-tabs 必须是严格 JSON 对象。");
    }
    if (!(root.get("tabs") instanceof List<?> tabs) || tabs.isEmpty() || tabs.size() > 8) {
      return error(LANG_TABS, "/tabs", "dontskb-tabs 必须提供非空 tabs 数组（1–8 项）。");
    }
    for (int i = 0; i < tabs.size(); i++) {
      if (!(tabs.get(i) instanceof Map<?, ?> tab) || !isNonBlankString(tab.get(FIELD_LABEL))) {
        return error(LANG_TABS, "/tabs/" + i, "dontskb-tabs.tabs[" + i + "] 必须包含非空 label。");
      }
    }
    return null;
  }

  private static ValidationError validateMindmap(String body) {
    if (StringUtils.isBlank(body)) {
      return error(LANG_MINDMAP, "/", "dontskb-mindmap 内容不能为空。");
    }
    String[] lines = body.replace("\r\n", "\n").replace('\r', '\n').split("\n", -1);
    int idx = 0;
    while (idx < lines.length && lines[idx].isBlank()) {
      idx++;
    }
    if (idx < lines.length && "---".equals(lines[idx].strip())) {
      int closing = findFrontmatterEnd(lines, idx + 1);
      if (closing < 0) {
        return error(
            LANG_MINDMAP, LOC_LINE_PREFIX + (idx + 1), "dontskb-mindmap frontmatter 缺少闭合 ---。");
      }
      ValidationError fmError = validateMindmapFrontmatter(lines, idx + 1, closing);
      if (fmError != null) {
        return fmError;
      }
      idx = closing + 1;
    }
    boolean hasRoot = false;
    for (; idx < lines.length; idx++) {
      String trimmed = lines[idx].strip();
      if (trimmed.isEmpty()) {
        continue;
      }
      if (trimmed.startsWith("# ")) {
        hasRoot = true;
      } else if (!trimmed.startsWith("##")
          && !trimmed.startsWith("- ")
          && !trimmed.startsWith("* ")
          && !trimmed.startsWith(">")) {
        return error(
            LANG_MINDMAP,
            LOC_LINE_PREFIX + (idx + 1),
            "dontskb-mindmap 第 " + (idx + 1) + " 行不能混入无前缀普通正文行，请使用 # / ## / - / > 大纲语法。");
      }
    }
    if (!hasRoot) {
      return error(LANG_MINDMAP, LOC_LINE_PREFIX + 1, "dontskb-mindmap 缺少 '# 根节点' 一级标题。");
    }
    return null;
  }

  private static int findFrontmatterEnd(String[] lines, int start) {
    for (int i = start; i < lines.length; i++) {
      if ("---".equals(lines[i].strip())) {
        return i;
      }
    }
    return -1;
  }

  private static ValidationError validateMindmapFrontmatter(String[] lines, int start, int end) {
    for (int i = start; i < end; i++) {
      String trimmed = lines[i].strip();
      if (trimmed.isEmpty()) {
        continue;
      }
      if (trimmed.startsWith("layout:")) {
        String layout = trimmed.substring("layout:".length()).strip();
        if (!MINDMAP_LAYOUTS.contains(layout)) {
          return error(
              LANG_MINDMAP,
              LOC_LINE_PREFIX + (i + 1),
              "dontskb-mindmap layout 仅支持 right、left 或 both。");
        }
      }
    }
    return null;
  }

  private static Map<?, ?> parseJsonObject(String body, String kind) {
    if (StringUtils.isBlank(body)) {
      return null;
    }
    try {
      Object parsed = JsonUtils.fromJson(body, Object.class);
      return parsed instanceof Map<?, ?> map ? map : null;
    } catch (RuntimeException invalid) {
      return null;
    }
  }

  private static boolean isNonBlankString(Object value) {
    return value instanceof String s && !s.isBlank();
  }

  private static ValidationError error(String block, String location, String message) {
    return new ValidationError(block, location, message);
  }

  /**
   * 富块结构校验错误详情。
   *
   * @param block 富块语言标识
   * @param location 错误字段或行号定位
   * @param message 中文修正指引
   */
  record ValidationError(String block, String location, String message) {}
}
