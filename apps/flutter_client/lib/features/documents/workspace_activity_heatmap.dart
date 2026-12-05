import 'dart:math' as math;
import 'dart:ui' as ui;

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart' show LucideIcons;

import '../../ui/core/ui_core.dart';
import 'workspace_activity_controls.dart';
import 'workspace_activity_data.dart';

class WorkspaceActivityHeatmap extends StatelessWidget {
  const WorkspaceActivityHeatmap({
    super.key,
    required this.compact,
    required this.currentYear,
    required this.days,
    required this.selected,
    required this.countsOn,
    required this.expanded,
    required this.onToggleDetails,
    required this.onSelect,
    required this.onPrevious,
    required this.onNext,
  });

  final bool compact;
  final bool expanded;
  final VoidCallback onToggleDetails;
  final int currentYear;
  final List<DateTime> days;
  final DateTime selected;
  final WorkspaceActivityCounts Function(DateTime) countsOn;
  final ValueChanged<DateTime> onSelect;
  final VoidCallback? onPrevious;
  final VoidCallback? onNext;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final showYear =
        days.first.year != currentYear || days.last.year != currentYear;
    final start = activityDateLabel(days.first, includeYear: showYear);
    final end = activityDateLabel(days.last, includeYear: showYear);
    final detail = countsOn(selected).description;
    final selectedLabel = activityDateLabel(
      selected,
      includeYear: selected.year != currentYear,
    );
    final selectedIndex = math.max(0, days.indexOf(selected));
    final scores = <int>[for (final day in days) _dayTotalScore(countsOn(day))];
    final tickHeight = MediaQuery.textScalerOf(context).scale(11) + 5;
    final gap = compact ? 5.0 : 3.0;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            Expanded(
              child: Text(
                '$start–$end',
                style: kb.tabularTextStyle(
                  fontSize: 12,
                  color: kb.ink2,
                  height: 1.25,
                ),
              ),
            ),
            WorkspaceActivityArrow(
              label: '上一段日期',
              icon: LucideIcons.chevronLeft,
              onPressed: onPrevious,
            ),
            WorkspaceActivityArrow(
              label: '下一段日期',
              icon: LucideIcons.chevronRight,
              onPressed: onNext,
            ),
          ],
        ),
        const SizedBox(height: 6),
        DecoratedBox(
          decoration: BoxDecoration(
            color: kb.well.withValues(alpha: 0.78),
            borderRadius: kb.borderRadiusFull,
          ),
          child: Padding(
            padding: const EdgeInsets.only(left: 14, right: 6),
            child: Row(
              children: [
                Expanded(
                  child: Semantics(
                    liveRegion: true,
                    container: true,
                    child: Padding(
                      padding: const EdgeInsets.symmetric(vertical: 7),
                      child: Wrap(
                        spacing: 10,
                        runSpacing: 2,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: [
                          Text(
                            selectedLabel,
                            style: kb.tabularTextStyle(
                              fontSize: 13.5,
                              fontWeight: FontWeight.w600,
                              color: kb.ink,
                            ),
                          ),
                          if (detail.isNotEmpty)
                            Text(
                              detail,
                              style: kb.tabularTextStyle(
                                fontSize: 12,
                                color: kb.ink2,
                              ),
                            ),
                        ],
                      ),
                    ),
                  ),
                ),
                const SizedBox(width: 4),
                TextButton(
                  style: TextButton.styleFrom(
                    foregroundColor: kb.ink,
                    padding: const EdgeInsets.symmetric(horizontal: 10),
                    minimumSize: const Size(44, 34),
                    tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                    shape: const StadiumBorder(),
                  ),
                  onPressed: onToggleDetails,
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(
                        expanded ? '收起当天' : '查看当天',
                        style: kb.uiTextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w600,
                          color: kb.ink,
                        ),
                      ),
                      const SizedBox(width: 2),
                      AnimatedRotation(
                        turns: expanded ? 0.25 : 0,
                        duration: KbMotion.viewOf(context),
                        curve: KbMotion.easeOut,
                        child: Icon(
                          LucideIcons.chevronRight,
                          size: 13,
                          color: kb.ink3,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 8),
        ExcludeSemantics(
          child: SizedBox(
            height: compact ? 52 : 56,
            child: CustomPaint(
              painter: _NativeActivityCurvePainter(
                tokens: kb,
                scores: scores,
                selectedIndex: selectedIndex,
              ),
              size: Size.infinite,
            ),
          ),
        ),
        const SizedBox(height: 6),
        Focus(
          onKeyEvent: (node, event) {
            if (event is KeyUpEvent) return KeyEventResult.ignored;
            final day = switch (event.logicalKey) {
              LogicalKeyboardKey.arrowLeft => selected.subtract(
                const Duration(days: 1),
              ),
              LogicalKeyboardKey.arrowRight => selected.add(
                const Duration(days: 1),
              ),
              LogicalKeyboardKey.home => days.first,
              LogicalKeyboardKey.end => days.last,
              _ => null,
            };
            if (day == null) return KeyEventResult.ignored;
            onSelect(day);
            return KeyEventResult.handled;
          },
          child: Builder(
            builder: (context) {
              final focus = Focus.of(context);
              return Semantics(
                container: true,
                label: '活动轨迹',
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    for (final (index, day) in days.indexed)
                      Expanded(
                        child: Padding(
                          padding: EdgeInsets.only(
                            right: index == days.length - 1 ? 0 : gap,
                          ),
                          child: _ActivityDayCell(
                            date: day,
                            counts: countsOn(day),
                            selected: day == selected,
                            focused: focus.hasFocus && day == selected,
                            compact: compact,
                            showTick:
                                compact ||
                                index == days.length - 1 ||
                                (index % 7 == 0 && days.length - index > 2),
                            tickHeight: tickHeight,
                            onSelect: () {
                              focus.requestFocus();
                              onSelect(day);
                            },
                          ),
                        ),
                      ),
                  ],
                ),
              );
            },
          ),
        ),
      ],
    );
  }

  static int _dayTotalScore(WorkspaceActivityCounts counts) {
    final writing = counts.writing ?? 0;
    final agent = counts.activeConversations ?? 0;
    return writing + agent;
  }
}

