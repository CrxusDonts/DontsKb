import 'dart:convert';

/// Supported controlled structured rich block fence languages shared across
/// Web, Editor, Blog, Agent prompts, and Flutter.
const List<String> dontskbRichBlockLanguages = <String>[
  'dontskb-chart',
  'dontskb-metrics',
  'dontskb-timeline',
  'dontskb-tabs',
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
  _ => '结构化视图',
};

/// Returns the v1 JSON schema hint for [lang].
String richBlockFormatHint(String? lang) => switch (_normalizeLanguage(lang)) {
  'dontskb-chart' => '需要 JSON 对象：包含 type ("bar" | "horizontal-bar" | "line" | "pie")，以及 data（1-24 项）或 categories + series（1-6 组）。',
  'dontskb-metrics' => '需要 JSON 对象：包含 items 数组（1-12 项），每项至少包含 label 与 value。',
  'dontskb-timeline' => '需要 JSON 对象：包含 items 数组（1-20 项），每项至少包含 title。',
  'dontskb-tabs' => '需要 JSON 对象：包含 tabs 数组（1-8 项），每项至少包含 label。',
  _ => '请确认代码块语言与 JSON 结构符合 DontsKb Rich Block v1 规范。',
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

final class RichBlockParseFailure extends ParsedRichBlock {
  const RichBlockParseFailure(super.language, this.error);
  final String error;
}

({bool valid, String? value}) _optionalNonEmptyString(Object? raw) {
  if (raw == null) return (valid: true, value: null);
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

  final title = _optionalNonEmptyString(raw['title']);
  if (!title.valid) {
    return const RichBlockParseFailure(language, 'chart.title 必须是字符串');
  }
  final subtitle = _optionalNonEmptyString(raw['subtitle']);
  if (!subtitle.valid) {
    return const RichBlockParseFailure(language, 'chart.subtitle 必须是字符串');
  }
  final unit = _optionalNonEmptyString(raw['unit']);
  if (!unit.valid) {
    return const RichBlockParseFailure(language, 'chart.unit 必须是字符串');
  }

  final hasSingle = raw.containsKey('data') && raw['data'] != null;
  final hasMulti =
      (raw.containsKey('categories') && raw['categories'] != null) ||
      (raw.containsKey('series') && raw['series'] != null);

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
      final note = _optionalNonEmptyString(entry['note']);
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
  final title = _optionalNonEmptyString(raw['title']);
  if (!title.valid) {
    return const RichBlockParseFailure(language, 'metrics.title 必须是字符串');
  }
  final subtitle = _optionalNonEmptyString(raw['subtitle']);
  if (!subtitle.valid) {
    return const RichBlockParseFailure(language, 'metrics.subtitle 必须是字符串');
  }

  int? columns;
  if (raw.containsKey('columns') && raw['columns'] != null) {
    final c = raw['columns'];
    if (c is! int || (c != 2 && c != 3 && c != 4)) {
      return const RichBlockParseFailure(
        language,
        'metrics.columns 仅支持 2、3 或 4',
      );
    }
    columns = c;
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
    final delta = _optionalNonEmptyString(entry['delta']);
    if (!delta.valid) {
      return const RichBlockParseFailure(
        language,
        'metrics.items.delta 必须是字符串',
      );
    }
    RichMetricTrend? trend;
    if (entry.containsKey('trend') && entry['trend'] != null) {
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
    final note = _optionalNonEmptyString(entry['note']);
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
  final title = _optionalNonEmptyString(raw['title']);
  if (!title.valid) {
    return const RichBlockParseFailure(language, 'timeline.title 必须是字符串');
  }
  final subtitle = _optionalNonEmptyString(raw['subtitle']);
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
    final time = _optionalNonEmptyString(entry['time']);
    if (!time.valid) {
      return const RichBlockParseFailure(
        language,
        'timeline.items.time 必须是字符串',
      );
    }
    final summary = _optionalNonEmptyString(entry['summary']);
    if (!summary.valid) {
      return const RichBlockParseFailure(
        language,
        'timeline.items.summary 必须是字符串',
      );
    }
    final tag = _optionalNonEmptyString(entry['tag']);
    if (!tag.valid) {
      return const RichBlockParseFailure(language, 'timeline.items.tag 必须是字符串');
    }
    RichTimelineStatus? status;
    if (entry.containsKey('status') && entry['status'] != null) {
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
  final title = _optionalNonEmptyString(raw['title']);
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
    final summary = _optionalNonEmptyString(entry['summary']);
    if (!summary.valid) {
      return const RichBlockParseFailure(language, 'tabs.tabs.summary 必须是字符串');
    }
    final body = _optionalNonEmptyString(entry['body']);
    if (!body.valid) {
      return const RichBlockParseFailure(language, 'tabs.tabs.body 必须是字符串');
    }
    List<String>? items;
    if (entry.containsKey('items') && entry['items'] != null) {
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

/// Strictly parses a `dontskb-*` v1 JSON block into typed render data or a failure reason.
ParsedRichBlock parseRichBlock(String lang, String source) {
  final normalizedLang = _normalizeLanguage(lang);
  if (!isDontskbRichBlockLanguage(normalizedLang)) {
    return RichBlockParseFailure(normalizedLang, '不支持的可视化块语言');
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
