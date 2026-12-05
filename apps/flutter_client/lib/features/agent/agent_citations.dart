// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../ui/core/ui_core.dart';
import 'agent_protocol.dart';
import 'agent_ui_kit.dart';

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

String? _nonEmptyString(Object? raw) {
  if (raw is! String) return null;
  final trimmed = raw.trim();
  return trimmed.isEmpty ? null : trimmed;
}

/// Builds human-readable title, type/domain/revision metadata, and tooltip text
/// for a verified entry in `task['usedSources']`.
AgentCitationDescription describeAgentCitationSource(
  Map<String, dynamic> source,
) {
  final material = agentMap(source['material']);
  final card = agentMap(material['card']);
  final external = agentMap(material['externalSource']);
  final cardKind = _nonEmptyString(card['kind']);
  final subtitle = _nonEmptyString(card['subtitle']);
  final summary = _nonEmptyString(card['summary']);
  final rawTitle = _nonEmptyString(material['title']) ?? '参考材料';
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
      _nonEmptyString(external['domain']) ??
      Uri.tryParse(_nonEmptyString(external['url']) ?? '')?.host ??
      (isWeb ? subtitle : null);
  final cleanDomain = domain != null && domain.trim().isNotEmpty
      ? domain.trim()
      : null;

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
    final id = _nonEmptyString(agentMap(source['material'])['id']);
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
    final aId = _nonEmptyString(agentMap(a.$2['material'])['id']);
    final bId = _nonEmptyString(agentMap(b.$2['material'])['id']);
    final aOrder = aId == null ? 1 << 30 : (numbers[aId] ?? 1 << 30);
    final bOrder = bId == null ? 1 << 30 : (numbers[bId] ?? 1 << 30);
    if (aOrder != bOrder) return aOrder.compareTo(bOrder);
    return a.$1.compareTo(b.$1);
  });
  return indexed.map((entry) => entry.$2).toList(growable: false);
}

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
    final id = _nonEmptyString(agentMap(source['material'])['id']);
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

/// Cuelark-aligned crisp inline citation pill (`5px` radius, `kb.subtle` fill +
/// `kb.line` ring, mono `10.5px` number) with rich tooltip preview and tap
/// callback to open the material viewer.
class AgentInlineCitationChip extends StatefulWidget {
  const AgentInlineCitationChip({
    super.key,
    required this.number,
    required this.source,
    this.onTap,
  });

  final int number;
  final Map<String, dynamic> source;
  final VoidCallback? onTap;

  @override
  State<AgentInlineCitationChip> createState() =>
      _AgentInlineCitationChipState();
}

class _AgentInlineCitationChipState extends State<AgentInlineCitationChip> {
  final _popover = ShadPopoverController();
  bool _hovered = false;

  @override
  void dispose() {
    _popover.dispose();
    super.dispose();
  }

