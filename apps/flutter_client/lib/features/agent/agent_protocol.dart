import 'dart:convert';

class ResyncRequired implements Exception {}

Map<String, dynamic> agentMap(Object? value) =>
    value is Map ? Map<String, dynamic>.from(value) : <String, dynamic>{};
List<Map<String, dynamic>> agentList(Object? value) =>
    value is List ? value.map(agentMap).toList() : [];

void mergeExecutionItem(
  Map<String, Map<String, dynamic>> items,
  Map<String, dynamic> item,
) {
  final id = item['id'];
  if (id is! String || id.isEmpty) return;
  final previous = items[id];
  final revision = item['revision'];
  final previousRevision = previous?['revision'];
  if (previous == null ||
      (revision is int ? revision : 0) >=
          (previousRevision is int ? previousRevision : 0)) {
    items[id] = item;
  }
}

String? agentWorkRefKey(Map<String, dynamic> ref) {
  final type = ref['refType'];
  return switch (type) {
    'material'
        when ref['sourceTaskId'] is String && ref['materialId'] is String =>
      'material:${ref['sourceTaskId']}:${ref['materialId']}',
    'document' when ref['documentId'] is String && ref['revision'] is int =>
      'document:${ref['documentId']}:r${ref['revision']}',
    'capture' when ref['captureId'] is String && ref['revision'] is int =>
      'capture:${ref['captureId']}:r${ref['revision']}',
    'output'
        when ref['sourceTaskId'] is String &&
            ref['outputId'] is String &&
            ref['version'] is int =>
      'output:${ref['sourceTaskId']}:${ref['outputId']}:v${ref['version']}',
    'proposal' when ref['proposalId'] is String =>
      'proposal:${ref['proposalId']}',
    'task' when ref['taskId'] is String && ref['goalRevision'] is int =>
      'task:${ref['taskId']}:r${ref['goalRevision']}',
    _ => null,
  };
}

final class AgentDocumentDraft {
  const AgentDocumentDraft.create() : documentId = null, baseRevision = null;

  const AgentDocumentDraft.insert(
    String this.documentId,
    int this.baseRevision,
  );

  final String? documentId;
  final int? baseRevision;

  Map<String, Object> toJson() => {
    'kind': documentId == null ? 'create' : 'insert',
    'documentId': ?documentId,
    'baseRevision': ?baseRevision,
  };
}

class AgentEvent {
  AgentEvent(
    this.conversationId,
    this.taskId,
    this.sequence,
    this.kind,
    this.payload,
  );
  final String conversationId, kind;
  final String? taskId;
  final int sequence;
  final Map<String, dynamic> payload;
  factory AgentEvent.fromJson(Object? raw, String conversationId) {
    final v = agentMap(raw), payload = agentMap(v['payload']);
    const kinds = {
      'message',
      'delivery',
      'task',
      'message_delta',
      'message_closed',
      'result',
      'error',
      'activity',
      'approval',
      'thinking_delta',
      'sandbox_state',
      'workspace_checkpointed',
      'workspace_output',
      'sandbox_command',
      'schedule_changed',
      'approval_mode_changed',
    };
    final kind = v['kind'];
    final taskId = v['taskId'];
    final isMessage = kind == 'message';
    if (v['schemaVersion'] != 2 ||
        v['conversationId'] != conversationId ||
        (taskId != null && taskId is! String) ||
        (!isMessage &&
            kind != 'schedule_changed' &&
            kind != 'approval_mode_changed' &&
            (taskId is! String || taskId.isEmpty)) ||
        v['eventId'] is! String ||
        v['sequence'] is! int ||
        (v['sequence'] as int) < 1 ||
        !kinds.contains(kind) ||
        v['payload'] is! Map ||
        ((kind == 'message_delta' || kind == 'message_closed') &&
            (payload['messageId'] is! String || payload['messageId'] == '')) ||
        (isMessage &&
            (payload['message'] is! Map ||
                agentMap(payload['message'])['id'] is! String ||
                (agentMap(payload['message'])['id'] as String).isEmpty))) {
      throw ResyncRequired();
    }
    return AgentEvent(
      conversationId,
      taskId as String?,
      v['sequence'] as int,
      kind as String,
      payload,
    );
  }
}

