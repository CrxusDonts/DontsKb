import 'dart:math' as math;

// Shares Flutter Material primitives with workspace widgets.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../../../ui/core/ui_core.dart';
import 'rich_block_schema.dart';

List<Color> richChartPaletteFor(KbTokens kb) => <Color>[
  kb.amber,
  kb.ink,
  kb.ink2,
  kb.glow,
  kb.ink3,
  kb.amber.withValues(alpha: 0.55),
];

class RichBarChartPainter extends CustomPainter {
  RichBarChartPainter({
    required this.categories,
    required this.series,
    required this.palette,
    required this.singleSeriesColored,
    required this.activeIndex,
    required this.gridColor,
    required this.labelColor,
    required this.highlightColor,
  });

  final List<String> categories;
  final List<RichChartSeries> series;
  final List<Color> palette;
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
      ..strokeWidth = 0.5;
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
            ? palette[c % palette.length]
            : palette[s % palette.length];
        final isActive = activeIndex == c;
        final paint = Paint()
          ..color = color.withValues(
            alpha: activeIndex == null || isActive ? 0.92 : 0.45,
          );
        const capRadius = Radius.circular(6);
        final rect = v >= 0
            ? RRect.fromRectAndCorners(
                Rect.fromLTWH(
                  startX + s * (barWidth + barGap),
                  top,
                  barWidth,
                  height,
                ),
                topLeft: capRadius,
                topRight: capRadius,
              )
            : RRect.fromRectAndCorners(
                Rect.fromLTWH(
                  startX + s * (barWidth + barGap),
                  top,
                  barWidth,
                  height,
                ),
                bottomLeft: capRadius,
                bottomRight: capRadius,
              );
        canvas.drawRRect(rect, paint);
      }
    }
  }

  @override
  bool shouldRepaint(covariant RichBarChartPainter oldDelegate) =>
      oldDelegate.activeIndex != activeIndex ||
      oldDelegate.series != series ||
      oldDelegate.categories != categories ||
      oldDelegate.palette != palette ||
      oldDelegate.gridColor != gridColor;
}

class RichLineChartPainter extends CustomPainter {
  RichLineChartPainter({
    required this.categories,
    required this.series,
    required this.palette,
    required this.activeIndex,
    required this.gridColor,
    required this.surfaceColor,
  });

  final List<String> categories;
  final List<RichChartSeries> series;
  final List<Color> palette;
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
      ..strokeWidth = 0.5;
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
      final color = palette[s % palette.length];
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
        if (isActive) {
          canvas.drawCircle(
            points[c],
            8.0,
            Paint()..color = color.withValues(alpha: 0.22),
          );
        }
        canvas.drawCircle(
          points[c],
          isActive ? 5.5 : 3.5,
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
  bool shouldRepaint(covariant RichLineChartPainter oldDelegate) =>
      oldDelegate.activeIndex != activeIndex ||
      oldDelegate.series != series ||
      oldDelegate.categories != categories ||
      oldDelegate.palette != palette ||
      oldDelegate.gridColor != gridColor ||
      oldDelegate.surfaceColor != surfaceColor;
}

class RichPieChartPainter extends CustomPainter {
  RichPieChartPainter({
    required this.items,
    required this.total,
    required this.palette,
    required this.surfaceColor,
    required this.activeIndex,
  });

  final List<RichChartDatum> items;
  final double total;
  final List<Color> palette;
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
        ..color = palette[i % palette.length].withValues(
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
  bool shouldRepaint(covariant RichPieChartPainter oldDelegate) =>
      oldDelegate.activeIndex != activeIndex ||
      oldDelegate.items != items ||
      oldDelegate.palette != palette ||
      oldDelegate.surfaceColor != surfaceColor;
}
