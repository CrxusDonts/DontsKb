import 'dart:convert';

import 'package:flutter/foundation.dart';

import '../../ui/core/kb_formatters.dart';

class ResyncRequired implements Exception {}

/// Settled prompt-cache usage metrics aggregated by the server for a
/// conversation (`AgentConversationPromptCacheUsage`).
@immutable
class AgentPromptCacheUsage {
  const AgentPromptCacheUsage({
    required this.inputTokens,
    required this.cachedTokens,
    required this.settledRequests,
    this.latestInputTokens,
    this.latestCachedTokens,
  });

  final int inputTokens;
  final int cachedTokens;
  final int settledRequests;
  final int? latestInputTokens;
  final int? latestCachedTokens;

  int get hitRatePercent {
    if (inputTokens <= 0) return 0;
    return ((cachedTokens / inputTokens).clamp(0.0, 1.0) * 100).round();
  }

  int? get latestHitRatePercent {
    final latestIn = latestInputTokens;
    if (settledRequests <= 1 || latestIn == null || latestIn <= 0) return null;
    final latestCached = latestCachedTokens ?? 0;
    return ((latestCached / latestIn).clamp(0.0, 1.0) * 100).round();
  }

  static AgentPromptCacheUsage? fromJson(Object? raw) {
    if (raw is! Map) return null;
    final map = agentMap(raw);
    final input = map['inputTokens'];
    final cached = map['cachedTokens'];
    final settled = map['settledRequests'];
    if (input is! num || cached is! num || settled is! num) return null;
    final inputTokens = input.toInt();
    final cachedTokens = cached.toInt();
    final settledRequests = settled.toInt();
    if (inputTokens <= 0 || settledRequests < 1 || cachedTokens < 0) {
      return null;
    }
    final latestInRaw = map['latestInputTokens'];
    final latestCachedRaw = map['latestCachedTokens'];
    return AgentPromptCacheUsage(
      inputTokens: inputTokens,
      cachedTokens: cachedTokens > inputTokens ? inputTokens : cachedTokens,
      settledRequests: settledRequests,
      latestInputTokens: latestInRaw is num && latestInRaw.toInt() >= 0
          ? latestInRaw.toInt()
          : null,
      latestCachedTokens: latestCachedRaw is num && latestCachedRaw.toInt() >= 0
          ? latestCachedRaw.toInt()
          : null,
    );
  }
}

/// Single personal long-term memory change receipt item returned in snapshots
/// and live `memory_updated` SSE events (`AgentMemoryUpdateItem`).
@immutable
class AgentMemoryUpdateItem {
  const AgentMemoryUpdateItem({
    required this.id,
    required this.topic,
    required this.content,
    required this.revision,
    required this.action,
    this.revoked = false,
  });

  final String id;
  final String topic;
  final String content;
  final int revision;
  final String action;
  final bool revoked;

  static const validActions = <String>{'saved', 'updated', 'forgotten'};

  AgentMemoryUpdateItem copyWith({
    String? id,
    String? topic,
    String? content,
    int? revision,
    String? action,
    bool? revoked,
  }) => AgentMemoryUpdateItem(
    id: id ?? this.id,
    topic: topic ?? this.topic,
    content: content ?? this.content,
    revision: revision ?? this.revision,
    action: action ?? this.action,
    revoked: revoked ?? this.revoked,
  );

  Map<String, dynamic> toJson() => <String, dynamic>{
    'id': id,
    'topic': topic,
    'content': content,
    'revision': revision,
    'action': action,
    'revoked': revoked,
  };

  factory AgentMemoryUpdateItem.fromJson(Object? raw) {
    final parsed = tryFromJson(raw);
    if (parsed == null) {
      throw const FormatException('Invalid AgentMemoryUpdateItem');
    }
    return parsed;
  }

  static AgentMemoryUpdateItem? tryFromJson(Object? raw) {
    if (raw is! Map) return null;
    final map = agentMap(raw);
    final id = kbNonEmptyString(map['id']);
    final action = map['action'];
    final revision = map['revision'];
    if (id == null ||
        action is! String ||
        !validActions.contains(action) ||
        revision is! num) {
      return null;
    }
    final topic = map['topic'] is String ? (map['topic'] as String) : '';
    final content = map['content'] is String ? (map['content'] as String) : '';
    return AgentMemoryUpdateItem(
      id: id,
      topic: topic,
      content: content,
      revision: revision.toInt(),
      action: action,
      revoked: map['revoked'] == true,
    );
  }

  @override
  bool operator ==(Object other) =>
      other is AgentMemoryUpdateItem &&
      other.id == id &&
      other.topic == topic &&
      other.content == content &&
      other.revision == revision &&
      other.action == action &&
      other.revoked == revoked;

  @override
  int get hashCode => Object.hash(id, topic, content, revision, action, revoked);
}

const Object _agentMemoryUnset = Object();

/// Personal memory update receipt batch (`AgentMemoryUpdateEvent`) covering
/// foreground `memory` tool writes (`tool`) and background async extraction
/// (`background`).
@immutable
class AgentMemoryUpdateEvent {
  const AgentMemoryUpdateEvent({
    this.taskId,
    required this.source,
    required this.items,
    this.occurredAt,
  });

  final String? taskId;
  final String source;
  final List<AgentMemoryUpdateItem> items;
  final String? occurredAt;

  static const validSources = <String>{'tool', 'background'};