Stream<AgentEvent> parseAgentEvents(
  Stream<List<int>> bytes,
  String conversationId,
) async* {
  var buffer = '';
  await for (final chunk in bytes.transform(utf8.decoder)) {
    buffer += chunk;
    if (buffer.length > 196608) throw ResyncRequired();
    while (true) {
      final boundary = RegExp(r'\r?\n\r?\n').firstMatch(buffer);
      if (boundary == null) break;
      final frame = buffer.substring(0, boundary.start);
      buffer = buffer.substring(boundary.end);
      final lines = frame.split(RegExp(r'\r?\n'));
      final eventLines = lines.where((line) => line.startsWith('event:'));
      final kind = eventLines.isEmpty
          ? ''
          : eventLines.last.substring(6).replaceFirst(RegExp(r'^ '), '');
      if (kind == 'heartbeat') continue;
      final data = lines
          .where((line) => line.startsWith('data:'))
          .map((line) => line.substring(5).replaceFirst(RegExp(r'^ '), ''))
          .join('\n');
      if (data.isEmpty) continue;
      try {
        yield AgentEvent.fromJson(jsonDecode(data), conversationId);
      } catch (_) {
        throw ResyncRequired();
      }
    }
  }
}

AgentSnapshot applyAgentEvent(AgentSnapshot snapshot, AgentEvent event) =>
    snapshot.apply(event);

class AgentSnapshot {
  AgentSnapshot(
    this.conversation,
    this.tasks,
    this.sequence, {
    this.messages = const [],
    this.visibleRefs = const [],
  });
  final Map<String, dynamic> conversation;
  final List<Map<String, dynamic>> messages;
  final List<Map<String, dynamic>> tasks;
  final List<Map<String, dynamic>> visibleRefs;
  final int sequence;

  List<Map<String, dynamic>> get references => visibleRefs;

  factory AgentSnapshot.fromJson(Object? raw) {
    final v = agentMap(raw), conversation = agentMap(v['conversation']);
    if (conversation['id'] is! String ||
        v['sequence'] is! int ||
        v['tasks'] is! List ||
        (v['messages'] != null && v['messages'] is! List) ||
        (v['references'] != null && v['references'] is! List)) {
      throw ResyncRequired();
    }
    return AgentSnapshot(
      conversation,
      agentList(v['tasks']),
      v['sequence'] as int,
      messages: agentList(v['messages']),
      visibleRefs: agentList(v['references']),
    );
  }

  AgentSnapshot withConversation(Map<String, dynamic> summary) =>
      identical(summary, conversation)
      ? this
      : AgentSnapshot(
          summary,
          tasks,
          sequence,
          messages: messages,
          visibleRefs: visibleRefs,
        );

  static const _liveActivityKeys = [
    'liveExecutionItems',
    'thinkingSummary',
    'thinkingSummaryBytes',
    'lastLiveActivityKind',
  ];

  AgentSnapshot retainingActivityFrom(AgentSnapshot previous) {
    if (previous.conversation['id'] != conversation['id']) return this;
    final oldTasks = {for (final task in previous.tasks) task['id']: task};
    final reconciled = messages
        .map((m) => Map<String, dynamic>.from(m))
        .toList();
    for (final message in previous.messages.where(
      (m) => m['_localPending'] == true,
    )) {
      _upsertMessage(reconciled, message);
    }
    return AgentSnapshot(
      conversation,
      [
        for (final task in tasks)
          if (oldTasks[task['id']] case final old?
              when old['goalRevision'] == task['goalRevision'])
            {
              ...task,
              for (final key in _liveActivityKeys)
                if (old.containsKey(key)) key: old[key],
            }
          else
            task,
      ],
      sequence,
      messages: reconciled,
      visibleRefs: visibleRefs,
    );
  }

  AgentSnapshot withPendingMessage(Map<String, dynamic> message) {
    final next = messages.map((m) => Map<String, dynamic>.from(m)).toList();
    _upsertMessage(next, message);
    return AgentSnapshot(
      conversation,
      tasks,
      sequence,
      messages: next,
      visibleRefs: visibleRefs,
    );
  }

