// Shares Flutter Material primitives with workspace widgets.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../../../ui/core/ui_core.dart';
import 'rich_block_schema.dart';
import 'rich_chart_painters.dart';
import 'rich_chart_views.dart';

/// Native-style chart renderer for `dontskb-chart` supporting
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

  void _selectIndex(int index) => setState(() => _activeIndex = index);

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
            KbSegmentedControl<bool>(
              value: _showTable,
              compact: true,
              fontSize: 11.5,
              selectedFontWeight: FontWeight.w600,
              options: const [
                KbSegmentedOption(value: false, label: '图表'),
                KbSegmentedOption(value: true, label: '数据表'),
              ],
              onChanged: (next) => setState(() => _showTable = next),
            ),
          ],
        ),
        const SizedBox(height: 12),
        if (_showTable)
          RichChartDataTable(data: data, formatValue: _formatValue)
        else ...<Widget>[
          switch (data.type) {
            RichChartType.horizontalBar => RichHorizontalBarsView(
              items: data.data!,
              activeIndex: _activeIndex,
              formatValue: _formatValue,
              onSelectIndex: _selectIndex,
            ),
            RichChartType.pie => RichPieChartView(
              items: data.data!,
              activeIndex: _activeIndex,
              formatValue: _formatValue,
              onSelectIndex: _selectIndex,
            ),
            RichChartType.bar => _buildColumnChart(context),
            RichChartType.line => _buildLineChart(context),
          },
          if (activeText != null) ...<Widget>[
            const SizedBox(height: 8),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
              decoration: BoxDecoration(
                color: kb.well,
                borderRadius: kb.borderRadiusRibbon,
              ),
              child: Text(
                activeText,
                style: kb
                    .uiTextStyle(fontSize: 12, color: kb.fg)
                    .copyWith(
                      fontFeatures: const [FontFeature.tabularFigures()],
                    ),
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

  ({List<String> categories, List<RichChartSeries> series}) _resolveAxisData() {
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
    return (categories: categories, series: series);
  }

  Widget _buildColumnChart(BuildContext context) {
    final kb = context.kb;
    final data = widget.data;
    final (:categories, :series) = _resolveAxisData();
    return _buildAxisChartFrame(
      context,
      categories: categories,
      series: series,
      painter: RichBarChartPainter(
        categories: categories,
        series: series,
        palette: richChartPaletteFor(kb),
        singleSeriesColored: !data.isMultiSeries,
        activeIndex: _activeIndex,
        gridColor: kb.hairline,
        labelColor: kb.fgMuted,
        highlightColor: kb.fg,
      ),
    );
  }

  Widget _buildLineChart(BuildContext context) {
    final kb = context.kb;
    final (:categories, :series) = _resolveAxisData();
    return _buildAxisChartFrame(
      context,
      categories: categories,
      series: series,
      painter: RichLineChartPainter(
        categories: categories,
        series: series,
        palette: richChartPaletteFor(kb),
        activeIndex: _activeIndex,
        gridColor: kb.hairline,
        surfaceColor: kb.readingSurfaceSolid,
      ),
    );
  }

  Widget _buildAxisChartFrame(
    BuildContext context, {
    required List<String> categories,
    required List<RichChartSeries> series,
    required CustomPainter painter,
  }) {
    final kb = context.kb;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        if (widget.data.isMultiSeries) _buildSeriesLegend(context, series),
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
                  _selectIndex(idx);
                },
                child: CustomPaint(
                  size: Size(constraints.maxWidth, 190),
                  painter: painter,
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
                  onTap: () => _selectIndex(i),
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
    final palette = richChartPaletteFor(kb);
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
                    color: palette[i % palette.length],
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
}
