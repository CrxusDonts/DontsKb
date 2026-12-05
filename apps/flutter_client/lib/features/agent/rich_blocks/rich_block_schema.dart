import 'dart:convert';

/// Supported controlled structured rich block fence languages shared across
/// Web, Editor, Blog, Agent prompts, and Flutter.
const List<String> dontskbRichBlockLanguages = <String>[
  'dontskb-chart',
  'dontskb-metrics',
  'dontskb-timeline',
  'dontskb-tabs',
  'dontskb-mindmap',
];

String _normalizeLanguage(String? lang) =>
    lang == null ? '' : lang.trim().toLowerCase();

/// Returns whether [lang] is one of the supported `dontskb-*` rich block types.
bool isDontskbRichBlockLanguage(String? lang) =>
    dontskbRichBlockLanguages.contains(_normalizeLanguage(lang));

/// Returns the human-readable Chinese badge label for [lang].
String richBlockKindLabel(String? lang) => switch (_normalizeLanguage(lang)) {
  'dontskb-chart' => '图表',
  'dontskb-metrics' => '指标卡',
  'dontskb-timeline' => '时间线',
  'dontskb-tabs' => '分栏视图',
  'dontskb-mindmap' => '思维导图',
  _ => '结构化视图',
};

/// Returns the v1 format hint for [lang].
String richBlockFormatHint(String? lang) => switch (_normalizeLanguage(lang)) {
  'dontskb-chart' => '需要 JSON 对象：包含 type ("bar" | "horizontal-bar" | "line" | "pie")，以及 data（1-24 项）或 categories + series（1-6 组）。',
  'dontskb-metrics' => '需要 JSON 对象：包含 items 数组（1-12 项），每项至少包含 label 与 value。',
  'dontskb-timeline' => '需要 JSON 对象：包含 items 数组（1-20 项），每项至少包含 title。',
  'dontskb-tabs' => '需要 JSON 对象：包含 tabs 数组（1-8 项），每项至少包含 label。',
  'dontskb-mindmap' => '使用 Markdown 大纲格式：# 根节点、## 一级分支、- 缩进子节点，紧跟 > 写节点备注；可选头部 ---\\nlayout: right|left|both\\n---。',
  _ => '请确认代码块语言与格式符合 DontsKb Rich Block v1 规范。',
};

enum RichChartType { bar, horizontalBar, line, pie }

class RichChartDatum {
  const RichChartDatum({required this.label, required this.value, this.note});

  final String label;
  final double value;
  final String? note;
}

class RichChartSeries {
  const RichChartSeries({required this.name, required this.values});

  final String name;
  final List<double> values;
}

class RichChartData {
  const RichChartData({
    required this.type,
    this.title,
    this.subtitle,
    this.unit,
    this.data,
    this.categories,
    this.series,
  });

  final RichChartType type;
  final String? title;
  final String? subtitle;
  final String? unit;
  final List<RichChartDatum>? data;
  final List<String>? categories;
  final List<RichChartSeries>? series;

  bool get isMultiSeries => series != null && categories != null;
}

enum RichMetricTrend { up, down, neutral }

class RichMetricItem {
  const RichMetricItem({
    required this.label,
    required this.valueText,
    this.delta,
    this.trend,
    this.note,
  });

  final String label;
  final String valueText;
  final String? delta;
  final RichMetricTrend? trend;
  final String? note;
}

class RichMetricsData {
  const RichMetricsData({
    this.title,
    this.subtitle,
    this.columns,
    required this.items,
  });

  final String? title;
  final String? subtitle;
  final int? columns;
  final List<RichMetricItem> items;
}

enum RichTimelineStatus { done, active, upcoming }

class RichTimelineItem {
  const RichTimelineItem({
    this.time,
    required this.title,
    this.summary,
    this.tag,
    this.status,
  });

  final String? time;
  final String title;
  final String? summary;
  final String? tag;
  final RichTimelineStatus? status;
}

class RichTimelineData {
  const RichTimelineData({this.title, this.subtitle, required this.items});

