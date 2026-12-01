// ignore: deprecated_member_use
import 'package:flutter/material.dart';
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
    required this.onSelect,
    required this.onPrevious,
    required this.onNext,
  });

  final bool compact;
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
    final labelStyle = kb.uiTextStyle(fontSize: 10, color: kb.fgMuted);
    final cellHeight = compact ? 25.0 : 18.0;
    final tickHeight = MediaQuery.textScalerOf(context).scale(12) + 6;
    final gap = compact ? 4.0 : 3.0;
    final showYear =
        days.first.year != currentYear || days.last.year != currentYear;
    final start = activityDateLabel(days.first, includeYear: showYear);
    final end = activityDateLabel(days.last, includeYear: showYear);
    final labelWidth = MediaQuery.textScalerOf(context).scale(10) > 13
        ? 69.0
        : 58.0;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Expanded(
              child: Text(
                '$start–$end',
                style: kb.uiTextStyle(fontSize: 11, color: kb.fgMuted),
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
        Semantics(
          container: true,
          label: '活动轨迹',
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              SizedBox(
                width: labelWidth,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    if (compact) SizedBox(height: tickHeight),
                    SizedBox(
                      height: cellHeight,
                      child: Align(
                        alignment: Alignment.centerLeft,
                        child: Text(
                          '写作与收集',
                          style: labelStyle,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                    ),
                    SizedBox(height: gap),
                    SizedBox(
                      height: cellHeight,
                      child: Align(
                        alignment: Alignment.centerLeft,
                        child: Text('Agent', style: labelStyle),
                      ),
                    ),
                  ],
                ),
              ),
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
                      compact: compact,
                      showTick:
                          compact ||
                          index == days.length - 1 ||
                          (index % 7 == 0 && days.length - index > 2),
                      cellHeight: cellHeight,
                      tickHeight: tickHeight,
                      gap: gap,
                      onSelect: () => onSelect(day),
                    ),
                  ),
                ),
            ],
          ),
        ),
      ],
    );
  }
}

class _ActivityDayCell extends StatelessWidget {
  const _ActivityDayCell({
    required this.date,
    required this.counts,
    required this.selected,
    required this.compact,
    required this.showTick,
    required this.cellHeight,
    required this.tickHeight,
    required this.gap,
    required this.onSelect,
  });

  final DateTime date;
  final WorkspaceActivityCounts counts;
  final bool selected;
  final bool compact;
  final bool showTick;
  final double cellHeight;
  final double tickHeight;
  final double gap;
  final VoidCallback onSelect;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final label =
        '${activityDateKey(date)}，编辑 ${counts.editedPages} 篇，'
        '收集 ${counts.newCaptures} 条，活跃会话 ${counts.activeConversations} 个';
    final tick = SizedBox(
      height: tickHeight,
      child: showTick
          ? Center(
              child: FittedBox(
                fit: BoxFit.scaleDown,
                child: Text(
                  compact
                      ? '${date.day}'
                      : '${date.month}.${date.day.toString().padLeft(2, '0')}',
                  style: kb.uiTextStyle(
                    fontSize: 10,
                    color: selected ? kb.fg : kb.fgMuted,
                    fontWeight: selected ? FontWeight.w600 : null,
                  ),
                ),
              ),
            )
          : null,
    );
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
          borderRadius: BorderRadius.circular(5),
          focusColor: kb.ring.withValues(alpha: .25),
          onTap: onSelect,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (compact) tick,
              _cell(kb, counts.writing, kb.accent),
              SizedBox(height: gap),
              _cell(kb, counts.activeConversations, kb.fg),
              if (!compact) tick,
            ],
          ),
        ),
      ),
    );
  }

  Widget _cell(KbTokens kb, int count, Color ink) {
    final strength = switch (count) {
      0 => 0.0,
      1 => .24,
      2 => .45,
      3 => .66,
      _ => .91,
    };
    return Container(
      height: cellHeight,
      decoration: BoxDecoration(
        color: Color.lerp(kb.subtle, ink, strength),
        borderRadius: BorderRadius.circular(4),
        border: selected ? Border.all(color: kb.fg, width: 1.5) : null,
      ),
    );
  }
}
