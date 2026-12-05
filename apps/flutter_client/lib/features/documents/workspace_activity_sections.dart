// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import 'workspace_activity_data.dart';
import 'workspace_activity_day_details.dart';
import 'workspace_activity_heatmap.dart';
import 'workspace_activity_metrics.dart';

class WorkspaceActivityContent extends StatelessWidget {
  const WorkspaceActivityContent({
    super.key,
    required this.api,
    required this.summary,
    required this.timeZone,
    required this.compact,
    required this.skippedDays,
    required this.selectedDay,
    required this.showDay,
    required this.authorized,
    required this.openItem,
    required this.onSelectDay,
    required this.onChangeWindow,
    required this.onToggleDetails,
  });

  final ApiClient api;
  final WorkspaceActivitySummary summary;
  final String timeZone;
  final bool compact;
  final int skippedDays;
  final DateTime? selectedDay;
  final bool showDay;
  final bool Function() authorized;
  final VoidCallback? Function(WorkspaceActivityItem item) openItem;
  final void Function(DateTime day, int? nextSkippedDays) onSelectDay;
  final ValueChanged<int> onChangeWindow;
  final VoidCallback onToggleDetails;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final daysPerWindow = compact ? 7 : 30;
    final maxOffset = summary.to.difference(summary.from).inDays;
    final clampedSkippedDays = skippedDays.clamp(0, maxOffset);
    final end = summary.to.subtract(Duration(days: clampedSkippedDays));
    final first = end.subtract(Duration(days: daysPerWindow - 1));
    final start = first.isBefore(summary.from) ? summary.from : first;
    final days = [
      for (int i = 0; i <= end.difference(start).inDays; i++)
        start.add(Duration(days: i)),
    ];
    final selected = days.contains(selectedDay) ? selectedDay! : end;
    final dateLabel = activityDateLabel(
      selected,
      includeYear: selected.year != summary.to.year,
    );

    void select(DateTime day) {
      if (selected == day ||
          day.isBefore(summary.from) ||
          day.isAfter(summary.to)) {
        return;
      }
      int? nextSkippedDays;
      if (day.isBefore(start)) {
        nextSkippedDays = clampedSkippedDays + daysPerWindow;
      }
      if (day.isAfter(end)) {
        nextSkippedDays = (clampedSkippedDays - daysPerWindow).clamp(
          0,
          maxOffset,
        );
      }
      onSelectDay(day, nextSkippedDays);
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (summary.days != null && days.isNotEmpty) ...[
          WorkspaceActivityHeatmap(
            compact: compact,
            currentYear: summary.to.year,
            days: days,
            selected: selected,
            expanded: showDay,
            onToggleDetails: onToggleDetails,
            countsOn: summary.on,
            onSelect: select,
            onPrevious: start.isAfter(summary.from)
                ? () => onChangeWindow(clampedSkippedDays + daysPerWindow)
                : null,
            onNext: clampedSkippedDays > 0
                ? () => onChangeWindow(
                    clampedSkippedDays -
                        clampedSkippedDays.clamp(0, daysPerWindow),
                  )
                : null,
          ),
          KbAnimatedDisclosure(
            expanded: showDay,
            child: showDay
                ? WorkspaceActivityDayDetails(
                    key: ValueKey((selected, timeZone)),
                    api: api,
                    date: selected,
                    dateLabel: dateLabel,
                    timeZone: timeZone,
                    authorized: authorized,
                    openItem: openItem,
                  )
                : null,
          ),
        ],
        if (summary.days?.isEmpty == true && summary.modelRequests == 0)
          Padding(
            padding: const EdgeInsets.only(top: 6, bottom: 2),
            child: Text(
              '该范围内暂无活动。',
              style: kb.uiTextStyle(fontSize: 12.5, color: kb.ink2),
            ),
          ),
        WorkspaceActivityMetrics(summary: summary, compact: compact),
      ],
    );
  }
}

class WorkspaceActivityHeader extends StatelessWidget {
  const WorkspaceActivityHeader({
    super.key,
    required this.range,
    required this.compact,
    required this.refreshing,
    required this.onChange,
  });