  final String? title;
  final String? subtitle;
  final List<RichTimelineItem> items;
}

class RichTabItem {
  const RichTabItem({required this.label, this.summary, this.items, this.body});

  final String label;
  final String? summary;
  final List<String>? items;
  final String? body;
}

class RichTabsData {
  const RichTabsData({this.title, required this.tabs});

  final String? title;
  final List<RichTabItem> tabs;
}

const int mindMapMaxBytes = 64 * 1024;
const int mindMapMaxNodes = 250;
const int mindMapMaxDepth = 10;
const int mindMapMaxTextLength = 200;
const int mindMapMaxNoteLength = 1000;

enum RichMindMapLayout { right, left, both }

enum RichMindMapSide { left, right }

RichMindMapSide mindMapBranchSide(
  RichMindMapLayout layout,
  int index,
  int total,
) {
  if (layout == RichMindMapLayout.right) return RichMindMapSide.right;
  if (layout == RichMindMapLayout.left) return RichMindMapSide.left;
  if (total <= 1) return RichMindMapSide.right;
  return index < (total + 1) ~/ 2
      ? RichMindMapSide.right
      : RichMindMapSide.left;
}

class RichMindMapNode {
  const RichMindMapNode({
    required this.id,
    required this.text,
    this.note,
    required this.children,
  });

  final String id;
  final String text;
  final String? note;
  final List<RichMindMapNode> children;
}

class RichMindMapData {
  const RichMindMapData({
    required this.layout,
    required this.root,
    required this.nodeCount,
  });

  final RichMindMapLayout layout;
  final RichMindMapNode root;
  final int nodeCount;
}

sealed class ParsedRichBlock {
  const ParsedRichBlock(this.language);

  final String language;
}

final class RichBlockParsedChart extends ParsedRichBlock {
  const RichBlockParsedChart(this.data) : super('dontskb-chart');
  final RichChartData data;
}

final class RichBlockParsedMetrics extends ParsedRichBlock {
  const RichBlockParsedMetrics(this.data) : super('dontskb-metrics');
  final RichMetricsData data;
}

final class RichBlockParsedTimeline extends ParsedRichBlock {
  const RichBlockParsedTimeline(this.data) : super('dontskb-timeline');
  final RichTimelineData data;
}

final class RichBlockParsedTabs extends ParsedRichBlock {
  const RichBlockParsedTabs(this.data) : super('dontskb-tabs');
  final RichTabsData data;
}

final class RichBlockParsedMindMap extends ParsedRichBlock {
  const RichBlockParsedMindMap(this.data) : super('dontskb-mindmap');
  final RichMindMapData data;
}

final class RichBlockParseFailure extends ParsedRichBlock {
  const RichBlockParseFailure(super.language, this.error, {this.pending = false});
  final String error;
  final bool pending;
}

({bool valid, String? value}) _optionalNonEmptyString(
  Map<dynamic, dynamic> object,
  String key,
) {
  if (!object.containsKey(key)) return (valid: true, value: null);
  final raw = object[key];
  if (raw is! String) return (valid: false, value: null);
  final trimmed = raw.trim();
  return (valid: true, value: trimmed.isEmpty ? null : trimmed);
}

String? _requireNonEmptyString(Object? raw) {
  if (raw is! String) return null;
  final trimmed = raw.trim();
  return trimmed.isEmpty ? null : trimmed;
}

double? _finiteNumber(Object? raw) {
  if (raw is! num) return null;
  final value = raw.toDouble();
  return value.isFinite ? value : null;
}

String formatRichNumber(double value) {
  if ((value - value.roundToDouble()).abs() < 1e-9) {
    return value.round().toString();
  }
  final formatted = value.toStringAsFixed(2);
  return formatted.replaceFirst(RegExp(r'\.?0+$'), '');
}