  AgentSnapshot markMessageFailed(String operationId) {
    final next = messages
        .map(
          (m) => m['operationId'] == operationId && m['_localPending'] == true
              ? {...m, '_localFailed': true}
              : m,
        )
        .toList();
    return AgentSnapshot(
      conversation,
      tasks,
      sequence,
      messages: next,
      visibleRefs: visibleRefs,
    );
  }

  /// Synchronously merges a single updated delegated task (e.g. from single-stop)
  /// without advancing [sequence], so subsequent monotonic SSE events still apply.
  AgentSnapshot withUpdatedDelegatedTask(
    String taskId,
    Map<String, dynamic> delegatedTask,
  ) {
    final childId = delegatedTask['id'];
    if (childId is! String || childId.isEmpty) return this;
    var changed = false;
    final nextTasks = tasks.map((task) {
      if (task['id'] != taskId) return task;
      final currentChildren = agentList(task['delegatedTasks']);
      final nextChildren = <Map<String, dynamic>>[];
      var matched = false;
      for (final child in currentChildren) {
        if (child['id'] == childId) {
          nextChildren.add(Map<String, dynamic>.from(delegatedTask));
          matched = true;
        } else {
          nextChildren.add(child);
        }
      }
      if (!matched) {
        nextChildren.add(Map<String, dynamic>.from(delegatedTask));
      }
      changed = true;
      return {...task, 'delegatedTasks': nextChildren};
    }).toList();
    if (!changed) return this;
    return AgentSnapshot(
      conversation,
      nextTasks,
      sequence,
      messages: messages,
      visibleRefs: visibleRefs,
    );
  }

  /// Idempotently merges messages and any created/updated task returned in
  /// `AgentMessageAccepted` without advancing [sequence], so subsequent
  /// monotonic SSE events still apply cleanly.
  AgentSnapshot withAcceptedMessages(Map<String, dynamic> accepted) {
    final userMsg = agentMap(accepted['userMessage']);
    final assistantMsg = agentMap(accepted['assistantMessage']);
    final acceptedTask = agentMap(accepted['task']);
    final hasUser =
        userMsg['id'] is String && (userMsg['id'] as String).isNotEmpty;
    final hasAssistant =
        assistantMsg['id'] is String &&
        (assistantMsg['id'] as String).isNotEmpty;
    final hasTask =
        acceptedTask['id'] is String &&
        (acceptedTask['id'] as String).isNotEmpty &&
        acceptedTask['status'] is String &&
        (acceptedTask['status'] as String).isNotEmpty;
    if (!hasUser && !hasAssistant && !hasTask) return this;
    final nextMessages = messages
        .map((m) => Map<String, dynamic>.from(m))
        .toList();
    if (hasUser) {
      _upsertMessage(nextMessages, userMsg);
    }
    if (hasAssistant) _upsertMessage(nextMessages, assistantMsg);
    final nextTasks = tasks.map((t) => Map<String, dynamic>.from(t)).toList();
    if (hasTask && !nextTasks.any((t) => t['id'] == acceptedTask['id'])) {
      nextTasks.add(acceptedTask);
    }
    return AgentSnapshot(
      conversation,
      nextTasks,
      sequence,
      messages: nextMessages,
      visibleRefs: visibleRefs,
    );
  }

  /// Idempotently merges a completed conversation compaction summary message
  /// without advancing [sequence], so subsequent monotonic SSE events still
  /// apply cleanly without duplicates.
  AgentSnapshot withCompaction(Map<String, dynamic> compaction) {
    final messageId = compaction['messageId'];
    if (messageId is! String || messageId.isEmpty) return this;
    final convId = compaction['conversationId'] ?? conversation['id'];
    if (convId != conversation['id']) return this;
    final summary = compaction['summary'];
    if (summary is! String) return this;
    final nextMessages = messages
        .map((m) => Map<String, dynamic>.from(m))
        .toList();
    final rawInstruction = compaction['instruction'];
    final instruction =
        rawInstruction is String && rawInstruction.trim().isNotEmpty
        ? rawInstruction.trim()
        : null;
    final meta = <String, dynamic>{
      if (compaction['compactedTurns'] is int)
        'compactedTurns': compaction['compactedTurns'],
      if (compaction['sourceChars'] is int)
        'sourceChars': compaction['sourceChars'],
      if (compaction['summaryChars'] is int)
        'summaryChars': compaction['summaryChars'],
      'instruction': ?instruction,
    };
    _upsertMessage(nextMessages, <String, dynamic>{
      'id': messageId,
      'conversationId': convId,
      'role': 'system',
      'kind': 'compaction_summary',
      'content': summary,
      'compactionMeta': meta,
      if (compaction['createdAt'] is String)
        'createdAt': compaction['createdAt'],
    });
    return AgentSnapshot(
      conversation,
      tasks,
      sequence,
      messages: nextMessages,
      visibleRefs: visibleRefs,
    );
  }