  Widget _buildPreviewContent(
    BuildContext context,
    AgentCitationDescription meta, {
    required VoidCallback onDismiss,
  }) {
    final kb = context.kb;
    final compact = isCompactViewport(context);
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Container(
              constraints: const BoxConstraints(minWidth: 22, minHeight: 22),
              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
              alignment: Alignment.center,
              decoration: BoxDecoration(
                color: kb.subtle,
                borderRadius: BorderRadius.circular(6),
                border: Border.all(color: kb.line),
              ),
              child: Text(
                '${widget.number}',
                style: kb.monoTextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.w600,
                  color: kb.fg,
                ),
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: Text(
                meta.title,
                maxLines: 3,
                overflow: TextOverflow.ellipsis,
                style: kb.uiTextStyle(
                  fontSize: 13.5,
                  fontWeight: FontWeight.w600,
                  height: 1.35,
                  color: kb.fg,
                ),
              ),
            ),
          ],
        ),
        const SizedBox(height: 8),
        Wrap(
          spacing: 6,
          runSpacing: 4,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: <Widget>[
            KbStatusPill(label: meta.typeLabel, tone: KbStatusTone.neutral),
            if (meta.detail case final detail? when detail.isNotEmpty)
              Text(
                detail,
                style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
              ),
          ],
        ),
        if (meta.excerpt case final excerpt?
            when excerpt.isNotEmpty) ...<Widget>[
          const SizedBox(height: 10),
          Text(
            excerpt,
            maxLines: 5,
            overflow: TextOverflow.ellipsis,
            style: kb.uiTextStyle(
              fontSize: 12.5,
              height: 1.5,
              color: kb.fgMuted,
            ),
          ),
        ],
        if (widget.onTap != null) ...<Widget>[
          const SizedBox(height: 12),
          SizedBox(
            height: compact ? 44 : null,
            child: ShadButton.outline(
              key: const ValueKey('agent-citation-open-source'),
              size: compact ? ShadButtonSize.regular : ShadButtonSize.sm,
              onPressed: () {
                onDismiss();
                widget.onTap!();
              },
              leading: const Icon(LucideIcons.externalLink, size: 13.5),
              child: const Text('查看来源'),
            ),
          ),
        ],
      ],
    );
  }

  void _openMobileSheet(BuildContext context, AgentCitationDescription meta) {
    showAgentAdaptiveSheet<void>(
      context: context,
      title: '引用来源',
      scrollable: true,
      builder: (sheetContext) => _buildPreviewContent(
        sheetContext,
        meta,
        onDismiss: () {
          if (sheetContext.mounted) Navigator.of(sheetContext).pop();
        },
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final compact = isCompactViewport(context);
    final meta = describeAgentCitationSource(widget.source);
    final highlighted = _hovered;

    final pill = AnimatedContainer(
      duration: KbMotion.fastOf(context),
      constraints: const BoxConstraints(minWidth: 18, minHeight: 18),
      height: 18,
      padding: const EdgeInsets.symmetric(horizontal: 5),
      decoration: BoxDecoration(
        color: highlighted ? kb.primary : kb.subtle,
        borderRadius: BorderRadius.circular(5),
        border: Border.all(color: highlighted ? kb.primary : kb.line, width: 1),
      ),
      child: Center(
        widthFactor: 1.0,
        heightFactor: 1.0,
        child: Text(
          '${widget.number}',
          style: kb
              .monoTextStyle(
                fontSize: 10.5,
                fontWeight: FontWeight.w600,
                height: 1.0,
                color: highlighted ? kb.onPrimary : kb.fg,
              )
              .copyWith(
                fontFeatures: const <FontFeature>[FontFeature.tabularFigures()],
              ),
        ),
      ),
    );

    final tapTarget = MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: () {
          if (compact) {
            _openMobileSheet(context, meta);
          } else {
            _popover.toggle();
          }
        },
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 2, vertical: 1),
          child: pill,
        ),
      ),
    );

    if (compact) {
      return Semantics(
        button: true,
        label: '引用 ${widget.number}：${meta.title}',
        child: tapTarget,
      );
    }

    return Semantics(
      button: true,
      label: '引用 ${widget.number}：${meta.title}',
      child: ShadPopover(
        controller: _popover,
        closeOnTapOutside: true,
        padding: const EdgeInsets.all(12),
        decoration: ShadDecoration(
          color: kb.surface,
          shadows: kb.shadowOverlay,
          border: ShadBorder.all(
            radius: kb.borderRadiusCard,
            color: kb.line,
            width: 1,
          ),
        ),
        popover: (popoverContext) => ConstrainedBox(
          constraints: const BoxConstraints(minWidth: 220, maxWidth: 310),
          child: _buildPreviewContent(
            popoverContext,
            meta,
            onDismiss: _popover.hide,
          ),
        ),
        child: Tooltip(
          message: meta.tooltipMessage,
          preferBelow: false,
          waitDuration: const Duration(milliseconds: 220),
          child: tapTarget,
        ),
      ),
    );
  }
}
