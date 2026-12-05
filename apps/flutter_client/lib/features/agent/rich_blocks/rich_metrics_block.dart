// Shares Flutter Material primitives with workspace widgets.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../../ui/core/ui_core.dart';
import 'rich_block_schema.dart';

/// Responsive KPI grid renderer for `dontskb-metrics` using Native
/// tokens and tabular numerals.
class RichMetricsBlock extends StatelessWidget {
  const RichMetricsBlock({super.key, required this.data});

  final RichMetricsData data;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        if (data.title != null || data.subtitle != null) ...<Widget>[
          if (data.title != null)
            Text(
              data.title!,
              style: kb.uiTextStyle(
                fontSize: 14,
                fontWeight: FontWeight.w600,
                color: kb.fg,
              ),
            ),
          if (data.subtitle != null)
            Padding(
              padding: const EdgeInsets.only(top: 2),
              child: Text(
                data.subtitle!,
                style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
              ),
            ),
          const SizedBox(height: 12),
        ],
        LayoutBuilder(
          builder: (context, constraints) {
            final maxWidth = constraints.maxWidth;
            final preferredCols =
                data.columns ??
                (data.items.length >= 4 ? 4 : data.items.length);
            final colCount = switch (maxWidth) {
              < 340 => 1,
              < 520 => preferredCols.clamp(1, 2),
              _ => preferredCols.clamp(1, 4),
            };
            const spacing = 10.0;
            final cardWidth = (maxWidth - spacing * (colCount - 1)) / colCount;

            return Wrap(
              spacing: spacing,
              runSpacing: spacing,
              children: <Widget>[
                for (final item in data.items)
                  SizedBox(
                    width: cardWidth,
                    child: _MetricCard(item: item),
                  ),
              ],
            );
          },
        ),
      ],
    );
  }
}

class _MetricCard extends StatelessWidget {
  const _MetricCard({required this.item});

  final RichMetricItem item;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final (badgeBg, badgeFg, icon) = switch (item.trend) {
      RichMetricTrend.up => (
        kb.successTint,
        kb.success,
        LucideIcons.trendingUp,
      ),
      RichMetricTrend.down => (
        kb.dangerTint,
        kb.danger,
        LucideIcons.trendingDown,
      ),
      RichMetricTrend.neutral ||
      null => (kb.subtle, kb.fgMuted, LucideIcons.minus),
    };

    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: kb.well.withValues(alpha: 0.55),
        borderRadius: kb.borderRadiusTile,
        border: Border.all(color: kb.hairline, width: 0.5),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          Text(
            item.label,
            style: kb.uiTextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w500,
              color: kb.fgMuted,
            ),
          ),
          const SizedBox(height: 6),
          Text(
            item.valueText,
            style: kb
                .uiTextStyle(
                  fontSize: 20,
                  fontWeight: FontWeight.w500,
                  height: 1.2,
                  color: kb.fg,
                )
                .copyWith(fontFeatures: const [FontFeature.tabularFigures()]),
          ),
          if (item.delta != null) ...<Widget>[
            const SizedBox(height: 6),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2.5),
              decoration: BoxDecoration(
                color: badgeBg,
                borderRadius: kb.borderRadiusFull,
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  Icon(icon, size: 11.5, color: badgeFg),
                  const SizedBox(width: 4),
                  Flexible(
                    child: Text(
                      item.delta!,
                      style: kb
                          .uiTextStyle(
                            fontSize: 11,
                            fontWeight: FontWeight.w500,
                            color: badgeFg,
                          )
                          .copyWith(
                            fontFeatures: const [FontFeature.tabularFigures()],
                          ),
                    ),
                  ),
                ],
              ),
            ),
          ],
          if (item.note != null) ...<Widget>[
            const SizedBox(height: 6),
            Text(
              item.note!,
              style: kb.uiTextStyle(
                fontSize: 11.5,
                height: 1.45,
                color: kb.fgMuted,
              ),
            ),
          ],
        ],
      ),
    );
  }
}