ParsedRichBlock _parseChartBlock(Map<String, dynamic> raw) {
  const language = 'dontskb-chart';
  final chartType = switch (raw['type']) {
    'bar' => RichChartType.bar,
    'horizontal-bar' => RichChartType.horizontalBar,
    'line' => RichChartType.line,
    'pie' => RichChartType.pie,
    _ => null,
  };
  if (chartType == null) {
    return const RichBlockParseFailure(
      language,
      'chart.type 必须是 bar、horizontal-bar、line 或 pie',
    );
  }

  final title = _optionalNonEmptyString(raw, 'title');
  if (!title.valid) {
    return const RichBlockParseFailure(language, 'chart.title 必须是字符串');
  }
  final subtitle = _optionalNonEmptyString(raw, 'subtitle');
  if (!subtitle.valid) {
    return const RichBlockParseFailure(language, 'chart.subtitle 必须是字符串');
  }
  final unit = _optionalNonEmptyString(raw, 'unit');
  if (!unit.valid) {
    return const RichBlockParseFailure(language, 'chart.unit 必须是字符串');
  }

  final hasSingle = raw.containsKey('data');
  final hasMulti =
      (raw.containsKey('categories')) || (raw.containsKey('series'));

  if (hasSingle && hasMulti) {
    return const RichBlockParseFailure(
      language,
      'chart 不能同时指定 data 与 categories/series',
    );
  }

  if (hasSingle) {
    final rawData = raw['data'];
    if (rawData is! List || rawData.isEmpty || rawData.length > 24) {
      return const RichBlockParseFailure(
        language,
        'chart.data 必须是包含 1 到 24 个数据项的数组',
      );
    }
    final items = <RichChartDatum>[];
    var total = 0.0;
    for (final entry in rawData) {
      if (entry is! Map) {
        return const RichBlockParseFailure(language, 'chart.data 中的每一项都必须是对象');
      }
      final label = _requireNonEmptyString(entry['label']);
      if (label == null) {
        return const RichBlockParseFailure(
          language,
          'chart.data 每项都需要非空 label',
        );
      }
      final value = _finiteNumber(entry['value']);
      if (value == null) {
        return const RichBlockParseFailure(
          language,
          'chart.data 每项的 value 都必须是有限数字',
        );
      }
      if (chartType == RichChartType.pie && value < 0) {
        return const RichBlockParseFailure(language, '饼图数据项的 value 不能为负数');
      }
      final note = _optionalNonEmptyString(entry, 'note');
      if (!note.valid) {
        return const RichBlockParseFailure(language, 'chart.data.note 必须是字符串');
      }
      total += value;
      items.add(RichChartDatum(label: label, value: value, note: note.value));
    }
    if (chartType == RichChartType.pie && total <= 0) {
      return const RichBlockParseFailure(language, '饼图数据总和必须大于 0');
    }
    return RichBlockParsedChart(
      RichChartData(
        type: chartType,
        title: title.value,
        subtitle: subtitle.value,
        unit: unit.value,
        data: items,
      ),
    );
  }

  if (hasMulti) {
    if (chartType != RichChartType.bar && chartType != RichChartType.line) {
      return const RichBlockParseFailure(
        language,
        '仅 bar 与 line 图表支持多系列 categories + series',
      );
    }
    final rawCategories = raw['categories'];
    if (rawCategories is! List ||
        rawCategories.isEmpty ||
        rawCategories.length > 24) {
      return const RichBlockParseFailure(
        language,
        'chart.categories 必须是包含 1 到 24 个分类的数组',
      );
    }
    final categories = <String>[];
    for (final rawCategory in rawCategories) {
      final label = _requireNonEmptyString(rawCategory);
      if (label == null) {
        return const RichBlockParseFailure(
          language,
          'chart.categories 每项都必须是非空字符串',
        );
      }
      categories.add(label);
    }
    final rawSeries = raw['series'];
    if (rawSeries is! List || rawSeries.isEmpty || rawSeries.length > 6) {
      return const RichBlockParseFailure(
        language,
        'chart.series 必须是包含 1 到 6 个系列的数组',
      );
    }
    final series = <RichChartSeries>[];
    for (final entry in rawSeries) {
      if (entry is! Map) {
        return const RichBlockParseFailure(language, 'chart.series 每项都必须是对象');
      }
      final name = _requireNonEmptyString(entry['name']);
      if (name == null) {
        return const RichBlockParseFailure(
          language,
          'chart.series 每项都需要非空 name',
        );
      }
      final rawValues = entry['values'];
      if (rawValues is! List || rawValues.length != categories.length) {
        return const RichBlockParseFailure(
          language,
          'chart.series.values 长度必须与 categories 一致',
        );
      }
      final values = <double>[];
      for (final rawVal in rawValues) {
        final v = _finiteNumber(rawVal);
        if (v == null) {
          return const RichBlockParseFailure(
            language,
            'chart.series.values 中的所有值都必须是有限数字',
          );
        }
        values.add(v);
      }
      series.add(RichChartSeries(name: name, values: values));
    }
    return RichBlockParsedChart(
      RichChartData(
        type: chartType,
        title: title.value,
        subtitle: subtitle.value,
        unit: unit.value,
        categories: categories,
        series: series,
      ),
    );
  }

  return const RichBlockParseFailure(
    language,
    'chart 需要提供 data 或 categories + series',
  );
}

