String captureExportMarkdown(Map<String, dynamic> detail) {
  final snapshot = detail['snapshot'] as Map?;
  final enrichment = detail['enrichment'] as Map?;
  final source = _text(detail['sourceUrl']);
  final tags = (detail['tags'] as List? ?? [])
      .whereType<Map>()
      .map((tag) => _text(tag['name']))
      .nonNulls;
  final summary = _text(enrichment?['summary']);
  final readable = _text(snapshot?['readableMarkdown']);
  final raw = _text(detail['rawText']);
  final entries = (detail['entries'] as List? ?? []).whereType<Map>();
  final sections = [
    '# ${captureDisplayTitle(detail)}',
    if (source != null) '来源: $source',
    if (tags.isNotEmpty) '标签: ${tags.map((tag) => '#$tag').join(' ')}',
    if (summary != null) '## 摘要\n\n$summary',
    if (readable != null)
      '## 正文\n\n$readable'
    else if (raw != null)
      '## 内容\n\n$raw',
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
  return _text(card['title']) ??
      (displayUri?.hasScheme == true ? null : display) ??
      _text((card['snapshot'] as Map?)?['title']) ??
      _text(card['sourceHostname']) ??
      _host(source) ??
      _host(displayUri) ??
      display ??
      '无标题卡片';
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
