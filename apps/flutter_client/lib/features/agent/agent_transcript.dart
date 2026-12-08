import 'agent_goal_operation.dart';
import 'agent_conversation_schedules.dart';
import 'agent_protocol.dart';

typedef AgentForkAnchor = ({String kind, String id, int? goalRevision});

sealed class AgentStreamEntry {
  const AgentStreamEntry(this.id, {this.forkAnchor});
  final String id;
  final AgentForkAnchor? forkAnchor;
}

class AgentStreamGoal extends AgentStreamEntry {
  const AgentStreamGoal(
    super.id,
    this.text, {
    super.forkAnchor,
    this.taskId,
    this.sourceRef,
    this.sentReferences = const [],
    this.isActiveTask = false,
    this.authoredByUser = true,
    this.pending = false,
    this.failed = false,
    this.waiting = false,
    this.localStatus,
    this.errorReason,
    this.errorCode,
    this.actionHint,
    this.operationId,
  });
  final bool pending;
  final bool failed;
  final bool waiting;
  final String? localStatus;
  final String? errorReason;
  final String? errorCode;
  final String? actionHint;
  final String? operationId;
  final String text;
  final String? taskId;
  final Map<String, dynamic>? sourceRef;
  final bool isActiveTask, authoredByUser;
  final List<Map<String, dynamic>> sentReferences;
}

class AgentScheduleEvent extends AgentStreamEntry {
  const AgentScheduleEvent(
    super.id,
    this.instruction, {
    this.taskId,
    this.scheduledFor,
    super.forkAnchor,
  });
  final String instruction;
  final String? taskId;
  final DateTime? scheduledFor;
}

class AgentStreamAssistant extends AgentStreamEntry {
  const AgentStreamAssistant(
    super.id,
    this.text, {
    super.forkAnchor,
    required this.isStreaming,
    this.isProcessNote = false,
    this.references = const [],
  });
  final String text;
  final bool isStreaming;
  final bool isProcessNote;
  final List<Map<String, dynamic>> references;
}

/// One task owns its execution, final/streaming reply and evidence.
class AgentRunTurn extends AgentStreamEntry {
  const AgentRunTurn(super.id, this.task, this.interim, this.answer);
  final Map<String, dynamic> task;
  final List<AgentStreamAssistant> interim;
  final AgentStreamAssistant? answer;
}

class AgentCompactionSummary extends AgentStreamEntry {
  const AgentCompactionSummary(
    super.id,
    this.summary, {
    this.compactedTurns,
    this.sourceChars,
    this.summaryChars,
    this.instruction,
  });

  final String summary;
  final int? compactedTurns;
  final int? sourceChars;
  final int? summaryChars;
  final String? instruction;
}

typedef AgentCompactionButtonState = ({bool enabled, String tooltip});