ParsedRichBlock _parseMetricsBlock(Map<String, dynamic> raw) {
  const language = 'dontskb-metrics';
  final title = _optionalNonEmptyString(raw, 'title');
  if (!title.valid) {
    return const RichBlockParseFailure(language, 'metrics.title 必须是字符串');
  }
  final subtitle = _optionalNonEmptyString(raw, 'subtitle');
  if (!subtitle.valid) {
    return const RichBlockParseFailure(language, 'metrics.subtitle 必须是字符串');
  }

  int? columns;
  if (raw.containsKey('columns')) {
    final c = raw['columns'];
    if (c is! num || (c != 2 && c != 3 && c != 4)) {
      return const RichBlockParseFailure(
        language,
        'metrics.columns 仅支持 2、3 或 4',
      );
    }
    columns = c.toInt();
  }

  final rawItems = raw['items'];
  if (rawItems is! List || rawItems.isEmpty || rawItems.length > 12) {
    return const RichBlockParseFailure(
      language,
      'metrics.items 必须是包含 1 到 12 个指标的数组',
    );
  }

  final items = <RichMetricItem>[];
  for (final entry in rawItems) {
    if (entry is! Map) {
      return const RichBlockParseFailure(language, 'metrics.items 每项都必须是对象');
    }
    final label = _requireNonEmptyString(entry['label']);
    if (label == null) {
      return const RichBlockParseFailure(
        language,
        'metrics.items 每项都需要非空 label',
      );
    }
    final rawVal = entry['value'];
    String? valueText;
    final numVal = _finiteNumber(rawVal);
    if (numVal != null) {
      valueText = formatRichNumber(numVal);
    } else {
      valueText = _requireNonEmptyString(rawVal);
    }
    if (valueText == null) {
      return const RichBlockParseFailure(
        language,
        'metrics.items 每项都需要有效 value（字符串或有限数字）',
      );
    }
    final delta = _optionalNonEmptyString(entry, 'delta');
    if (!delta.valid) {
      return const RichBlockParseFailure(
        language,
        'metrics.items.delta 必须是字符串',
      );
    }
    RichMetricTrend? trend;
    if (entry.containsKey('trend')) {
      trend = switch (entry['trend']) {
        'up' => RichMetricTrend.up,
        'down' => RichMetricTrend.down,
        'neutral' => RichMetricTrend.neutral,
        _ => null,
      };
      if (trend == null) {
        return const RichBlockParseFailure(
          language,
          'metrics.items.trend 仅支持 up、down 或 neutral',
        );
      }
    }
    final note = _optionalNonEmptyString(entry, 'note');
    if (!note.valid) {
      return const RichBlockParseFailure(language, 'metrics.items.note 必须是字符串');
    }
    items.add(
      RichMetricItem(
        label: label,
        valueText: valueText,
        delta: delta.value,
        trend: trend,
        note: note.value,
      ),
    );
  }

  return RichBlockParsedMetrics(
    RichMetricsData(
      title: title.value,
      subtitle: subtitle.value,
      columns: columns,
      items: items,
    ),
  );
}

