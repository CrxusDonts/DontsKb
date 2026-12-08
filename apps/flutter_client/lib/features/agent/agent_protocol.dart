import '../../ui/core/kb_formatters.dart';
import 'agent_effort_options.dart';
import 'agent_protocol_events.dart';
import 'agent_snapshot_reducer.dart';

export 'agent_protocol_events.dart';

AgentSnapshot applyAgentEvent(AgentSnapshot snapshot, AgentEvent event) =>
    snapshot.apply(event);

const Object _agentSnapshotUnset = Object();

class AgentSnapshot {
  AgentSnapshot(
    this.conversation,
    this.tasks,
    this.sequence, {
    this.messages = const [],
    this.visibleRefs = const [],
    this.contextUsage,
    this.memoryUpdates = const [],
  });

  final Map<String, dynamic> conversation;
  final List<Map<String, dynamic>> messages;
  final List<Map<String, dynamic>> tasks;
  final List<Map<String, dynamic>> visibleRefs;
  final Map<String, dynamic>? contextUsage;
  final List<AgentMemoryUpdateEvent> memoryUpdates;
  final int sequence;

  AgentSnapshot copyWith({
    Map<String, dynamic>? conversation,
    List<Map<String, dynamic>>? tasks,
    int? sequence,
    List<Map<String, dynamic>>? messages,
    List<Map<String, dynamic>>? visibleRefs,
    Object? contextUsage = _agentSnapshotUnset,
    List<AgentMemoryUpdateEvent>? memoryUpdates,
  }) => AgentSnapshot(
    conversation ?? this.conversation,
    tasks ?? this.tasks,
    sequence ?? this.sequence,
    messages: messages ?? this.messages,
    visibleRefs: visibleRefs ?? this.visibleRefs,
    contextUsage: identical(contextUsage, _agentSnapshotUnset)
        ? this.contextUsage
        : contextUsage as Map<String, dynamic>?,
    memoryUpdates: memoryUpdates ?? this.memoryUpdates,
  );

  List<Map<String, dynamic>> get references => visibleRefs;

  String? get reasoningEffort {
    final raw = conversation['reasoningEffort'];
    if (raw is! String) return null;
    final normalized = normalizeAgentEffort(raw);
    return isCanonicalAgentEffort(normalized) ? normalized : null;
  }

  AgentPromptCacheUsage? get promptCache =>
      AgentPromptCacheUsage.fromJson(contextUsage?['promptCache']);

  factory AgentSnapshot.fromJson(Object? raw) {
    final v = agentMap(raw), conversation = agentMap(v['conversation']);
    if (conversation['id'] is! String ||
        v['sequence'] is! int ||
        v['tasks'] is! List ||
        (v['messages'] != null && v['messages'] is! List) ||
        (v['references'] != null && v['references'] is! List) ||
        (v['memoryUpdates'] != null && v['memoryUpdates'] is! List)) {
      throw ResyncRequired();
    }
    final rawContextUsage = v['contextUsage'];
    return AgentSnapshot(
      conversation,
      agentList(v['tasks']),
      v['sequence'] as int,
      messages: agentList(v['messages']),
      visibleRefs: agentList(v['references']),
      contextUsage: rawContextUsage is Map ? agentMap(rawContextUsage) : null,
      memoryUpdates: parseAgentMemoryUpdates(v['memoryUpdates']),
    );
  }

  AgentSnapshot withConversation(Map<String, dynamic> summary) =>
      identical(summary, conversation)
      ? this
      : copyWith(conversation: summary);

  AgentSnapshot withMemoryRevoked(String memoryId) {
    if (memoryId.isEmpty || memoryUpdates.isEmpty) return this;
    var changed = false;
    final nextUpdates = <AgentMemoryUpdateEvent>[
      for (final event in memoryUpdates)
        () {
          var eventChanged = false;
          final nextItems = <AgentMemoryUpdateItem>[
            for (final item in event.items)
              if (item.id == memoryId && !item.revoked)
                () {
                  eventChanged = true;
                  changed = true;
                  return item.copyWith(revoked: true);
                }()
              else
                item,
          ];
          return eventChanged
              ? event.copyWith(
                  items: List<AgentMemoryUpdateItem>.unmodifiable(nextItems),
                )
              : event;
        }(),
    ];
    if (!changed) return this;
    return copyWith(
      memoryUpdates: List<AgentMemoryUpdateEvent>.unmodifiable(nextUpdates),
    );
  }

  AgentSnapshot retainingActivityFrom(AgentSnapshot previous) {
    if (previous.conversation['id'] != conversation['id']) return this;
    final oldTasks = {for (final task in previous.tasks) task['id']: task};
    final reconciled = messages
        .map((m) => Map<String, dynamic>.from(m))
        .toList();
    for (final message in previous.messages.where(
      (m) => m['_localPending'] == true,
    )) {
      upsertAgentSnapshotMessage(reconciled, message);
    }
    return AgentSnapshot(
      conversation,
      [
        for (final task in tasks)
          if (oldTasks[task['id']] case final old?
              when old['goalRevision'] == task['goalRevision'])
            {
              ...task,
              for (final key in agentLiveActivityKeys)
                if (old.containsKey(key)) key: old[key],
            }
          else
            task,
      ],
      sequence,
      messages: reconciled,
      visibleRefs: visibleRefs,
      contextUsage: contextUsage,
      memoryUpdates: memoryUpdates,
    );
  }

