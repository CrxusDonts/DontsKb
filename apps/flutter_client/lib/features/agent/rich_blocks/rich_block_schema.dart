import 'dart:convert';

import 'rich_block_json_parsers.dart';
import 'rich_block_models.dart';
import 'rich_mindmap_parser.dart';

export 'rich_block_models.dart' hide normalizeRichBlockLanguage;

/// Strictly parses a `dontskb-*` v1 block into typed render data or a failure reason.
ParsedRichBlock parseRichBlock(
  String lang,
  String source, {
  bool streaming = false,
}) {
  final normalizedLang = normalizeRichBlockLanguage(lang);
  if (!isDontskbRichBlockLanguage(normalizedLang)) {
    return RichBlockParseFailure(normalizedLang, '不支持的可视化块语言');
  }

  if (normalizedLang == 'dontskb-mindmap') {
    try {
      return parseRichMindMapBlock(source, streaming: streaming);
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
    'dontskb-chart' => parseRichChartBlock(raw),
    'dontskb-metrics' => parseRichMetricsBlock(raw),
    'dontskb-timeline' => parseRichTimelineBlock(raw),
    'dontskb-tabs' => parseRichTabsBlock(raw),
    _ => RichBlockParseFailure(normalizedLang, '不支持的可视化块语言'),
  };
}
