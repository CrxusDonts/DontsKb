import '../../ui/core/kb_formatters.dart';
import 'agent_citation_sources.dart';
import 'agent_protocol.dart';

final _fenceOpenRe = RegExp(r'^[ \t]{0,3}(`{3,}|~{3,})');
final _fenceCloseRe = RegExp(r'^[ \t]{0,3}(`{3,}|~{3,})[ \t]*$');
final _refDefLineRe = RegExp(
  r'^[ \t]{0,3}\[([^\]]+)\]:[ \t]*<?dontskb-material:([^\s>]+)>?[ \t]*$',
  caseSensitive: false,
);
final _anyMaterialLinkRe = RegExp(
  r'\[((?:[^\]\\]|\\.)*)\](?:\(\s*<?dontskb-material:([^\s)>]+)>?[^)]*\)|\[([^\]]*)\])?',
  caseSensitive: false,
);
final _leadingMaterialLinkRe = RegExp(
  r'^(\*\*|__|\*|_)?\[((?:[^\]\\]|\\.)*)\](?:\(\s*<?dontskb-material:([^\s)>]+)>?[^)]*\)|\[([^\]]*)\])?',
  caseSensitive: false,
);
final _listPrefixRe = RegExp(r'^([ \t]*(?:[-*+]|\d+[.)])[ \t]+)');
final _hrLineRe = RegExp(r'^[ \t]*(?:---+|\*\*\*+|___+)[ \t]*$');
final _genericCitationLabelRe = RegExp(
  r'^(?:\[?\d+\]?|来源\s*\d*|依据\s*\d*|引用\s*\d*|参考\s*\d*|材料\s*\d*|source\s*\d*|ref\s*\d*|citation\s*\d*)$',
  caseSensitive: false,
);
const _referenceSectionHeaders = <String>{
  '参考依据',
  '参考来源',
  '参考资料',
  '参考文献',
  '引用来源',
  '引用依据',
  '引用资料',
  '资料来源',
  '信息来源',
  '本文来源',
  '相关来源',
  '来源',
  'references',
  'reference',
  'sources',
  'source',
  'citations',
  'citation',
};

String _normalizeRefKey(String raw) =>
    raw.trim().replaceAll(RegExp(r'\s+'), ' ').toLowerCase();

String _unescapeMarkdownLabel(String raw) =>
    raw.replaceAllMapped(RegExp(r'\\([\\`*_{}\[\]()#+\-.!])'), (m) => m[1]!);

String _escapeSafeInlineTitle(String title) => title.contains('](')
    ? title.replaceAll('[', r'\[').replaceAll(']', r'\]')
    : title;

List<bool> _computeFencedLineMask(List<String> lines) {
  final mask = List<bool>.filled(lines.length, false);
  String? fenceChar;
  var fenceLen = 0;
  for (var i = 0; i < lines.length; i++) {
    final line = lines[i];
    if (fenceChar == null) {
      final match = _fenceOpenRe.firstMatch(line);
      if (match != null) {
        final marker = match.group(1)!;
        final afterMarker = line.substring(match.end);
        if (!(marker.startsWith('`') && afterMarker.contains('`'))) {
          fenceChar = marker[0];
          fenceLen = marker.length;
          mask[i] = true;
        }
      }
    } else {
      mask[i] = true;
      final close = _fenceCloseRe.firstMatch(line);
      if (close != null &&
          close.group(1)![0] == fenceChar &&
          close.group(1)!.length >= fenceLen) {
        fenceChar = null;
        fenceLen = 0;
      }
    }
  }
  return mask;
}

bool _isReferenceSectionHeader(String line) {
  var s = line.trim();
  if (s.isEmpty) return false;
  s = s.replaceFirst(RegExp(r'^#{1,6}[ \t]+'), '').trim();
  var changed = true;
  while (changed && s.isNotEmpty) {
    changed = false;
    final withoutColon = s.replaceFirst(RegExp(r'[:：]\s*$'), '').trim();
    if (withoutColon != s) {
      s = withoutColon;
      changed = true;
    }
    final emph = RegExp(r'^(\*\*|__|\*|_)(.+)\1$').firstMatch(s);
    if (emph != null) {
      s = emph.group(2)!.trim();
      changed = true;
    }
  }
  return _referenceSectionHeaders.contains(s.toLowerCase());
}

