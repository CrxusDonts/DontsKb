// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_goal_operation.dart';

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
    required this.onAction,
  });

  static const rowHeight = 40.0;

  final List<Map<String, dynamic>> tasks;
  final ScrollController scrollController;
  final double maxHeight;
  final bool enabled;
  final AgentGoalTarget? runningTarget;
  final AgentQueueOperation? Function(String) pendingAction;
  final ValueChanged<Map<String, dynamic>> onEdit;
  final void Function(AgentGoalTarget, AgentQueueAction, AgentGoalTarget?)
  onAction;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Align(
      alignment: Alignment.center,
      child: Container(
        constraints: const BoxConstraints(maxWidth: 740),
        margin: const EdgeInsets.fromLTRB(16, 0, 16, 4),
        padding: const EdgeInsets.fromLTRB(10, 5, 6, 3),
        decoration: BoxDecoration(
          color: kb.subtle,
          borderRadius: BorderRadius.circular(10),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              '待执行 · ${tasks.length}',
              style: kb.uiTextStyle(fontSize: 11, color: kb.fgMuted),
            ),
            ConstrainedBox(
              constraints: BoxConstraints(maxHeight: maxHeight),
              child: Scrollbar(
                controller: scrollController,
                child: ListView.builder(
                  controller: scrollController,
                  itemExtent: rowHeight,
                  primary: false,
                  shrinkWrap: true,
                  padding: EdgeInsets.zero,
                  itemCount: tasks.length,
                  itemBuilder: (context, index) {
                    final task = tasks[index];
                    final source = agentGoalTarget(task);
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
                            style: kb.uiTextStyle(
                              fontSize: 11,
                              color: kb.fgMuted,
                            ),
                          ),
                        ),
                        Expanded(
                          child: Tooltip(
                            message: '${task['goal'] ?? ''}',
                            child: Text(
                              '${task['goal'] ?? ''}',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: kb.uiTextStyle(fontSize: 13, color: kb.fg),
                            ),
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
