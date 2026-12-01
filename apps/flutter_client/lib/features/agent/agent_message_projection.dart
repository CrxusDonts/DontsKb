import 'agent_goal_operation.dart';
import 'agent_protocol.dart';

sealed class AgentStreamEntry {
  const AgentStreamEntry(this.id);
  final String id;
}

class AgentStreamGoal extends AgentStreamEntry {
  const AgentStreamGoal(
    super.id,
    this.text, {
    this.taskId,
    this.sourceRef,
    this.isActiveTask = false,
    this.pending = false,
    this.failed = false,
    this.waiting = false,
  });
  final bool pending;
  final bool failed;
  final bool waiting;
  final String text;
  final String? taskId;
  final Map<String, dynamic>? sourceRef;
  final bool isActiveTask;
}

class AgentStreamAssistant extends AgentStreamEntry {
  const AgentStreamAssistant(
    super.id,
    this.text, {
    required this.isStreaming,
    this.isProcessNote = false,
    this.references = const [],
  });
  final String text;
  final bool isStreaming;
  final bool isProcessNote;
  final List<Map<String, dynamic>> references;
}

class AgentStreamTask extends AgentStreamEntry {
  const AgentStreamTask(
    super.id,
    this.taskId,
    this.task, {
    this.hasAnswerFollowing = false,
  });
  final String taskId;
  final Map<String, dynamic> task;
  final bool hasAnswerFollowing;
}

class AgentStreamTaskFooter extends AgentStreamEntry {
  const AgentStreamTaskFooter(super.id, this.taskId, this.task);
  final String taskId;
  final Map<String, dynamic> task;
}

List<Map<String, dynamic>> _orderedQueuedTasks(
  List<Map<String, dynamic>> tasks,
) => tasks.where((task) => task['status'] == 'queued').toList()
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
    (task) => const {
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

List<AgentStreamEntry> projectAgentMessageStream(AgentSnapshot snapshot) {
  final queuedIds = agentWaitingQueue(snapshot.tasks)
      .map((task) => task['id'])
      .toSet();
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
    if (queuedIds.contains(task['id']) ||
        const {'removed', 'applied'}.contains(task['queueDisposition'])) {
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

  for (var i = 0; i < snapshot.messages.length; i++) {
    final message = snapshot.messages[i];
    final linkedTaskId = message['linkedTaskId'];
    final id = message['id'];
    final isLinked =
        (linkedTaskId is String &&
            snapshot.tasks.any((task) => task['id'] == linkedTaskId)) ||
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
      if (message['role'] == 'user') {
        final isFailed = message['_localFailed'] == true;
        final isWaiting = message['_localQueued'] == true;
        final isPending = message['_localPending'] == true || isFailed;
        entries.add(
          AgentStreamGoal(
            'cmsg:$msgId',
            content,
            pending: isPending,
            failed: isFailed,
            waiting: isWaiting,
          ),
        );
      } else {
        entries.add(
          AgentStreamAssistant(
            'cmsg:$msgId',
            content,
            isStreaming: false,
            references: agentList(message['references']),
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
    final sourceRef = agentMap(task['sourceRef']);
    // Step 1: User Goal Bubble.
    entries.add(
      AgentStreamGoal(
        'goal:$id',
        '${task['goal'] ?? ''}',
        taskId: id,
        sourceRef: sourceRef.isEmpty ? null : sourceRef,
        isActiveTask: isActive,
      ),
    );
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

    // Step 2: Process & Thought Flow (interim notes + execution timeline,
    // interactive ASK/proposal cards, deliverables, and gap/resume banners).
    for (final message in closed) {
      entries.add(
        AgentStreamAssistant(
          'msg:${message['id']}',
          '${message['text'] ?? ''}',
          isStreaming: false,
          isProcessNote: true,
        ),
      );
    }
    entries.add(
      AgentStreamTask(
        'task:$id',
        id,
        task,
        hasAnswerFollowing: hasAnswer || streaming,
      ),
    );

    // Step 3: Final Assistant Markdown Response -> quiet answer footer.
    if (hasAnswer) {
      entries.add(
        AgentStreamAssistant(
          finalMessage != null ? 'msg:${finalMessage['id']}' : 'answer:$id',
          answer,
          isStreaming: false,
        ),
      );
    } else if (streaming) {
      entries.add(
        AgentStreamAssistant('msg:$currentId', currentText, isStreaming: true),
      );
    }
    entries.add(AgentStreamTaskFooter('footer:$id', id, task));
  }
  return entries;
}
