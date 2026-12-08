import 'dart:convert';

import 'agent_effort_options.dart';
import 'agent_protocol_events.dart';

const agentLiveActivityKeys = <String>[
  'liveExecutionItems',
  'thinkingSummary',
  'thinkingSummaryBytes',
  'lastLiveActivityKind',
];

typedef ReducedAgentSnapshot = ({
  Map<String, dynamic> conversation,
  List<Map<String, dynamic>> tasks,
  int sequence,
  List<Map<String, dynamic>> messages,
  List<Map<String, dynamic>> visibleRefs,
  Map<String, dynamic>? contextUsage,
  List<AgentMemoryUpdateEvent> memoryUpdates,
});

List<AgentMemoryUpdateEvent> appendAgentMemoryUpdate(
  List<AgentMemoryUpdateEvent> existing,
  AgentMemoryUpdateEvent incoming,
) {
  if (incoming.items.isEmpty) return existing;
  final key = incoming.dedupKey;
  if (existing.any((entry) => entry.dedupKey == key)) {
    return existing;
  }
  return List<AgentMemoryUpdateEvent>.unmodifiable([...existing, incoming]);
}

ReducedAgentSnapshot? reduceAgentSnapshotEvent({
  required Map<String, dynamic> conversation,
  required List<Map<String, dynamic>> tasks,
  required int sequence,
  required List<Map<String, dynamic>> messages,
  required List<Map<String, dynamic>> visibleRefs,
  required Map<String, dynamic>? contextUsage,
  List<AgentMemoryUpdateEvent> memoryUpdates = const [],
  required AgentEvent event,
}) {
  if (event.conversationId != conversation['id']) throw ResyncRequired();
  if (event.sequence <= sequence) return null;
  if (event.sequence != sequence + 1) throw ResyncRequired();
  final nextContextUsage = _resolveLiveContextUsage(contextUsage, event);
  if (!event.isKnown) {
    return (
      conversation: {...conversation, 'sequence': event.sequence},
      tasks: tasks,
      sequence: event.sequence,
      messages: messages,
      visibleRefs: visibleRefs,
      contextUsage: nextContextUsage,
      memoryUpdates: memoryUpdates,
    );
  }
  if (event.kind == 'schedule_changed') {
    return (
      conversation: {...conversation, 'sequence': event.sequence},
      tasks: tasks,
      sequence: event.sequence,
      messages: messages,
      visibleRefs: visibleRefs,
      contextUsage: nextContextUsage,
      memoryUpdates: memoryUpdates,
    );
  }
  if (event.kind == 'approval_mode_changed') {
    final mode = event.payload['approvalMode'];
    if (mode != 'default' && mode != 'bypass') {
      throw ResyncRequired();
    }
    return (
      conversation: {
        ...conversation,
        'approvalMode': mode,
        'sequence': event.sequence,
      },
      tasks: tasks,
      sequence: event.sequence,
      messages: messages,
      visibleRefs: visibleRefs,
      contextUsage: nextContextUsage,
      memoryUpdates: memoryUpdates,
    );
  }
  if (event.kind == 'reasoning_effort_changed') {
    final rawEffort = event.payload['reasoningEffort'];
    if (rawEffort != null &&
        (rawEffort is! String || !isCanonicalAgentEffort(rawEffort))) {
      throw ResyncRequired();
    }
    final effort = rawEffort is String ? normalizeAgentEffort(rawEffort) : null;
    return (
      conversation: {
        ...conversation,
        'reasoningEffort': effort,
        'sequence': event.sequence,
      },
      tasks: tasks,
      sequence: event.sequence,
      messages: messages,
      visibleRefs: visibleRefs,
      contextUsage: nextContextUsage,
      memoryUpdates: memoryUpdates,
    );
  }
  if (event.kind == 'title_changed') {
    final rawTitle = event.payload['title'];
    if (rawTitle != null && rawTitle is! String) {
      throw ResyncRequired();
    }
    final title = rawTitle is String ? rawTitle.trim() : '';
    return (
      conversation: {
        ...conversation,
        if (title.isNotEmpty) 'title': title,
        'sequence': event.sequence,
      },
      tasks: tasks,
      sequence: event.sequence,
      messages: messages,
      visibleRefs: visibleRefs,
      contextUsage: nextContextUsage,
      memoryUpdates: memoryUpdates,
    );
  }
  if (event.kind == 'memory_updated') {
    final update = event.memoryUpdate;
    final belongsToSuperseded =
        update?.taskId != null &&
        tasks.any(
          (t) => t['id'] == update!.taskId && isAgentTaskSuperseded(t),
        );
    final nextUpdates =
        (update != null && update.items.isNotEmpty && !belongsToSuperseded)
        ? appendAgentMemoryUpdate(memoryUpdates, update)
        : memoryUpdates;
    return (
      conversation: {...conversation, 'sequence': event.sequence},
      tasks: tasks,
      sequence: event.sequence,
      messages: messages,
      visibleRefs: visibleRefs,
      contextUsage: nextContextUsage,
      memoryUpdates: nextUpdates,
    );
  }
  List<Map<String, dynamic>>? nextTasks;
  List<Map<String, dynamic>>? nextMessages;
  List<Map<String, dynamic>>? nextRefs;
  List<AgentMemoryUpdateEvent>? nextMemoryUpdates;

  List<Map<String, dynamic>> ensureTasks() =>
      nextTasks ??= List<Map<String, dynamic>>.of(tasks);

  Map<String, dynamic> mutableTaskAt(int idx) {
    final list = ensureTasks();
    final cloned = Map<String, dynamic>.from(list[idx]);
    list[idx] = cloned;
    return cloned;
  }

  List<Map<String, dynamic>> ensureMessages() =>
      nextMessages ??= messages.map(Map<String, dynamic>.from).toList();

  final eventTaskId = event.taskId;
  final index = eventTaskId == null
      ? -1
      : tasks.indexWhere((t) => t['id'] == eventTaskId);
  final update = event.payload['task'];
  final sandbox = agentMap(event.payload['sandbox']);
  final output = agentMap(sandbox['output']);
  final command = agentMap(sandbox['command']);
  final execution = event.payload['executionItem'];
  final rawCurrentAction = event.payload['currentAction'];
  final reference = event.payload['reference'];
  if (reference is Map) {
    nextRefs = visibleRefs.map(Map<String, dynamic>.from).toList();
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
      final msgIdx = (nextMessages ?? messages).indexWhere(
        (m) => m['id'] == triggerId,
      );
      if (msgIdx >= 0 &&
          (nextMessages ?? messages)[msgIdx]['linkedTaskId'] == null) {
        final msgs = ensureMessages();
        msgs[msgIdx]['linkedTaskId'] = incoming['id'];
      }
    }
    final list = ensureTasks();
    if (index < 0) {
      list.add(incoming);
      return list.length - 1;
    }
    final old = list[index];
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
      for (final key in agentLiveActivityKeys) {
        if (old.containsKey(key)) incoming[key] = old[key];
      }
    }
    if (!isAgentTaskSuperseded(incoming) && isAgentTaskSuperseded(old)) {
      incoming['supersededByTaskId'] = old['supersededByTaskId'];
    }
    if (isAgentTaskSuperseded(incoming)) {
      final supersededId = incoming['id'];
      final source = nextMemoryUpdates ?? memoryUpdates;
      if (source.any((entry) => entry.taskId == supersededId)) {
        nextMemoryUpdates = source
            .where((entry) => entry.taskId != supersededId)
            .toList(growable: false);
      }
    }
    list[index] = incoming;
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
    upsertAgentSnapshotMessage(ensureMessages(), msg);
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
      mutableTaskAt(resolvedIndex)['deliveries'] = agentList(rawDeliveries);
    }
  } else if (event.kind == 'thinking_delta') {
    final text = event.payload['text'];
    if (index < 0 || text is! String) throw ResyncRequired();
    final task = mutableTaskAt(index);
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
    final task = mutableTaskAt(index);
    final items = <String, Map<String, dynamic>>{};
    for (final old in agentList(task['liveExecutionItems'])) {
      mergeExecutionItem(items, old);
    }
    mergeExecutionItem(items, item);
    task['liveExecutionItems'] = items.values.toList();
    task['lastLiveActivityKind'] = event.kind;
    if (rawCurrentAction is String) {
      task['currentAction'] = rawCurrentAction.isEmpty
          ? null
          : rawCurrentAction;
    }
  } else if (event.kind == 'activity' &&
      rawCurrentAction is String &&
      update is! Map) {
    if (index < 0) throw ResyncRequired();
    final task = mutableTaskAt(index);
    task['currentAction'] = rawCurrentAction.isEmpty ? null : rawCurrentAction;
  } else if (event.kind == 'workspace_output' &&
      index >= 0 &&
      output.isNotEmpty) {
    if (output['id'] is! String || output['relativePath'] is! String) {
      throw ResyncRequired();
    }
    final task = mutableTaskAt(index);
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
        agentLiveActivityKeys.forEach(task.remove);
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
    final task = mutableTaskAt(index);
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
        agentLiveActivityKeys.forEach(task.remove);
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
    mutableTaskAt(index)['sandbox'] = agentMap(sandbox['state']);
  } else if (update is Map) {
    mergeTaskUpdate(agentMap(update));
  } else if (event.kind == 'message_delta' || event.kind == 'message_closed') {
    if (index < 0) throw ResyncRequired();
    final task = mutableTaskAt(index), id = event.payload['messageId'];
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
  return (
    conversation: {...conversation, 'sequence': event.sequence},
    tasks: nextTasks ?? tasks,
    sequence: event.sequence,
    messages: nextMessages ?? messages,
    visibleRefs: nextRefs ?? visibleRefs,
    contextUsage: nextContextUsage,
    memoryUpdates: nextMemoryUpdates ?? memoryUpdates,
  );
}

