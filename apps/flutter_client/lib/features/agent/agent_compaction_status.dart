// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/foundation.dart' show ValueListenable;
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_protocol.dart';
import 'agent_task_stream_hub.dart';

/// Returns whether an execution item represents an automatic context compaction
/// step (either by semantic `kind` or canonical tool `name`).
bool isAgentCompactionExecutionItem(Map<String, dynamic> item) =>
    item['kind'] == 'compaction' || item['name'] == 'context_compaction';

/// Returns whether [task] is currently performing an automatic context
/// compaction step.
bool isAgentTaskAutoCompacting(
  Map<String, dynamic> task, {
  String? liveAction,
  Iterable<Map<String, dynamic>>? executionItems,
}) {
  if (task['status'] != 'running') return false;
  final action = liveAction ?? task['currentAction'];
  if (action == 'context_compaction') return true;
  final items = executionItems ?? agentList(task['liveExecutionItems']);
  return items.any(
    (item) =>
        isAgentCompactionExecutionItem(item) && item['status'] == 'running',
  );
}

/// Returns whether any visible running task in [snapshot] is currently
/// auto-compacting context.
bool isAgentSnapshotAutoCompacting(AgentSnapshot? snapshot) {
  if (snapshot == null) return false;
  for (final task in snapshot.tasks) {
    if (!isAgentTaskHiddenInLineage(task) && isAgentTaskAutoCompacting(task)) {
      return true;
    }
  }
  return false;
}

/// Extracts completed auto-compaction execution item(s) from [task] (or an
/// explicit [executionItems] list).
List<Map<String, dynamic>> extractCompletedAgentCompactions(
  Map<String, dynamic> task, {
  Iterable<Map<String, dynamic>>? executionItems,
}) {
  final items = executionItems ?? agentList(task['liveExecutionItems']);
  return items
      .where(
        (item) =>
            isAgentCompactionExecutionItem(item) &&
            item['status'] == 'completed',
      )
      .toList(growable: false);
}

/// Formats the quiet inline completion pill label for completed auto-compaction
/// item(s): `已自动压缩上下文 · <preview>` or `已自动压缩上下文`.
String formatAgentCompletedCompactionLabel(List<Map<String, dynamic>> items) {
  if (items.isEmpty) return '';
  final latest = items.last;
  final preview = kbNonEmptyString(latest['preview'])?.trim();
  final prefix = items.length > 1
      ? '已自动压缩上下文 (${items.length} 次)'
      : '已自动压缩上下文';
  return preview == null || preview.isEmpty ? prefix : '$prefix · $preview';
}

/// Animated live/completed auto-compaction status slot rendered on a task turn.
///
/// Smoothly transitions via [AnimatedSize] + [AnimatedSwitcher] (respecting
/// reduced motion through [KbMotion.fastOf]) between:
/// - hidden when no auto-compaction has occurred,
/// - [AgentAutoCompactingStatus] while auto-compaction is running,
/// - [AgentAutoCompactedPill] once one or more compactions have completed.
class AgentTaskCompactionStatus extends StatelessWidget {
  const AgentTaskCompactionStatus({
    super.key,
    required this.task,
    this.taskStream,
    this.onOpenTrace,
  });

  final Map<String, dynamic> task;
  final ValueListenable<AgentTaskStreamState>? taskStream;
  final VoidCallback? onOpenTrace;