String? _resolveMaterialLinkId(
  String text,
  int matchEnd,
  String label,
  String? inlineId,
  String? refLabel,
  Map<String, String> refDefs,
) {
  if (inlineId != null) return inlineId.trim();
  if (refLabel != null) {
    final lookup = _normalizeRefKey(refLabel.trim().isEmpty ? label : refLabel);
    return refDefs[lookup];
  }
  if (refDefs.isNotEmpty) {
    final nextChar = matchEnd < text.length ? text[matchEnd] : '';
    if (nextChar != '(' && nextChar != '[' && nextChar != ':') {
      return refDefs[_normalizeRefKey(label)];
    }
  }
  return null;
}

bool _isPureVerifiedMaterialLine(
  String line,
  Map<String, String> refDefs,
  Set<String> verifiedIds,
) {
  final rest = line.replaceFirst(_listPrefixRe, '').trim();
  if (rest.isEmpty) return false;
  final remaining = StringBuffer();
  var cursor = 0;
  var verifiedCount = 0;
  for (final match in _anyMaterialLinkRe.allMatches(rest)) {
    remaining.write(rest.substring(cursor, match.start));
    final label = match.group(1) ?? '';
    final id = _resolveMaterialLinkId(
      rest,
      match.end,
      label,
      match.group(2),
      match.group(3),
      refDefs,
    );
    if (id != null && verifiedIds.contains(id)) {
      verifiedCount++;
    } else {
      remaining.write(match.group(0)!);
    }
    cursor = match.end;
  }
  remaining.write(rest.substring(cursor));
  if (verifiedCount == 0) return false;
  final leftover = remaining.toString().replaceAll(
    RegExp(r'[\*_·,，、;；.。|/()（）\s]+'),
    '',
  );
  return leftover.isEmpty;
}

({String upgraded, bool trailingEmpty})? _upgradeLeadingMaterialLink(
  String body,
  Map<String, String> refDefs,
  Map<String, String> verifiedTitles,
) {
  final match = _leadingMaterialLinkRe.firstMatch(body);
  if (match == null) return null;
  final emph = match.group(1) ?? '';
  final label = match.group(2) ?? '';
  final id = _resolveMaterialLinkId(
    body,
    match.end,
    label,
    match.group(3),
    match.group(4),
    refDefs,
  );
  if (id == null || !verifiedTitles.containsKey(id)) return null;

  var afterIndex = match.end;
  var emphClose = '';
  if (emph.isNotEmpty) {
    if (!body.startsWith(emph, afterIndex)) return null;
    emphClose = emph;
    afterIndex += emph.length;
  }
  final rest = body.substring(afterIndex);
  final unescapedLabel = _unescapeMarkdownLabel(label).trim();
  final useFallbackTitle =
      unescapedLabel.isEmpty ||
      _genericCitationLabelRe.hasMatch(unescapedLabel);
  final visibleTitle = useFallbackTitle
      ? _escapeSafeInlineTitle(verifiedTitles[id]!)
      : unescapedLabel;
  if (visibleTitle.isEmpty) return null;
  final safeLinkLabel = label.trim().isEmpty ? '来源' : label;
  return (
    upgraded:
        '$emph$visibleTitle$emphClose[$safeLinkLabel]($agentMaterialLinkPrefix$id)$rest',
    trailingEmpty: rest.trim().isEmpty,
  );
}

