import 'agent_goal_operation.dart';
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
  final List<Map<String, dynamic>> sentReferences;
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
      final persistedId = message['id'];
      final anchor =
          persistedId is String &&
              persistedId.isNotEmpty &&
              content.trim().isNotEmpty &&
              const {'user', 'assistant'}.contains(message['role']) &&
              message['_localPending'] != true &&
              message['_localFailed'] != true &&
              message['_localQueued'] != true
          ? (kind: 'message', id: persistedId, goalRevision: null)
          : null;
      if (message['role'] == 'user') {
        final isFailed = message['_localFailed'] == true;
        final isWaiting = message['_localQueued'] == true;
        final isPending = message['_localPending'] == true || isFailed;
        entries.add(
          AgentStreamGoal(
            'cmsg:$msgId',
            content,
            forkAnchor: anchor,
            sentReferences: agentList(message['sentReferences']),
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
    // Step 1: User Goal Bubble.
    entries.add(
      AgentStreamGoal(
        'goal:$id',
        goal,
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
      final messageId = message['id'] as String;
      final text = '${message['text'] ?? ''}';
      entries.add(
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
          forkAnchor: taskAnchor('task_answer', answer),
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
