import 'dart:math' as math;

// Shares Flutter Material primitives with workspace widgets.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../../../ui/core/ui_core.dart';
import 'rich_block_schema.dart';
import 'rich_chart_painters.dart';

class RichHorizontalBarsView extends StatelessWidget {
  const RichHorizontalBarsView({
    super.key,
    required this.items,
    required this.activeIndex,
    required this.formatValue,
    required this.onSelectIndex,
  });

  final List<RichChartDatum> items;
  final int? activeIndex;
  final String Function(double value) formatValue;
  final ValueChanged<int> onSelectIndex;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final palette = richChartPaletteFor(kb);
    final maxAbs = items.fold<double>(
      1.0,
      (acc, item) => math.max(acc, item.value.abs()),
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        for (var i = 0; i < items.length; i++)
          Padding(
            padding: EdgeInsets.only(bottom: i == items.length - 1 ? 0 : 10),
            child: InkWell(
              borderRadius: kb.borderRadiusMenuItem,
              onTap: () => onSelectIndex(i),
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 2),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: <Widget>[
                    Row(
                      children: <Widget>[
                        Expanded(
                          child: Text(
                            items[i].label,
                            style: kb.uiTextStyle(
                              fontSize: 12.5,
                              fontWeight: activeIndex == i
                                  ? FontWeight.w600
                                  : FontWeight.w400,
                              color: kb.fg,
                            ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Text(
                          formatValue(items[i].value),
                          style: kb
                              .uiTextStyle(
                                fontSize: 12.5,
                                fontWeight: FontWeight.w600,
                                color: kb.fg,
                              )
                              .copyWith(
                                fontFeatures: const [
                                  FontFeature.tabularFigures(),
                                ],
                              ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 5),
                    ClipRRect(
                      borderRadius: BorderRadius.circular(4),
                      child: SizedBox(
                        height: 8,
                        child: Stack(
                          fit: StackFit.expand,
                          children: <Widget>[
                            ColoredBox(color: kb.well),
                            FractionallySizedBox(
                              alignment: Alignment.centerLeft,
                              widthFactor: (items[i].value.abs() / maxAbs)
                                  .clamp(0.02, 1.0),
                              child: ColoredBox(
                                color: palette[i % palette.length].withValues(
                                  alpha: items[i].value < 0 ? 0.55 : 0.92,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                    if (items[i].note != null)
                      Padding(
                        padding: const EdgeInsets.only(top: 3),
                        child: Text(
                          items[i].note!,
                          style: kb.uiTextStyle(
                            fontSize: 11.5,
                            color: kb.fgMuted,
                          ),
                        ),
                      ),
                  ],
                ),
              ),
            ),
          ),
      ],
    );
  }
}

class RichPieChartView extends StatelessWidget {
  const RichPieChartView({
    super.key,
    required this.items,
    required this.activeIndex,
    required this.formatValue,
    required this.onSelectIndex,
  });

  final List<RichChartDatum> items;
  final int? activeIndex;
  final String Function(double value) formatValue;
  final ValueChanged<int> onSelectIndex;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final palette = richChartPaletteFor(kb);
    final total = items.fold<double>(0.0, (sum, item) => sum + item.value);

    return LayoutBuilder(
      builder: (context, constraints) {
        final compact = constraints.maxWidth < 360;
        final donut = SizedBox(
          width: 148,
          height: 148,
          child: CustomPaint(
            painter: RichPieChartPainter(
              items: items,
              total: total,
              palette: palette,
              surfaceColor: kb.readingSurfaceSolid,
              activeIndex: activeIndex,
            ),
          ),
        );
        final legend = Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            for (var i = 0; i < items.length; i++)
              InkWell(
                borderRadius: kb.borderRadiusRibbon,
                onTap: () => onSelectIndex(i),
                child: Padding(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 6,
                    vertical: 4,
                  ),
                  child: Row(
                    children: <Widget>[
                      Container(
                        width: 9,
                        height: 9,
                        decoration: BoxDecoration(
                          color: palette[i % palette.length],
                          shape: BoxShape.circle,
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          items[i].label,
                          overflow: TextOverflow.ellipsis,
                          style: kb.uiTextStyle(
                            fontSize: 12.5,
                            fontWeight: activeIndex == i
                                ? FontWeight.w600
                                : FontWeight.w400,
                            color: kb.fg,
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Text(
                        '${((items[i].value / total) * 100).toStringAsFixed(1)}% (${formatValue(items[i].value)})',
                        style: kb
                            .uiTextStyle(fontSize: 12, color: kb.fgMuted)
                            .copyWith(
                              fontFeatures: const [
                                FontFeature.tabularFigures(),
                              ],
                            ),
                      ),
                    ],
                  ),
                ),
              ),
          ],
        );

        if (compact) {
          return Column(
            crossAxisAlignment: CrossAxisAlignment.center,
            children: <Widget>[donut, const SizedBox(height: 12), legend],
          );
        }
        return Row(
          crossAxisAlignment: CrossAxisAlignment.center,
          children: <Widget>[
            donut,
            const SizedBox(width: 16),
            Expanded(child: legend),
          ],
        );
      },
    );
  }
}

class RichChartDataTable extends StatelessWidget {
  const RichChartDataTable({
    super.key,
    required this.data,
    required this.formatValue,
  });

  final RichChartData data;
  final String Function(double value) formatValue;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final hasNotes =
        data.data != null && data.data!.any((item) => item.note != null);
    final headers = <String>[
      '项目',
      if (data.isMultiSeries)
        for (final s in data.series!) s.name
      else
        data.unit != null ? '数值 (${data.unit})' : '数值',
      if (hasNotes) '说明',
    ];
    final rows = <List<String>>[
      if (data.data case final items?)
        for (final item in items)
          <String>[
            item.label,
            formatValue(item.value),
            if (hasNotes) item.note ?? '',
          ]
      else
        for (var i = 0; i < data.categories!.length; i++)
          <String>[
            data.categories![i],
            for (final s in data.series!) formatValue(s.values[i]),
          ],
    ];

    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      child: Container(
        decoration: BoxDecoration(
          border: Border.all(color: kb.hairline, width: 0.5),
          borderRadius: kb.borderRadiusTile,
        ),
        clipBehavior: Clip.antiAlias,
        child: DataTable(
          headingRowHeight: 34,
          dataRowMinHeight: 34,
          dataRowMaxHeight: 44,
          horizontalMargin: 12,
          columnSpacing: 18,
          headingRowColor: WidgetStatePropertyAll(kb.well),
          dividerThickness: 0.5,
          columns: <DataColumn>[
            for (final header in headers)
              DataColumn(
                label: Text(
                  header,
                  style: kb.uiTextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                    color: kb.fg,
                  ),
                ),
              ),
          ],
          rows: <DataRow>[
            for (final row in rows)
              DataRow(
                cells: <DataCell>[
                  for (final cell in row)
                    DataCell(
                      Text(
                        cell,
                        style: kb
                            .uiTextStyle(fontSize: 12.5, color: kb.fg)
                            .copyWith(
                              fontFeatures: const [
                                FontFeature.tabularFigures(),
                              ],
                            ),
                      ),
                    ),
                ],
              ),
          ],
        ),
      ),
    );
  }
}
