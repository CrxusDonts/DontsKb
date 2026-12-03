import 'dart:async';
import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:uuid/uuid.dart';

import '../../data/api_client.dart';
import 'agent_goal_operation.dart';
import 'agent_conversation_schedules.dart';
import 'agent_feedback.dart';
import 'agent_task_requests.dart';
import 'agent_transcript.dart';
import 'agent_protocol.dart';
import 'agent_proposal_decisions.dart';
import 'agent_conversation_model_selection.dart';
import 'agent_workflow.dart';
import 'agent_submission_store.dart';

typedef _ConversationCreated = void Function(
  String conversation,
  String operation,
);

Map<String, dynamic> _pendingMessage(
  Map<String, dynamic> body, {
  required String conversation,
  required String? createdAt,
  bool queued = false,
}) => {
  'id': 'pending:${body['operationId']}',
  'operationId': body['operationId'],
  'conversationId': conversation,
  'role': 'user',
  'kind': 'user_input',
  'content': body['content'],
  'createdAt': ?createdAt,
  'sentReferences': body['_localSentReferences'] ?? const [],
  '_localPending': true,
  '_localQueued': queued,
};

typedef _GoalScope = ({String origin, Object? owner, String conversation});

class _PendingAgentSubmission {
  _PendingAgentSubmission({
    required this.fingerprint,
    required this.body,
    required this.conversation,
    required this.owner,
    this.onAcceptedTask,
    this.onRejected,
    this.storageScope,
    this.createdAt,
    this.defaultModelParent,
  });

  final String fingerprint, conversation;
  final Object? owner;
  final Map<String, dynamic> body;
  final ValueChanged<String>? onAcceptedTask;
  final VoidCallback? onRejected;
  final String? storageScope, createdAt;
  String? defaultModelParent;

  String get storedIn => storageScope ?? conversation;

  String get operation => body['operationId'] as String;
}

class _FirstAgentSubmission {
  _FirstAgentSubmission({
    required this.body,
    required this.createBody,
    required this.createdAt,
    required this.owner,
    this.onConversationCreated,
    this.onAcceptedTask,
    this.onRejected,
  });

  final Map<String, dynamic> body, createBody;
  final Object? owner;
  final String? createdAt;
  String? conversation;
  final _ConversationCreated? onConversationCreated;
  final ValueChanged<String>? onAcceptedTask;
  final VoidCallback? onRejected;
}

const _firstSubmissionScope = '__new__';

class AgentController extends ChangeNotifier {
  AgentController(
    this.api, {
    this.goalOwner,
    this.submissionStore,
    this.onAutoAppliedBusiness,
  });
  final ApiClient api;
  final Object? Function()? goalOwner;
  final AgentSubmissionStore? submissionStore;
  final VoidCallback? onAutoAppliedBusiness;
  final _uuid = const Uuid();
  List<Map<String, dynamic>> conversations = [];
  AgentSnapshot? snapshot;
  int executionHistoryVersion = 0;
  AgentConversationSchedules? schedules;
  int scheduleRevision = 0;
  final feedback = AgentFeedback();
  late final taskRequests = AgentTaskRequests(
    api: api,
    readSnapshot: () => snapshot,
    updateSnapshot: (next) => snapshot = next,
    requestScope: () => _conversationScope(id).isCurrent,
    onChanged: _notify,
  );
  String? get error =>
      taskRequests.failures.lastOrNull?.message ??
      feedback.notices.lastOrNull?.message;
  bool busy = false;
  bool recoveringSubmissions = false;
  late final _modelSelection = AgentConversationModelSelection(
    api: api,
    accountScoped: goalOwner != null,
    onChanged: _notify,
    feedback: feedback,
  );

  bool get modelBusy => _modelSelection.busy;
  bool get modelLoaded => _modelSelection.loaded;
  Map<String, dynamic>? get catalog => _modelSelection.catalog;
  Map<String, dynamic>? get conversationModel =>
      _modelSelection.conversationModel;
  set conversationModel(Map<String, dynamic>? model) {
    _modelSelection.conversationModel = model;
  }

  int _conversationListRequest = 0;
  bool loadingConversations = false;
  Map<String, dynamic>? approvalSettings;
  String? _draftApprovalOverride;
  bool approvalModeBusy = false;
  String? approvalModeError;
  final _seenAppliedProposals = <String>{};

  String get approvalMode {
    if (hasCurrentConversation) {
      return snapshot?.conversation['approvalMode'] == 'bypass'
          ? 'bypass'
          : 'default';
    }
    return _draftApprovalOverride ??
        (approvalSettings?['defaultMode'] == 'bypass' ? 'bypass' : 'default');
  }

  void _seedSeenApplied(AgentSnapshot? snap) {
    _seenAppliedProposals.clear();
    if (snap == null) return;
    for (final task in snap.tasks) {
      for (final proposal in agentList(task['proposals'])) {
        final id = proposal['id'];
        if (proposal['status'] == 'applied' && id is String && id.isNotEmpty) {
          _seenAppliedProposals.add(id);
        }
      }
    }
  }

  void _notifyNewAutoApplied(AgentSnapshot snap) {
    var triggered = false;
    for (final task in snap.tasks) {
      for (final proposal in agentList(task['proposals'])) {
        final id = proposal['id'];
        if (proposal['status'] == 'applied' &&
            proposal['autoApproved'] == true &&
            proposal['receipt'] is Map &&
            id is String &&
            id.isNotEmpty &&
            _seenAppliedProposals.add(id)) {
          triggered = true;
        }
      }
    }
    if (triggered) {
      onAutoAppliedBusiness?.call();
    }
  }

  Future<void> loadApprovalSettings() async {
    final owner = goalOwner?.call();
    try {
      final data = agentMap(await api.get('/api/v1/agent/approval-settings'));
      if (_disposed || goalOwner?.call() != owner || data.isEmpty) return;
      approvalSettings = data;
      _notify();
    } catch (_) {
      // Keep silent if endpoint is absent or fails during background fetch.
    }
  }

  Future<bool> setApprovalMode(String nextMode) async {
    if (nextMode != 'default' && nextMode != 'bypass') return false;
    if (!hasCurrentConversation || id == null) {
      _draftApprovalOverride = nextMode;
      approvalModeError = null;
      _notify();
      return true;
    }
    if (approvalModeBusy) return false;
    final conversationId = id!;
    final scope = _conversationScope(conversationId);
    approvalModeBusy = true;
    approvalModeError = null;
    _notify();
    try {
      final updated = agentMap(
        await api.put(
          '/api/v1/agent/conversations/${Uri.encodeComponent(conversationId)}/approval-mode',
          data: {'approvalMode': nextMode},
        ),
      );
      if (!scope.isCurrent()) return false;
      final mode = updated['approvalMode'] == 'bypass' ? 'bypass' : 'default';
      if (snapshot case final current?) {
        snapshot = current.withConversation({
          ...current.conversation,
          ...updated,
          'approvalMode': mode,
        });
      }
      conversations = [
        for (final item in conversations)
          if (item['id'] == conversationId)
            {...item, ...updated, 'approvalMode': mode}
          else
            item,
      ];
      return true;
    } catch (e) {
      if (scope.isCurrent()) {
        approvalModeError = '切换审批模式失败：$e';
      }
      return false;
    } finally {
      approvalModeBusy = false;
      if (!_disposed) _notify();
    }
  }

