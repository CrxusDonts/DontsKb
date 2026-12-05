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
            !isMessage &&
            kind != 'schedule_changed' &&
            kind != 'approval_mode_changed' &&
            kind != 'reasoning_effort_changed' &&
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
