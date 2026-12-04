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
      constraints: BoxConstraints(
        minWidth: compact ? 24 : 18,
        minHeight: compact ? 22 : 18,
      ),
      height: compact ? 22 : 18,
      padding: EdgeInsets.symmetric(horizontal: compact ? 6 : 4.5),
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: highlighted ? kb.primary : kb.subtle,
        borderRadius: BorderRadius.circular(5),
        border: Border.all(color: highlighted ? kb.primary : kb.line, width: 1),
      ),
      child: Text(
        '${widget.number}',
        style: kb
            .monoTextStyle(
              fontSize: compact ? 11.5 : 10.5,
              fontWeight: FontWeight.w600,
              height: 1.0,
              color: highlighted ? kb.onPrimary : kb.fg,
            )
            .copyWith(
              fontFeatures: const <FontFeature>[FontFeature.tabularFigures()],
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
          padding: EdgeInsets.symmetric(
            horizontal: compact ? 5 : 2,
            vertical: compact ? 6 : 2,
          ),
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