AgentCompactionButtonState agentConversationCompactionState(
  AgentSnapshot? snapshot, {
  bool compacting = false,
  bool switching = false,
  bool hasPendingSubmission = false,
}) {
  if (compacting) {
    return (enabled: false, tooltip: '正在压缩上下文…');
  }
  if (snapshot == null || switching) {
    return (enabled: false, tooltip: '当前会话暂无可压缩历史');
  }
  final hasActiveTask =
      hasPendingSubmission ||
      snapshot.tasks.any(
        (task) =>
            !isAgentTaskHiddenInLineage(task) &&
            const {
              'queued',
              'running',
              'stopping',
              'waiting_confirmation',
            }.contains(task['status']),
      );
  if (hasActiveTask) {
    return (enabled: false, tooltip: '当前有任务进行中，完成后可压缩上下文');
  }
  final terminalTasks = snapshot.tasks.where(
    (task) =>
        !isAgentTaskHiddenInLineage(task) &&
        const {'completed', 'blocked', 'cancelled'}.contains(task['status']),
  );
  final compactions = snapshot.messages
      .where((m) => m['kind'] == 'compaction_summary')
      .toList();
  if (compactions.isEmpty) {
    final hasForkHistory = snapshot.messages.any(
      (m) => m['kind'] == 'fork_history',
    );
    if (terminalTasks.isEmpty && !hasForkHistory) {
      return (enabled: false, tooltip: '当前会话暂无可压缩历史');
    }
    return (enabled: true, tooltip: '压缩上下文');
  }
  DateTime? lastCompactionAt;
  for (final compaction in compactions) {
    final parsed = DateTime.tryParse('${compaction['createdAt'] ?? ''}');
    if (parsed != null &&
        (lastCompactionAt == null || parsed.isAfter(lastCompactionAt))) {
      lastCompactionAt = parsed;
    }
  }
  if (lastCompactionAt != null) {
    final hasNewTerminalTask = terminalTasks.any((task) {
      final createdAt = DateTime.tryParse('${task['createdAt'] ?? ''}');
      return createdAt != null && createdAt.isAfter(lastCompactionAt!);
    });
    if (!hasNewTerminalTask) {
      return (enabled: false, tooltip: '距上次压缩后暂无新的可压缩对话');
    }
    return (enabled: true, tooltip: '压缩上下文');
  }
  final entries = agentTranscript(snapshot);
  final lastCompactionIndex = entries.lastIndexWhere(
    (entry) => entry is AgentCompactionSummary,
  );
  final hasLaterTerminal =
      lastCompactionIndex >= 0 &&
      entries
          .sublist(lastCompactionIndex + 1)
          .any(
            (entry) =>
                entry is AgentRunTurn &&
                const {
                  'completed',
                  'blocked',
                  'cancelled',
                }.contains(entry.task['status']),
          );
  if (!hasLaterTerminal) {
    return (enabled: false, tooltip: '距上次压缩后暂无新的可压缩对话');
  }
  return (enabled: true, tooltip: '压缩上下文');
}

List<Map<String, dynamic>> _orderedQueuedTasks(
  List<Map<String, dynamic>> tasks,
) =>
    tasks
        .where(
          (task) =>
              !isAgentTaskHiddenInLineage(task) && task['status'] == 'queued',
        )
        .toList()
      ..sort((a, b) {
        final aTime = DateTime.tryParse('${a['createdAt']}');
        final bTime = DateTime.tryParse('${b['createdAt']}');
        final timeOrder = (aTime?.microsecondsSinceEpoch ?? 0).compareTo(
          bTime?.microsecondsSinceEpoch ?? 0,
        );
        return timeOrder == 0 ? '${a['id']}'.compareTo('${b['id']}') : timeOrder;
      });

Map<String, dynamic>? agentLaunchingTask(List<Map<String, dynamic>> tasks) {
  if (tasks.any(
    (task) =>
        !isAgentTaskHiddenInLineage(task) &&
        const {
          'running',
          'stopping',
          'waiting_confirmation',
        }.contains(task['status']),
  )) {
    return null;
  }
  return _orderedQueuedTasks(tasks).firstOrNull;
}

List<Map<String, dynamic>> agentWaitingQueue(List<Map<String, dynamic>> tasks) {
  final launching = agentLaunchingTask(tasks);
  return _orderedQueuedTasks(tasks)
      .where(
        (task) =>
            task['id'] != launching?['id'] && agentCanWithdrawQueuedTask(task),
      )
      .toList();
}

