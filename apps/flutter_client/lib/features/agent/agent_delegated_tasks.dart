// Shares Flutter Material primitives with the task timeline.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../../ui/core/ui_core.dart';

/// A parent task's server-projected child jobs, in delegation order.
class AgentDelegatedTasks extends StatelessWidget {
  const AgentDelegatedTasks({super.key, required this.tasks});

  final List<Map<String, dynamic>> tasks;

  @override
  Widget build(BuildContext context) {
    if (tasks.isEmpty) return const SizedBox.shrink();
    final kb = context.kb;
    return Padding(
      padding: const EdgeInsets.only(top: 10),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Semantics(
            header: true,
            child: Text(
              '子任务',
              style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
            ),
          ),
          const SizedBox(height: 4),
          for (final task in tasks)
            _DelegatedTaskRow(key: ValueKey(task['id'] as String), task: task),
        ],
      ),
    );
  }
}

class _DelegatedTaskRow extends StatelessWidget {
  const _DelegatedTaskRow({required super.key, required this.task});

  final Map<String, dynamic> task;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final (label, tone) = switch (task['status']) {
      'running' => ('运行中', KbStatusTone.primary),
      'succeeded' => ('已完成', KbStatusTone.success),
      'failed' => ('失败', KbStatusTone.danger),
      'cancelled' => ('已取消', KbStatusTone.neutral),
      _ => ('状态未知', KbStatusTone.neutral),
    };
    return DecoratedBox(
      decoration: BoxDecoration(
        border: Border(top: BorderSide(color: kb.line)),
      ),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 6),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: Text(
                    task['goal'] as String,
                    style: kb.uiTextStyle(fontSize: 13, color: kb.fg),
                  ),
                ),
                const SizedBox(width: 8),
                Semantics(
                  liveRegion: true,
                  child: KbStatusPill(label: label, tone: tone),
                ),
              ],
            ),
            if (task['summary'] case final String summary
                when summary.trim().isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 2),
                child: Text(
                  summary,
                  style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
                ),
              ),
          ],
        ),
      ),
    );
  }
}
