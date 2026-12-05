import 'dart:async';

import 'package:flutter/foundation.dart';

import '../../data/api_client.dart';
import 'agent_feedback.dart';
import 'agent_protocol.dart';

String agentScheduleStatusLabel(String status) => switch (status) {
  'active' => '已安排',
  'paused' => '已暂停',
  'completed' => '已触发',
  'cancelled' => '已取消',
  _ => status,
};

typedef AgentScheduleTrigger = ({String instruction, DateTime scheduledFor});
AgentScheduleTrigger? agentScheduleTrigger(Map<String, dynamic> task) {
  final run = agentMap(task['scheduleTrigger']);
  final scheduledFor = DateTime.tryParse('${run['scheduledFor'] ?? ''}');
  if (run['scheduleId'] is! String ||
      run['instruction'] is! String ||
      scheduledFor == null) {
    return null;
  }
  return (
    instruction: run['instruction'] as String,
    scheduledFor: scheduledFor,
  );
}

class AgentSchedule {
  AgentSchedule.fromJson(Map<String, dynamic> json)
    : id = json['id'] as String,
      taskId = json['createdByTaskId'] as String,
      instruction = json['instruction'] as String,
      type = json['type'] as String,
      runAt = DateTime.tryParse('${json['runAt']}'),
      cron = json['cron'] as String?,
      timeZone = json['timeZone'] as String,
      nextRunAt = DateTime.tryParse('${json['nextRunAt']}'),
      status = json['status'] as String,
      pauseReason = json['pauseReason'] as String?,
      version = json['version'] as int;

  final String id, taskId, instruction, type, timeZone, status;
  final DateTime? runAt, nextRunAt;
  final String? cron, pauseReason;
  final int version;
  bool get editable => status == 'active' || status == 'paused';
}

/// Each selection has its own store. A late list or mutation can only update
/// the same account and selection, and can never roll back a newer version.
class AgentConversationSchedules {
  AgentConversationSchedules({
    required this.api,
    required String conversationId,
    required this.isCurrent,
    required this.feedback,
    required this.onChanged,
  }) : path =
           '/api/v1/agent/conversations/${Uri.encodeComponent(conversationId)}/schedules';

  final ApiClient api;
  final String path;
  final bool Function() isCurrent;
  final void Function() onChanged;
  final AgentFeedback feedback;
  final _records = <String, AgentSchedule>{};
  final _pending = <String>{};
  final _selected = ValueNotifier(true);
  ValueListenable<bool> get selected => _selected;

  void close() {
    // A controller can be disposed while its screen is being removed. Dismiss
    // any route belonging to that selection after the current build finishes.
    scheduleMicrotask(() {
      _selected.value = false;
      _selected.dispose();
    });
  }

  int _read = 0;

  Iterable<AgentSchedule> forTask(Object? id) => isCurrent()
      ? _records.values.where((record) => record.taskId == id)
      : const [];
  int get count => isCurrent() ? _records.length : 0;
  bool busy(String id) => _pending.contains(id);

  void _accept(AgentSchedule record) {
    if (record.version >= (_records[record.id]?.version ?? 0)) {
      _records[record.id] = record;
    }
  }

  Future<void> reload() async {
    if (!isCurrent()) return;
    final request = ++_read;
    try {
      final rows = await api.get(path);
      if (!isCurrent() || request != _read) return;
      for (final row in agentList(rows)) {
        _accept(AgentSchedule.fromJson(row));
      }
      feedback.set(AgentFeedbackSource.schedules, null);
    } catch (error) {
      if (!isCurrent() || request != _read) return;
      feedback.set(
        AgentFeedbackSource.schedules,
        '读取定时任务失败：$error',
        retry: reload,
      );
    }
    onChanged();
  }

  Future<void> change(
    AgentSchedule record,
    String action, [
    Map<String, Object?> definition = const {},
  ]) async {
    if (!isCurrent()) throw StateError('会话已切换');
    if (_records[record.id]?.version != record.version) {
      throw StateError('定时任务已更新，请重新打开');
    }
    if (!_pending.add(record.id)) throw StateError('正在更新定时任务');
    onChanged();
    try {
      final response = await api.post(
        '$path/${Uri.encodeComponent(record.id)}/changes',
        data: {
          'action': action,
          'expectedVersion': record.version,
          ...definition,
        },
      );
      if (!isCurrent()) return;
      final updated = AgentSchedule.fromJson(agentMap(response));
      if (updated.id != record.id) throw const FormatException('定时任务回执不匹配');
      _accept(updated);
    } catch (error) {
      if (isCurrent()) await reload();
      if (error is ApiException && error.statusCode == 409) {
        throw StateError('定时任务状态已变化，请重新打开后再操作');
      }
      rethrow;
    } finally {
      _pending.remove(record.id);
      if (isCurrent()) onChanged();
    }
  }

  static bool shouldReload(AgentEvent event) {
    final item = agentMap(event.payload['executionItem']);
    final task = agentMap(event.payload['task']);
    return event.kind == 'schedule_changed' ||
        (event.kind == 'activity' &&
            item['name'] == 'manage_schedule' &&
            item['status'] == 'completed') ||
        event.kind == 'result' ||
        (event.kind == 'task' && task['status'] == 'completed');
  }
}
