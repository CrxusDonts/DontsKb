// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../ui/core/ui_core.dart';
import 'agent_citation_sources.dart';
import 'agent_ui_kit.dart' show showAgentAdaptiveSheet;

export 'agent_citation_markdown.dart';
export 'agent_citation_sources.dart';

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
              decoration: BoxDecoration(
                color: kb.well,
                borderRadius: kb.borderRadiusRibbon,
              ),
              child: Center(
                widthFactor: 1,
                heightFactor: 1,
                child: Text(
                  '${widget.number}',
                  style: kb.monoTextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w600,
                    color: kb.fg,
                  ),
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
        padding: const EdgeInsets.all(14),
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
