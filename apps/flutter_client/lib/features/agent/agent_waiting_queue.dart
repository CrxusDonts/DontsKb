// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_goal_operation.dart';
import 'agent_conversation_schedules.dart';
import 'agent_schedule_time.dart';

class AgentWaitingQueue extends StatelessWidget {
  const AgentWaitingQueue({
    super.key,
    required this.tasks,
    required this.scrollController,
    required this.maxHeight,
    required this.enabled,
    required this.runningTarget,
    required this.pendingAction,
    required this.onEdit,
    required this.onScheduledTask,
    required this.onAction,
    this.maxWidth = 740.0,
  });

  static double rowHeight(BuildContext context) {
    final scale = MediaQuery.textScalerOf(context);
    return (scale.scale(11) * 1.5 + scale.scale(13) * 1.5 + 4).clamp(
      44.0,
      double.infinity,
    );
  }

  final List<Map<String, dynamic>> tasks;
  final ScrollController scrollController;
  final double maxHeight;
  final bool enabled;
  final AgentGoalTarget? runningTarget;
  final AgentQueueOperation? Function(String) pendingAction;
  final ValueChanged<Map<String, dynamic>> onEdit;
  final ValueChanged<String> onScheduledTask;
  final void Function(AgentGoalTarget, AgentQueueAction, AgentGoalTarget?)
  onAction;
  final double maxWidth;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Align(
      alignment: Alignment.center,
      child: Container(
        constraints: BoxConstraints(maxWidth: maxWidth),
        margin: const EdgeInsets.fromLTRB(16, 0, 16, 6),
        padding: const EdgeInsets.fromLTRB(14, 8, 8, 6),
        decoration: BoxDecoration(
          color: kb.readingSurface,
          borderRadius: kb.borderRadiusTile,
          border: Border.all(color: kb.rimFlat, width: 0.5),
          boxShadow: kb.shadowGlass,
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              '待执行 · ${tasks.length}',
              style: kb.tabularTextStyle(
                fontSize: 12,
                fontWeight: FontWeight.w600,
                color: kb.ink2,
              ),
            ),
            ConstrainedBox(
              constraints: BoxConstraints(maxHeight: maxHeight),
              child: Scrollbar(
                controller: scrollController,
                child: ListView.builder(
                  controller: scrollController,
                  itemExtent: rowHeight(context),
                  primary: false,
                  shrinkWrap: true,
                  padding: EdgeInsets.zero,
                  itemCount: tasks.length,
                  itemBuilder: (context, index) {
                    final task = tasks[index];
                    final source = agentGoalTarget(task);
                    final scheduled = agentScheduleTrigger(task);
                    final pending = pendingAction('${task['id']}');
                    final canApply =
                        task['canApplyQueuedText'] == true &&
                        runningTarget != null;
                    return Row(
                      key: ValueKey('agent-queue-${task['id']}'),
                      children: [
                        SizedBox(
                          width: 22,
                          child: Text(
                            '${index + 1}',
                            style: kb.tabularTextStyle(
                              fontSize: 11.5,
                              color: kb.ink2,
                            ),
                          ),
                        ),
                        Expanded(
                          child: scheduled == null
                              ? Tooltip(
                                  message: '${task['goal']}',
                                  child: Text(
                                    '${task['goal']}',
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: kb.uiTextStyle(
                                      fontSize: 13,
                                      color: kb.fg,
                                    ),
                                  ),
                                )
                              : _ScheduledQueueGoal(
                                  trigger: scheduled,
                                  onTap: () =>
                                      onScheduledTask(task['id'] as String),
                                ),
                        ),
                        if (pending != null)
                          TextButton(
                            onPressed: enabled
                                ? () => onAction(
                                    pending.source,
                                    pending.action,
                                    pending.target,
                                  )
                                : null,
                            child: const Text('核实并重试'),
                          )
                        else ...[
                          if (canApply)
                            _button(
                              '补充到当前任务',
                              LucideIcons.cornerDownLeft,
                              enabled && source != null
                                  ? () => onAction(
                                      source,
                                      AgentQueueAction.apply,
                                      runningTarget,
                                    )
                                  : null,
                            ),
                          _button(
                            '编辑目标',
                            LucideIcons.pencil,
                            enabled && source != null
                                ? () => onEdit(task)
                                : null,
                          ),
                          _button(
                            '移出队列',
                            LucideIcons.x,
                            enabled && source != null
                                ? () => onAction(
                                    source,
                                    AgentQueueAction.withdraw,
                                    null,
                                  )
                                : null,
                          ),
                        ],
                      ],
                    );
                  },
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _button(String label, IconData icon, VoidCallback? onPressed) =>
      IconButton(
        tooltip: label,
        constraints: const BoxConstraints.tightFor(width: 32, height: 32),
        padding: EdgeInsets.zero,
        onPressed: onPressed,
        icon: Icon(icon, size: 15),
      );
}

class _ScheduledQueueGoal extends StatelessWidget {
  const _ScheduledQueueGoal({required this.trigger, required this.onTap});
  final AgentScheduleTrigger trigger;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final local = trigger.scheduledFor.toLocal();
    final description =
        '${trigger.instruction} · ${localScheduleInstant(local)} · 查看本次运行';
    return Semantics(
      container: true,
      button: true,
      label: description,
      onTap: onTap,
      excludeSemantics: true,
      child: Tooltip(
        message: description,
        child: InkWell(
          onTap: onTap,
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                '定时触发 · ${scheduleClock(local.hour, local.minute)}（本地）',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: kb.uiTextStyle(fontSize: 11, color: kb.fgMuted),
              ),
              Row(
                children: [
                  const Icon(LucideIcons.calendarClock, size: 13),
                  const SizedBox(width: 4),
                  Flexible(
                    child: Text(
                      trigger.instruction,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: kb.uiTextStyle(fontSize: 13, color: kb.fg),
                    ),
                  ),
                  const Icon(LucideIcons.chevronRight, size: 13),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}
