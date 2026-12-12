// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../../ui/core/ui_core.dart';
import 'workspace_activity_data.dart';

class WorkspaceActivityMetrics extends StatelessWidget {
  const WorkspaceActivityMetrics({
    super.key,
    required this.summary,
    required this.compact,
  });

  final WorkspaceActivitySummary summary;
  final bool compact;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final counts = summary.counts;
    final writing = [
      if (counts.editedPages case final count?) ('编辑页面', '$count', null),
      if (counts.newCaptures case final count?) ('新增收集', '$count', null),
      if (summary.activeDays case final count?) ('活跃天数', '$count', null),
    ];
    final agent = [
      if (counts.activeConversations case final count?)
        ('活跃会话', '$count', null),
      if (summary.modelRequests case final count?)
        ('模型请求尝试', '$count', '已绑定模型并预留预算的次数，包括本地预检失败。'),
      if (summary.knownTokens case final tokens?)
        ('已记录 Token', _compactTokens(tokens), '$tokens Token'),
    ];
    final model = summary.topModel;
    final groups = [
      if (writing.isNotEmpty)
        _MetricGroup(title: '写作与收集', compact: compact, metrics: writing),
      if (agent.isNotEmpty || (model != null && model.isNotEmpty))
        _MetricGroup(
          title: 'Agent 用量',
          compact: compact,
          metrics: agent,
          notes: model != null && model.isNotEmpty ? '常用模型 $model' : '',
        ),
    ];
    if (groups.isEmpty) return const SizedBox.shrink();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (summary.days != null) ...[
          const SizedBox(height: 10),
          Divider(color: kb.hairline, height: 0.5, thickness: 0.5),
          const SizedBox(height: 10),
        ],
        if (groups.length == 1)
          groups.single
        else if (compact) ...[
          groups.first,
          const SizedBox(height: 10),
          Divider(color: kb.hairline, height: 0.5, thickness: 0.5),
          const SizedBox(height: 10),
          groups.last,
        ] else
          IntrinsicHeight(
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(child: groups.first),
                VerticalDivider(color: kb.hairline, width: 36, thickness: 0.5),
                Expanded(child: groups.last),
              ],
            ),
          ),
      ],
    );
  }

  String _compactTokens(int value) {
    for (final (divisor, suffix) in [(1000000, 'M'), (1000, 'K')]) {
      if (value >= divisor) {
        final number = (value / divisor)
            .toStringAsFixed(2)
            .replaceFirst(RegExp(r'\.?0+$'), '');
        return '$number$suffix';
      }
    }
    return '$value';
  }
}

class _MetricGroup extends StatelessWidget {
  const _MetricGroup({
    required this.title,
    required this.compact,
    required this.metrics,
    this.notes = '',
  });

  final String title;
  final bool compact;
  final List<(String label, String value, String? tooltip)> metrics;
  final String notes;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          title,
          style: kb.uiTextStyle(
            fontSize: 13,
            fontWeight: FontWeight.w600,
            height: 1.25,
            color: kb.ink2,
          ),
        ),
        if (metrics.isNotEmpty) ...[
          const SizedBox(height: 6),
          Row(
            children: [
              for (final (index, (label, value, tooltip)) in metrics.indexed)
                Expanded(
                  child: _ActivityStampMetric(
                    label: label,
                    value: value,
                    tooltip: tooltip,
                    alignment: compact && metrics.length >= 3
                        ? (index == metrics.length - 1
                              ? CrossAxisAlignment.end
                              : index > 0
                              ? CrossAxisAlignment.center
                              : CrossAxisAlignment.start)
                        : CrossAxisAlignment.start,
                    compact: compact,
                  ),
                ),
            ],
          ),
        ],
        if (notes.isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(top: 6),
            child: Text(
              notes,
              style: kb.uiTextStyle(fontSize: 12, color: kb.ink2),
            ),
          ),
      ],
    );
  }
}

class _ActivityStampMetric extends StatelessWidget {
  const _ActivityStampMetric({
    required this.label,
    required this.value,
    required this.tooltip,
    required this.alignment,
    required this.compact,
  });

  final String label;
  final String value;
  final String? tooltip;
  final CrossAxisAlignment alignment;
  final bool compact;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final textAlign = switch (alignment) {
      CrossAxisAlignment.end => TextAlign.end,
      CrossAxisAlignment.center => TextAlign.center,
      _ => TextAlign.start,
    };
    final valueWidget = Text(
      value,
      textAlign: textAlign,
      style: kb.tabularTextStyle(
        fontSize: compact ? 17 : 20,
        fontWeight: FontWeight.w600,
        height: 1.2,
        color: kb.ink,
      ),
      maxLines: 1,
      overflow: TextOverflow.ellipsis,
    );
    return Column(
      crossAxisAlignment: alignment,
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(
          label,
          textAlign: textAlign,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: kb.uiTextStyle(
            fontSize: 12,
            fontWeight: FontWeight.w400,
            height: 1.25,
            color: kb.ink2,
          ),
        ),
        const SizedBox(height: 2),
        if (tooltip case final full?)
          Tooltip(message: full, child: valueWidget)
        else
          valueWidget,
      ],
    );
  }
}