ParsedRichBlock _parseTimelineBlock(Map<String, dynamic> raw) {
  const language = 'dontskb-timeline';
  final title = _optionalNonEmptyString(raw, 'title');
  if (!title.valid) {
    return const RichBlockParseFailure(language, 'timeline.title 必须是字符串');
  }
  final subtitle = _optionalNonEmptyString(raw, 'subtitle');
  if (!subtitle.valid) {
    return const RichBlockParseFailure(language, 'timeline.subtitle 必须是字符串');
  }

  final rawItems = raw['items'];
  if (rawItems is! List || rawItems.isEmpty || rawItems.length > 20) {
    return const RichBlockParseFailure(
      language,
      'timeline.items 必须是包含 1 到 20 个节点的数组',
    );
  }

  final items = <RichTimelineItem>[];
  for (final entry in rawItems) {
    if (entry is! Map) {
      return const RichBlockParseFailure(language, 'timeline.items 每项都必须是对象');
    }
    final itemTitle = _requireNonEmptyString(entry['title']);
    if (itemTitle == null) {
      return const RichBlockParseFailure(
        language,
        'timeline.items 每项都需要非空 title',
      );
    }
    final time = _optionalNonEmptyString(entry, 'time');
    if (!time.valid) {
      return const RichBlockParseFailure(
        language,
        'timeline.items.time 必须是字符串',
      );
    }
    final summary = _optionalNonEmptyString(entry, 'summary');
    if (!summary.valid) {
      return const RichBlockParseFailure(
        language,
        'timeline.items.summary 必须是字符串',
      );
    }
    final tag = _optionalNonEmptyString(entry, 'tag');
    if (!tag.valid) {
      return const RichBlockParseFailure(language, 'timeline.items.tag 必须是字符串');
    }
    RichTimelineStatus? status;
    if (entry.containsKey('status')) {
      status = switch (entry['status']) {
        'done' => RichTimelineStatus.done,
        'active' => RichTimelineStatus.active,
        'upcoming' => RichTimelineStatus.upcoming,
        _ => null,
      };
      if (status == null) {
        return const RichBlockParseFailure(
          language,
          'timeline.items.status 仅支持 done、active 或 upcoming',
        );
      }
    }
    items.add(
      RichTimelineItem(
        time: time.value,
        title: itemTitle,
        summary: summary.value,
        tag: tag.value,
        status: status,
      ),
    );
  }

  return RichBlockParsedTimeline(
    RichTimelineData(
      title: title.value,
      subtitle: subtitle.value,
      items: items,
    ),
  );
}

ParsedRichBlock _parseTabsBlock(Map<String, dynamic> raw) {
  const language = 'dontskb-tabs';
  final title = _optionalNonEmptyString(raw, 'title');
  if (!title.valid) {
    return const RichBlockParseFailure(language, 'tabs.title 必须是字符串');
  }

  final rawTabs = raw['tabs'];
  if (rawTabs is! List || rawTabs.isEmpty || rawTabs.length > 8) {
    return const RichBlockParseFailure(
      language,
      'tabs.tabs 必须是包含 1 到 8 个分栏的数组',
    );
  }

  final tabs = <RichTabItem>[];
  for (final entry in rawTabs) {
    if (entry is! Map) {
      return const RichBlockParseFailure(language, 'tabs.tabs 每项都必须是对象');
    }
    final label = _requireNonEmptyString(entry['label']);
    if (label == null) {
      return const RichBlockParseFailure(language, 'tabs.tabs 每项都需要非空 label');
    }
    final summary = _optionalNonEmptyString(entry, 'summary');
    if (!summary.valid) {
      return const RichBlockParseFailure(language, 'tabs.tabs.summary 必须是字符串');
    }
    final body = _optionalNonEmptyString(entry, 'body');
    if (!body.valid) {
      return const RichBlockParseFailure(language, 'tabs.tabs.body 必须是字符串');
    }
    List<String>? items;
    if (entry.containsKey('items')) {
      final rawItems = entry['items'];
      if (rawItems is! List) {
        return const RichBlockParseFailure(
          language,
          'tabs.tabs.items 必须是字符串数组',
        );
      }
      final parsedItems = <String>[];
      for (final rawItem in rawItems) {
        final itemText = _requireNonEmptyString(rawItem);
        if (itemText == null) {
          return const RichBlockParseFailure(
            language,
            'tabs.tabs.items 每项都必须是非空字符串',
          );
        }
        parsedItems.add(itemText);
      }
      items = parsedItems;
    }
    tabs.add(
      RichTabItem(
        label: label,
        summary: summary.value,
        items: items,
        body: body.value,
      ),
    );
  }

  return RichBlockParsedTabs(RichTabsData(title: title.value, tabs: tabs));
}