  final WorkspaceActivityRange range;
  final bool compact;
  final bool refreshing;
  final ValueChanged<WorkspaceActivityRange> onChange;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final title = Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Flexible(
          child: Text(
            '工作区活动',
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: kb.uiTextStyle(
              fontSize: compact ? 15.5 : 17,
              fontWeight: FontWeight.w600,
              height: 1.25,
              color: kb.ink,
            ),
          ),
        ),
        if (refreshing) ...[
          const SizedBox(width: 8),
          KbSpinner(
            key: const ValueKey('workspace-activity-refreshing-spinner'),
            size: 13,
            color: kb.ink2,
            label: '正在刷新工作区活动',
          ),
        ],
      ],
    );
    final ranges = KbSegmentedControl<WorkspaceActivityRange>(
      value: range,
      compact: true,
      semanticLabel: '活动范围',
      options: [
        for (final choice in WorkspaceActivityRange.values)
          KbSegmentedOption<WorkspaceActivityRange>(
            key: ValueKey('workspace-activity-range-${choice.query}'),
            value: choice,
            label: choice.label,
          ),
      ],
      onChanged: onChange,
    );
    return LayoutBuilder(
      builder: (context, constraints) {
        if (constraints.maxWidth < 260 ||
            MediaQuery.textScalerOf(context).scale(12) > 16) {
          return Wrap(
            spacing: 10,
            runSpacing: 6,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [title, ranges],
          );
        }
        return Row(
          children: [
            Expanded(child: title),
            ranges,
          ],
        );
      },
    );
  }
}

class WorkspaceActivityLoadingSkeleton extends StatelessWidget {
  const WorkspaceActivityLoadingSkeleton({super.key, required this.compact});

  final bool compact;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    Widget metricSkeleton() => Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Container(
          width: 72,
          height: 13,
          decoration: BoxDecoration(
            color: kb.well,
            borderRadius: kb.borderRadiusRibbon,
          ),
        ),
        const SizedBox(height: 10),
        Row(
          children: [
            for (var i = 0; i < 3; i++)
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Container(
                      width: 44,
                      height: 11,
                      decoration: BoxDecoration(
                        color: kb.well,
                        borderRadius: kb.borderRadiusRibbon,
                      ),
                    ),
                    const SizedBox(height: 6),
                    Container(
                      width: 34,
                      height: compact ? 18 : 22,
                      decoration: BoxDecoration(
                        color: kb.well,
                        borderRadius: kb.borderRadiusRibbon,
                      ),
                    ),
                  ],
                ),
              ),
          ],
        ),
      ],
    );

    return Semantics(
      key: const ValueKey('workspace-activity-loading-skeleton'),
      label: '正在加载工作区活动',
      liveRegion: true,
      excludeSemantics: true,
      child: KbSkeleton(
        enabled: true,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Align(
              alignment: Alignment.centerLeft,
              child: Container(
                width: 112,
                height: 14,
                margin: const EdgeInsets.symmetric(vertical: 8),
                decoration: BoxDecoration(
                  color: kb.well,
                  borderRadius: kb.borderRadiusRibbon,
                ),
              ),
            ),
            const SizedBox(height: 6),
            Container(
              height: 36,
              decoration: BoxDecoration(
                color: kb.well,
                borderRadius: kb.borderRadiusFull,
              ),
            ),
            const SizedBox(height: 8),
            Container(
              height: compact ? 92 : 98,
              decoration: BoxDecoration(
                color: kb.well,
                borderRadius: kb.borderRadiusTile,
              ),
            ),
            const SizedBox(height: 10),
            Divider(color: kb.hairline, height: 0.5, thickness: 0.5),
            const SizedBox(height: 10),
            if (compact)
              metricSkeleton()
            else
              IntrinsicHeight(
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Expanded(child: metricSkeleton()),
                    VerticalDivider(
                      color: kb.hairline,
                      width: 36,
                      thickness: 0.5,
                    ),
                    Expanded(child: metricSkeleton()),
                  ],
                ),
              ),
          ],
        ),
      ),
    );
  }
}