class _NativeActivityCurvePainter extends CustomPainter {
  const _NativeActivityCurvePainter({
    required this.tokens,
    required this.scores,
    required this.selectedIndex,
  });

  final KbTokens tokens;
  final List<int> scores;
  final int selectedIndex;

  @override
  void paint(Canvas canvas, Size size) {
    if (size.isEmpty || scores.isEmpty) return;
    final count = scores.length;
    final maxScore = math.max(1, scores.fold<int>(0, math.max));
    final baselineY = size.height - 9.0;
    final topY = 12.0;
    final usableHeight = math.max(1.0, baselineY - topY);
    final dark = tokens.brightness == Brightness.dark;

    // 1. Hairline baseline with hollow endpoints
    final baselinePaint = Paint()
      ..color = tokens.hairline
      ..strokeWidth = 1.0
      ..style = PaintingStyle.stroke;
    const endInset = 4.0;
    canvas.drawLine(
      Offset(endInset, baselineY),
      Offset(math.max(endInset, size.width - endInset), baselineY),
      baselinePaint,
    );
    final endpointFill = Paint()..color = tokens.canvas;
    final endpointStroke = Paint()
      ..color = tokens.hairline
      ..strokeWidth = 1.5
      ..style = PaintingStyle.stroke;
    for (final x in <double>[endInset, size.width - endInset]) {
      final center = Offset(x, baselineY);
      canvas.drawCircle(center, 3.5, endpointFill);
      canvas.drawCircle(center, 3.5, endpointStroke);
    }

    // 2. Compute points aligned with day columns
    final points = <Offset>[
      for (var i = 0; i < count; i++)
        Offset(
          ((i + 0.5) / count) * size.width,
          baselineY - (scores[i] / maxScore) * usableHeight,
        ),
    ];
    final clampedSelected = selectedIndex.clamp(0, count - 1);
    final travelled = points.sublist(0, clampedSelected + 1);
    final future = points.sublist(clampedSelected);

    // 3. Glow area fill beneath travelled segment
    if (travelled.length >= 2) {
      final areaPath = _smoothPath(travelled)
        ..lineTo(travelled.last.dx, baselineY)
        ..lineTo(travelled.first.dx, baselineY)
        ..close();
      final areaPaint = Paint()
        ..shader = ui.Gradient.linear(
          Offset(0, topY),
          Offset(0, baselineY),
          <Color>[
            tokens.glow.withValues(alpha: dark ? 0.28 : 0.42),
            tokens.glow.withValues(alpha: dark ? 0.02 : 0.04),
          ],
        );
      canvas.drawPath(areaPath, areaPaint);
    }

    // 4. Dotted future curve
    if (future.length >= 2) {
      final futurePath = _smoothPath(future);
      final dotPaint = Paint()
        ..color = tokens.ink3
        ..strokeWidth = 2.0
        ..strokeCap = StrokeCap.round
        ..style = PaintingStyle.stroke;
      for (final metric in futurePath.computeMetrics()) {
        for (double dist = 4; dist < metric.length; dist += 6.5) {
          final tangent = metric.getTangentForOffset(dist);
          if (tangent != null) {
            canvas.drawPoints(ui.PointMode.points, <Offset>[
              tangent.position,
            ], dotPaint);
          }
        }
      }
    }

    // 5. Solid amber travelled curve
    if (travelled.length >= 2) {
      final strokePaint = Paint()
        ..color = tokens.amber
        ..strokeWidth = 2.5
        ..strokeCap = StrokeCap.round
        ..strokeJoin = StrokeJoin.round
        ..style = PaintingStyle.stroke;
      canvas.drawPath(_smoothPath(travelled), strokePaint);
    }

    // 6. Signature Native now/selected marker: glow aura + white ring + amber dot
    final marker = points[clampedSelected];
    final glowRadius = 22.0;
    final glowPaint = Paint()
      ..shader = ui.Gradient.radial(marker, glowRadius, <Color>[
        tokens.glow.withValues(alpha: dark ? 0.45 : 0.78),
        tokens.glow.withValues(alpha: 0),
      ]);
    canvas.drawCircle(marker, glowRadius, glowPaint);

    if (!dark) {
      canvas.drawCircle(
        marker + const Offset(0, 1.5),
        8.5,
        Paint()
          ..color = const Color.fromRGBO(17, 17, 19, 0.10)
          ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 3),
      );
    }
    canvas.drawCircle(
      marker,
      8.0,
      Paint()..color = dark ? const Color(0xFF1E1E22) : const Color(0xFFFFFFFF),
    );
    canvas.drawCircle(marker, 5.0, Paint()..color = tokens.amber);
  }

  static Path _smoothPath(List<Offset> points) {
    final path = Path()..moveTo(points.first.dx, points.first.dy);
    for (var i = 0; i < points.length - 1; i++) {
      final current = points[i];
      final next = points[i + 1];
      final midX = (current.dx + next.dx) / 2;
      path.cubicTo(midX, current.dy, midX, next.dy, next.dx, next.dy);
    }
    return path;
  }

  @override
  bool shouldRepaint(covariant _NativeActivityCurvePainter oldDelegate) {
    if (oldDelegate.selectedIndex != selectedIndex ||
        oldDelegate.tokens.brightness != tokens.brightness ||
        oldDelegate.tokens.amber != tokens.amber ||
        oldDelegate.scores.length != scores.length) {
      return true;
    }
    for (var i = 0; i < scores.length; i++) {
      if (oldDelegate.scores[i] != scores[i]) return true;
    }
    return false;
  }
}