  Future<Map<String, dynamic>> restoreDocumentVersion(
    String documentId,
    int revision,
    int baseRevision,
  ) async => agentMap(
    await api.post(
      '/api/v1/documents/${Uri.encodeComponent(documentId)}/versions/$revision/restore',
      data: {'baseRevision': baseRevision},
    ),
  );
  // A snapshot or list started before a rename can finish after its response.
  final _renamedConversations = <_GoalScope, Map<String, dynamic>>{};
  bool _disposed = false;
  int _generation = 0;
  CancelToken? _observation;
  Timer? _listRefreshTimer;
  late final _decisions = AgentProposalDecisions(api);
  _PendingAgentSubmission? _pendingSubmission;
  _FirstAgentSubmission? _firstSubmission;
  _FirstAgentSubmission? get _currentFirstSubmission {
    final first = _firstSubmission;
    return first != null && first.owner == goalOwner?.call() ? first : null;
  }

  bool get hasUncreatedSubmission => _currentFirstSubmission != null;
  Map<String, dynamic>? get uncreatedMessage {
    final first = _currentFirstSubmission;
    final conversation = id;
    if (first == null ||
        (conversation != null &&
            (!hasCurrentConversation || conversation != first.conversation))) {
      return null;
    }
    return _pendingMessage(
      first.body,
      conversation: conversation ?? '__pending__',
      createdAt: first.createdAt,
    );
  }

  AgentSnapshot? get streamSnapshot {
    final current = hasCurrentConversation ? snapshot : null;
    final message = uncreatedMessage;
    if (message == null ||
        current?.messages.any(
              (m) => m['operationId'] == message['operationId'],
            ) ==
            true) {
      return current;
    }
    return (current ??
            AgentSnapshot({'id': '__pending__', 'title': '新会话'}, const [], 0))
        .withPendingMessage(message);
  }

  String? _confirmedSubmissionOperation;
  final List<Future<void> Function()> _queuedSubmissions = [];
  bool get canQueueSubmission =>
      busy && _pendingSubmission != null && pendingSteer == null;
  // The app's authenticated client is shared when the Agent view is reopened.
  static final _goalOperationsByClient =
      Expando<Map<_GoalScope, List<AgentGoalOperation>>>();
  late final _goalOperations = _goalOperationsByClient[api] ??= {};
  static final _queueOperationsByClient =
      Expando<Map<_GoalScope, Map<String, AgentQueueOperation>>>();
  late final _queueOperations = _queueOperationsByClient[api] ??= {};
  _GoalScope? _selectedGoalScope;
  bool get hasPendingTaskSubmission =>
      _pendingSubmission != null || hasUncreatedSubmission;
  bool get hasUnresolvedSubmission =>
      hasPendingTaskSubmission || pendingSteer != null;
  String? get id => snapshot?.conversation['id'] as String?;
  bool get hasCurrentConversation {
    final scope = _selectedGoalScope;
    return scope != null &&
        scope.conversation == id &&
        scope == _goalScope(scope.conversation);
  }

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  Future<void> loadList() async {
    final request = ++_conversationListRequest;
    loadingConversations = true;
    _notify();
    final owner = goalOwner?.call();
    bool current() =>
        !_disposed &&
        request == _conversationListRequest &&
        goalOwner?.call() == owner;
    try {
      final fresh = agentList(await api.get('/api/v1/agent/conversations'));
      if (!current()) return;
      conversations = fresh.map(_retainNewerTitle).toList();
      feedback.set(AgentFeedbackSource.list, null);
    } catch (e) {
      if (!current()) return;
      feedback.set(AgentFeedbackSource.list, '$e', retry: loadList);
    } finally {
      if (!_disposed && request == _conversationListRequest) {
        loadingConversations = false;
        _notify();
      }
    }
  }