  AgentSnapshot apply(AgentEvent event) {
    if (event.conversationId != conversation['id']) throw ResyncRequired();
    if (event.sequence <= sequence) return this;
    if (event.sequence != sequence + 1) throw ResyncRequired();
    if (event.kind == 'schedule_changed') {
      return AgentSnapshot(
        {...conversation, 'sequence': event.sequence},
        tasks,
        event.sequence,
        messages: messages,
        visibleRefs: visibleRefs,
      );
    }
    if (event.kind == 'approval_mode_changed') {
      final mode = event.payload['approvalMode'];
      if (mode != 'default' && mode != 'bypass') {
        throw ResyncRequired();
      }
      return AgentSnapshot(
        {...conversation, 'approvalMode': mode, 'sequence': event.sequence},
        tasks,
        event.sequence,
        messages: messages,
        visibleRefs: visibleRefs,
      );
    }
    final next = tasks.map((t) => Map<String, dynamic>.from(t)).toList();
    final nextMessages = messages
        .map((m) => Map<String, dynamic>.from(m))
        .toList();
    final nextRefs = visibleRefs
        .map((r) => Map<String, dynamic>.from(r))
        .toList();
    final eventTaskId = event.taskId;
    final index = eventTaskId == null
        ? -1
        : next.indexWhere((t) => t['id'] == eventTaskId);
    final update = event.payload['task'];
    final sandbox = agentMap(event.payload['sandbox']);
    final output = agentMap(sandbox['output']);
    final command = agentMap(sandbox['command']);
    final execution = event.payload['executionItem'];
    final reference = event.payload['reference'];
    if (reference is Map) {
      _upsertReference(nextRefs, agentMap(reference));
    }

    int mergeTaskUpdate(Map<String, dynamic> incoming) {
      if (incoming['id'] != eventTaskId ||
          incoming['conversationId'] != event.conversationId ||
          incoming['goalRevision'] is! int) {
        throw ResyncRequired();
      }
      final triggerId = incoming['triggerMessageId'];
      if (triggerId is String && triggerId.isNotEmpty) {
        final msgIdx = nextMessages.indexWhere((m) => m['id'] == triggerId);
        if (msgIdx >= 0 && nextMessages[msgIdx]['linkedTaskId'] == null) {
          nextMessages[msgIdx]['linkedTaskId'] = incoming['id'];
        }
      }
      if (index < 0) {
        next.add(incoming);
        return next.length - 1;
      }
      final old = next[index];
      if (old['messageHistory'] != null &&
          old['goalRevision'] != incoming['goalRevision']) {
        throw ResyncRequired();
      }
      for (final key in [
        'messageHistory',
        'closedMessages',
        'sandboxCommands',
        'currentMessageId',
        'currentText',
        'workspaceOutputs',
        'inputAssets',
        'deliveries',
      ]) {
        if (!incoming.containsKey(key) && old.containsKey(key)) {
          incoming[key] = old[key];
        }
      }
      if (old['goalRevision'] == incoming['goalRevision']) {
        if (!incoming.containsKey('delegatedTasks') &&
            old.containsKey('delegatedTasks')) {
          incoming['delegatedTasks'] = old['delegatedTasks'];
        }
        for (final key in _liveActivityKeys) {
          if (old.containsKey(key)) incoming[key] = old[key];
        }
      }
      next[index] = incoming;
      return index;
    }

    if (event.kind == 'message') {
      final rawMsg = event.payload['message'];
      if (rawMsg is! Map) throw ResyncRequired();
      final msg = agentMap(rawMsg);
      if (msg['id'] is! String ||
          (msg['id'] as String).isEmpty ||
          (msg['conversationId'] != null &&
              msg['conversationId'] != event.conversationId)) {
        throw ResyncRequired();
      }
      _upsertMessage(nextMessages, msg);
      if (update is Map && eventTaskId != null) {
        mergeTaskUpdate(agentMap(update));
      }
    } else if (event.kind == 'delivery') {
      final rawDeliveries = event.payload['deliveries'];
      if (eventTaskId == null || (rawDeliveries is! List && update is! Map)) {
        throw ResyncRequired();
      }
      var resolvedIndex = index;
      if (update is Map) {
        resolvedIndex = mergeTaskUpdate(agentMap(update));
      }
      if (resolvedIndex < 0) throw ResyncRequired();
      if (rawDeliveries is List) {
        next[resolvedIndex]['deliveries'] = agentList(rawDeliveries);
      }
    } else if (event.kind == 'thinking_delta') {
      final text = event.payload['text'];
      if (index < 0 || text is! String) throw ResyncRequired();
      final task = next[index];
      _appendThinkingSummary(task, text);
      task['lastLiveActivityKind'] = event.kind;
    } else if (event.kind == 'activity' && execution != null) {
      final item = agentMap(execution);
      final id = item['id'];
      final revision = item['revision'];
      if (index < 0 ||
          item['taskId'] != eventTaskId ||
          id is! String ||
          id.isEmpty ||
          revision is! int ||
          revision < 1) {
        throw ResyncRequired();
      }
      final task = next[index];
      final items = <String, Map<String, dynamic>>{};
      for (final old in agentList(task['liveExecutionItems'])) {
        mergeExecutionItem(items, old);
      }
      mergeExecutionItem(items, item);
      task['liveExecutionItems'] = items.values.toList();
      task['lastLiveActivityKind'] = event.kind;
    } else if (event.kind == 'workspace_output' &&
        index >= 0 &&
        output.isNotEmpty) {
      if (output['id'] is! String || output['relativePath'] is! String) {
        throw ResyncRequired();
      }
      final task = next[index];
      final entries = agentList(task['workspaceOutputs']);
      if (update is Map) {
        final incoming = agentMap(update);
        if (incoming['id'] != eventTaskId ||
            incoming['conversationId'] != event.conversationId ||
            incoming['goalRevision'] is! int) {
          throw ResyncRequired();
        }
        if (task['messageHistory'] != null &&
            task['goalRevision'] != incoming['goalRevision']) {
          throw ResyncRequired();
        }
        if (task['goalRevision'] != incoming['goalRevision']) {
          _liveActivityKeys.forEach(task.remove);
        }
        task.addAll(incoming);
      }
      final position = entries.indexWhere(
        (e) =>
            e['id'] == output['id'] ||
            e['relativePath'] == output['relativePath'],
      );
      if (position < 0) {
        entries.add(output);
      } else {
        entries[position] = output;
      }
      task['workspaceOutputs'] = entries;
    } else if (event.kind == 'sandbox_command' &&
        index >= 0 &&
        command.isNotEmpty) {
      if (command['callId'] is! String) throw ResyncRequired();
      final task = next[index];
      final entries = agentList(task['sandboxCommands']);
      if (update is Map) {
        final incoming = agentMap(update);
        if (incoming['id'] != eventTaskId ||
            incoming['conversationId'] != event.conversationId ||
            incoming['goalRevision'] is! int) {
          throw ResyncRequired();
        }
        if (task['messageHistory'] != null &&
            task['goalRevision'] != incoming['goalRevision']) {
          throw ResyncRequired();
        }
        if (task['goalRevision'] != incoming['goalRevision']) {
          _liveActivityKeys.forEach(task.remove);
        }
        task.addAll(incoming);
      }
      final position = entries.indexWhere(
        (e) => e['callId'] == command['callId'],
      );
      if (position < 0) {
        entries.add(command);
      } else if (entries[position]['state'] == 'dispatched' ||
          command['state'] != 'dispatched') {
        entries[position] = command;
      }
      task['sandboxCommands'] = entries;
    } else if (event.kind == 'sandbox_state' &&
        index >= 0 &&
        sandbox['state'] is Map &&
        update is! Map) {
      next[index]['sandbox'] = agentMap(sandbox['state']);
    } else if (update is Map) {
      mergeTaskUpdate(agentMap(update));
    } else if (event.kind == 'message_delta' ||
        event.kind == 'message_closed') {
      if (index < 0) throw ResyncRequired();
      final task = next[index], id = event.payload['messageId'];
      if (task['currentMessageId'] != null && task['currentMessageId'] != id) {
        throw ResyncRequired();
      }
      if (event.kind == 'message_delta') {
        if (event.payload['text'] is! String) throw ResyncRequired();
        task['currentText'] =
            '${task['currentText'] ?? ''}${event.payload['text']}';
        task['currentMessageId'] = id;
      } else {
        if (task['currentMessageId'] != id) throw ResyncRequired();
        final closed = agentList(task['closedMessages']);
        task['closedMessages'] = event.payload['discarded'] == true
            ? closed.where((message) => message['id'] != id).toList()
            : [
                ...closed,
                {'id': id, 'text': task['currentText'] ?? ''},
              ];
        task.remove('currentMessageId');
        task.remove('currentText');
      }
    } else if (index < 0) {
      throw ResyncRequired();
    }
    return AgentSnapshot(
      {...conversation, 'sequence': event.sequence},
      next,
      event.sequence,
      messages: nextMessages,
      visibleRefs: nextRefs,
    );
  }
}

