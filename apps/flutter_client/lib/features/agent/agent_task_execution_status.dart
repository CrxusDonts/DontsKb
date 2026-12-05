import '../../ui/core/ui_core.dart';
import 'agent_execution_details.dart';
import 'agent_execution_history.dart';
import 'agent_protocol.dart';
import 'agent_ui_kit.dart';

bool agentTaskIsActive(Map<String, dynamic> task) =>
    task['status'] == 'running' || task['status'] == 'stopping';

bool agentTaskHasAnswer(Map<String, dynamic> task, {String? liveText}) =>
    (liveText?.trim().isNotEmpty == true) ||
    (task['currentText'] as String?)?.trim().isNotEmpty == true ||
    (task['answer'] as String?)?.trim().isNotEmpty == true ||
    agentList(task['closedMessages']).isNotEmpty ||
    agentList(agentMap(task['messageHistory'])['items']).isNotEmpty;

bool agentTaskIsThinking(
  Map<String, dynamic> task, {
  String? liveAction,
  String? liveActivityKind,
  String? liveText,
}) {
  final action = liveAction ?? task['currentAction'];
  final kind = liveActivityKind ?? task['lastLiveActivityKind'];
  return agentTaskIsActive(task) &&
      !agentTaskHasAnswer(task, liveText: liveText) &&
      (action == null || action == '' || action == 'model') &&
      kind == 'thinking_delta';
}

String agentTaskApprovalsKey(Map<String, dynamic> task) =>
    agentList(task['proposals'])
        .map((item) => '${item['id']}:${item['status']}')
        .join('|');

String? formatAgentTaskExecutionDuration(Object? rawMillis) {
  if (rawMillis is! num || rawMillis < 1000) return null;
  final millis = rawMillis.toInt();
  final formatted = kbFormatChineseDuration(millis);
  final seconds = millis ~/ 1000;
  return seconds >= 60 && seconds % 60 == 0 ? '$formatted 0 秒' : formatted;
}

String agentTaskToolActivePhrase(String label) {
  if (label.startsWith('正在')) return label;
  return '正在$label';
}

bool agentTaskExecutionItemNeedsAttention(Map<String, dynamic> item) => const {
  'failed',
  'needs_correction',
  'unknown',
  'interrupted',
  'waiting_confirmation',
  'rejected',
}.contains(item['status']);

List<Map<String, dynamic>> orderAgentTaskExecutionItems(
  AgentExecutionHistory history,
  Map<String, dynamic> task,
) {
  final merged = history.withLiveItems(agentList(task['liveExecutionItems']));
  final hasAnswer = agentTaskHasAnswer(task);
  final rows = merged.values
      .where((item) => !hasAnswer || item['status'] != 'final_candidate')
      .toList();
  // Keep ordinal order for events recorded at the same instant.
  final ordered =
      [
        for (final (index, item) in rows.indexed)
          (
            index: index,
            item: item,
            start:
                DateTime.tryParse('${item['startedAt'] ?? ''}')
                    ?.microsecondsSinceEpoch ??
                0,
          ),
      ]..sort(
        (a, b) => a.start == b.start
            ? a.index.compareTo(b.index)
            : a.start.compareTo(b.start),
      );
  return ordered.map((row) => row.item).toList();
}

String buildAgentTaskExecutionHeaderLabel(
  Map<String, dynamic> task,
  Iterable<Map<String, dynamic>> ordered, {
  required bool createdSchedule,
  String? liveAction,
  String? liveActivityKind,
  String? liveText,
}) {
  if (agentTaskIsActive(task)) {
    if (task['status'] == 'stopping') return '正在停止…';
    if (agentTaskIsThinking(
      task,
      liveAction: liveAction,
      liveActivityKind: liveActivityKind,
      liveText: liveText,
    )) {
      return '正在思考';
    }
    final running = ordered.where((e) => e['status'] == 'running').lastOrNull;
    if (running != null) {
      return agentTaskToolActivePhrase(agentExecutionItemLabel(running));
    }
    final currentAction = liveAction ?? task['currentAction'];
    if (currentAction is String &&
        currentAction.isNotEmpty &&
        currentAction != 'model') {
      return agentTaskToolActivePhrase(agentExecutionToolLabel(currentAction));
    }
    return agentTaskHasAnswer(task, liveText: liveText) ? '正在回复' : '正在处理';
  }

  final pending = agentList(task['proposals'])
      .where((p) => p['status'] == 'pending')
      .firstOrNull;
  if (pending != null) {
    return '${pending['kind'] == 'user_input' ? '等待回答' : '等待确认'} · ${pending['summary'] ?? '待处理提案'}';
  }
  final failed = ordered.where(agentTaskExecutionItemNeedsAttention).lastOrNull;
  if (task['status'] != 'completed') {
    return failed == null
        ? '执行记录'
        : '${agentExecutionStatusLabel(failed['status'])} · ${agentExecutionItemLabel(failed)}';
  }
  final deliveries = agentList(task['deliveries']);
  final gap = deliveries
      .where(
        (item) => item['required'] == true && item['status'] != 'delivered',
      )
      .firstOrNull;
  final delivered = deliveries
      .where(
        (item) =>
            item['status'] == 'delivered' &&
            item['kind'] != 'answer' &&
            item['label'] is String,
      )
      .firstOrNull;
  final label = gap != null
      ? '${gap['label'] ?? '交付项'} · ${agentDeliveryStatusMeta(gap['status']).label}'
      : createdSchedule
      ? '已创建定时计划'
      : delivered != null
      ? '已交付 · ${delivered['label']}'
      : kbNonEmptyString(task['answer']) != null
      ? '已生成回答'
      : '处理完成';
  final duration = formatAgentTaskExecutionDuration(task['activeMillis']);
  return duration == null ? label : '$label · $duration';
}
