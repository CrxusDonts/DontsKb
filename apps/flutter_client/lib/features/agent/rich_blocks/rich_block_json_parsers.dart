import '../../../ui/core/kb_formatters.dart';
import 'rich_block_models.dart';

({bool valid, String? value}) _optionalNonEmptyString(
  Map<dynamic, dynamic> object,
  String key,
) {
  if (!object.containsKey(key)) return (valid: true, value: null);
  final raw = object[key];
  if (raw is! String) return (valid: false, value: null);
  return (valid: true, value: kbNonEmptyString(raw));
}

double? _finiteNumber(Object? raw) {
  if (raw is! num) return null;
  final value = raw.toDouble();
  return value.isFinite ? value : null;
}

ParsedRichBlock parseRichChartBlock(Map<String, dynamic> raw) {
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
      final label = kbNonEmptyString(entry['label']);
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
      final label = kbNonEmptyString(rawCategory);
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
      final name = kbNonEmptyString(entry['name']);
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

ParsedRichBlock parseRichMetricsBlock(Map<String, dynamic> raw) {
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
    final label = kbNonEmptyString(entry['label']);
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
      valueText = kbNonEmptyString(rawVal);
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

ParsedRichBlock parseRichTimelineBlock(Map<String, dynamic> raw) {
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
    final itemTitle = kbNonEmptyString(entry['title']);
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

ParsedRichBlock parseRichTabsBlock(Map<String, dynamic> raw) {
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
    final label = kbNonEmptyString(entry['label']);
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
        final itemText = kbNonEmptyString(rawItem);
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
