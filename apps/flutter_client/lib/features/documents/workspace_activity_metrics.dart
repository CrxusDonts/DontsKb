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
    final knownTokens = summary.knownTokens;
    final model = summary.topModel;
    final unknownRequests = summary.unknownRequests;
    final notes = [
      if (model != null && model.isNotEmpty) '常用模型 $model',
      if (unknownRequests > 0) '$unknownRequests 次尝试用量未知',
    ].join(' · ');
    final writing = _MetricGroup(
      title: '写作与收集',
      compact: compact,
      metrics: [
        ('编辑页面', '${summary.counts.editedPages}', null),
        ('新增收集', '${summary.counts.newCaptures}', null),
        ('活跃天数', '${summary.activeDays}', null),
      ],
    );
    final agent = _MetricGroup(
      title: 'Agent 用量',
      isAgent: true,
      compact: compact,
      notes: notes,
      metrics: [
        ('活跃会话', '${summary.counts.activeConversations}', null),
        ('模型请求尝试', '${summary.modelRequests}', '已绑定模型并预留预算的次数，包括本地预检失败。'),
        (
          '已知 Token',
          knownTokens != null ? _compactTokens(knownTokens) : '未知',
          knownTokens == null ? null : '$knownTokens Token',
        ),
      ],
    );
    if (compact) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [writing, const SizedBox(height: 10), agent],
      );
    }
    return IntrinsicHeight(
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(child: writing),
          VerticalDivider(color: context.kb.line, width: 36),
          Expanded(child: agent),
        ],
      ),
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
    this.isAgent = false,
    this.notes = '',
  });

  final String title;
  final bool compact;
  final bool isAgent;
  final List<(String label, String value, String? tooltip)> metrics;
  final String notes;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            if (compact) ...[
              DecoratedBox(
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  color: isAgent ? kb.accent : kb.fg,
                ),
                child: const SizedBox.square(dimension: 5),
              ),
              const SizedBox(width: 7),
            ],
            Expanded(
              child: Text(
                title,
                style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
              ),
            ),
          ],
        ),
        const SizedBox(height: 6),
        Container(
          decoration: compact
              ? BoxDecoration(
                  color: kb.paper,
                  border: Border.all(color: kb.line),
                  borderRadius: kb.borderRadiusControl,
                )
              : null,
          padding: compact ? const EdgeInsets.symmetric(vertical: 6) : null,
          child: IntrinsicHeight(
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                for (final (index, (label, value, tooltip))
                    in metrics.indexed) ...[
                  if (compact && index != 0)
                    VerticalDivider(color: kb.line, width: 1),
                  Expanded(
                    child: _ActivityMetric(
                      label: label,
                      value: value,
                      tooltip: tooltip,
                      compact: compact,
                    ),
                  ),
                ],
              ],
            ),
          ),
        ),
        if (notes.isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(top: 6),
            child: Text(
              notes,
              style: kb.uiTextStyle(fontSize: 11, color: kb.fgMuted),
            ),
          ),
      ],
    );
  }
}

class _ActivityMetric extends StatelessWidget {
  const _ActivityMetric({
    required this.label,
    required this.value,
    required this.tooltip,
    required this.compact,
  });

  final String label;
  final String value;
  final String? tooltip;
  final bool compact;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final text = Text(
      value,
      style: compact
          ? kb.uiTextStyle(fontSize: 18, fontWeight: FontWeight.w600)
          : kb.serifTextStyle(fontSize: 24),
      maxLines: 1,
      overflow: TextOverflow.ellipsis,
    );
    return Padding(
      padding: EdgeInsets.symmetric(horizontal: compact ? 5 : 0),
      child: Column(
        crossAxisAlignment: compact
            ? CrossAxisAlignment.center
            : CrossAxisAlignment.start,
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          if (tooltip case final full?)
            Tooltip(message: full, child: text)
          else
            text,
          const SizedBox(height: 2),
          Text(
            label,
            textAlign: compact ? TextAlign.center : TextAlign.start,
            style: kb.uiTextStyle(fontSize: 11, color: kb.fgMuted),
          ),
        ],
      ),
    );
  }
}