class _RawMindMapNode {
  _RawMindMapNode(this.text, {this.headingLevel});

  final String text;
  final int? headingLevel;
  final List<String> noteLines = <String>[];
  final List<_RawMindMapNode> children = <_RawMindMapNode>[];
}

final RegExp _mmCommentPattern = RegExp(r'^<!--[\s\S]*-->$');
final RegExp _mmHeadingPattern = RegExp(r'^(#{1,6})[ \t]+(.+)$');
final RegExp _mmListPattern = RegExp(r'^([ \t]*)(?:[-*+]|\d+\.)[ \t]+(.+)$');
final RegExp _mmNotePattern = RegExp(r'^[ \t]*>(?:[ \t]?(.*))?$');
final RegExp _mmIncompleteHeading = RegExp(r'^#{1,6}$');
final RegExp _mmIncompleteList = RegExp(r'^(?:[-*+]|\d+\.?)$');

String _sanitizeMindMapText(String raw) {
  final collapsed = raw.replaceAll(RegExp(r'\s+'), ' ').trim();
  if (collapsed.isEmpty) return '';
  return collapsed.length > mindMapMaxTextLength
      ? collapsed.substring(0, mindMapMaxTextLength)
      : collapsed;
}

String? _sanitizeMindMapNote(List<String> lines) {
  var start = 0;
  var end = lines.length;
  while (start < end && lines[start].trim().isEmpty) {
    start += 1;
  }
  while (end > start && lines[end - 1].trim().isEmpty) {
    end -= 1;
  }
  if (start >= end) return null;
  final joined = lines
      .sublist(start, end)
      .map((line) => line.replaceFirst(RegExp(r'[ \t]+$'), ''))
      .join('\n')
      .trim();
  if (joined.isEmpty) return null;
  return joined.length > mindMapMaxNoteLength
      ? joined.substring(0, mindMapMaxNoteLength)
      : joined;
}

int _measureIndent(String prefix) {
  var width = 0;
  for (var i = 0; i < prefix.length; i += 1) {
    width += prefix.codeUnitAt(i) == 9 ? 2 : 1;
  }
  return width;
}

bool _isIncompleteStreamingTail(String line) {
  final trimmed = line.trim();
  if (trimmed.isEmpty) return true;
  if (_mmIncompleteHeading.hasMatch(trimmed)) return true;
  if (_mmIncompleteList.hasMatch(trimmed)) return true;
  if (trimmed == '>') return true;
  return false;
}

