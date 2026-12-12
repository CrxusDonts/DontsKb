/// Supported controlled structured rich block fence languages shared across
/// Web, Editor, Blog, Agent prompts, and Flutter.
const List<String> dontskbRichBlockLanguages = <String>[
  'dontskb-chart',
  'dontskb-metrics',
  'dontskb-timeline',
  'dontskb-tabs',
  'dontskb-mindmap',
];

String normalizeRichBlockLanguage(String? lang) =>
    lang == null ? '' : lang.trim().toLowerCase();

/// Returns whether [lang] is one of the supported `dontskb-*` rich block types.
bool isDontskbRichBlockLanguage(String? lang) =>
    dontskbRichBlockLanguages.contains(normalizeRichBlockLanguage(lang));

/// Returns the human-readable Chinese badge label for [lang].
String richBlockKindLabel(String? lang) =>
    switch (normalizeRichBlockLanguage(lang)) {
      'dontskb-chart' => '图表',
      'dontskb-metrics' => '指标卡',
      'dontskb-timeline' => '时间线',
      'dontskb-tabs' => '分栏视图',
      'dontskb-mindmap' => '思维导图',
      _ => '结构化视图',
    };

/// Returns the v1 format hint for [lang].
String richBlockFormatHint(String? lang) => switch (normalizeRichBlockLanguage(
  lang,
)) {
  'dontskb-chart' => '需要 JSON 对象：包含 type ("bar" | "horizontal-bar" | "line" | "pie")，以及 data（1-24 项）或 categories + series（1-6 组）。',
  'dontskb-metrics' => '需要 JSON 对象：包含 items 数组（1-12 项），每项至少包含 label 与 value。',
  'dontskb-timeline' => '需要 JSON 对象：包含 items 数组（1-20 项），每项至少包含 title。',
  'dontskb-tabs' => '需要 JSON 对象：包含 tabs 数组（1-8 项），每项至少包含 label。',
  'dontskb-mindmap' => '使用 Markdown 大纲格式：# 根节点、## 一级分支、- 缩进子节点，紧跟 > 写节点备注；可选头部 ---\\nlayout: right|left|both\\n---。',
  _ => '请确认代码块语言与格式符合 DontsApp Rich Block v1 规范。',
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
  const RichBlockParseFailure(
    super.language,
    this.error, {
    this.pending = false,
  });
  final String error;
  final bool pending;
}

String formatRichNumber(double value) {
  if ((value - value.roundToDouble()).abs() < 1e-9) {
    return value.round().toString();
  }
  final formatted = value.toStringAsFixed(2);
  return formatted.replaceFirst(RegExp(r'\.?0+$'), '');
}