  Widget _buildForAction(BuildContext context, String? liveAction) {
    final autoCompacting = isAgentTaskAutoCompacting(
      task,
      liveAction: liveAction,
    );
    final completed = extractCompletedAgentCompactions(task);
    final Widget content;
    if (autoCompacting) {
      content = const Padding(
        key: ValueKey('agent-compaction-slot-live'),
        padding: EdgeInsets.only(top: 6, bottom: 2),
        child: Align(
          alignment: Alignment.centerLeft,
          child: AgentAutoCompactingStatus(),
        ),
      );
    } else if (completed.isNotEmpty) {
      content = Padding(
        key: ValueKey(
          'agent-compaction-slot-completed-${completed.length}-${completed.last['id'] ?? ''}',
        ),
        padding: const EdgeInsets.only(top: 6, bottom: 2),
        child: Align(
          alignment: Alignment.centerLeft,
          child: AgentAutoCompactedPill(
            items: completed,
            onTap: onOpenTrace,
          ),
        ),
      );
    } else {
      content = const SizedBox.shrink(
        key: ValueKey('agent-compaction-slot-empty'),
      );
    }

    final duration = KbMotion.fastOf(context);
    return KbAnimatedSize(
      duration: KbMotion.fast,
      curve: KbMotion.easeOut,
      alignment: Alignment.centerLeft,
      child: AnimatedSwitcher(
        duration: duration,
        switchInCurve: KbMotion.easeOut,
        switchOutCurve: KbMotion.easeIn,
        transitionBuilder: (child, animation) =>
            FadeTransition(opacity: animation, child: child),
        child: content,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final stream = taskStream;
    if (stream == null) {
      return _buildForAction(context, null);
    }
    return ValueListenableBuilder<AgentTaskStreamState>(
      valueListenable: stream,
      builder: (context, live, _) =>
          _buildForAction(context, live.currentAction),
    );
  }
}

/// Calm inline live status shown while a running task is auto-compacting
/// context (`✨ [spinner] 正在自动压缩上下文…`).
class AgentAutoCompactingStatus extends StatelessWidget {
  const AgentAutoCompactingStatus({super.key});

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Semantics(
      liveRegion: true,
      label: '正在自动压缩上下文…',
      child: Container(
        key: const ValueKey('agent-autocompact-live-status'),
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4.5),
        decoration: BoxDecoration(
          color: kb.subtle.withValues(alpha: 0.72),
          borderRadius: BorderRadius.circular(999),
          border: Border.all(color: kb.hairline, width: 0.5),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            Icon(LucideIcons.sparkles, size: 12, color: kb.amber),
            const SizedBox(width: 5),
            KbSpinner(size: 11.5, color: kb.amber),
            const SizedBox(width: 6),
            Flexible(
              child: Text(
                '正在自动压缩上下文…',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: kb.uiTextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w500,
                  color: kb.fgMuted,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Quiet clickable pill matching [AgentMemoryUpdatePill] styling, shown when a
/// task has completed one or more automatic context compactions.
///
/// Tapping opens the Trace workspace tab via [onTap].
class AgentAutoCompactedPill extends StatefulWidget {
  const AgentAutoCompactedPill({
    super.key,
    required this.items,
    this.onTap,
  });

  final List<Map<String, dynamic>> items;
  final VoidCallback? onTap;

  @override
  State<AgentAutoCompactedPill> createState() => _AgentAutoCompactedPillState();
}

class _AgentAutoCompactedPillState extends State<AgentAutoCompactedPill> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final label = formatAgentCompletedCompactionLabel(widget.items);
    if (label.isEmpty) return const SizedBox.shrink();
    final kb = context.kb;
    final clickable = widget.onTap != null;
    final bg = _hovered && clickable
        ? kb.well
        : kb.subtle.withValues(alpha: 0.72);

    return Semantics(
      button: clickable,
      label: label,
      child: MouseRegion(
        cursor: clickable ? SystemMouseCursors.click : MouseCursor.defer,
        onEnter: (_) => setState(() => _hovered = true),
        onExit: (_) => setState(() => _hovered = false),
        child: Material(
          color: Colors.transparent,
          borderRadius: BorderRadius.circular(999),
          child: InkWell(
            key: const ValueKey('agent-compaction-completed-pill'),
            borderRadius: BorderRadius.circular(999),
            onTap: widget.onTap,
            child: AnimatedContainer(
              duration: KbMotion.fastOf(context),
              padding: const EdgeInsets.symmetric(
                horizontal: 10,
                vertical: 4.5,
              ),
              decoration: BoxDecoration(
                color: bg,
                borderRadius: BorderRadius.circular(999),
                border: Border.all(color: kb.hairline, width: 0.5),
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  Icon(LucideIcons.sparkles, size: 12, color: kb.fgMuted),
                  const SizedBox(width: 5),
                  Flexible(
                    child: Text(
                      label,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: kb.uiTextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w500,
                        color: kb.fgMuted,
                      ),
                    ),
                  ),
                  if (clickable) ...<Widget>[
                    const SizedBox(width: 3),
                    Icon(
                      LucideIcons.chevronRight,
                      size: 12,
                      color: kb.fgFaint,
                    ),
                  ],
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
