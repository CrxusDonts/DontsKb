import 'package:flutter/foundation.dart';

import 'agent_protocol.dart';

typedef AgentTaskStreamState = ({
  String? currentMessageId,
  String currentText,
  String thinkingSummary,
  String? currentAction,
  String? lastLiveActivityKind,
});

AgentTaskStreamState agentTaskStreamStateFrom(Map<String, dynamic>? task) {
  if (task == null) {
    return (
      currentMessageId: null,
      currentText: '',
      thinkingSummary: '',
      currentAction: null,
      lastLiveActivityKind: null,
    );
  }
  return (
    currentMessageId: task['currentMessageId'] as String?,
    currentText: task['currentText'] as String? ?? '',
    thinkingSummary: task['thinkingSummary'] as String? ?? '',
    currentAction: task['currentAction'] as String?,
    lastLiveActivityKind: task['lastLiveActivityKind'] as String?,
  );
}

class _TrackedTaskStreamNotifier extends ValueNotifier<AgentTaskStreamState> {
  _TrackedTaskStreamNotifier(super.value);

  bool get isObserved => hasListeners;
}

class AgentTaskStreamHub {
  final _taskStreams = <String, _TrackedTaskStreamNotifier>{};

  ValueListenable<AgentTaskStreamState> listenableFor(
    String taskId,
    AgentSnapshot? snapshot,
  ) {
    return _taskStreams.putIfAbsent(taskId, () {
      final task = snapshot?.tasks.where((t) => t['id'] == taskId).firstOrNull;
      return _TrackedTaskStreamNotifier(agentTaskStreamStateFrom(task));
    });
  }

  void sync(AgentSnapshot? snapshot, {Iterable<String>? onlyTaskIds}) {
    if (_taskStreams.isEmpty) return;
    final tasks = snapshot?.tasks ?? const <Map<String, dynamic>>[];
    final ids = onlyTaskIds ?? _taskStreams.keys;
    for (final taskId in ids) {
      final notifier = _taskStreams[taskId];
      if (notifier == null) continue;
      final task = tasks.where((t) => t['id'] == taskId).firstOrNull;
      notifier.value = agentTaskStreamStateFrom(task);
    }
  }

  bool needsFallbackNotify(Set<String> taskIds) {
    for (final taskId in taskIds) {
      final notifier = _taskStreams[taskId];
      if (notifier == null || !notifier.isObserved) {
        return true;
      }
    }
    return false;
  }

  void dispose() {
    for (final notifier in _taskStreams.values) {
      notifier.dispose();
    }
    _taskStreams.clear();
  }
}