void _upsertMessage(
  List<Map<String, dynamic>> messages,
  Map<String, dynamic> incoming,
) {
  final id = incoming['id'];
  if (id is! String || id.isEmpty) return;
  var existing = messages.indexWhere((m) => m['id'] == id);
  final operationId = incoming['operationId'];
  if (existing < 0 && operationId is String && operationId.isNotEmpty) {
    existing = messages.indexWhere(
      (m) =>
          m['operationId'] == operationId &&
          (m['_localPending'] == true || incoming['_localPending'] == true),
    );
  }
  if (existing < 0) {
    messages.add(incoming);
  } else {
    if (incoming['_localPending'] == true &&
        messages[existing]['_localPending'] != true) {
      return;
    }
    final merged = Map<String, dynamic>.from(messages[existing])
      ..addAll(incoming);
    if (incoming['_localPending'] != true) {
      if (messages[existing]['_localPending'] == true &&
          !incoming.containsKey('sentReferences')) {
        merged.remove('sentReferences');
      }
      merged
        ..remove('_localPending')
        ..remove('_localFailed')
        ..remove('_localQueued');
    }
    if (incoming['linkedTaskId'] == null &&
        messages[existing]['linkedTaskId'] != null) {
      merged['linkedTaskId'] = messages[existing]['linkedTaskId'];
    }
    messages[existing] = merged;
  }
}