List<AgentStreamEntry> agentTranscript(AgentSnapshot snapshot) {
  final queuedIds = agentWaitingQueue(snapshot.tasks)
      .map((task) => task['id'])
      .toSet();
  final userById = {
    for (final message in snapshot.messages)
      if (message['role'] == 'user' && message['id'] is String)
        message['id']: message,
  };
  final userByTask = {
    for (final message in userById.values)
      if (message['linkedTaskId'] is String) message['linkedTaskId']: message,
  };
  final linkedTriggerIds = <String>{
    for (final task in snapshot.tasks)
      if (task['triggerMessageId'] is String &&
          (task['triggerMessageId'] as String).isNotEmpty)
        task['triggerMessageId'] as String,
  };

  final timeline =
      <
        ({
          int timestampMicros,
          int bucket,
          int index,
          Map<String, dynamic>? task,
          Map<String, dynamic>? message,
        })
      >[];

  int parseTimestamp(Object? raw) {
    if (raw is! String || raw.isEmpty) return 0;
    return DateTime.tryParse(raw)?.microsecondsSinceEpoch ?? 0;
  }

  for (var i = 0; i < snapshot.tasks.length; i++) {
    final task = snapshot.tasks[i];
    if (queuedIds.contains(task['id']) || isAgentTaskHiddenInLineage(task)) {
      continue;
    }
    timeline.add((
      timestampMicros: parseTimestamp(task['createdAt']),
      bucket: 0,
      index: i,
      task: task,
      message: null,
    ));
  }

  final taskIds = {for (final task in snapshot.tasks) task['id']};
  for (var i = 0; i < snapshot.messages.length; i++) {
    final message = snapshot.messages[i];
    final linkedTaskId = message['linkedTaskId'];
    final id = message['id'];
    final isLinked =
        (linkedTaskId is String && taskIds.contains(linkedTaskId)) ||
        (id is String && linkedTriggerIds.contains(id));
    if (isLinked) continue;
    timeline.add((
      timestampMicros: parseTimestamp(message['createdAt']),
      bucket: 1,
      index: i,
      task: null,
      message: message,
    ));
  }

  timeline.sort((a, b) {
    // The server orders inherited turns by the source conversation's transcript.
    final aInherited = a.message?['kind'] == 'fork_history';
    final bInherited = b.message?['kind'] == 'fork_history';
    if (aInherited && bInherited) return a.index.compareTo(b.index);
    if (aInherited != bInherited) return aInherited ? -1 : 1;
    final timeCmp = a.timestampMicros.compareTo(b.timestampMicros);
    if (timeCmp != 0) return timeCmp;
    final bucketCmp = a.bucket.compareTo(b.bucket);
    if (bucketCmp != 0) return bucketCmp;
    return a.index.compareTo(b.index);
  });

  final entries = <AgentStreamEntry>[];
  for (final item in timeline) {
    if (item.message case final message?) {
      final msgId = '${message['id'] ?? item.index}';
      final content = '${message['content'] ?? ''}';
      if (message['kind'] == 'compaction_summary') {
        final meta = agentMap(message['compactionMeta']);
        final rawInstruction = meta['instruction'];
        final instruction =
            rawInstruction is String && rawInstruction.trim().isNotEmpty
            ? rawInstruction.trim()
            : null;
        entries.add(
          AgentCompactionSummary(
            'cmsg:$msgId',
            content,
            compactedTurns: meta['compactedTurns'] is int
                ? meta['compactedTurns'] as int
                : null,
            sourceChars: meta['sourceChars'] is int
                ? meta['sourceChars'] as int
                : null,
            summaryChars: meta['summaryChars'] is int
                ? meta['summaryChars'] as int
                : null,
            instruction: instruction,
          ),
        );
        continue;
      }
      final persistedId = message['id'];
      final scheduledHistory =
          message['kind'] == 'fork_history' && message['role'] == 'system';
      final anchor =
          persistedId is String &&
              persistedId.isNotEmpty &&
              content.trim().isNotEmpty &&
              (scheduledHistory ||
                  const {'user', 'assistant'}.contains(message['role'])) &&
              message['_localPending'] != true &&
              message['_localFailed'] != true &&
              message['_localQueued'] != true &&
              message['_localStatus'] == null
          ? (kind: 'message', id: persistedId, goalRevision: null)
          : null;
      if (scheduledHistory) {
        entries.add(
          AgentScheduleEvent('cmsg:$msgId', content, forkAnchor: anchor),
        );
      } else if (message['role'] == 'user') {
        final rawLocalStatus = message['_localStatus'] as String?;
        final isFailed =
            message['_localFailed'] == true || rawLocalStatus == 'rejected';
        final isWaiting = message['_localQueued'] == true;
        final isPending =
            message['_localPending'] == true ||
            isFailed ||
            rawLocalStatus != null;
        final localStatus =
            rawLocalStatus ??
            (isFailed
                ? 'rejected'
                : isPending
                ? 'sending'
                : null);
        entries.add(
          AgentStreamGoal(
            'cmsg:$msgId',
            content,
            forkAnchor: anchor,
            sentReferences: agentList(message['sentReferences']),
            pending: isPending,
            failed: isFailed,
            waiting: isWaiting,
            localStatus: localStatus,
            errorReason: message['_localErrorReason'] as String?,
            errorCode: message['_localErrorCode'] as String?,
            actionHint: message['_localActionHint'] as String?,
            operationId: message['operationId'] as String?,
          ),
        );
      } else {
        entries.add(
          AgentStreamAssistant(
            'cmsg:$msgId',
            content,
            isStreaming: false,
            forkAnchor: anchor,
            references: message['kind'] == 'fork_history'
                ? const []
                : agentList(message['references']),
          ),
        );
      }
      continue;
    }

    final task = item.task!;
    final id = '${task['id']}';
    final status = task['status'];
    final running = status == 'running';
    final isActive = const {
      'queued',
      'running',
      'stopping',
      'waiting_confirmation',
    }.contains(status);
    final trigger = userById[task['triggerMessageId']] ?? userByTask[id];
    final sentReferences = agentList(trigger?['sentReferences']);
    final sourceRef = agentMap(task['sourceRef']);
    final target = agentGoalTarget(task);
    AgentForkAnchor? taskAnchor(String kind, String text) =>
        target == null || text.trim().isEmpty
        ? null
        : (kind: kind, id: target.taskId, goalRevision: target.revision);
    final goal = '${task['goal'] ?? ''}';
    if (agentScheduleTrigger(task) case final run?) {
      entries.add(
        AgentScheduleEvent(
          'goal:$id',
          run.instruction,
          taskId: id,
          scheduledFor: run.scheduledFor,
          forkAnchor: taskAnchor('task_goal', goal),
        ),
      );
    } else {
      entries.add(
        AgentStreamGoal(
          'goal:$id',
          trigger?['content'] as String? ?? goal,
          authoredByUser: trigger != null,
          forkAnchor: taskAnchor('task_goal', goal),
          taskId: id,
          sentReferences: sentReferences,
          sourceRef:
              sourceRef.isEmpty ||
                  sentReferences.any(
                    (entry) =>
                        agentWorkRefKey(agentMap(entry['ref'])) ==
                        agentWorkRefKey(agentMap(sourceRef['ref'])),
                  )
              ? null
              : sourceRef,
          isActiveTask: isActive,
        ),
      );
    }
    final seen = <String>{};
    final closed = <Map<String, dynamic>>[];
    for (final message in <Map<String, dynamic>>[
      ...agentList(agentMap(task['messageHistory'])['items']),
      ...agentList(task['closedMessages']),
    ]) {
      if (message['id'] is String && seen.add(message['id'] as String)) {
        closed.add(message);
      }
    }
    final answer = task['answer'];
    final hasAnswer = answer is String && answer.isNotEmpty;
    final currentId = task['currentMessageId'];
    final currentText = task['currentText'];
    final hasCurrent =
        currentId is String &&
        !seen.contains(currentId) &&
        currentText is String &&
        currentText.isNotEmpty;
    final streaming =
        (running || status == 'stopping') && !hasAnswer && hasCurrent;
    if (hasCurrent && !streaming) {
      closed.add({'id': currentId, 'text': currentText});
    }
    final last = closed.lastOrNull;
    final finalMessage = hasAnswer && last?['text'] == answer
        ? closed.removeLast()
        : null;

    final interim = <AgentStreamAssistant>[];
    for (final message in closed) {
      final messageId = message['id'] as String;
      final text = '${message['text'] ?? ''}';
      interim.add(
        AgentStreamAssistant(
          'msg:$messageId',
          text,
          forkAnchor:
              seen.contains(messageId) &&
                  messageId.isNotEmpty &&
                  text.trim().isNotEmpty
              ? (kind: 'task_message', id: messageId, goalRevision: null)
              : null,
          isStreaming: false,
          isProcessNote: true,
        ),
      );
    }
    final reply = hasAnswer
        ? AgentStreamAssistant(
            finalMessage != null ? 'msg:${finalMessage['id']}' : 'answer:$id',
            answer,
            forkAnchor: taskAnchor('task_answer', answer),
            isStreaming: false,
          )
        : streaming
        ? AgentStreamAssistant('msg:$currentId', currentText, isStreaming: true)
        : null;
    entries.add(AgentRunTurn('task:$id', task, interim, reply));
  }
  return entries;
}