  Map<String, dynamic> _retainNewerTitle(Map<String, dynamic> conversation) {
    final id = conversation['id'];
    if (id is! String) return conversation;
    final renamed = _renamedConversations[_goalScope(id)];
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

  Future<AgentSnapshot> _readSnapshot(String conversationId) async {
    final fresh = AgentSnapshot.fromJson(
      await api.get(
        '/api/v1/agent/conversations/${Uri.encodeComponent(conversationId)}/snapshot',
      ),
    );
    return fresh.withConversation(_retainNewerTitle(fresh.conversation));
  }

  Future<void> renameConversation(String conversationId, String title) async {
    final scope = _goalScope(conversationId);
    if (scope == null ||
        !hasCurrentConversation ||
        id != conversationId ||
        _disposed) {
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
    if (_disposed || _goalScope(conversationId) != scope) return;
    _renamedConversations[scope] = renamed;
    conversations = [
      for (final item in conversations) _retainNewerTitle(item),
      if (!conversations.any((item) => item['id'] == conversationId)) renamed,
    ];
    final current = snapshot;
    if (current != null && id == conversationId && hasCurrentConversation) {
      snapshot = current.withConversation(
        _retainNewerTitle(current.conversation),
      );
    }
    _notify();
    unawaited(loadList());
  }

  Future<Map<String, dynamic>> _createConversation(
    Map<String, dynamic> body,
  ) async =>
      agentMap(await api.post('/api/v1/agent/conversations', data: body));

  final _forkOperations = <(_GoalScope, AgentForkAnchor), String>{};

  Future<AgentSnapshot> forkConversation(
    String source,
    AgentForkAnchor anchor,
  ) async {
    final scope = _goalScope(source);
    if (_disposed || id != source || !hasCurrentConversation || scope == null) {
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
        ? await store.prepareFork(localKey, _uuid.v4)
        : _forkOperations.putIfAbsent(key, _uuid.v4);
    if (_disposed || id != source || _goalScope(source) != scope) {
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
    if (_disposed || _goalScope(source) != scope) throw StateError('会话已切换');
    final snapshot = await _readSnapshot(childId);
    if (snapshot.conversation['id'] != childId) {
      throw const FormatException('新会话快照与响应不一致');
    }
    if (localKey != null && store is LocalAgentSubmissionStore) {
      await store.confirmFork(localKey, operation);
    } else if (_forkOperations[key] == operation) {
      _forkOperations.remove(key);
    }
    if (!_disposed && _goalScope(source) == scope) {
      conversations = [
        child,
        ...conversations.where((row) => row['id'] != childId),
      ];
      _notify();
      unawaited(loadList());
    }
    return snapshot;
  }

  Future<void> create({Map<String, Object?>? initialModelSelection}) async {
    final current = _conversationScope(id).isCurrent;
    final includeApprovalMode =
        _draftApprovalOverride != null || approvalSettings != null;
    try {
      final data = await _createConversation({
        'operationId': _uuid.v4(),
        'initialModelSelection': ?initialModelSelection,
        if (includeApprovalMode) 'initialApprovalMode': approvalMode,
      });
      if (!current()) return;
      if (data['id'] is String) {
        _draftApprovalOverride = null;
        await select(data['id'] as String);
      }
      unawaited(loadList());
    } catch (e) {
      if (!current()) return;
      feedback.set(AgentFeedbackSource.selection, '$e');
      _notify();
    }
  }

  Future<void> restoreFirstSubmission() async {
    final owner = goalOwner?.call();
    if (submissionStore == null || owner is! String || owner.isEmpty) return;
    final generation = _generation;
    bool current() =>
        !_disposed && generation == _generation && goalOwner?.call() == owner;
    recoveringSubmissions = true;
    _notify();
    try {
      final records = await submissionStore!.list(
        api.origin,
        owner,
        _firstSubmissionScope,
      );
      if (!current()) return;
      if (records.isEmpty) {
        feedback.set(AgentFeedbackSource.submission, null);
        return;
      }
      final body = Map<String, dynamic>.from(records.first)
        ..remove('_localCreatedAt');
      final createBody = agentMap(body.remove('_localCreate'));
      if (createBody['operationId'] is! String) {
        throw const FormatException('缺少首次发送会话操作标识');
      }
      _firstSubmission = _FirstAgentSubmission(
        owner: owner,
        body: body,
        createBody: createBody,
        createdAt: records.first['_localCreatedAt'] as String?,
      );
      feedback.set(AgentFeedbackSource.submission, '有未确认的首条消息，请核实并重试。');
    } catch (_) {
      if (current()) {
        feedback.set(
          AgentFeedbackSource.submission,
          '无法读取首条待发送消息。',
          retry: restoreFirstSubmission,
        );
      }
    } finally {
      if (current()) {
        recoveringSubmissions = false;
        _notify();
      }
    }
  }

  Future<bool> _sendFirst(_FirstAgentSubmission first) async {
    bool current() => !_disposed && identical(_currentFirstSubmission, first);
    var handedOff = false;
    busy = true;
    feedback.set(AgentFeedbackSource.submission, null);
    _notify();
    try {
      final reply = await _createConversation(first.createBody);
      if (!current()) return false;
      final conversation = reply['id'];
      if (conversation is! String || conversation.isEmpty) {
        throw const FormatException('创建会话缺少回执');
      }
      first.conversation = conversation;
      if (id != conversation || !hasCurrentConversation) {
        await select(conversation);
      }
      if (!current()) return false;
      _draftApprovalOverride = null;
      if (id != conversation ||
          !hasCurrentConversation ||
          recoveringSubmissions) {
        feedback.set(AgentFeedbackSource.submission, '首条消息已保存在本地，请核实并重试。');
        return false;
      }
      final pending = _PendingAgentSubmission(
        fingerprint: 'first:${first.body['operationId']}',
        body: first.body,
        conversation: conversation,
        owner: first.owner,
        storageScope: _firstSubmissionScope,
        onRejected: first.onRejected,
        onAcceptedTask: first.onAcceptedTask,
      );
      first.onConversationCreated?.call(conversation, pending.operation);
      final observed = snapshot!.messages.any(
        (message) =>
            message['operationId'] == pending.operation &&
            message['_localPending'] != true,
      );
      if (observed) {
        unawaited(
          _removeStored(_firstSubmissionScope, first.owner, pending.operation),
        );
        _firstSubmission = null;
        return true;
      }
      snapshot = snapshot!.withPendingMessage(uncreatedMessage!);
      final following = _pendingSubmission;
      if (following != null) {
        _queuedSubmissions.insert(0, () async {
          if (_isCurrentSubmission(following)) await _sendPending(following);
        });
      }
      _firstSubmission = null;
      unawaited(loadList());
      handedOff = true;
      return await _sendPending(pending);
    } catch (_) {
      if (current()) {
        feedback.set(AgentFeedbackSource.submission, '首条消息已保存在本地，请核实并重试。');
      }
      return false;
    } finally {
      if (!handedOff) {
        busy = false;
        _notify();
      }
    }
  }

  void clearSelection() {
    _generation++;
    _observation?.cancel();
    snapshot = null;
    schedules?.close();
    schedules = null;
    _selectedGoalScope = null;
    recoveringSubmissions = false;
    approvalModeBusy = false;
    approvalModeError = null;
    _seedSeenApplied(null);
    _modelSelection.resetConversation();
    feedback.leaveConversation();
    taskRequests.clear();
    _notify();
  }

  Future<void> select(
    String conversationId, {
    AgentSnapshot? initialSnapshot,
    VoidCallback? onSnapshotSelected,
  }) async {
    clearSelection();
    final generation = _generation;
    final goalScope = _goalScope(conversationId);
    try {
      final fresh = initialSnapshot ?? await _readSnapshot(conversationId);
      if (generation != _generation ||
          _goalScope(conversationId) != goalScope) {
        return;
      }
      _selectedGoalScope = goalScope;
      snapshot = fresh;
      _seedSeenApplied(fresh);
      if (hasCurrentConversation) {
        onSnapshotSelected?.call();
        final scope = _conversationScope(conversationId);
        schedules = AgentConversationSchedules(
          api: api,
          conversationId: conversationId,
          feedback: feedback,
          isCurrent: () => scope.isCurrent() && hasCurrentConversation,
          onChanged: () {
            scheduleRevision++;
            _notify();
          },
        );
        unawaited(schedules!.reload());
      }
      recoveringSubmissions = submissionStore != null;
      _notify();
      await _restoreSubmissions(conversationId, generation);
      if (generation != _generation) return;
      unawaited(loadModels());
      unawaited(_observe(conversationId, generation));
    } catch (e) {
      if (generation == _generation &&
          _goalScope(conversationId) == goalScope) {
        feedback.set(
          AgentFeedbackSource.selection,
          '$e',
          retry: () =>
              select(conversationId, onSnapshotSelected: onSnapshotSelected),
        );
        _notify();
      }
    }
  }

  Future<void> _removeStored(
    String conversation,
    Object? owner,
    String operation,
  ) async {
    if (submissionStore == null || owner is! String) return;
    try {
      await submissionStore!.remove(api.origin, owner, conversation, operation);
    } catch (_) {
      /* The server receipt makes a later replay safe. */
    }
  }

  Future<void> _restoreSubmissions(String conversation, int generation) async {
    if (submissionStore == null) return;
    final owner = goalOwner?.call();
    if (owner is! String || owner.isEmpty) {
      if (generation == _generation) {
        feedback.set(AgentFeedbackSource.submission, '账号不可用，无法恢复待发送消息。');
        _notify();
      }
      return;
    }
    try {
      final records = await submissionStore!.list(
        api.origin,
        owner,
        conversation,
      );
      if (_disposed ||
          generation != _generation ||
          goalOwner?.call() != owner ||
          snapshot == null) {
        return;
      }
      for (final record in records) {
        final body = Map<String, dynamic>.from(record)
          ..remove('_localCreatedAt');
        final modelParent = body.remove('_localDefaultModelParent') as String?;
        final operation = body['operationId'] as String;
        if (snapshot!.messages.any(
          (m) => m['operationId'] == operation && m['_localPending'] != true,
        )) {
          unawaited(_removeStored(conversation, owner, operation));
          continue;
        }
        final pending = _PendingAgentSubmission(
          fingerprint: 'restored:$operation',
          body: body,
          conversation: conversation,
          owner: owner,
          createdAt: record['_localCreatedAt'] as String?,
          defaultModelParent: modelParent,
        );
        snapshot = snapshot!.withPendingMessage(
          _pendingMessage(
            body,
            conversation: conversation,
            createdAt: record['_localCreatedAt'] as String?,
            queued: _pendingSubmission != null,
          ),
        );
        if (_pendingSubmission == null) {
          _pendingSubmission = pending;
          feedback.set(AgentFeedbackSource.submission, '有未确认的消息，请核实并重试。');
        } else {
          _queuedSubmissions.add(() async {
            if (!_isCurrentSubmission(pending)) return;
            await _sendPending(pending);
          });
        }
      }
      recoveringSubmissions = false;
      _notify();
    } catch (_) {
      if (!_disposed && generation == _generation) {
        feedback.set(
          AgentFeedbackSource.submission,
          '无法读取待发送消息。',
          retry: () => select(conversation),
        );
        _notify();
      }
    }
  }

  void _confirmObservedSubmission() {
    final pending = _pendingSubmission;
    final current = snapshot;
    if (pending == null || current == null || !_isCurrentSubmission(pending)) {
      return;
    }
    final confirmed = current.messages.any(
      (message) =>
          message['operationId'] == pending.operation &&
          message['_localPending'] != true,
    );
    if (!confirmed) return;
    _confirmedSubmissionOperation = pending.operation;
    feedback.set(AgentFeedbackSource.submission, null);
    unawaited(
      _removeStored(pending.storedIn, pending.owner, pending.operation),
    );
    _pendingSubmission = null;
    if (!busy && _queuedSubmissions.isNotEmpty) {
      unawaited(_queuedSubmissions.removeAt(0)());
    }
  }

  Future<void> _observe(String conversationId, int generation) async {
    final scope = _goalScope(conversationId);
    bool current() =>
        !_disposed &&
        generation == _generation &&
        _goalScope(conversationId) == scope;
    var reconnecting = false;
    while (current()) {
      if (reconnecting) unawaited(schedules?.reload());
      reconnecting = true;
      final token = CancelToken();
      _observation = token;
      try {
        final stream = api.stream(
          '/api/v1/agent/conversations/$conversationId/events',
          query: {'after': snapshot!.sequence},
          cancelToken: token,
        );
        await for (final event in parseAgentEvents(
          stream,
          conversationId,
        ).timeout(const Duration(seconds: 30))) {
          if (!current()) return;
          final previous = snapshot!;
          snapshot = previous.apply(event);
          if (snapshot != previous) {
            _notifyNewAutoApplied(snapshot!);
            if (AgentConversationSchedules.shouldReload(event)) {
              unawaited(schedules?.reload());
            }
          }
          _confirmObservedSubmission();
          if ([
            'task',
            'result',
            'approval',
            'error',
            'message',
            'delivery',
          ].contains(event.kind)) {
            _listRefreshTimer?.cancel();
            _listRefreshTimer = Timer(const Duration(milliseconds: 500), () {
              if (!_disposed) loadList();
            });
          }
          feedback.set(AgentFeedbackSource.stream, null);
          _notify();
        }
        if (!current()) return;
        await Future<void>.delayed(const Duration(milliseconds: 250));
      } catch (e) {
        if (!current()) return;
        if (e is ResyncRequired || (e is ApiException && e.statusCode == 409)) {
          try {
            final fresh = await _readSnapshot(conversationId);
            if (!current()) return;
            snapshot = fresh.retainingActivityFrom(snapshot!);
            _notifyNewAutoApplied(snapshot!);
            _confirmObservedSubmission();
            executionHistoryVersion++;
            feedback.set(AgentFeedbackSource.stream, null);
            _notify();
          } catch (e) {
            if (!current()) return;
            feedback.set(AgentFeedbackSource.stream, '同步失败：$e');
            _notify();
          }
        } else {
          feedback.set(AgentFeedbackSource.stream, '连接中断，正在重试');
          _notify();
        }
        await Future<void>.delayed(const Duration(seconds: 2));
      }
    }
  }

  Future<bool> submit(
    String content, {
    String action = 'auto',
    String? documentId,
    String? captureId,
    List<String> documentIds = const [],
    List<Map<String, dynamic>> localSentReferences = const [],
    List<String> captureIds = const [],
    List<Map<String, dynamic>> contextRefs = const [],
    Map<String, dynamic>? targetRef,
    AgentDocumentDraft? documentDraft,
    bool rework = false,
    List<String> skillIds = const [],
    List<String> inputAssetIds = const [],
    String? timeZone,
    AgentWorkflow? workflow,
    ValueChanged<String>? onAcceptedTask,
    ValueChanged<String>? onQueued,
    VoidCallback? onRejected,
    bool createConversation = false,
    Map<String, Object?>? initialModelSelection,
    void Function(String conversation, String operation)? onConversationCreated,
  }) async {
    final conversationId = id;
    final creating = conversationId == null && createConversation;
    final trimmed = content.trim();
    if ((!creating && conversationId == null) ||
        trimmed.isEmpty ||
        recoveringSubmissions ||
        hasUncreatedSubmission) {
      return false;
    }
    final queueing = busy;
    if (queueing && !canQueueSubmission) return false;
    if (pendingSteer != null) return false;
    if (trimmed.length > 18000) {
      feedback.set(
        AgentFeedbackSource.submission,
        '发送内容最多 18000 个字符（含选区）。请缩短问题或移除选区。',
      );
      _notify();
      return false;
    }
    final implicitDocument =
        targetRef?['documentId'] == documentId ||
            documentDraft?.documentId == documentId
        ? null
        : documentId;
    final implicitCapture = targetRef?['captureId'] == captureId
        ? null
        : captureId;
    final docs = <String>{?implicitDocument, ...documentIds};
    final captures = <String>{?implicitCapture, ...captureIds};
    final refs = <Map<String, dynamic>>[];
    final seenRefKeys = <String>{};
    void addRef(Map<String, dynamic> ref) {
      final key = agentWorkRefKey(ref);
      if (key == null || seenRefKeys.add(key)) {
        refs.add(ref);
      }
    }

    for (final ref in contextRefs) {
      addRef(Map<String, dynamic>.from(ref));
    }
    for (final ref in refs) {
      switch (ref['refType']) {
        case 'document':
          docs.remove(ref['documentId']);
        case 'capture':
          captures.remove(ref['captureId']);
      }
    }
    for (final docId in docs) {
      addRef({'refType': 'document', 'documentId': docId, 'revision': 0});
    }
    for (final capId in captures) {
      addRef({'refType': 'capture', 'captureId': capId, 'revision': 0});
    }
    final skills = skillIds.toSet().toList();
    final assets = inputAssetIds.toSet().toList();
    if (workflow != null &&
        (refs.isNotEmpty ||
            targetRef != null ||
            documentDraft != null ||
            skills.isNotEmpty ||
            assets.isNotEmpty)) {
      feedback.set(
        AgentFeedbackSource.submission,
        '专用流程仅使用选定的卡片或图表。请先移除其他上下文、技能和附件。',
      );
      _notify();
      return false;
    }
    final workflowPayload = workflow?.toJson();
    final documentDraftPayload = documentDraft?.toJson();
    if (docs.length + captures.length > 5 ||
        refs.length > 10 ||
        skills.length > 5 ||
        assets.length > 5) {
      feedback.set(AgentFeedbackSource.submission, '最多添加 5 个页面或收集，以及 5 个技能。');
      _notify();
      return false;
    }
    final fingerprint = jsonEncode([
      conversationId,
      action,
      trimmed,
      refs,
      targetRef,
      rework,
      skills,
      assets,
      workflowPayload,
      documentDraftPayload,
    ]);
    final unresolved = queueing ? null : _pendingSubmission;
    if (unresolved != null) {
      if (unresolved.fingerprint == fingerprint &&
          _isCurrentSubmission(unresolved)) {
        return retryPendingSubmission();
      }
      feedback.set(AgentFeedbackSource.submission, '上次发送结果未知，请返回原会话并使用原内容重试。');
      _notify();
      return false;
    }
    final selectedApprovalMode = approvalMode;
    final body = <String, dynamic>{
      'operationId': _uuid.v4(),
      'content': trimmed,
      if (localSentReferences.isNotEmpty)
        '_localSentReferences': localSentReferences,
      'action': action,
      'expectedApprovalMode': selectedApprovalMode,
      if (modelLoaded)
        'expectedSelectionRevision': conversationModel?['revision'] ?? 0,
      if (workflowPayload != null)
        'workflow': workflowPayload
      else ...{
        if (refs.isNotEmpty) 'contextRefs': refs,
        'targetRef': ?targetRef,
        'documentDraft': ?documentDraftPayload,
        if (rework) 'rework': true,
      },
      if (skills.isNotEmpty) 'skillIds': skills,
      if (assets.isNotEmpty || timeZone != null)
        'executionInputs': {
          if (assets.isNotEmpty) 'inputAssetIds': assets,
          'timeZone': ?timeZone,
        },
    };
    final owner = goalOwner?.call();
    final previous = _pendingSubmission;
    final modelParent =
        queueing &&
            body['expectedSelectionRevision'] == 0 &&
            previous != null &&
            _isCurrentSubmission(previous) &&
            previous.body['expectedSelectionRevision'] == 0
        ? previous.defaultModelParent ?? previous.operation
        : null;
    final includeInitialApprovalMode =
        _draftApprovalOverride != null || approvalSettings != null;
    final createBody = creating
        ? <String, dynamic>{
            'operationId': _uuid.v4(),
            'initialModelSelection': ?initialModelSelection,
            if (includeInitialApprovalMode)
              'initialApprovalMode': selectedApprovalMode,
          }
        : null;
    final storageScope = conversationId ?? _firstSubmissionScope;
    final createdAt = DateTime.now().toUtc().toIso8601String();
    final generation = _generation;
    if (submissionStore != null) {
      if (owner is! String || owner.isEmpty) {
        feedback.set(AgentFeedbackSource.submission, '当前账号不可用，消息仍保留在输入框。');
        _notify();
        return false;
      }
      try {
        await submissionStore!.write(api.origin, owner, storageScope, {
          ...body,
          '_localCreate': ?createBody,
          '_localCreatedAt': createdAt,
          '_localDefaultModelParent': ?modelParent,
        });
      } catch (_) {
        feedback.set(AgentFeedbackSource.submission, '无法保存待发送消息，内容仍保留在输入框。');
        _notify();
        return false;
      }
      if (_disposed ||
          generation != _generation ||
          id != conversationId ||
          goalOwner?.call() != owner) {
        return false;
      }
    }
    if (createBody != null) {
      final first = _FirstAgentSubmission(
        body: body,
        createBody: createBody,
        createdAt: createdAt,
        owner: owner,
        onConversationCreated: onConversationCreated,
        onAcceptedTask: onAcceptedTask,
        onRejected: onRejected,
      );
      _firstSubmission = first;
      onQueued?.call(body['operationId'] as String);
      return _sendFirst(first);
    }
    final pending = _PendingAgentSubmission(
      fingerprint: fingerprint,
      body: body,
      conversation: conversationId!,
      owner: owner,
      createdAt: createdAt,
      defaultModelParent: modelParent,
      onAcceptedTask: onAcceptedTask,
      onRejected: onRejected,
    );
    if (queueing) {
      final operation = pending.operation;
      final queued = Completer<bool>();
      snapshot = snapshot?.withPendingMessage(
        _pendingMessage(
          body,
          conversation: conversationId,
          createdAt: createdAt,
          queued: true,
        ),
      );
      onQueued?.call(operation);
      _notify();
      _queuedSubmissions.add(() async {
        if (!_isCurrentSubmission(pending)) {
          queued.complete(false);
          return;
        }
        snapshot = snapshot?.withPendingMessage(
          _pendingMessage(
            body,
            conversation: conversationId,
            createdAt: createdAt,
          ),
        );
        final result = await _sendPending(pending);
        queued.complete(result);
      });
      if (!busy &&
          _pendingSubmission == null &&
          _queuedSubmissions.isNotEmpty) {
        unawaited(_queuedSubmissions.removeAt(0)());
      }
      return queued.future;
    }
    snapshot = snapshot?.withPendingMessage(
      _pendingMessage(body, conversation: conversationId, createdAt: createdAt),
    );
    _pendingSubmission = pending;
    onQueued?.call(pending.operation);
    return _sendPending(pending);
  }

  bool _isCurrentSubmission(_PendingAgentSubmission pending) =>
      !_disposed &&
      hasCurrentConversation &&
      id == pending.conversation &&
      (goalOwner == null || goalOwner!() == pending.owner);

  Future<bool> retryPendingSubmission() async {
    if (busy) return false;
    if (_currentFirstSubmission case final first?) return _sendFirst(first);
    final pending = _pendingSubmission;
    if (pending == null || !_isCurrentSubmission(pending)) {
      return false;
    }
    return _sendPending(pending);
  }

  Future<void> _confirmQueuedModel(_PendingAgentSubmission pending) async {
    final parent = pending.defaultModelParent;
    if (parent == null) return;
    if (conversationModel == null) {
      _modelSelection.invalidate();
      await loadModels();
    }
    if (!_isCurrentSubmission(pending)) return;
    final confirmedParent = snapshot!.messages.any(
      (message) =>
          message['operationId'] == parent &&
          message['_localPending'] != true &&
          message['linkedTaskId'] is String,
    );
    final revision = conversationModel?['revision'];
    if (!modelLoaded || (confirmedParent && revision == null)) {
      throw StateError('未能读取会话模型，请重试原消息');
    }
    if (modelBusy ||
        hasPendingModel ||
        (confirmedParent ? revision != 1 : revision != null)) {
      throw const ApiException(
        message: '发送前无法确认会话的首次模型选择',
        statusCode: 409,
        code: 'revision_conflict',
      );
    }
    final frozen = {
      ...pending.body,
      'expectedSelectionRevision': confirmedParent ? 1 : 0,
    };
    // The queued intent has not been sent. Persist its final body before giving
    // the operation ID to the server, and retry exactly that body afterwards.
    if (submissionStore != null && pending.owner is String) {
      await submissionStore!.write(
        api.origin,
        pending.owner as String,
        pending.storedIn,
        {...frozen, '_localCreatedAt': ?pending.createdAt},
      );
    }
    pending.body['expectedSelectionRevision'] =
        frozen['expectedSelectionRevision'];
    pending.defaultModelParent = null;
  }

  Future<bool> _sendPending(_PendingAgentSubmission pending) async {
    final conversationId = pending.conversation;
    final owner = pending.owner;
    final body = pending.body;
    bool current() => _isCurrentSubmission(pending);
    _pendingSubmission = pending;
    busy = true;
    _notify();
    try {
      if (pending.defaultModelParent != null) {
        await _confirmQueuedModel(pending);
        if (!current()) return false;
      }
      final path =
          '/api/v1/agent/conversations/${Uri.encodeComponent(conversationId)}/messages';
      final request = Map<String, dynamic>.of(body)
        ..remove('_localSentReferences');
      final accepted = agentMap(await api.post(path, data: request));
      unawaited(
        _removeStored(pending.storedIn, owner, '${body['operationId']}'),
      );
      if (identical(_pendingSubmission, pending)) _pendingSubmission = null;
      if (current() && snapshot != null) {
        final user = agentMap(accepted['userMessage']);
        if (user.isNotEmpty) {
          accepted['userMessage'] = {
            ...user,
            'operationId': body['operationId'],
          };
        }
        snapshot = snapshot!.withAcceptedMessages(accepted);
        feedback.set(AgentFeedbackSource.submission, null);
      }
      final acceptedTask = agentMap(accepted['task']);
      final taskId = acceptedTask['id'];
      if (current() && taskId is String && taskId.isNotEmpty) {
        pending.onAcceptedTask?.call(taskId);
      }
      if (current() &&
          conversationModel == null &&
          taskId is String &&
          taskId.isNotEmpty) {
        _modelSelection.invalidate();
        await loadModels();
      }
      return true;
    } catch (e) {
      if (_confirmedSubmissionOperation == body['operationId']) return true;
      var approvalModeMismatch = false;
      if (e is ApiException &&
          e.statusCode == 409 &&
          e.code == 'operation_conflict' &&
          body['expectedApprovalMode'] != null) {
        try {
          final fresh = await _readSnapshot(conversationId);
          if (!current()) return false;
          final serverMode = fresh.conversation['approvalMode'] == 'bypass'
              ? 'bypass'
              : 'default';
          if (serverMode != body['expectedApprovalMode']) {
            approvalModeMismatch = true;
            if (snapshot case final previous?) {
              snapshot = fresh.retainingActivityFrom(previous);
            } else {
              snapshot = fresh;
            }
          }
        } catch (_) {
          // Keep original operation_conflict handling if snapshot read fails.
        }
      }
      final rejected =
          approvalModeMismatch ||
          (e is ApiException &&
              e.statusCode != null &&
              e.statusCode! >= 400 &&
              e.statusCode! < 500 &&
              ![408, 429].contains(e.statusCode) &&
              (e.statusCode != 409 ||
                  (e.code != null && e.code != 'operation_conflict')));
      if (rejected) {
        if (current()) {
          unawaited(
            _removeStored(pending.storedIn, owner, '${body['operationId']}'),
          );
        }
        if (identical(_pendingSubmission, pending)) _pendingSubmission = null;
        if (current()) {
          pending.onRejected?.call();
          snapshot = snapshot?.markMessageFailed('${body['operationId']}');
          if (approvalModeMismatch) {
            feedback.set(
              AgentFeedbackSource.submission,
              '会话审批模式已变化。请确认模式后重新发送。',
            );
          } else if (e is ApiException &&
              e.code == 'document_revision_conflict') {
            feedback.set(
              AgentFeedbackSource.submission,
              '目标文章已更新。请重新选择目标文章后再发送。',
            );
          } else if (e is ApiException && e.code == 'revision_conflict') {
            feedback.set(
              AgentFeedbackSource.submission,
              '会话模型选择已变化。请确认模型后重新发送。',
            );
            unawaited(loadModels());
          } else {
            feedback.set(AgentFeedbackSource.submission, '发送未被受理：$e');
          }
        }
      } else if (current()) {
        feedback.set(AgentFeedbackSource.submission, '发送结果尚未确认，请重试原消息：$e');
      }
      return false;
    } finally {
      busy = false;
      _notify();
      if (!_disposed &&
          _pendingSubmission == null &&
          _queuedSubmissions.isNotEmpty) {
        unawaited(_queuedSubmissions.removeAt(0)());
      }
    }
  }

  Future<List<Map<String, dynamic>>> searchReferences({
    String? query,
    String? type,
    int limit = 50,
  }) async {
    final conversationId = id;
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

  _GoalScope? _goalScope(String conversationId) {
    final owner = goalOwner?.call();
    if (goalOwner != null && owner == null) return null;
    return (origin: api.origin, owner: owner, conversation: conversationId);
  }

  List<AgentGoalOperation> get _currentGoalOperations {
    final conversation = id;
    if (conversation == null ||
        _selectedGoalScope != _goalScope(conversation)) {
      return const [];
    }
    return _goalOperations[_selectedGoalScope] ?? const [];
  }

  AgentGoalOperation? get pendingSteer => _currentGoalOperations
      .where((operation) => operation.kind == AgentGoalKind.steer)
      .firstOrNull;

  AgentGoalOperation? pendingEdit(String taskId) => _currentGoalOperations
      .where(
        (operation) =>
            operation.kind == AgentGoalKind.edit &&
            operation.target.taskId == taskId,
      )
      .firstOrNull;

  AgentGoalTarget? get steerableGoal {
    final conversation = id;
    if (conversation == null ||
        _selectedGoalScope == null ||
        _selectedGoalScope != _goalScope(conversation)) {
      return null;
    }
    final tasks = snapshot?.tasks ?? const [];
    final active =
        tasks
            .where((task) => ['running', 'stopping'].contains(task['status']))
            .firstOrNull ??
        tasks
            .where((task) => task['status'] == 'waiting_confirmation')
            .firstOrNull;
    if (active == null ||
        active['workflow'] != null ||
        active['status'] == 'stopping') {
      return null;
    }
    return agentGoalTarget(active);
  }

  bool canEditGoal(Map<String, dynamic> task) =>
      task['status'] == 'queued' &&
      task['workflow'] == null &&
      agentGoalTarget(task) != null;

  AgentQueueOperation? pendingQueueAction(String taskId) {
    if (!hasCurrentConversation) return null;
    return _queueOperations[_selectedGoalScope]?[taskId];
  }

  AgentGoalTarget? get runningQueueTarget {
    if (!hasCurrentConversation) return null;
    final running = snapshot?.tasks
        .where(
          (task) => task['status'] == 'running' && task['workflow'] == null,
        )
        .firstOrNull;
    return running == null ? null : agentGoalTarget(running);
  }

  Future<void> changeQueuedTask(
    AgentGoalTarget source,
    AgentQueueAction action, {
    AgentGoalTarget? target,
  }) async {
    final scope = _selectedGoalScope;
    final generation = _generation;
    bool current() =>
        !_disposed && generation == _generation && hasCurrentConversation;
    if (busy || hasUnresolvedSubmission || scope == null || !current()) return;

    final pending = pendingQueueAction(source.taskId);
    if (pending != null && pending.action != action) return;
    if (pending == null) {
      final tasks = snapshot!.tasks;
      final candidates = action == AgentQueueAction.apply
          ? agentWaitingQueue(tasks)
          : tasks.where(agentCanWithdrawQueuedTask);
      final task = candidates
          .where((task) => agentGoalTarget(task) == source)
          .firstOrNull;
      if (task == null ||
          (action == AgentQueueAction.apply &&
              (task['canApplyQueuedText'] != true ||
                  target == null ||
                  target != runningQueueTarget))) {
        feedback.set(AgentFeedbackSource.queue, '任务状态或目标版本已变化，队列操作未提交。');
        _notify();
        return;
      }
    }
    final operation =
        pending ??
        AgentQueueOperation(
          source: source,
          target: target,
          action: action,
          operationId: _uuid.v4(),
        );
    final operations = _queueOperations[scope] ??= {};
    operations[source.taskId] = operation;
    busy = true;
    feedback.set(AgentFeedbackSource.queue, null);
    _notify();
    try {
      try {
        final reply = agentMap(
          await api.post(
            '/api/v1/agent/tasks/${Uri.encodeComponent(source.taskId)}/queue-action',
            data: operation.toRequest(),
          ),
        );
        final disposition = action == AgentQueueAction.apply
            ? 'applied'
            : 'removed';
        if (reply['id'] != source.taskId ||
            reply['queueDisposition'] != disposition) {
          throw const FormatException('队列操作缺少确认回执');
        }
        if (current()) {
          final previous = snapshot!;
          snapshot = AgentSnapshot(
            previous.conversation,
            [
              for (final task in previous.tasks)
                if (task['id'] == source.taskId) {...task, ...reply} else task,
            ],
            previous.sequence,
            messages: previous.messages,
            visibleRefs: previous.visibleRefs,
          );
        }
      } catch (failure) {
        final rejected =
            failure is ApiException &&
            failure.code != 'invalid_response' &&
            const {400, 404, 409, 413, 422}.contains(failure.statusCode);
        if (!rejected) {
          if (current()) {
            feedback.set(AgentFeedbackSource.queue, '队列操作尚未确认，请在该任务上重试。');
          }
          return;
        }
        if (current()) {
          feedback.set(
            AgentFeedbackSource.queue,
            '服务端未受理队列操作，请检查任务是否已开始或目标版本是否变化。',
          );
        }
      }
      operations.remove(source.taskId);
      if (operations.isEmpty) _queueOperations.remove(scope);
      if (current()) await _refreshGoalTasks(scope.conversation, current);
    } finally {
      busy = false;
      _notify();
    }
  }

  Future<void> _refreshGoalTasks(
    String conversation,
    bool Function() current,
  ) async {
    try {
      final fresh = await _readSnapshot(conversation);
      final previous = snapshot;
      if (current() &&
          previous != null &&
          fresh.sequence >= previous.sequence) {
        snapshot = fresh.retainingActivityFrom(previous);
        executionHistoryVersion++;
      }
    } catch (_) {
      // The ordered event stream stays active when the snapshot is unavailable.
    }
  }

  Future<AgentGoalOutcome> changeGoal(
    AgentGoalKind kind,
    AgentGoalTarget target,
    String rawInstruction,
  ) async {
    final conversation = id, scope = _selectedGoalScope;
    final generation = _generation;
    bool current() =>
        !_disposed &&
        generation == _generation &&
        id == conversation &&
        conversation != null &&
        _goalScope(conversation) == scope;
    final instruction = rawInstruction.trim();
    if (busy ||
        conversation == null ||
        scope == null ||
        !current() ||
        instruction.isEmpty ||
        instruction.length > agentGoalLimit ||
        _pendingSubmission != null) {
      return AgentGoalOutcome.rejected;
    }
    final pending = kind == AgentGoalKind.steer
        ? pendingSteer
        : pendingEdit(target.taskId);
    if (pending != null &&
        (pending.target != target || pending.instruction != instruction)) {
      return AgentGoalOutcome.unknown;
    }
    if (pending == null) {
      final allowed = kind == AgentGoalKind.steer
          ? steerableGoal == target
          : snapshot!.tasks.any(
              (task) => canEditGoal(task) && agentGoalTarget(task) == target,
            );
      if (!allowed) {
        feedback.set(AgentFeedbackSource.goal, '任务状态或目标版本已变化，输入已保留。');
        _notify();
        return AgentGoalOutcome.rejected;
      }
    }
    final operation =
        pending ??
        AgentGoalOperation(
          kind: kind,
          target: target,
          operationId: _uuid.v4(),
          instruction: instruction,
        );
    if (pending == null) {
      (_goalOperations[scope] ??= []).add(operation);
    }
    busy = true;
    feedback.set(AgentFeedbackSource.goal, null);
    _notify();
    try {
      if (!current()) return AgentGoalOutcome.unknown;
      var result = AgentGoalOutcome.acknowledged;
      try {
        final Map<String, dynamic> taskReply;
        if (kind == AgentGoalKind.steer) {
          final accepted = agentMap(
            await api.post(
              '/api/v1/agent/conversations/${Uri.encodeComponent(conversation)}/messages',
              data: operation.toSteerMessageRequest(),
            ),
          );
          taskReply = agentMap(accepted['task']);
        } else {
          taskReply = agentMap(
            await api.patch(
              '/api/v1/agent/tasks/${Uri.encodeComponent(target.taskId)}',
              data: operation.toRequest(),
            ),
          );
        }
        final revision = taskReply['goalRevision'];
        if (taskReply['id'] != target.taskId ||
            revision is! int ||
            revision <= target.revision) {
          throw const FormatException('任务操作缺少确认回执');
        }
      } catch (failure) {
        result =
            failure is ApiException &&
                failure.code != 'invalid_response' &&
                ([400, 404, 409, 413].contains(failure.statusCode) ||
                    [
                      'agent_model_unavailable',
                      'agent_sandbox_unavailable',
                    ].contains(failure.code))
            ? AgentGoalOutcome.rejected
            : AgentGoalOutcome.unknown;
      }
      if (!current()) return AgentGoalOutcome.unknown;
      if (result == AgentGoalOutcome.unknown) {
        feedback.set(AgentFeedbackSource.goal, '任务操作尚未确认。输入已保留，重试将沿用同一操作标识。');
        return result;
      }
      final remaining = _goalOperations[scope];
      remaining?.remove(operation);
      if (remaining?.isEmpty == true) _goalOperations.remove(scope);
      await _refreshGoalTasks(conversation, current);
      if (!current()) return AgentGoalOutcome.unknown;
      if (result == AgentGoalOutcome.rejected) {
        feedback.set(AgentFeedbackSource.goal, '服务端未受理操作。请检查任务状态和目标版本，输入已保留。');
      }
      return result;
    } finally {
      busy = false;
      _notify();
    }
  }

  ({Object? owner, bool Function() isCurrent}) _conversationScope(
    String? conversationId,
  ) {
    final generation = _generation;
    final owner = goalOwner?.call();
    return (
      owner: owner,
      isCurrent: () =>
          !_disposed &&
          id == conversationId &&
          _generation == generation &&
          (goalOwner == null || goalOwner!() == owner),
    );
  }

  Future<void> loadModels() {
    final conversationId = id;
    return _modelSelection.load(
      conversationId,
      _conversationScope(conversationId),
    );
  }

  Future<void> chooseModel(String profileId, {bool retry = false}) {
    final conversationId = id;
    return _modelSelection.choose(
      conversationId,
      _conversationScope(conversationId),
      profileId,
      retry: retry,
    );
  }

  Future<bool> waitForModel() => _modelSelection.waitFor(() => hasPendingModel);

  bool get hasPendingModel => _modelSelection.hasPending(id, goalOwner?.call());

  bool hasPendingDecision(String proposalId) =>
      _decisions.hasPending(proposalId);

  Future<Map<String, dynamic>> retryDecision(Map<String, dynamic> proposal) =>
      _verifyDecision(proposal, _decisions.retry);

  Future<Map<String, dynamic>> checkDecision(Map<String, dynamic> proposal) =>
      _verifyDecision(proposal, _decisions.check);

  Future<Map<String, dynamic>> _verifyDecision(
    Map<String, dynamic> proposal,
    Future<Map<String, dynamic>> Function(Map<String, dynamic>) verify,
  ) async {
    final current = _conversationScope(id).isCurrent;
    final result = await verify(proposal);
    if (current() && !_decisions.hasPending(proposal['id'] as String)) {
      feedback.set(AgentFeedbackSource.proposal, null);
      _notify();
    }
    return result;
  }

  Future<void> cancelTask(Map<String, dynamic> task) async {
    final taskId = task['id'];
    if (taskId is! String || taskId.isEmpty) return;
    if (agentCanWithdrawQueuedTask(task)) {
      final source = agentGoalTarget(task);
      if (source == null) {
        feedback.set(AgentFeedbackSource.queue, '缺少任务目标版本，请刷新后再撤销。');
        _notify();
        return;
      }
      await changeQueuedTask(source, AgentQueueAction.withdraw);
      return;
    }
    await taskRequests.cancel(taskId);
  }

  Future<void> resumeTask(Map<String, dynamic> task) async {
    final target = agentGoalTarget(task);
    if (target != null) await taskRequests.resume(target);
  }

  Future<Map<String, dynamic>> proposal(String id) => _decisions.read(id);

  Future<bool> decide(
    Map<String, dynamic> proposal,
    String action, {
    List<Map<String, dynamic>>? answers,
    bool skipped = false,
    String? connectionId,
    String? resource,
  }) {
    final current = _conversationScope(id).isCurrent;
    return _decisions.decide(
      proposal,
      action,
      answers: answers,
      skipped: skipped,
      connectionId: connectionId,
      resource: resource,
      onDecision: (message) {
        if (!current()) return;
        feedback.set(AgentFeedbackSource.proposal, message);
        _notify();
      },
    );
  }

  Future<void> loadHistory(Map<String, dynamic> task) =>
      taskRequests.loadHistory(task);

  @override
  void dispose() {
    _disposed = true;
    schedules?.close();
    _generation++;
    _observation?.cancel();
    _listRefreshTimer?.cancel();
    for (final queued in _queuedSubmissions) {
      unawaited(queued());
    }
    _queuedSubmissions.clear();
    super.dispose();
  }
}
