import '../../ui/core/kb_formatters.dart';
import 'capture_models.dart';

String captureExportMarkdown(Map<String, dynamic> detail) {
  final snapshot = detail['snapshot'] as Map?;
  final source = kbNonEmptyString(detail['sourceUrl']);
  final tags = (detail['tags'] as List? ?? [])
      .whereType<Map>()
      .map((tag) => kbNonEmptyString(tag['name']))
      .nonNulls;
  final summary = captureEnrichmentSummary(detail);
  final hasReadable = captureHasReadableSnapshot(detail);
  final bookmark = detail['kind'] == 'link' && !hasReadable;
  final description = bookmark ? captureBookmarkDescription(detail) : null;
  final readable = hasReadable
      ? kbNonEmptyString(snapshot?['readableMarkdown'])
      : null;
  final raw = kbNonEmptyString(detail['rawText']);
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
  final display = kbNonEmptyString(card['displayTitle']);
  final displayUri = Uri.tryParse(display ?? '');
  final source = Uri.tryParse(kbNonEmptyString(card['sourceUrl']) ?? '');
  final snapshotTitle = kbNonEmptyString((card['snapshot'] as Map?)?['title']);
  return kbNonEmptyString(card['title']) ??
      (card['kind'] == 'link' ? snapshotTitle : null) ??
      (displayUri?.hasScheme == true ? null : display) ??
      snapshotTitle ??
      kbNonEmptyString(card['sourceHostname']) ??
      _host(source) ??
      _host(displayUri) ??
      display ??
      '无标题卡片';
}

String? captureBookmarkDescription(Map<String, dynamic> card) {
  final description = kbNonEmptyString(
    (card['snapshot'] as Map?)?['description'],
  );
  return description == captureDisplayTitle(card) ||
          description == kbNonEmptyString(card['sourceUrl'])
      ? null
      : description;
}

String? captureEnrichmentSummary(Map<String, dynamic> card) {
  final enrichment = card['enrichment'] as Map?;
  return enrichment?['status'] == 'ready'
      ? kbNonEmptyString(enrichment?['summary'])
      : null;
}

String? _host(Uri? uri) => uri == null || uri.host.isEmpty ? null : uri.host;

String _entryLine(Map entry) {
  final time = kbNonEmptyString(entry['createdAt']);
  return '- ${time == null ? '' : '($time) '}${entry['body'] ?? ''}';
}
