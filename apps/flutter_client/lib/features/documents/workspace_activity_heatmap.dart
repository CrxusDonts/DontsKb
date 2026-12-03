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
    final detail = countsOn(selected).description;
    final selectedLabel = activityDateLabel(
      selected,
      includeYear: selected.year != currentYear,
    );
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
        DecoratedBox(
          decoration: BoxDecoration(
            color: kb.subtle,
            borderRadius: kb.borderRadiusControl,
          ),
          child: Padding(
            padding: const EdgeInsets.only(left: 12, right: 4),
            child: Row(
              children: [
                Expanded(
                  child: Semantics(
                    liveRegion: true,
                    container: true,
                    child: Padding(
                      padding: const EdgeInsets.symmetric(vertical: 8),
                      child: Wrap(
                        spacing: 12,
                        runSpacing: 2,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: [
                          Text(
                            selectedLabel,
                            style: kb.uiTextStyle(
                              fontSize: 14,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                          if (detail.isNotEmpty)
                            Text(
                              detail,
                              style: kb.uiTextStyle(
                                fontSize: 12,
                                color: kb.fgMuted,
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
                    foregroundColor: kb.fg,
                    padding: const EdgeInsets.symmetric(horizontal: 8),
                    minimumSize: const Size(48, 44),
                  ),
                  onPressed: onToggleDetails,
                  child: Text(
                    expanded ? '收起当天' : '查看当天',
                    style: kb.uiTextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 8),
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
                            focused: focus.hasFocus && day == selected,
                            compact: compact,
                            showTick:
                                compact ||
                                index == days.length - 1 ||
                                (index % 7 == 0 && days.length - index > 2),
                            cellHeight: cellHeight,
                            tickHeight: tickHeight,
                            gap: gap,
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
}

class _ActivityDayCell extends StatelessWidget {
  const _ActivityDayCell({
    required this.date,
    required this.counts,
    required this.selected,
    required this.focused,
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
  final bool focused;
  final bool compact;
  final bool showTick;
  final double cellHeight;
  final double tickHeight;
  final double gap;
  final VoidCallback onSelect;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final label = [
      activityDateKey(date),
      if (counts.description.isNotEmpty) counts.description,
    ].join('，');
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
          canRequestFocus: false,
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

  Widget _cell(KbTokens kb, int? count, Color ink) {
    if (count == null) return SizedBox(height: cellHeight);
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
        border: selected
            ? Border.all(
                color: focused ? kb.ring : kb.fg,
                width: focused ? 2.5 : 1.5,
              )
            : null,
      ),
    );
  }
}
