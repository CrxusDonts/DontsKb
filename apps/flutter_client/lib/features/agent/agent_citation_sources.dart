import '../../ui/core/kb_formatters.dart';
import 'agent_protocol.dart';

const agentMaterialLinkPrefix = 'dontskb-material:';

const _genericSourceTitles = <String>{'网络搜索', '网页正文', '同站资料', '研究报告', '网页正文提取'};

final _vendorPrefixRe = RegExp(
  r'^Tavily\s*(?:(?:搜索|网页|站点|研究)\s*·\s*|\s+)',
  caseSensitive: false,
);
final _fencedCodeRe = RegExp(
  r'(^|\n)[ \t]{0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:\n[ \t]{0,3}\2[ \t]*(?=\n|$)|\Z)',
);
final _inlineCodeRe = RegExp(r'(`+)([^\n`]+?)\1');
final _materialLinkRe = RegExp(
  r'(?:\]\(\s*|\]:\s*)<?dontskb-material:([^)\s>]+)>?',
);

typedef AgentCitationDescription = ({
  String title,
  String typeLabel,
  String? detail,
  String? excerpt,
  String tooltipMessage,
});

String _stripVendorPrefix(String title) {
  final stripped = title.replaceFirst(_vendorPrefixRe, '').trim();
  return stripped.isEmpty ? title.trim() : stripped;
}

/// Builds human-readable title, type/domain/revision metadata, and tooltip text
/// for a verified entry in `task['usedSources']`.
AgentCitationDescription describeAgentCitationSource(
  Map<String, dynamic> source,
) {
  final material = agentMap(source['material']);
  final card = agentMap(material['card']);
  final external = agentMap(material['externalSource']);
  final cardKind = kbNonEmptyString(card['kind']);
  final subtitle = kbNonEmptyString(card['subtitle']);
  final summary = kbNonEmptyString(card['summary']);
  final rawTitle = kbNonEmptyString(material['title']) ?? '参考材料';
  final cleanedTitle = _stripVendorPrefix(rawTitle);

  final revision = material['revision'];
  final revisionLabel =
      material['documentId'] != null && revision is int && revision > 0
      ? '修订 v$revision'
      : null;

  final isWeb =
      cardKind == 'web_page' || cardKind == 'web_search' || external.isNotEmpty;
  final isDocument = cardKind == 'document' || material['documentId'] != null;
  final isCapture = cardKind == 'capture' || material['captureId'] != null;

  final typeLabel = isWeb
      ? '网页'
      : isDocument
      ? '文档'
      : isCapture
      ? '收集'
      : '参考材料';

  final domain =
      kbNonEmptyString(external['domain']) ??
      Uri.tryParse(kbNonEmptyString(external['url']) ?? '')?.host ??
      (isWeb ? subtitle : null);
  final cleanDomain = kbNonEmptyString(domain);

  late final String title;
  String? detail;
  if (isWeb && (subtitle != null || cleanDomain != null)) {
    final hostLabel = subtitle ?? cleanDomain!;
    if (!_genericSourceTitles.contains(cleanedTitle) &&
        cleanedTitle != hostLabel) {
      title = cleanedTitle;
      detail = hostLabel;
    } else {
      title = hostLabel;
      detail = cleanDomain != null && cleanDomain != hostLabel
          ? cleanDomain
          : null;
    }
  } else {
    title = cleanedTitle;
    if (revisionLabel != null) {
      detail =
          subtitle != null &&
              subtitle != cleanedTitle &&
              subtitle != revisionLabel
          ? '$revisionLabel · $subtitle'
          : revisionLabel;
    } else if (subtitle != null && subtitle != cleanedTitle) {
      detail = subtitle;
    } else if (material['characters'] case final int chars when chars > 0) {
      detail = '$chars 字';
    }
  }

  final metaParts = <String>[
    typeLabel,
    if (detail != null && detail.isNotEmpty) detail,
  ];
  final lines = <String>[title, metaParts.join(' · ')];
  String? excerpt;
  if (summary != null) {
    final singleLine = summary.replaceAll(RegExp(r'\s+'), ' ').trim();
    if (singleLine.isNotEmpty) {
      excerpt = singleLine.length > 220
          ? '${singleLine.substring(0, 220)}…'
          : singleLine;
      lines.add(
        singleLine.length > 84 ? '${singleLine.substring(0, 84)}…' : singleLine,
      );
    }
  }

  return (
    title: title,
    typeLabel: typeLabel,
    detail: detail,
    excerpt: excerpt,
    tooltipMessage: lines.join('\n'),
  );
}

/// Assigns stable 1-based citation numbers in order of first appearance in
/// [markdown] (skipping fenced and inline code), then appends any remaining
/// verified [usedSources].
Map<String, int> buildAgentCitationNumbers(
  String markdown,
  List<Map<String, dynamic>> usedSources,
) {
  final validIds = <String>{};
  final orderedIds = <String>[];
  for (final source in usedSources) {
    final id = kbNonEmptyString(agentMap(source['material'])['id']);
    if (id != null && validIds.add(id)) {
      orderedIds.add(id);
    }
  }
  if (validIds.isEmpty) return const <String, int>{};

  final numbers = <String, int>{};
  if (markdown.contains(agentMaterialLinkPrefix)) {
    final stripped = markdown
        .replaceAll(_fencedCodeRe, '\n')
        .replaceAll(_inlineCodeRe, ' ');
    for (final match in _materialLinkRe.allMatches(stripped)) {
      final id = match.group(1)?.trim();
      if (id != null && validIds.contains(id) && !numbers.containsKey(id)) {
        numbers[id] = numbers.length + 1;
      }
    }
  }
  for (final id in orderedIds) {
    numbers.putIfAbsent(id, () => numbers.length + 1);
  }
  return numbers;
}

/// Orders [usedSources] by first citation appearance in [markdown] so the
/// expandable sources tray matches inline `[1]`, `[2]`, `[3]` badges.
List<Map<String, dynamic>> orderAgentUsedSources(
  String markdown,
  List<Map<String, dynamic>> usedSources,
) {
  if (usedSources.length <= 1) return usedSources;
  final numbers = buildAgentCitationNumbers(markdown, usedSources);
  final indexed = usedSources.indexed.toList(growable: false);
  indexed.sort((a, b) {
    final aId = kbNonEmptyString(agentMap(a.$2['material'])['id']);
    final bId = kbNonEmptyString(agentMap(b.$2['material'])['id']);
    final aOrder = aId == null ? 1 << 30 : (numbers[aId] ?? 1 << 30);
    final bOrder = bId == null ? 1 << 30 : (numbers[bId] ?? 1 << 30);
    if (aOrder != bOrder) return aOrder.compareTo(bOrder);
    return a.$1.compareTo(b.$1);
  });
  return indexed.map((entry) => entry.$2).toList(growable: false);
}