class _ActivityDayCell extends StatelessWidget {
  const _ActivityDayCell({
    required this.date,
    required this.counts,
    required this.selected,
    required this.focused,
    required this.compact,
    required this.showTick,
    required this.tickHeight,
    required this.onSelect,
  });

  final DateTime date;
  final WorkspaceActivityCounts counts;
  final bool selected;
  final bool focused;
  final bool compact;
  final bool showTick;
  final double tickHeight;
  final VoidCallback onSelect;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final label = [
      activityDateKey(date),
      if (counts.description.isNotEmpty) counts.description,
    ].join('，');
    final writingBarHeight = compact ? 10.0 : 12.0;
    const agentBarHeight = 5.0;

    return Semantics(
      key: ValueKey('activity-day-${activityDateKey(date)}'),
      button: true,
      selected: selected,
      label: label,
      onTap: onSelect,
      excludeSemantics: true,
      child: Tooltip(
        message: label,
        child: InkWell(
          borderRadius: kb.borderRadiusTrack,
          canRequestFocus: false,
          onTap: onSelect,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              _bar(
                kb,
                counts.writing,
                height: writingBarHeight,
                writing: true,
                highlight: selected,
              ),
              const SizedBox(height: 3),
              _bar(
                kb,
                counts.activeConversations,
                height: agentBarHeight,
                writing: false,
                highlight: false,
              ),
              SizedBox(
                height: tickHeight,
                child: showTick
                    ? Center(
                        child: FittedBox(
                          fit: BoxFit.scaleDown,
                          child: Text(
                            compact
                                ? '${date.day}'
                                : '${date.month}.${date.day.toString().padLeft(2, '0')}',
                            style: kb.tabularTextStyle(
                              fontSize: 10.5,
                              color: selected ? kb.ink : kb.ink2,
                              fontWeight: selected
                                  ? FontWeight.w700
                                  : FontWeight.w400,
                            ),
                          ),
                        ),
                      )
                    : null,
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _bar(
    KbTokens kb,
    int? count, {
    required double height,
    required bool writing,
    required bool highlight,
  }) {
    if (count == null) return SizedBox(height: height);
    final Color fill;
    if (writing) {
      fill = switch (count) {
        0 => kb.well,
        1 => kb.glow.withValues(alpha: 0.55),
        2 => kb.glow.withValues(alpha: 0.85),
        3 => kb.amber.withValues(alpha: 0.78),
        _ => kb.amber,
      };
    } else {
      fill = switch (count) {
        0 => kb.well,
        1 => kb.ink3.withValues(alpha: 0.65),
        2 => kb.ink2.withValues(alpha: 0.65),
        3 => kb.ink2.withValues(alpha: 0.90),
        _ => kb.ink,
      };
    }
    return Container(
      height: height,
      decoration: BoxDecoration(
        color: fill,
        borderRadius: kb.borderRadiusTrack,
        border: highlight
            ? Border.all(
                color: focused ? kb.amber : kb.amber.withValues(alpha: 0.85),
                width: focused ? 2.0 : 1.5,
              )
            : null,
      ),
    );
  }
}