ParsedRichBlock _parseMindMapBlock(String source, {bool streaming = false}) {
  const language = 'dontskb-mindmap';
  if (utf8.encode(source).length > mindMapMaxBytes) {
    return const RichBlockParseFailure(language, '思维导图源码超过 64 KiB 上限，请精简内容');
  }

  final normalized = source.replaceAll('\r\n', '\n').replaceAll('\r', '\n');
  if (normalized.trim().isEmpty) {
    return RichBlockParseFailure(
      language,
      streaming ? '正在生成思维导图…' : '内容为空，请输入 Markdown 大纲',
      pending: streaming,
    );
  }

  final lines = normalized.split('\n');
  var startIndex = 0;
  var layout = RichMindMapLayout.right;

  if (lines.isNotEmpty && lines[0].trim() == '---') {
    var closeIndex = -1;
    for (var i = 1; i < lines.length; i += 1) {
      if (lines[i].trim() == '---') {
        closeIndex = i;
        break;
      }
    }
    if (closeIndex == -1) {
      if (streaming) {
        return const RichBlockParseFailure(
          language,
          '正在生成思维导图…',
          pending: true,
        );
      }
      return const RichBlockParseFailure(language, '头部配置缺少结束分隔线 ---');
    }
    for (var i = 1; i < closeIndex; i += 1) {
      final entry = lines[i].trim();
      if (entry.isEmpty || entry.startsWith('#')) continue;
      final colon = entry.indexOf(':');
      if (colon == -1) {
        return RichBlockParseFailure(
          language,
          '第 ${i + 1} 行头部配置无效，应为 key: value 格式',
        );
      }
      final key = entry.substring(0, colon).trim().toLowerCase();
      final value = entry.substring(colon + 1).trim().toLowerCase();
      if (key == 'layout') {
        layout = switch (value) {
          'right' => RichMindMapLayout.right,
          'left' => RichMindMapLayout.left,
          'both' => RichMindMapLayout.both,
          _ => () {
            return null;
          }(),
        } ?? (throw FormatException('第 ${i + 1} 行头部配置 layout 仅支持 right、left 或 both'));
      }
    }
    startIndex = closeIndex + 1;
  }

  final virtualRoot = _RawMindMapNode('思维导图');
  final headingStack = <({int level, _RawMindMapNode node})>[];
  final listStack = <({int indent, _RawMindMapNode node})>[];
  _RawMindMapNode? lastNode;
  var noteBroken = true;

  for (var i = startIndex; i < lines.length; i += 1) {
    final rawLine = lines[i];
    final trimmed = rawLine.trim();
    final isLastLine = i == lines.length - 1;

    if (trimmed.isEmpty || _mmCommentPattern.hasMatch(trimmed)) {
      noteBroken = true;
      continue;
    }

    if (streaming && isLastLine && _isIncompleteStreamingTail(rawLine)) {
      continue;
    }

    final headingMatch = _mmHeadingPattern.firstMatch(rawLine);
    if (headingMatch != null) {
      final level = headingMatch.group(1)!.length;
      final text = _sanitizeMindMapText(headingMatch.group(2)!);
      if (text.isEmpty) {
        if (streaming && isLastLine) continue;
        return RichBlockParseFailure(language, '第 ${i + 1} 行标题内容为空');
      }
      listStack.clear();
      while (headingStack.isNotEmpty && headingStack.last.level >= level) {
        headingStack.removeLast();
      }
      final node = _RawMindMapNode(text, headingLevel: level);
      if (headingStack.isNotEmpty) {
        headingStack.last.node.children.add(node);
      } else if (level == 1 &&
          virtualRoot.children.length == 1 &&
          virtualRoot.children.first.headingLevel == 1) {
        virtualRoot.children.first.children.add(node);
      } else {
        virtualRoot.children.add(node);
      }
      headingStack.add((level: level, node: node));
      lastNode = node;
      noteBroken = false;
      continue;
    }

    final listMatch = _mmListPattern.firstMatch(rawLine);
    if (listMatch != null) {
      final indent = _measureIndent(listMatch.group(1)!);
      final text = _sanitizeMindMapText(listMatch.group(2)!);
      if (text.isEmpty) {
        if (streaming && isLastLine) continue;
        return RichBlockParseFailure(language, '第 ${i + 1} 行列表节点内容为空');
      }
      while (listStack.isNotEmpty && listStack.last.indent >= indent) {
        listStack.removeLast();
      }
      final parent = listStack.isNotEmpty
          ? listStack.last.node
          : headingStack.isNotEmpty
          ? headingStack.last.node
          : virtualRoot;
      final node = _RawMindMapNode(text);
      parent.children.add(node);
      listStack.add((indent: indent, node: node));
      lastNode = node;
      noteBroken = false;
      continue;
    }

    final noteMatch = _mmNotePattern.firstMatch(rawLine);
    if (noteMatch != null) {
      if (lastNode != null && !noteBroken) {
        lastNode.noteLines.add(noteMatch.group(1) ?? '');
      }
      continue;
    }

    if (streaming && isLastLine) {
      continue;
    }
    return RichBlockParseFailure(
      language,
      '第 ${i + 1} 行无法识别为节点或备注，请以 #、- 或 > 开头',
    );
  }

  if (virtualRoot.children.isEmpty) {
    return RichBlockParseFailure(
      language,
      streaming ? '正在生成思维导图…' : '未解析出有效节点，请至少包含一个 # 标题或 - 列表项',
      pending: streaming,
    );
  }

  final chosenRoot = virtualRoot.children.length == 1
      ? virtualRoot.children.first
      : virtualRoot;
  var nodeCount = 0;
  var maxDepth = 0;

  RichMindMapNode finalize(_RawMindMapNode raw, String id, int depth) {
    nodeCount += 1;
    if (depth > maxDepth) maxDepth = depth;
    final note = _sanitizeMindMapNote(raw.noteLines);
    final children = <RichMindMapNode>[];
    for (var idx = 0; idx < raw.children.length; idx += 1) {
      final childId = id == 'root' ? '$idx' : '$id-$idx';
      children.add(finalize(raw.children[idx], childId, depth + 1));
    }
    return RichMindMapNode(
      id: id,
      text: raw.text,
      note: note,
      children: children,
    );
  }

  final root = finalize(chosenRoot, 'root', 1);
  if (nodeCount > mindMapMaxNodes) {
    return const RichBlockParseFailure(
      language,
      '思维导图节点数超过上限（最多 $mindMapMaxNodes 个），请拆分导图',
    );
  }
  if (maxDepth > mindMapMaxDepth) {
    return const RichBlockParseFailure(
      language,
      '思维导图层级超过上限（最多 $mindMapMaxDepth 层），请精简层级',
    );
  }

  return RichBlockParsedMindMap(
    RichMindMapData(layout: layout, root: root, nodeCount: nodeCount),
  );
}

