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

class AgentEvent {
  AgentEvent(
    this.conversationId,
    this.taskId,
    this.sequence,
    this.kind,
    this.payload,
  );
  final String conversationId, taskId, kind;
  final int sequence;
  final Map<String, dynamic> payload;
  factory AgentEvent.fromJson(Object? raw, String conversationId) {
    final v = agentMap(raw), payload = agentMap(v['payload']);
    const kinds = {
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
    };
    if (v['schemaVersion'] != 1 ||
        v['conversationId'] != conversationId ||
        v['taskId'] is! String ||
        v['eventId'] is! String ||
        v['sequence'] is! int ||
        (v['sequence'] as int) < 1 ||
        !kinds.contains(v['kind']) ||
        v['payload'] is! Map ||
        ((v['kind'] == 'message_delta' || v['kind'] == 'message_closed') &&
            (payload['messageId'] is! String || payload['messageId'] == ''))) {
      throw ResyncRequired();
    }
    return AgentEvent(
      conversationId,
      v['taskId'] as String,
      v['sequence'] as int,
      v['kind'] as String,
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

class AgentSnapshot {
  AgentSnapshot(this.conversation, this.tasks, this.sequence);
  final Map<String, dynamic> conversation;
  final List<Map<String, dynamic>> tasks;
  final int sequence;
  factory AgentSnapshot.fromJson(Object? raw) {
    final v = agentMap(raw), conversation = agentMap(v['conversation']);
    if (conversation['id'] is! String ||
        v['sequence'] is! int ||
        v['tasks'] is! List) {
      throw ResyncRequired();
    }
    return AgentSnapshot(
      conversation,
      agentList(v['tasks']),
      v['sequence'] as int,
    );
  }

  static const _liveActivityKeys = [
    'liveExecutionItems',
    'thinkingSummary',
    'thinkingSummaryBytes',
    'lastLiveActivityKind',
  ];

  AgentSnapshot retainingActivityFrom(AgentSnapshot previous) {
    if (previous.conversation['id'] != conversation['id']) return this;
    final oldTasks = {for (final task in previous.tasks) task['id']: task};
    return AgentSnapshot(conversation, [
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
    ], sequence);
  }

  AgentSnapshot apply(AgentEvent event) {
    if (event.conversationId != conversation['id']) throw ResyncRequired();
    if (event.sequence <= sequence) return this;
    if (event.sequence != sequence + 1) throw ResyncRequired();
    final next = tasks.map((t) => Map<String, dynamic>.from(t)).toList();
    final index = next.indexWhere((t) => t['id'] == event.taskId);
    final update = event.payload['task'];
    final sandbox = agentMap(event.payload['sandbox']);
    final output = agentMap(sandbox['output']);
    final command = agentMap(sandbox['command']);
    final execution = event.payload['executionItem'];
    if (event.kind == 'thinking_delta') {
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
          item['taskId'] != event.taskId ||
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
        if (incoming['id'] != event.taskId ||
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
        if (incoming['id'] != event.taskId ||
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
      final task = agentMap(update);
      if (task['id'] != event.taskId ||
          task['conversationId'] != event.conversationId ||
          task['goalRevision'] is! int) {
        throw ResyncRequired();
      }
      if (index < 0) {
        next.add(task);
      } else {
        final old = next[index];
        if (old['messageHistory'] != null &&
            old['goalRevision'] != task['goalRevision']) {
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
        ]) {
          if (!task.containsKey(key) && old.containsKey(key)) {
            task[key] = old[key];
          }
        }
        if (old['goalRevision'] == task['goalRevision']) {
          for (final key in _liveActivityKeys) {
            if (old.containsKey(key)) task[key] = old[key];
          }
        }
        next[index] = task;
      }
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
        task['closedMessages'] = [
          ...agentList(task['closedMessages']),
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
    );
  }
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
