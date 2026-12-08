// Shares Flutter Material primitives with workspace widgets.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../../ui/core/ui_core.dart';
import 'rich_block_schema.dart';

/// Responsive KPI grid renderer for `dontskb-metrics` using Native
/// tokens, container-width breakpoints, and equal-height rows.
class RichMetricsBlock extends StatelessWidget {
  const RichMetricsBlock({super.key, required this.data});

  final RichMetricsData data;

  static const double _twoColumnMinWidth = 460;
  static const double _threeColumnMinWidth = 720;
  static const double _fourColumnMinWidth = 960;

  static int resolvePreferredColumns(RichMetricsData data) {
    if (data.columns != null) return data.columns!;
    if (data.items.length <= 1) return 1;
    if (data.items.length == 2 || data.items.length == 4) return 2;
    return 3;
  }

  static int resolveColumnCount(double maxWidth, int preferredCols) {
    if (maxWidth < _twoColumnMinWidth) return 1;
    if (maxWidth < _threeColumnMinWidth) return preferredCols.clamp(1, 2);
    if (maxWidth < _fourColumnMinWidth) return preferredCols.clamp(1, 3);
    return preferredCols.clamp(1, 4);
  }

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
            final maxWidth = constraints.maxWidth.isFinite
                ? constraints.maxWidth
                : _threeColumnMinWidth;
            final preferredCols = resolvePreferredColumns(data);
            final colCount = resolveColumnCount(maxWidth, preferredCols);
            const spacing = 10.0;
            final cardWidth = (maxWidth - spacing * (colCount - 1)) / colCount;
            final rowCount = (data.items.length + colCount - 1) ~/ colCount;

            return Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                for (var rowIndex = 0; rowIndex < rowCount; rowIndex++) ...<Widget>[
                  if (rowIndex > 0) const SizedBox(height: spacing),
                  IntrinsicHeight(
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: <Widget>[
                        for (var colIndex = 0; colIndex < colCount; colIndex++) ...<Widget>[
                          if (colIndex > 0) const SizedBox(width: spacing),
                          Expanded(
                            child: rowIndex * colCount + colIndex < data.items.length
                                ? _MetricCard(
                                    item: data.items[rowIndex * colCount + colIndex],
                                    cardWidth: cardWidth,
                                  )
                                : const SizedBox.shrink(),
                          ),
                        ],
                      ],
                    ),
                  ),
                ],
              ],
            );
          },
        ),
      ],
    );
  }
}

class _MetricCard extends StatelessWidget {
  const _MetricCard({required this.item, required this.cardWidth});

  final RichMetricItem item;
  final double cardWidth;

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
    final valueFontSize = (12.0 + cardWidth * 0.032).clamp(18.0, 24.0);

    return Container(
      padding: const EdgeInsets.all(15),
      decoration: BoxDecoration(
        color: kb.well.withValues(alpha: 0.55),
        borderRadius: kb.borderRadiusTile,
        border: Border.all(color: kb.hairline, width: 0.5),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.max,
        children: <Widget>[
          Text(
            item.label,
            style: kb.uiTextStyle(
              fontSize: 12.5,
              fontWeight: FontWeight.w600,
              height: 1.4,
              color: kb.fgMuted,
            ),
          ),
          const SizedBox(height: 8),
          Text(
            item.valueText,
            style: kb
                .uiTextStyle(
                  fontSize: valueFontSize,
                  fontWeight: FontWeight.w600,
                  height: 1.2,
                  letterSpacing: -0.3,
                  color: kb.fg,
                )
                .copyWith(fontFeatures: const [FontFeature.tabularFigures()]),
          ),
          if (item.delta != null) ...<Widget>[
            const SizedBox(height: 8),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
              decoration: BoxDecoration(
                color: badgeBg,
                borderRadius: BorderRadius.circular(8),
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Padding(
                    padding: const EdgeInsets.only(top: 2.5),
                    child: Icon(icon, size: 11.5, color: badgeFg),
                  ),
                  const SizedBox(width: 4),
                  Flexible(
                    child: Text(
                      item.delta!,
                      style: kb
                          .uiTextStyle(
                            fontSize: 11.5,
                            fontWeight: FontWeight.w500,
                            height: 1.4,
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
            const Spacer(),
            const SizedBox(height: 8),
            Text(
              item.note!,
              style: kb.uiTextStyle(
                fontSize: 12,
                height: 1.5,
                color: kb.fgMuted,
              ),
            ),
          ],
        ],
      ),
    );
  }
}