  AgentSnapshot withPendingMessage(Map<String, dynamic> message) {
    final next = messages.map((m) => Map<String, dynamic>.from(m)).toList();
    upsertAgentSnapshotMessage(next, message);
    return copyWith(messages: next);
  }

  AgentSnapshot markMessageStatus(
    String operationId, {
    required String status,
    String? errorReason,
    String? errorCode,
    String? actionHint,
  }) {
    final next = messages.map((m) {
      if (m['operationId'] != operationId || m['_localPending'] != true) {
        return m;
      }
      final updated = Map<String, dynamic>.from(m)
        ..['_localStatus'] = status
        ..['_localFailed'] = status == 'rejected'
        ..['_localQueued'] = false;
      if (errorReason != null) {
        updated['_localErrorReason'] = errorReason;
      } else {
        updated.remove('_localErrorReason');
      }
      if (errorCode != null) {
        updated['_localErrorCode'] = errorCode;
      } else {
        updated.remove('_localErrorCode');
      }
      if (actionHint != null) {
        updated['_localActionHint'] = actionHint;
      } else {
        updated.remove('_localActionHint');
      }
      return updated;
    }).toList();
    return copyWith(messages: next);
  }

  AgentSnapshot markMessageFailed(String operationId) =>
      markMessageStatus(operationId, status: 'rejected');

  AgentSnapshot removeLocalMessage(String operationId) {
    final next = messages
        .where(
          (m) =>
              !(m['operationId'] == operationId && m['_localPending'] == true),
        )
        .toList();
    if (next.length == messages.length) return this;
    return copyWith(messages: next);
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
    return copyWith(tasks: nextTasks);
  }

  /// Idempotently merges messages and any created/updated task returned in
  /// `AgentMessageAccepted` without advancing [sequence], so subsequent
  /// monotonic SSE events still apply cleanly.
  AgentSnapshot withAcceptedMessages(Map<String, dynamic> accepted) {
    final userMsg = agentMap(accepted['userMessage']);
    final assistantMsg = agentMap(accepted['assistantMessage']);
    final acceptedTask = agentMap(accepted['task']);
    final supersededTaskId = kbNonEmptyString(accepted['supersededTaskId']);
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
    if (!hasUser && !hasAssistant && !hasTask && supersededTaskId == null) {
      return this;
    }
    final nextMessages = messages
        .map((m) => Map<String, dynamic>.from(m))
        .toList();
    if (hasUser) {
      upsertAgentSnapshotMessage(nextMessages, userMsg);
    }
    if (hasAssistant) upsertAgentSnapshotMessage(nextMessages, assistantMsg);
    final nextTasks = tasks.map((t) => Map<String, dynamic>.from(t)).toList();
    if (supersededTaskId != null && hasTask) {
      for (final task in nextTasks) {
        if (task['id'] == supersededTaskId) {
          task['supersededByTaskId'] = acceptedTask['id'];
          if (task['status'] == 'waiting_confirmation') {
            task['status'] = 'cancelled';
          }
        }
      }
    }
    if (hasTask && !nextTasks.any((t) => t['id'] == acceptedTask['id'])) {
      nextTasks.add(acceptedTask);
    }
    final nextMemoryUpdates = supersededTaskId == null
        ? memoryUpdates
        : memoryUpdates
              .where((event) => event.taskId != supersededTaskId)
              .toList(growable: false);
    final rawContextUsage = accepted['contextUsage'];
    return copyWith(
      tasks: nextTasks,
      messages: nextMessages,
      contextUsage: rawContextUsage is Map
          ? agentMap(rawContextUsage)
          : contextUsage,
      memoryUpdates: nextMemoryUpdates,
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
    final instruction = kbNonEmptyString(compaction['instruction']);
    final meta = <String, dynamic>{
      if (compaction['compactedTurns'] is int)
        'compactedTurns': compaction['compactedTurns'],
      if (compaction['sourceChars'] is int)
        'sourceChars': compaction['sourceChars'],
      if (compaction['summaryChars'] is int)
        'summaryChars': compaction['summaryChars'],
      'instruction': ?instruction,
    };
    upsertAgentSnapshotMessage(nextMessages, <String, dynamic>{
      'id': messageId,
      'conversationId': convId,
      'role': 'system',
      'kind': 'compaction_summary',
      'content': summary,
      'compactionMeta': meta,
      if (compaction['createdAt'] is String)
        'createdAt': compaction['createdAt'],
    });
    final rawContextUsage = compaction['contextUsage'];
    return copyWith(
      messages: nextMessages,
      contextUsage: rawContextUsage is Map
          ? agentMap(rawContextUsage)
          : contextUsage,
    );
  }

  AgentSnapshot apply(AgentEvent event) {
    final next = reduceAgentSnapshotEvent(
      conversation: conversation,
      tasks: tasks,
      sequence: sequence,
      messages: messages,
      visibleRefs: visibleRefs,
      contextUsage: contextUsage,
      memoryUpdates: memoryUpdates,
      event: event,
    );
    if (next == null) return this;
    return AgentSnapshot(
      next.conversation,
      next.tasks,
      next.sequence,
      messages: next.messages,
      visibleRefs: next.visibleRefs,
      contextUsage: next.contextUsage,
      memoryUpdates: next.memoryUpdates,
    );
  }
}
