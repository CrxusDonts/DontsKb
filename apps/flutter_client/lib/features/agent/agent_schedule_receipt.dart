// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../../ui/core/ui_core.dart';
import 'agent_conversation_schedules.dart';
import 'agent_schedule_editor.dart';
import 'agent_schedule_time.dart';

class AgentScheduleReceipt extends StatelessWidget {
  const AgentScheduleReceipt({
    super.key,
    required this.record,
    required this.store,
    this.onRuns,
  });
  final AgentSchedule record;
  final VoidCallback? onRuns;
  final AgentConversationSchedules store;

  Future<void> _change(BuildContext context, String action) async {
    if (action == 'cancel') {
      final confirmed = await showDialog<bool>(
        context: context,
        builder: (context) => scopeScheduleDialog(
          store,
          AlertDialog(
            title: const Text('取消定时任务？'),
            content: Text(record.instruction),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(context, false),
                child: const Text('保留'),
              ),
              FilledButton(
                onPressed: () => Navigator.pop(context, true),
                child: const Text('确认取消'),
              ),
            ],
          ),
        ),
      );
      if (confirmed != true || !context.mounted || !store.isCurrent()) return;
    }
    try {
      await store.change(record, action);
    } catch (error) {
      if (context.mounted && store.isCurrent()) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text('更新定时任务失败：$error')));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final busy = store.busy(record.id);
    final cron = record.cron ?? '';
    final summary = record.type == 'once'
        ? '单次执行'
        : ScheduleCron.parse(cron).describe(cron);
    final status = agentScheduleStatusLabel(record.status);
    final next = record.status == 'active' ? record.nextRunAt : null;
    final when = next ?? (record.type == 'once' ? record.runAt : null);
    final muted = kb.uiTextStyle(fontSize: 12, color: kb.fgMuted);
    final title = Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          record.instruction,
          maxLines: 2,
          overflow: TextOverflow.ellipsis,
          style: kb.uiTextStyle(
            fontSize: 14,
            fontWeight: FontWeight.w600,
            color: kb.fg,
          ),
        ),
        Text(status, style: muted),
      ],
    );
    final actions = <Widget>[
      if (record.editable) ...[
        Tooltip(
          message: '编辑定时任务',
          child: TextButton(
            onPressed: busy
                ? null
                : () => showAgentScheduleEditor(context, record, store),
            style: TextButton.styleFrom(
              foregroundColor: kb.fgMuted,
              minimumSize: const Size(40, 40),
            ),
            child: const Text('编辑'),
          ),
        ),
        PopupMenuButton<String>(
          tooltip: '定时任务更多操作',
          enabled: !busy,
          iconSize: 17,
          onSelected: (action) => _change(context, action),
          itemBuilder: (_) => [
            if (record.status == 'paused' &&
                record.pauseReason != 'conversation_full')
              const PopupMenuItem(value: 'resume', child: Text('恢复')),
            if (record.status == 'active')
              const PopupMenuItem(value: 'pause', child: Text('暂停')),
            const PopupMenuItem(value: 'cancel', child: Text('取消定时任务')),
          ],
        ),
      ],
    ];
    final pauseHint = record.status == 'paused'
        ? switch (record.pauseReason) {
            'session_expired' => '登录已失效，重新登录后可恢复。',
            'conversation_full' => '会话已满，请到新会话安排。',
            _ => null,
          }
        : null;
    return Align(
      alignment: Alignment.centerLeft,
      child: Container(
        constraints: const BoxConstraints(maxWidth: 460),
        margin: const EdgeInsets.symmetric(vertical: 6),
        padding: const EdgeInsets.fromLTRB(14, 9, 12, 12),
        decoration: BoxDecoration(
          color: kb.surface,
          border: Border.all(color: kb.line),
          borderRadius: kb.borderRadiusControl,
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            LayoutBuilder(
              builder: (context, constraints) {
                if (constraints.maxWidth < 210) {
                  return Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      title,
                      Wrap(children: actions),
                    ],
                  );
                }
                return Row(
                  children: [
                    DecoratedBox(
                      decoration: BoxDecoration(
                        color: kb.accentSoft,
                        borderRadius: kb.borderRadiusControl,
                      ),
                      child: Padding(
                        padding: const EdgeInsets.all(6),
                        child: Icon(
                          Icons.schedule_outlined,
                          size: 15,
                          color: kb.primary,
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(child: title),
                    ...actions,
                  ],
                );
              },
            ),
            Divider(height: 16, color: kb.line),
            Text(
              summary,
              style: kb.uiTextStyle(
                fontSize: 13,
                fontWeight: FontWeight.w600,
                color: kb.fg,
              ),
            ),
            const SizedBox(height: 3),
            Text(
              [
                if (when != null)
                  '${next != null ? '下次执行' : '原定时间'} ${localScheduleInstant(when)}',
                '计划时区 ${record.timeZone}',
              ].join(' · '),
              style: muted,
            ),
            if (onRuns != null)
              TextButton.icon(
                onPressed: onRuns,
                icon: const Icon(Icons.history, size: 15),
                label: const Text('运行记录'),
              ),
            if (pauseHint != null) Text(pauseHint, style: muted),
          ],
        ),
      ),
    );
  }
}
