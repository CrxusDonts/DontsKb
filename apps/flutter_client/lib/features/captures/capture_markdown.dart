import 'capture_models.dart';

String captureExportMarkdown(Map<String, dynamic> detail) {
  final snapshot = detail['snapshot'] as Map?;
  final source = _text(detail['sourceUrl']);
  final tags = (detail['tags'] as List? ?? [])
      .whereType<Map>()
      .map((tag) => _text(tag['name']))
      .nonNulls;
  final summary = captureEnrichmentSummary(detail);
  final hasReadable = captureHasReadableSnapshot(detail);
  final bookmark = detail['kind'] == 'link' && !hasReadable;
  final description = bookmark ? captureBookmarkDescription(detail) : null;
  final readable = hasReadable ? _text(snapshot?['readableMarkdown']) : null;
  final raw = _text(detail['rawText']);
  final entries = (detail['entries'] as List? ?? []).whereType<Map>();
  final sections = [
    '# ${captureDisplayTitle(detail)}',
    if (source != null) '来源: $source',
    if (tags.isNotEmpty) '标签: ${tags.map((tag) => '#$tag').join(' ')}',
    if (summary != null) '## 摘要\n\n$summary',
    if (readable != null)
      '## 正文\n\n$readable'
    else if (raw != null &&
        (!bookmark ||
            source == null ||
            captureHttpUri(raw) != captureHttpUri(source)))
      '## 内容\n\n$raw',
    if (description != null) '## 网页简介\n\n$description',
    if (entries.isNotEmpty) ...[
      '## 追记',
      for (final entry in entries) _entryLine(entry),
    ],
  ];
  return sections.join('\n\n');
}

String captureDisplayTitle(Map<String, dynamic> card) {
  final display = _text(card['displayTitle']);
  final displayUri = Uri.tryParse(display ?? '');
  final source = Uri.tryParse(_text(card['sourceUrl']) ?? '');
  final snapshotTitle = _text((card['snapshot'] as Map?)?['title']);
  return _text(card['title']) ??
      (card['kind'] == 'link' ? snapshotTitle : null) ??
      (displayUri?.hasScheme == true ? null : display) ??
      snapshotTitle ??
      _text(card['sourceHostname']) ??
      _host(source) ??
      _host(displayUri) ??
      display ??
      '无标题卡片';
}

String? captureBookmarkDescription(Map<String, dynamic> card) {
  final description = _text((card['snapshot'] as Map?)?['description']);
  return description == captureDisplayTitle(card) ||
          description == _text(card['sourceUrl'])
      ? null
      : description;
}

String? captureEnrichmentSummary(Map<String, dynamic> card) {
  final enrichment = card['enrichment'] as Map?;
  return enrichment?['status'] == 'ready'
      ? _text(enrichment?['summary'])
      : null;
}

String? _text(Object? value) => switch (value) {
  String value when value.trim().isNotEmpty => value.trim(),
  _ => null,
};

String? _host(Uri? uri) => uri == null || uri.host.isEmpty ? null : uri.host;

String _entryLine(Map entry) {
  final time = _text(entry['createdAt']);
  return '- ${time == null ? '' : '($time) '}${entry['body'] ?? ''}';
}