void _upsertReference(
  List<Map<String, dynamic>> refs,
  Map<String, dynamic> summary,
) {
  final key = agentWorkRefKey(agentMap(summary['ref']));
  if (key == null) return;
  refs.removeWhere((item) => agentWorkRefKey(agentMap(item['ref'])) == key);
  refs.insert(0, summary);
}

void _appendThinkingSummary(Map<String, dynamic> task, String text) {
  const budget = 65536;
  final previous = task['thinkingSummaryBytes'] as int? ?? 0;
  if (previous >= budget || text.isEmpty) return;
  final bytes = utf8.encode(text);
  final remaining = budget - previous;
  final overflow = bytes.length > remaining;
  var length = overflow ? remaining : bytes.length;
  // Keep a partial UTF-8 scalar out of the visible summary.
  while (length < bytes.length &&
      length > 0 &&
      (bytes[length] & 0xc0) == 0x80) {
    length--;
  }
  final chunk = overflow ? utf8.decode(bytes.sublist(0, length)) : text;
  task['thinkingSummary'] = '${task['thinkingSummary'] ?? ''}$chunk';
  task['thinkingSummaryBytes'] = overflow ? budget : previous + length;
}

String? agentTaskBlockerCode(Map<String, dynamic> task) {
  final blocker = task['blocker'];
  return blocker is String && blocker.trim().isNotEmpty ? blocker.trim() : null;
}