void upsertAgentSnapshotMessage(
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
        ..remove('_localQueued')
        ..remove('_localStatus')
        ..remove('_localErrorReason')
        ..remove('_localErrorCode')
        ..remove('_localActionHint');
    } else {
      if (!incoming.containsKey('_localErrorReason')) {
        merged.remove('_localErrorReason');
      }
      if (!incoming.containsKey('_localErrorCode')) {
        merged.remove('_localErrorCode');
      }
      if (!incoming.containsKey('_localActionHint')) {
        merged.remove('_localActionHint');
      }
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

Map<String, dynamic>? _resolveLiveContextUsage(
  Map<String, dynamic>? current,
  AgentEvent event,
) {
  final rawContextUsage = event.payload['contextUsage'];
  if (rawContextUsage is Map) {
    return agentMap(rawContextUsage);
  }
  final taskMap = event.payload['task'] is Map
      ? agentMap(event.payload['task'])
      : null;
  final rawUsage =
      event.payload['usage'] ??
      event.payload['executionUsage'] ??
      taskMap?['executionUsage'] ??
      taskMap?['usage'];
  if (rawUsage is Map && current != null) {
    final latest = rawUsage['latestInputTokens'];
    if (latest is num && latest.toInt() > 0) {
      final latestTokens = latest.toInt();
      if (current['usedTokens'] != latestTokens ||
          current['estimationMode'] != 'exact') {
        return <String, dynamic>{
          ...current,
          'usedTokens': latestTokens,
          'estimationMode': 'exact',
        };
      }
    }
  }
  return current;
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
