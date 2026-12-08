import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';

import '../../data/api_client.dart';
import 'agent_conversation_settings.dart';
import 'agent_effort_options.dart';
import 'agent_feedback.dart';
import 'agent_goal_controller.dart';
import 'agent_protocol.dart';
import 'agent_submission_store.dart';
import 'agent_transcript.dart';

/// Handles conversation list loading, title retention, snapshot reads,
/// conversation creation, forking, renaming, and reference search.
class AgentConversationOperations {
  AgentConversationOperations({
    required this.api,
    required this.submissionStore,
    required this.goalOwner,
    required this.feedback,
    required this.isDisposed,
    required this.currentId,
    required this.hasCurrentConversation,
    required this.goalScopeFor,
    required this.conversationScopeFor,
    required this.readSnapshot,
    required this.writeSnapshot,
    required this.hasApprovalConfig,
    required this.readApprovalMode,
    required this.clearDraftApprovalOverride,
    required this.selectConversation,
    required this.nextOperationId,
    required this.notifyChanged,
  }) {
    final cached = _cachedListsByApi[api]?[goalOwner?.call()];
    if (cached != null && cached.isNotEmpty) {
      conversations = List<Map<String, dynamic>>.of(cached);
    }
  }

  static final Expando<Map<Object?, List<Map<String, dynamic>>>>
  _cachedListsByApi = Expando<Map<Object?, List<Map<String, dynamic>>>>(
    'agent_conversation_list_cache',
  );

  final ApiClient api;
  final AgentSubmissionStore? submissionStore;
  final Object? Function()? goalOwner;
  final AgentFeedback feedback;
  final bool Function() isDisposed;
  final String? Function() currentId;
  final bool Function() hasCurrentConversation;
  final AgentGoalScope? Function(String conversationId) goalScopeFor;
  final AgentConversationScopeCheck Function(String? conversationId)
  conversationScopeFor;
  final AgentSnapshot? Function() readSnapshot;
  final void Function(AgentSnapshot? next) writeSnapshot;
  final bool Function() hasApprovalConfig;
  final String Function() readApprovalMode;
  final VoidCallback clearDraftApprovalOverride;
  final Future<void> Function(String conversationId) selectConversation;
  final String Function() nextOperationId;
  final VoidCallback notifyChanged;

  List<Map<String, dynamic>> conversations = [];
  int _conversationListRequest = 0;
  bool loadingConversations = false;

  // A snapshot or list started before a rename can finish after its response.
  final _renamedConversations = <AgentGoalScope, Map<String, dynamic>>{};
  final _forkOperations = <(AgentGoalScope, AgentForkAnchor), String>{};

  Future<void> loadList() async {
    final request = ++_conversationListRequest;
    loadingConversations = true;
    notifyChanged();
    final owner = goalOwner?.call();
    bool current() =>
        !isDisposed() &&
        request == _conversationListRequest &&
        goalOwner?.call() == owner;
    try {
      final fresh = agentList(await api.get('/api/v1/agent/conversations'));
      if (!current()) return;
      conversations = fresh.map(retainNewerTitle).toList();
      final byOwner = _cachedListsByApi[api] ??=
          <Object?, List<Map<String, dynamic>>>{};
      byOwner[owner] = List<Map<String, dynamic>>.unmodifiable(conversations);
      feedback.set(AgentFeedbackSource.list, null);
    } catch (e) {
      if (!current()) return;
      feedback.set(AgentFeedbackSource.list, '$e', retry: loadList);
    } finally {
      if (!isDisposed() && request == _conversationListRequest) {
        loadingConversations = false;
        notifyChanged();
      }
    }
  }

  Map<String, dynamic> retainNewerTitle(Map<String, dynamic> conversation) {
    final id = conversation['id'];
    if (id is! String) return conversation;
    final renamed = _renamedConversations[goalScopeFor(id)];
    if (renamed == null) return conversation;
    final updatedAt = DateTime.tryParse('${conversation['updatedAt']}');
    final renamedAt = DateTime.tryParse('${renamed['updatedAt']}');
    if (updatedAt != null &&
        renamedAt != null &&
        !updatedAt.isBefore(renamedAt)) {
      return conversation;
    }
    return {
      ...conversation,
      'title': renamed['title'],
      'updatedAt': renamed['updatedAt'],
    };
  }

  /// Applies a live `title_changed` SSE update to the in-memory conversation
  /// list so sidebars and mobile history drawers update immediately without a
  /// full reload.
  void applyLiveTitle(String conversationId, String title) {
    final trimmed = title.trim();
    if (trimmed.isEmpty) return;
    var changed = false;
    final next = <Map<String, dynamic>>[
      for (final item in conversations)
        if (item['id'] == conversationId)
          () {
            if (item['title'] == trimmed) return item;
            changed = true;
            return <String, dynamic>{...item, 'title': trimmed};
          }()
        else
          item,
    ];
    if (changed) {
      conversations = next;
    }
    final scope = goalScopeFor(conversationId);
    if (scope != null && _renamedConversations.containsKey(scope)) {
      _renamedConversations[scope] = {
        ..._renamedConversations[scope]!,
        'title': trimmed,
      };
    }
  }

