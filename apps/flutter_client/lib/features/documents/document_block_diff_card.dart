// Shares Flutter Material primitives with document diff surfaces.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../../ui/core/ui_core.dart';
import 'document_version_comparison.dart';

/// Shared block-level diff line card used in both proposal diff review and
/// document version history.
class DocumentDiffBlockLine extends StatelessWidget {
  const DocumentDiffBlockLine({
    super.key,
    required this.text,
    required this.bg,
    required this.accent,
    this.marker,
    this.label,
    this.strike = false,
    this.borderRadius,
    this.padding = const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
  });

  final String text;
  final Color bg;
  final Color accent;
  final String? marker;
  final String? label;
  final bool strike;
  final BorderRadiusGeometry? borderRadius;
  final EdgeInsetsGeometry padding;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final displayStyle = kb
        .uiTextStyle(fontSize: 13, height: 1.55, color: kb.fg)
        .copyWith(
          decoration: strike ? TextDecoration.lineThrough : null,
          decorationColor: accent,
        );

    return Container(
      width: double.infinity,
      decoration: BoxDecoration(
        color: bg,
        borderRadius: borderRadius ?? kb.borderRadiusRibbon,
        border: Border(left: BorderSide(color: accent, width: 3)),
      ),
      padding: padding,
      child: label != null
          ? Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Text(
                  label!,
                  style: kb.uiTextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w500,
                    color: accent,
                  ),
                ),
                const SizedBox(height: 3),
                SelectableText(text.isEmpty ? '空块' : text, style: displayStyle),
              ],
            )
          : Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                if (marker != null) ...<Widget>[
                  SizedBox(
                    width: 14,
                    child: Text(
                      marker!,
                      style: kb.monoTextStyle(
                        fontSize: 12.5,
                        fontWeight: FontWeight.w700,
                        height: 1.55,
                        color: accent,
                      ),
                    ),
                  ),
                  const SizedBox(width: 4),
                ],
                Expanded(child: SelectableText(text, style: displayStyle)),
              ],
            ),
    );
  }
}

/// Shared block change diff card rendering a [VersionBlockChange] with its
/// status pill, optional position summary, before/after blocks, and optional
/// rich structure footer.
class DocumentBlockDiffCard extends StatelessWidget {
  const DocumentBlockDiffCard({
    super.key,
    required this.change,
    this.badgeLabel,
    this.badgeTone,
    this.positionsLabel,
    this.beforeLabel,
    this.afterLabel,
    this.beforeMarker = '-',
    this.afterMarker = '+',
    this.strikeModifiedBefore = true,
    this.framed = true,
    this.margin = const EdgeInsets.only(bottom: 10),
    this.footer,
  });

  final VersionBlockChange change;
  final String? badgeLabel;
  final KbStatusTone? badgeTone;
  final String? positionsLabel;
  final String? beforeLabel;
  final String? afterLabel;
  final String? beforeMarker;
  final String? afterMarker;
  final bool strikeModifiedBefore;
  final bool framed;
  final EdgeInsetsGeometry margin;
  final Widget? footer;

  static KbStatusTone defaultToneFor(String kind) {
    if (kind.contains('删') || kind.contains('移除')) return KbStatusTone.danger;
    if (kind.contains('增')) return KbStatusTone.success;
    if (kind == '修改') return KbStatusTone.warning;
    return KbStatusTone.primary;
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final tone = badgeTone ?? defaultToneFor(change.kind);
    final label = badgeLabel ?? change.kind;
    final content = Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Row(
          children: <Widget>[
            KbStatusPill(label: label, tone: tone),
            if (positionsLabel != null &&
                positionsLabel!.isNotEmpty) ...<Widget>[
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  positionsLabel!,
                  style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
                ),
              ),
            ],
          ],
        ),
        if (change.before case final node?) ...<Widget>[
          SizedBox(height: framed ? 8 : 6),
          DocumentDiffBlockLine(
            label: beforeLabel,
            marker: beforeLabel == null ? beforeMarker : null,
            text: versionBlockText(node),
            bg: kb.dangerTint,
            accent: kb.danger,
            strike: strikeModifiedBefore || change.kind == '移除',
            borderRadius: kb.borderRadiusRibbon,
            padding: framed
                ? const EdgeInsets.symmetric(horizontal: 10, vertical: 8)
                : const EdgeInsets.fromLTRB(12, 8, 12, 9),
          ),
        ],
        if (change.after case final node?) ...<Widget>[
          const SizedBox(height: 6),
          DocumentDiffBlockLine(
            label: afterLabel,
            marker: afterLabel == null ? afterMarker : null,
            text: versionBlockText(node),
            bg: kb.successTint,
            accent: kb.success,
            borderRadius: kb.borderRadiusRibbon,
            padding: framed
                ? const EdgeInsets.symmetric(horizontal: 10, vertical: 8)
                : const EdgeInsets.fromLTRB(12, 8, 12, 9),
          ),
        ],
        ?footer,
      ],
    );

    if (!framed) {
      return Padding(padding: margin, child: content);
    }
    return Container(
      margin: margin,
      decoration: BoxDecoration(
        color: kb.well.withValues(alpha: 0.55),
        borderRadius: kb.borderRadiusTile,
        border: Border.all(color: kb.hairline, width: 0.5),
      ),
      padding: const EdgeInsets.all(14),
      child: content,
    );
  }
}
