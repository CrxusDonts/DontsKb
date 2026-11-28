import 'dart:math' as math;

// Shares Flutter Material primitives with workspace widgets.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../../../ui/core/ui_core.dart';
import 'rich_block_schema.dart';

const List<Color> _chartPalette = <Color>[
  Color(0xFFC4573A),
  Color(0xFF3B6EA5),
  Color(0xFF2C6E49),
  Color(0xFFB35C0E),
  Color(0xFF7945A0),
  Color(0xFF66635C),
];

/// Warm Editorial native chart renderer for `dontskb-chart` supporting
/// vertical bars, horizontal bars, line series, donut pie, and a data table toggle.
class RichChartBlock extends StatefulWidget {
  const RichChartBlock({super.key, required this.data});

  final RichChartData data;

  @override
  State<RichChartBlock> createState() => _RichChartBlockState();
}

class _RichChartBlockState extends State<RichChartBlock> {
  bool _showTable = false;
  int? _activeIndex;

  String _formatValue(double value) {
    final unit = widget.data.unit;
    final formatted = formatRichNumber(value);
    return unit == null ? formatted : '$formatted $unit';
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final data = widget.data;
    final activeText = _resolveActiveReadout();

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        Wrap(
          alignment: WrapAlignment.spaceBetween,
          crossAxisAlignment: WrapCrossAlignment.center,
          spacing: 8,
          runSpacing: 6,
          children: <Widget>[
            Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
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
              ],
            ),
            Container(
              padding: const EdgeInsets.all(2),
              decoration: BoxDecoration(
                color: kb.sidebar,
                borderRadius: kb.borderRadiusMenuItem,
                border: Border.all(color: kb.line),
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  _SubTabButton(
                    label: '图表',
                    selected: !_showTable,
                    onTap: () => setState(() => _showTable = false),
                  ),
                  _SubTabButton(
                    label: '数据表',
                    selected: _showTable,
                    onTap: () => setState(() => _showTable = true),
                  ),
                ],
              ),
            ),
          ],
        ),
        const SizedBox(height: 12),
        if (_showTable)
          _buildDataTable(context)
        else ...<Widget>[
          switch (data.type) {
            RichChartType.horizontalBar => _buildHorizontalBars(context),
            RichChartType.pie => _buildPie(context),
            RichChartType.bar => _buildColumnChart(context),
            RichChartType.line => _buildLineChart(context),
          },
          if (activeText != null) ...<Widget>[
            const SizedBox(height: 8),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
              decoration: BoxDecoration(
                color: kb.subtle,
                borderRadius: kb.borderRadiusMenuItem,
              ),
              child: Text(
                activeText,
                style: kb.uiTextStyle(fontSize: 12, color: kb.fg),
              ),
            ),
          ],
        ],
      ],
    );
  }

  String? _resolveActiveReadout() {
    final index = _activeIndex;
    if (index == null) return null;
    final data = widget.data;
    if (data.data case final items?) {
      if (index < 0 || index >= items.length) return null;
      final item = items[index];
      final base = '${item.label}：${_formatValue(item.value)}';
      return item.note == null ? base : '$base · ${item.note}';
    }
    if (data.categories case final cats? when data.series != null) {
      if (index < 0 || index >= cats.length) return null;
      final parts = <String>[
        for (final s in data.series!)
          '${s.name} ${_formatValue(s.values[index])}',
      ];
      return '${cats[index]} · ${parts.join(' / ')}';
    }
    return null;
  }

  Widget _buildHorizontalBars(BuildContext context) {
    final kb = context.kb;
    final items = widget.data.data!;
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
              onTap: () => setState(() => _activeIndex = i),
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
                              fontWeight: _activeIndex == i
                                  ? FontWeight.w600
                                  : FontWeight.w400,
                              color: kb.fg,
                            ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Text(
                          _formatValue(items[i].value),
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
                            ColoredBox(color: kb.subtle),
                            FractionallySizedBox(
                              alignment: Alignment.centerLeft,
                              widthFactor: (items[i].value.abs() / maxAbs)
                                  .clamp(0.02, 1.0),
                              child: ColoredBox(
                                color: _chartPalette[i % _chartPalette.length]
                                    .withValues(
                                      alpha: items[i].value < 0 ? 0.55 : 0.9,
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

  Widget _buildPie(BuildContext context) {
    final kb = context.kb;
    final items = widget.data.data!;
    final total = items.fold<double>(0.0, (sum, item) => sum + item.value);

    return LayoutBuilder(
      builder: (context, constraints) {
        final compact = constraints.maxWidth < 360;
        final donut = SizedBox(
          width: 148,
          height: 148,
          child: CustomPaint(
            painter: _PieChartPainter(
              items: items,
              total: total,
              surfaceColor: kb.surface,
              activeIndex: _activeIndex,
            ),
          ),
        );
        final legend = Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            for (var i = 0; i < items.length; i++)
              InkWell(
                borderRadius: kb.borderRadiusMenuItem,
                onTap: () => setState(() => _activeIndex = i),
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
                          color: _chartPalette[i % _chartPalette.length],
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
                            fontWeight: _activeIndex == i
                                ? FontWeight.w600
                                : FontWeight.w400,
                            color: kb.fg,
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Text(
                        '${((items[i].value / total) * 100).toStringAsFixed(1)}% (${_formatValue(items[i].value)})',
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

  Widget _buildColumnChart(BuildContext context) {
    final kb = context.kb;
    final data = widget.data;
    final categories = data.isMultiSeries
        ? data.categories!
        : data.data!.map((d) => d.label).toList();
    final series = data.isMultiSeries
        ? data.series!
        : <RichChartSeries>[
            RichChartSeries(
              name: data.title ?? '数值',
              values: data.data!.map((d) => d.value).toList(),
            ),
          ];

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        if (data.isMultiSeries) _buildSeriesLegend(context, series),
        SizedBox(
          height: 190,
          child: LayoutBuilder(
            builder: (context, constraints) {
              return GestureDetector(
                behavior: HitTestBehavior.opaque,
                onTapDown: (details) {
                  final bandWidth = constraints.maxWidth / categories.length;
                  final idx = (details.localPosition.dx / bandWidth)
                      .floor()
                      .clamp(0, categories.length - 1);
                  setState(() => _activeIndex = idx);
                },
                child: CustomPaint(
                  size: Size(constraints.maxWidth, 190),
                  painter: _BarChartPainter(
                    categories: categories,
                    series: series,
                    singleSeriesColored: !data.isMultiSeries,
                    activeIndex: _activeIndex,
                    gridColor: kb.line,
                    labelColor: kb.fgMuted,
                    highlightColor: kb.fg,
                  ),
                ),
              );
            },
          ),
        ),
        const SizedBox(height: 6),
        Row(
          children: <Widget>[
            for (var i = 0; i < categories.length; i++)
              Expanded(
                child: InkWell(
                  borderRadius: kb.borderRadiusMenuItem,
                  onTap: () => setState(() => _activeIndex = i),
                  child: Text(
                    categories[i],
                    textAlign: TextAlign.center,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: kb.uiTextStyle(
                      fontSize: 11,
                      fontWeight: _activeIndex == i
                          ? FontWeight.w600
                          : FontWeight.w400,
                      color: _activeIndex == i ? kb.fg : kb.fgMuted,
                    ),
                  ),
                ),
              ),
          ],
        ),
      ],
    );
  }

  Widget _buildLineChart(BuildContext context) {
    final kb = context.kb;
    final data = widget.data;
    final categories = data.isMultiSeries
        ? data.categories!
        : data.data!.map((d) => d.label).toList();
    final series = data.isMultiSeries
        ? data.series!
        : <RichChartSeries>[
            RichChartSeries(
              name: data.title ?? '数值',
              values: data.data!.map((d) => d.value).toList(),
            ),
          ];

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        if (data.isMultiSeries) _buildSeriesLegend(context, series),
        SizedBox(
          height: 190,
          child: LayoutBuilder(
            builder: (context, constraints) {
              return GestureDetector(
                behavior: HitTestBehavior.opaque,
                onTapDown: (details) {
                  final bandWidth = constraints.maxWidth / categories.length;
                  final idx = (details.localPosition.dx / bandWidth)
                      .floor()
                      .clamp(0, categories.length - 1);
                  setState(() => _activeIndex = idx);
                },
                child: CustomPaint(
                  size: Size(constraints.maxWidth, 190),
                  painter: _LineChartPainter(
                    categories: categories,
                    series: series,
                    activeIndex: _activeIndex,
                    gridColor: kb.line,
                    surfaceColor: kb.surface,
                  ),
                ),
              );
            },
          ),
        ),
        const SizedBox(height: 6),
        Row(
          children: <Widget>[
            for (var i = 0; i < categories.length; i++)
              Expanded(
                child: InkWell(
                  borderRadius: kb.borderRadiusMenuItem,
                  onTap: () => setState(() => _activeIndex = i),
                  child: Text(
                    categories[i],
                    textAlign: TextAlign.center,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: kb.uiTextStyle(
                      fontSize: 11,
                      fontWeight: _activeIndex == i
                          ? FontWeight.w600
                          : FontWeight.w400,
                      color: _activeIndex == i ? kb.fg : kb.fgMuted,
                    ),
                  ),
                ),
              ),
          ],
        ),
      ],
    );
  }

  Widget _buildSeriesLegend(
    BuildContext context,
    List<RichChartSeries> series,
  ) {
    final kb = context.kb;
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Wrap(
        spacing: 12,
        runSpacing: 6,
        children: <Widget>[
          for (var i = 0; i < series.length; i++)
            Row(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                Container(
                  width: 9,
                  height: 9,
                  decoration: BoxDecoration(
                    color: _chartPalette[i % _chartPalette.length],
                    borderRadius: BorderRadius.circular(2.5),
                  ),
                ),
                const SizedBox(width: 5),
                Text(
                  series[i].name,
                  style: kb.uiTextStyle(fontSize: 11.5, color: kb.fgMuted),
                ),
              ],
            ),
        ],
      ),
    );
  }

  Widget _buildDataTable(BuildContext context) {
    final kb = context.kb;
    final data = widget.data;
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
            _formatValue(item.value),
            if (hasNotes) item.note ?? '',
          ]
      else
        for (var i = 0; i < data.categories!.length; i++)
          <String>[
            data.categories![i],
            for (final s in data.series!) _formatValue(s.values[i]),
          ],
    ];

    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      child: Container(
        decoration: BoxDecoration(
          border: Border.all(color: kb.line),
          borderRadius: kb.borderRadiusControl,
        ),
        clipBehavior: Clip.antiAlias,
        child: DataTable(
          headingRowHeight: 34,
          dataRowMinHeight: 34,
          dataRowMaxHeight: 44,
          horizontalMargin: 12,
          columnSpacing: 18,
          headingRowColor: WidgetStatePropertyAll(kb.sidebar),
          dividerThickness: 0.7,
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
                        style: kb.uiTextStyle(fontSize: 12.5, color: kb.fg),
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

class _SubTabButton extends StatelessWidget {
  const _SubTabButton({
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
        decoration: BoxDecoration(
          color: selected ? kb.surface : Colors.transparent,
          borderRadius: BorderRadius.circular(6),
          boxShadow: selected ? kb.shadowCard : null,
        ),
        child: Text(
          label,
          style: kb.uiTextStyle(
            fontSize: 11.5,
            fontWeight: selected ? FontWeight.w600 : FontWeight.w400,
            color: selected ? kb.fg : kb.fgMuted,
          ),
        ),
      ),
    );
  }
}

class _BarChartPainter extends CustomPainter {
  _BarChartPainter({
    required this.categories,
    required this.series,
    required this.singleSeriesColored,
    required this.activeIndex,
    required this.gridColor,
    required this.labelColor,
    required this.highlightColor,
  });

  final List<String> categories;
  final List<RichChartSeries> series;
  final bool singleSeriesColored;
  final int? activeIndex;
  final Color gridColor;
  final Color labelColor;
  final Color highlightColor;

  @override
  void paint(Canvas canvas, Size size) {
    const topPad = 14.0;
    const bottomPad = 8.0;
    final chartHeight = size.height - topPad - bottomPad;
    if (chartHeight <= 0 || categories.isEmpty) return;

    var minVal = 0.0;
    var maxVal = 0.0;
    for (final s in series) {
      for (final v in s.values) {
        if (v < minVal) minVal = v;
        if (v > maxVal) maxVal = v;
      }
    }
    if ((maxVal - minVal).abs() < 1e-9) {
      maxVal = minVal + 1;
    }
    final range = maxVal - minVal;
    final zeroY = topPad + ((maxVal - 0.0) / range) * chartHeight;

    final gridPaint = Paint()
      ..color = gridColor
      ..strokeWidth = 1;
    for (var i = 0; i <= 3; i++) {
      final y = topPad + (chartHeight * i) / 3;
      canvas.drawLine(Offset(0, y), Offset(size.width, y), gridPaint);
    }

    final bandWidth = size.width / categories.length;
    final innerBand = bandWidth * 0.72;
    final barGap = series.length > 1 ? 3.0 : 0.0;
    final barWidth =
        ((innerBand - barGap * (series.length - 1)) / series.length).clamp(
          4.0,
          44.0,
        );
    final groupWidth = barWidth * series.length + barGap * (series.length - 1);

    for (var c = 0; c < categories.length; c++) {
      final startX = c * bandWidth + (bandWidth - groupWidth) / 2;
      for (var s = 0; s < series.length; s++) {
        final v = series[s].values[c];
        final y = topPad + ((maxVal - v) / range) * chartHeight;
        final top = math.min(y, zeroY);
        final height = math.max(2.0, (y - zeroY).abs());
        final color = singleSeriesColored
            ? _chartPalette[c % _chartPalette.length]
            : _chartPalette[s % _chartPalette.length];
        final isActive = activeIndex == c;
        final paint = Paint()
          ..color = color.withValues(
            alpha: activeIndex == null || isActive ? 0.92 : 0.45,
          );
        final rect = RRect.fromRectAndRadius(
          Rect.fromLTWH(
            startX + s * (barWidth + barGap),
            top,
            barWidth,
            height,
          ),
          const Radius.circular(4),
        );
        canvas.drawRRect(rect, paint);
      }
    }
  }

  @override
  bool shouldRepaint(covariant _BarChartPainter oldDelegate) =>
      oldDelegate.activeIndex != activeIndex ||
      oldDelegate.series != series ||
      oldDelegate.categories != categories;
}

class _LineChartPainter extends CustomPainter {
  _LineChartPainter({
    required this.categories,
    required this.series,
    required this.activeIndex,
    required this.gridColor,
    required this.surfaceColor,
  });

  final List<String> categories;
  final List<RichChartSeries> series;
  final int? activeIndex;
  final Color gridColor;
  final Color surfaceColor;

  @override
  void paint(Canvas canvas, Size size) {
    const topPad = 14.0;
    const bottomPad = 12.0;
    final chartHeight = size.height - topPad - bottomPad;
    if (chartHeight <= 0 || categories.isEmpty) return;

    var minVal = double.infinity;
    var maxVal = double.negativeInfinity;
    for (final s in series) {
      for (final v in s.values) {
        if (v < minVal) minVal = v;
        if (v > maxVal) maxVal = v;
      }
    }
    if (!minVal.isFinite || !maxVal.isFinite) return;
    if ((maxVal - minVal).abs() < 1e-9) {
      minVal -= 1;
      maxVal += 1;
    } else {
      final pad = (maxVal - minVal) * 0.1;
      minVal -= pad;
      maxVal += pad;
    }
    final range = maxVal - minVal;

    final gridPaint = Paint()
      ..color = gridColor
      ..strokeWidth = 1;
    for (var i = 0; i <= 3; i++) {
      final y = topPad + (chartHeight * i) / 3;
      canvas.drawLine(Offset(0, y), Offset(size.width, y), gridPaint);
    }

    final bandWidth = size.width / categories.length;
    Offset pointAt(int c, double v) {
      final x = c * bandWidth + bandWidth / 2;
      final y = topPad + ((maxVal - v) / range) * chartHeight;
      return Offset(x, y);
    }

    for (var s = 0; s < series.length; s++) {
      final color = _chartPalette[s % _chartPalette.length];
      final linePaint = Paint()
        ..color = color
        ..strokeWidth = 2.2
        ..style = PaintingStyle.stroke
        ..strokeCap = StrokeCap.round
        ..strokeJoin = StrokeJoin.round;

      final path = Path();
      final points = <Offset>[
        for (var c = 0; c < categories.length; c++)
          pointAt(c, series[s].values[c]),
      ];
      for (var c = 0; c < points.length; c++) {
        if (c == 0) {
          path.moveTo(points[c].dx, points[c].dy);
        } else {
          path.lineTo(points[c].dx, points[c].dy);
        }
      }
      canvas.drawPath(path, linePaint);

      for (var c = 0; c < points.length; c++) {
        final isActive = activeIndex == c;
        canvas.drawCircle(
          points[c],
          isActive ? 5.0 : 3.5,
          Paint()..color = surfaceColor,
        );
        canvas.drawCircle(
          points[c],
          isActive ? 4.0 : 2.6,
          Paint()..color = color,
        );
      }
    }
  }

  @override
  bool shouldRepaint(covariant _LineChartPainter oldDelegate) =>
      oldDelegate.activeIndex != activeIndex ||
      oldDelegate.series != series ||
      oldDelegate.categories != categories;
}

class _PieChartPainter extends CustomPainter {
  _PieChartPainter({
    required this.items,
    required this.total,
    required this.surfaceColor,
    required this.activeIndex,
  });

  final List<RichChartDatum> items;
  final double total;
  final Color surfaceColor;
  final int? activeIndex;

  @override
  void paint(Canvas canvas, Size size) {
    if (total <= 0) return;
    final center = Offset(size.width / 2, size.height / 2);
    final outerRadius = math.min(size.width, size.height) / 2 - 4;
    final strokeWidth = outerRadius * 0.42;
    final arcRect = Rect.fromCircle(
      center: center,
      radius: outerRadius - strokeWidth / 2,
    );

    var startAngle = -math.pi / 2;
    for (var i = 0; i < items.length; i++) {
      final sweep = (items[i].value / total) * math.pi * 2;
      final isActive = activeIndex == i;
      final paint = Paint()
        ..color = _chartPalette[i % _chartPalette.length].withValues(
          alpha: activeIndex == null || isActive ? 0.95 : 0.48,
        )
        ..style = PaintingStyle.stroke
        ..strokeWidth = isActive ? strokeWidth + 3 : strokeWidth
        ..strokeCap = StrokeCap.butt;
      canvas.drawArc(arcRect, startAngle, sweep, false, paint);
      startAngle += sweep;
    }

    canvas.drawCircle(
      center,
      outerRadius - strokeWidth,
      Paint()..color = surfaceColor,
    );
  }

  @override
  bool shouldRepaint(covariant _PieChartPainter oldDelegate) =>
      oldDelegate.activeIndex != activeIndex || oldDelegate.items != items;
}