  Future<AgentSnapshot> readSnapshotFromServer(String conversationId) async {
    final fresh = AgentSnapshot.fromJson(
      await api.get(
        '/api/v1/agent/conversations/${Uri.encodeComponent(conversationId)}/snapshot',
      ),
    );
    return fresh.withConversation(retainNewerTitle(fresh.conversation));
  }

  Future<void> renameConversation(String conversationId, String title) async {
    final scope = goalScopeFor(conversationId);
    if (scope == null ||
        !hasCurrentConversation() ||
        currentId() != conversationId ||
        isDisposed()) {
      throw StateError('会话已切换');
    }
    final renamed = agentMap(
      await api.put(
        '/api/v1/agent/conversations/${Uri.encodeComponent(conversationId)}/title',
        data: {'title': title},
      ),
    );
    if (renamed['id'] != conversationId || renamed['title'] is! String) {
      throw const FormatException('标题响应不完整');
    }
    if (isDisposed() || goalScopeFor(conversationId) != scope) return;
    _renamedConversations[scope] = renamed;
    conversations = [
      for (final item in conversations) retainNewerTitle(item),
      if (!conversations.any((item) => item['id'] == conversationId)) renamed,
    ];
    final current = readSnapshot();
    if (current != null &&
        currentId() == conversationId &&
        hasCurrentConversation()) {
      writeSnapshot(
        current.withConversation(retainNewerTitle(current.conversation)),
      );
    }
    notifyChanged();
    unawaited(loadList());
  }

  Future<Map<String, dynamic>> createConversationRaw(
    Map<String, dynamic> body,
  ) async =>
      agentMap(await api.post('/api/v1/agent/conversations', data: body));

  Future<AgentSnapshot> forkConversation(
    String source,
    AgentForkAnchor anchor,
  ) async {
    final scope = goalScopeFor(source);
    if (isDisposed() ||
        currentId() != source ||
        !hasCurrentConversation() ||
        scope == null) {
      throw StateError('会话已切换');
    }
    final key = (scope, anchor);
    final owner = scope.owner;
    final store = submissionStore;
    final localKey = owner is String
        ? (
            origin: scope.origin,
            owner: owner,
            anchor: jsonEncode([
              source,
              anchor.kind,
              anchor.id,
              anchor.goalRevision,
            ]),
          )
        : null;
    final operation = localKey != null && store is LocalAgentSubmissionStore
        ? await store.prepareFork(localKey, nextOperationId)
        : _forkOperations.putIfAbsent(key, nextOperationId);
    if (isDisposed() ||
        currentId() != source ||
        goalScopeFor(source) != scope) {
      throw StateError('会话已切换');
    }
    final child = agentMap(
      await api.post(
        '/api/v1/agent/conversations/${Uri.encodeComponent(source)}/forks',
        data: {
          'operationId': operation,
          'anchor': {
            'kind': anchor.kind,
            'id': anchor.id,
            'goalRevision': ?anchor.goalRevision,
          },
        },
      ),
    );
    final childId = child['id'];
    if (childId is! String || childId.isEmpty || childId == source) {
      throw const FormatException('另开对话响应不完整');
    }
    if (isDisposed() || goalScopeFor(source) != scope) {
      throw StateError('会话已切换');
    }
    final snapshot = await readSnapshotFromServer(childId);
    if (snapshot.conversation['id'] != childId) {
      throw const FormatException('新会话快照与响应不一致');
    }
    if (localKey != null && store is LocalAgentSubmissionStore) {
      await store.confirmFork(localKey, operation);
    } else if (_forkOperations[key] == operation) {
      _forkOperations.remove(key);
    }
    if (!isDisposed() && goalScopeFor(source) == scope) {
      conversations = [
        child,
        ...conversations.where((row) => row['id'] != childId),
      ];
      notifyChanged();
      unawaited(loadList());
    }
    return snapshot;
  }

  Future<void> create({
    Map<String, Object?>? initialModelSelection,
    String? initialReasoningEffort,
  }) async {
    final current = conversationScopeFor(currentId()).isCurrent;
    final normalizedEffort = normalizeAgentEffort(initialReasoningEffort);
    try {
      final data = await createConversationRaw({
        'operationId': nextOperationId(),
        'initialModelSelection': ?initialModelSelection,
        if (hasApprovalConfig()) 'initialApprovalMode': readApprovalMode(),
        if (normalizedEffort != null &&
            isCanonicalAgentEffort(normalizedEffort))
          'initialReasoningEffort': normalizedEffort,
      });
      if (!current()) return;
      if (data['id'] is String) {
        clearDraftApprovalOverride();
        await selectConversation(data['id'] as String);
      }
      unawaited(loadList());
    } catch (e) {
      if (!current()) return;
      feedback.set(AgentFeedbackSource.selection, '$e');
      notifyChanged();
    }
  }

  Future<List<Map<String, dynamic>>> searchReferences({
    String? query,
    String? type,
    int limit = 50,
  }) async {
    final conversationId = currentId();
    if (conversationId == null) return const [];
    final trimmed = query?.trim();
    return agentList(
      await api.get(
        '/api/v1/agent/conversations/${Uri.encodeComponent(conversationId)}/references',
        query: {
          if (trimmed != null && trimmed.isNotEmpty) 'q': trimmed,
          if (type != null && type.isNotEmpty) 'type': type,
          'limit': limit.clamp(1, 100),
        },
      ),
    );
  }
}