/// Strictly parses a `dontskb-*` v1 block into typed render data or a failure reason.
ParsedRichBlock parseRichBlock(
  String lang,
  String source, {
  bool streaming = false,
}) {
  final normalizedLang = _normalizeLanguage(lang);
  if (!isDontskbRichBlockLanguage(normalizedLang)) {
    return RichBlockParseFailure(normalizedLang, '不支持的可视化块语言');
  }

  if (normalizedLang == 'dontskb-mindmap') {
    try {
      return _parseMindMapBlock(source, streaming: streaming);
    } on FormatException catch (error) {
      return RichBlockParseFailure(normalizedLang, error.message);
    }
  }

  final trimmed = source.trim();
  if (trimmed.isEmpty) {
    return RichBlockParseFailure(normalizedLang, '内容为空，请输入 JSON 数据');
  }

  Object? decoded;
  try {
    decoded = jsonDecode(trimmed);
  } on FormatException {
    return RichBlockParseFailure(normalizedLang, 'JSON 语法无效，无法解析');
  }

  if (decoded is! Map) {
    return RichBlockParseFailure(normalizedLang, '根节点必须是 JSON 对象');
  }

  final raw = Map<String, dynamic>.from(decoded);
  return switch (normalizedLang) {
    'dontskb-chart' => _parseChartBlock(raw),
    'dontskb-metrics' => _parseMetricsBlock(raw),
    'dontskb-timeline' => _parseTimelineBlock(raw),
    'dontskb-tabs' => _parseTabsBlock(raw),
    _ => RichBlockParseFailure(normalizedLang, '不支持的可视化块语言'),
  };
}