  AgentMemoryUpdateEvent copyWith({
    Object? taskId = _agentMemoryUnset,
    String? source,
    List<AgentMemoryUpdateItem>? items,
    Object? occurredAt = _agentMemoryUnset,
  }) => AgentMemoryUpdateEvent(
    taskId: identical(taskId, _agentMemoryUnset)
        ? this.taskId
        : taskId as String?,
    source: source ?? this.source,
    items: items ?? this.items,
    occurredAt: identical(occurredAt, _agentMemoryUnset)
        ? this.occurredAt
        : occurredAt as String?,
  );

  Map<String, dynamic> toJson() => <String, dynamic>{
    if (taskId != null) 'taskId': taskId,
    'source': source,
    'items': [for (final item in items) item.toJson()],
    if (occurredAt != null) 'occurredAt': occurredAt,
  };

  factory AgentMemoryUpdateEvent.fromJson(Object? raw) {
    final parsed = tryFromJson(raw);
    if (parsed == null) {
      throw const FormatException('Invalid AgentMemoryUpdateEvent');
    }
    return parsed;
  }

  static AgentMemoryUpdateEvent? tryFromJson(Object? raw) {
    if (raw is! Map) return null;
    final map = agentMap(raw);
    final source = map['source'];
    if (source is! String || !validSources.contains(source)) return null;
    final rawItems = map['items'];
    final items = <AgentMemoryUpdateItem>[
      if (rawItems is List)
        for (final entry in rawItems) ?AgentMemoryUpdateItem.tryFromJson(entry),
    ];
    return AgentMemoryUpdateEvent(
      taskId: kbNonEmptyString(map['taskId']),
      source: source,
      items: List<AgentMemoryUpdateItem>.unmodifiable(items),
      occurredAt: kbNonEmptyString(map['occurredAt']),
    );
  }

  /// Stable deduplication key for SSE replay/reconnect idempotency.
  String get dedupKey =>
      '${taskId ?? ''}|$source|${occurredAt ?? ''}|${items.map((item) => item.id).join(',')}';

  @override
  bool operator ==(Object other) =>
      other is AgentMemoryUpdateEvent &&
      other.taskId == taskId &&
      other.source == source &&
      other.occurredAt == occurredAt &&
      listEquals(other.items, items);

  @override
  int get hashCode =>
      Object.hash(taskId, source, occurredAt, Object.hashAll(items));
}

List<AgentMemoryUpdateEvent> parseAgentMemoryUpdates(Object? raw) {
  if (raw is! List) return const [];
  final parsed = <AgentMemoryUpdateEvent>[
    for (final entry in raw)
      if (AgentMemoryUpdateEvent.tryFromJson(entry) case final update?
          when update.items.isNotEmpty)
        update,
  ];
  return parsed.isEmpty
      ? const []
      : List<AgentMemoryUpdateEvent>.unmodifiable(parsed);
}

/// Result of attempting to revoke a personal memory from an inline receipt.
@immutable
class AgentMemoryRevokeResult {
  const AgentMemoryRevokeResult({required this.revoked, this.message});

  final bool revoked;
  final String? message;
}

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

String? agentTaskBlockerCode(Map<String, dynamic> task) =>
    kbNonEmptyString(task['blocker']);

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

  static const knownKinds = <String>{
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
    'reasoning_effort_changed',
    'title_changed',
    'memory_updated',
  };

  static const nullableTaskIdKinds = <String>{
    'message',
    'schedule_changed',
    'approval_mode_changed',
    'reasoning_effort_changed',
    'title_changed',
    'memory_updated',
  };

  static const workspaceEventKinds = <String>{
    'task',
    'result',
    'approval',
    'delivery',
    'sandbox_state',
    'workspace_checkpointed',
    'workspace_output',
    'sandbox_command',
    'schedule_changed',
    'approval_mode_changed',
    'reasoning_effort_changed',
  };

  final String conversationId, kind;
  final String? taskId;
  final int sequence;
  final Map<String, dynamic> payload;

  bool get isKnown => knownKinds.contains(kind);

  bool get affectsWorkspace =>
      workspaceEventKinds.contains(kind) || payload['task'] is Map;

  String? get title => kbNonEmptyString(payload['title']);

  AgentMemoryUpdateEvent? get memoryUpdate {
    final parsed = AgentMemoryUpdateEvent.tryFromJson(payload['memoryUpdate']);
    if (parsed == null) return null;
    if (parsed.taskId == null && taskId != null && taskId!.isNotEmpty) {
      return parsed.copyWith(taskId: taskId);
    }
    return parsed;
  }

  factory AgentEvent.fromJson(Object? raw, String conversationId) {
    final v = agentMap(raw), payload = agentMap(v['payload']);
    final kind = v['kind'];
    final taskId = v['taskId'];
    final isKnownKind = kind is String && knownKinds.contains(kind);
    final isMessage = kind == 'message';
    if (v['schemaVersion'] != 2 ||
        v['conversationId'] != conversationId ||
        kind is! String ||
        kind.isEmpty ||
        (taskId != null && taskId is! String) ||
        (isKnownKind &&
            !nullableTaskIdKinds.contains(kind) &&
            (taskId is! String || taskId.isEmpty)) ||
        v['eventId'] is! String ||
        v['sequence'] is! int ||
        (v['sequence'] as int) < 1 ||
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
      kind,
      payload,
    );
  }
}

bool isAgentTaskSuperseded(Map<String, dynamic> task) {
  final supersededBy = task['supersededByTaskId'];
  return supersededBy is String && supersededBy.isNotEmpty;
}

bool isAgentTaskHiddenInLineage(Map<String, dynamic> task) =>
    isAgentTaskSuperseded(task) ||
    const {'removed', 'applied'}.contains(task['queueDisposition']);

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