/// Normalizes assistant Markdown for display without changing citation numbers:
/// 1. Deduplicates a redundant trailing pure-link "参考依据 / 参考来源" list when
///    the verified sources tray is already displayed below the answer.
/// 2. Preserves a readable title ahead of list-leading or standalone verified
///    material links so they never collapse into bare `• [1]` items.
String normalizeAgentCitationMarkdown(
  String markdown,
  List<Map<String, dynamic>> usedSources, {
  bool stripTrailingReferenceSection = true,
}) {
  if (markdown.isEmpty || usedSources.isEmpty) return markdown;
  final verifiedTitles = <String, String>{};
  for (final source in usedSources) {
    final id = kbNonEmptyString(agentMap(source['material'])['id']);
    if (id != null && !verifiedTitles.containsKey(id)) {
      verifiedTitles[id] = describeAgentCitationSource(source).title;
    }
  }
  if (verifiedTitles.isEmpty) return markdown;

  final lines = markdown.split(RegExp(r'\r?\n'));
  var inFence = _computeFencedLineMask(lines);
  final refDefs = <String, String>{};
  for (var i = 0; i < lines.length; i++) {
    if (inFence[i]) continue;
    final match = _refDefLineRe.firstMatch(lines[i]);
    if (match != null) {
      refDefs.putIfAbsent(
        _normalizeRefKey(match.group(1)!),
        () => match.group(2)!.trim(),
      );
    }
  }
  if (!markdown.toLowerCase().contains(agentMaterialLinkPrefix) &&
      refDefs.isEmpty) {
    return markdown;
  }

  var workingLines = List<String>.of(lines);
  if (stripTrailingReferenceSection) {
    final verifiedIds = verifiedTitles.keys.toSet();
    final preservedDefs = <String>[];
    var i = workingLines.length - 1;
    while (i >= 0 && !inFence[i]) {
      final line = workingLines[i];
      if (line.trim().isEmpty) {
        i--;
        continue;
      }
      if (_refDefLineRe.hasMatch(line)) {
        preservedDefs.add(line);
        i--;
        continue;
      }
      break;
    }

    var pureItemCount = 0;
    while (i >= 0 && !inFence[i]) {
      final line = workingLines[i];
      if (line.trim().isEmpty) {
        i--;
        continue;
      }
      if (_refDefLineRe.hasMatch(line)) {
        preservedDefs.add(line);
        i--;
        continue;
      }
      if (_isPureVerifiedMaterialLine(line, refDefs, verifiedIds)) {
        pureItemCount++;
        i--;
        continue;
      }
      break;
    }

    if (pureItemCount > 0 &&
        i >= 0 &&
        !inFence[i] &&
        _isReferenceSectionHeader(workingLines[i])) {
      var cut = i - 1;
      while (cut >= 0 && workingLines[cut].trim().isEmpty) {
        cut--;
      }
      if (cut >= 0 && !inFence[cut] && _hrLineRe.hasMatch(workingLines[cut])) {
        cut--;
        while (cut >= 0 && workingLines[cut].trim().isEmpty) {
          cut--;
        }
      }
      final prefixLines = cut >= 0
          ? workingLines.sublist(0, cut + 1)
          : const <String>[];
      final hasVisibleBody = prefixLines.any(
        (line) => line.trim().isNotEmpty && !_refDefLineRe.hasMatch(line),
      );
      if (hasVisibleBody) {
        workingLines = <String>[
          ...prefixLines,
          if (preservedDefs.isNotEmpty) ...<String>[
            '',
            ...preservedDefs.reversed,
          ],
        ];
        inFence = _computeFencedLineMask(workingLines);
      }
    }
  }

  for (var i = 0; i < workingLines.length; i++) {
    if (inFence[i]) continue;
    final line = workingLines[i];
    if (line.trim().isEmpty || _refDefLineRe.hasMatch(line)) continue;
    final listMatch = _listPrefixRe.firstMatch(line);
    if (listMatch != null) {
      final prefix = listMatch.group(1)!;
      final upgraded = _upgradeLeadingMaterialLink(
        line.substring(prefix.length),
        refDefs,
        verifiedTitles,
      );
      if (upgraded != null) {
        workingLines[i] = '$prefix${upgraded.upgraded}';
      }
      continue;
    }
    final leadingIndent = RegExp(r'^[ \t]*').stringMatch(line) ?? '';
    final trimmed = line.substring(leadingIndent.length);
    final upgraded = _upgradeLeadingMaterialLink(
      trimmed,
      refDefs,
      verifiedTitles,
    );
    if (upgraded != null && upgraded.trailingEmpty) {
      workingLines[i] = '$leadingIndent${upgraded.upgraded}';
    }
  }

  return workingLines.join('\n');
}
