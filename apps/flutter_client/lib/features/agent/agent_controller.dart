import 'dart:async';
import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:uuid/uuid.dart';

import '../../data/api_client.dart';
import 'agent_checkpoint.dart';
import 'agent_conversation_model_selection.dart';
import 'agent_conversation_observer.dart';
import 'agent_conversation_schedules.dart';
import 'agent_effort_options.dart';
import 'agent_feedback.dart';
import 'agent_goal_controller.dart';
import 'agent_goal_operation.dart';
import 'agent_outbox_coordinator.dart';
import 'agent_proposal_decisions.dart';
import 'agent_protocol.dart';
import 'agent_submission_store.dart';
import 'agent_task_requests.dart';
import 'agent_transcript.dart';
import 'agent_workflow.dart';

typedef AgentTaskStreamState = ({
  String? currentMessageId,
  String currentText,
  String thinkingSummary,
  String? currentAction,
  String? lastLiveActivityKind,
});

AgentTaskStreamState agentTaskStreamStateFrom(Map<String, dynamic>? task) {
  if (task == null) {
    return (
      currentMessageId: null,
      currentText: '',
      thinkingSummary: '',
      currentAction: null,
      lastLiveActivityKind: null,
    );
  }
  return (
    currentMessageId: task['currentMessageId'] as String?,
    currentText: task['currentText'] as String? ?? '',
    thinkingSummary: task['thinkingSummary'] as String? ?? '',
    currentAction: task['currentAction'] as String?,
    lastLiveActivityKind: task['lastLiveActivityKind'] as String?,
  );
}

class AgentController extends ChangeNotifier {
  AgentController(
    this.api, {
    this.goalOwner,
    this.submissionStore,
    this.onAutoAppliedBusiness,
    AgentSessionOperationsStore? operationsStore,
  }) : _operationsStore =
           operationsStore ?? AgentSessionOperationsStore.forApi(api);

  final ApiClient api;
  final Object? Function()? goalOwner;
  final AgentSubmissionStore? submissionStore;
  final VoidCallback? onAutoAppliedBusiness;
  final AgentSessionOperationsStore _operationsStore;
  final _uuid = const Uuid();

  List<Map<String, dynamic>> conversations = [];
  AgentSnapshot? _snapshot;
  AgentSnapshot? get snapshot => _snapshot;
  set snapshot(AgentSnapshot? next) {
    _snapshot = next;
    _workspaceVersion++;
    _syncTaskStreams();
  }

  int _workspaceVersion = 0;
  int get workspaceVersion => _workspaceVersion;
  int executionHistoryVersion = 0;
  AgentConversationSchedules? schedules;
  int scheduleRevision = 0;
  final feedback = AgentFeedback();
  final _taskStreams = <String, ValueNotifier<AgentTaskStreamState>>{};

  /// Selective per-task live stream listenable updated on coalesced SSE token
  /// deltas so streaming text/thinking rebuilds only the active task widget.
  ValueListenable<AgentTaskStreamState> taskStreamListenable(String taskId) {
    return _taskStreams.putIfAbsent(taskId, () {
      final task = _snapshot?.tasks.where((t) => t['id'] == taskId).firstOrNull;
      return ValueNotifier<AgentTaskStreamState>(
        agentTaskStreamStateFrom(task),
      );
    });
  }

  void _syncTaskStreams([Iterable<String>? onlyTaskIds]) {
    if (_disposed || _taskStreams.isEmpty) return;
    final tasks = _snapshot?.tasks ?? const <Map<String, dynamic>>[];
    final ids = onlyTaskIds ?? _taskStreams.keys;
    for (final taskId in ids) {
      final notifier = _taskStreams[taskId];
      if (notifier == null) continue;
      final task = tasks.where((t) => t['id'] == taskId).firstOrNull;
      notifier.value = agentTaskStreamStateFrom(task);
    }
  }

  void _writeSnapshotFromObserver(
    AgentSnapshot next, {
    required bool workspaceChanged,
  }) {
    _snapshot = next;
    if (workspaceChanged) {
      _workspaceVersion++;
    }
  }

  void _handleStreamDeltasFlushed(Set<String> taskIds) {
    if (_disposed || taskIds.isEmpty) return;
    var needsFallbackNotify = false;
    for (final taskId in taskIds) {
      final notifier = _taskStreams[taskId];
      if (notifier == null || !notifier.hasListeners) {
        needsFallbackNotify = true;
      }
    }
    _syncTaskStreams(taskIds);
    if (needsFallbackNotify) {
      _notify();
    }
  }

  late final taskRequests = AgentTaskRequests(
    api: api,
    readSnapshot: () => snapshot,
    updateSnapshot: (next) => snapshot = next,
    requestScope: () => _conversationScope(id).isCurrent,
    onChanged: () {
      _workspaceVersion++;
      _notify();
    },
    readSnapshotFromServer: _readSnapshot,
  );

  String? get error =>
      taskRequests.failures.lastOrNull?.message ??
      feedback.notices.lastOrNull?.message;

  bool busy = false;
  bool get recoveringSubmissions => _outbox.recoveringSubmissions;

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
  bool reasoningEffortBusy = false;
  String? reasoningEffortError;

  // A snapshot or list started before a rename can finish after its response.
  final _renamedConversations = <AgentGoalScope, Map<String, dynamic>>{};
  final _forkOperations = <(AgentGoalScope, AgentForkAnchor), String>{};
  bool _disposed = false;
  int _generation = 0;
  AgentGoalScope? _selectedGoalScope;
  late final _decisions = AgentProposalDecisions(api);

  late final _goals = AgentGoalController(
    api: api,
    store: _operationsStore,
    feedback: feedback,
    goalOwner: goalOwner,
    isDisposed: () => _disposed,
    currentGeneration: () => _generation,
    currentId: () => id,
    hasCurrentConversation: () => hasCurrentConversation,
    selectedScope: () => _selectedGoalScope,
    readSnapshot: () => snapshot,
    writeSnapshot: (next) => snapshot = next,
    readSnapshotFromServer: _readSnapshot,
    hasPendingTaskSubmission: () => hasPendingTaskSubmission,
    hasUnresolvedSubmission: () => hasUnresolvedSubmission,
    isBusy: () => busy,
    setBusy: (value) => busy = value,
    bumpExecutionHistoryVersion: () => executionHistoryVersion++,
    nextOperationId: _uuid.v4,
    notifyChanged: _notify,
  );

  late final _observer = AgentConversationObserver(
    api: api,
    feedback: feedback,
    isDisposed: () => _disposed,
    currentGeneration: () => _generation,
    scopeFor: _goals.scopeFor,
    readSnapshot: () => snapshot,
    writeSnapshot: _writeSnapshotFromObserver,
    readSnapshotFromServer: _readSnapshot,
    readSchedules: () => schedules,
    confirmObservedSubmission: _outbox.confirmObservedSubmission,
    onAutoAppliedBusiness: onAutoAppliedBusiness,
    bumpExecutionHistoryVersion: () => executionHistoryVersion++,
    loadList: loadList,
    notifyChanged: () {
      _syncTaskStreams();
      _notify();
    },
    onStreamDeltasFlushed: _handleStreamDeltasFlushed,
  );

  late final _outbox = AgentOutboxCoordinator(
    api: api,
    submissionStore: submissionStore,
    goalOwner: goalOwner,
    feedback: feedback,
    isDisposed: () => _disposed,
    currentGeneration: () => _generation,
    currentId: () => id,
    hasCurrentConversation: () => hasCurrentConversation,
    isBusy: () => busy,
    setBusy: (value) => busy = value,
    readSnapshot: () => snapshot,
    writeSnapshot: (next) => snapshot = next,
    readSnapshotFromServer: _readSnapshot,
    createConversation: _createConversation,
    selectConversation: (conversationId) => select(conversationId),
    loadList: loadList,
    hasPendingSteer: () => pendingSteer != null,
    readApprovalMode: () => approvalMode,
    hasApprovalConfig: () =>
        _draftApprovalOverride != null || approvalSettings != null,
    clearDraftApprovalOverride: () => _draftApprovalOverride = null,
    readModelState: () => (
      modelLoaded: modelLoaded,
      modelBusy: modelBusy,
      hasPendingModel: hasPendingModel,
      conversationModel: conversationModel,
    ),
    loadModels: loadModels,
    invalidateModels: _modelSelection.invalidate,
    nextOperationId: _uuid.v4,
    notifyChanged: _notify,
  );

  String get approvalMode {
    if (hasCurrentConversation) {
      return snapshot?.conversation['approvalMode'] == 'bypass'
          ? 'bypass'
          : 'default';
    }
    return _draftApprovalOverride ??
        (approvalSettings?['defaultMode'] == 'bypass' ? 'bypass' : 'default');
  }

  String? get reasoningEffort =>
      hasCurrentConversation ? snapshot?.reasoningEffort : null;

  Future<bool> setReasoningEffort(String? nextEffort) async {
    final normalized = normalizeAgentEffort(nextEffort);
    if (normalized != null && !isCanonicalAgentEffort(normalized)) {
      return false;
    }
    if (!hasCurrentConversation || id == null) return false;
    if (reasoningEffortBusy) return false;
    final conversationId = id!;
    final scope = _conversationScope(conversationId);
    reasoningEffortBusy = true;
    reasoningEffortError = null;
    _notify();
    try {
      final updated = agentMap(
        await api.put(
          '/api/v1/agent/conversations/${Uri.encodeComponent(conversationId)}/reasoning-effort',
          data: <String, Object?>{'reasoningEffort': normalized},
        ),
      );
      if (!scope.isCurrent()) return false;
      final rawEffort = updated['reasoningEffort'];
      final resolved = rawEffort is String && isCanonicalAgentEffort(rawEffort)
          ? normalizeAgentEffort(rawEffort)
          : null;
      if (snapshot case final current?) {
        snapshot = current.withConversation({
          ...current.conversation,
          ...updated,
          'reasoningEffort': resolved,
        });
      }
      conversations = [
        for (final item in conversations)
          if (item['id'] == conversationId)
            {...item, ...updated, 'reasoningEffort': resolved}
          else
            item,
      ];
      return true;
    } catch (e) {
      if (scope.isCurrent()) {
        reasoningEffortError = switch (e) {
          ApiException(:final message) when message.trim().isNotEmpty =>
            message.trim(),
          _ => '切换思考强度失败：$e',
        };
      }
      return false;
    } finally {
      reasoningEffortBusy = false;
      if (!_disposed) _notify();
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
      _workspaceVersion++;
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
  ) => restoreDocumentVersionApi(api, documentId, revision, baseRevision);

  bool get hasUncreatedSubmission => _outbox.hasUncreatedSubmission;
  Map<String, dynamic>? get uncreatedMessage => _outbox.uncreatedMessage;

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

  bool get canQueueSubmission => _outbox.canQueueSubmission;
  bool get hasPendingTaskSubmission => _outbox.hasPendingTaskSubmission;
  bool get hasUnresolvedSubmission =>
      hasPendingTaskSubmission || pendingSteer != null;

  String? get id => snapshot?.conversation['id'] as String?;

  bool get hasCurrentConversation {
    final scope = _selectedGoalScope;
    return scope != null &&
        scope.conversation == id &&
        scope == _goals.scopeFor(scope.conversation);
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
    final renamed = _renamedConversations[_goals.scopeFor(id)];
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
    final scope = _goals.scopeFor(conversationId);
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
    if (_disposed || _goals.scopeFor(conversationId) != scope) return;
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

  Future<AgentSnapshot> forkConversation(
    String source,
    AgentForkAnchor anchor,
  ) async {
    final scope = _goals.scopeFor(source);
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
    if (_disposed || id != source || _goals.scopeFor(source) != scope) {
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
    if (_disposed || _goals.scopeFor(source) != scope) {
      throw StateError('会话已切换');
    }
    final snapshot = await _readSnapshot(childId);
    if (snapshot.conversation['id'] != childId) {
      throw const FormatException('新会话快照与响应不一致');
    }
    if (localKey != null && store is LocalAgentSubmissionStore) {
      await store.confirmFork(localKey, operation);
    } else if (_forkOperations[key] == operation) {
      _forkOperations.remove(key);
    }
    if (!_disposed && _goals.scopeFor(source) == scope) {
      conversations = [
        child,
        ...conversations.where((row) => row['id'] != childId),
      ];
      _notify();
      unawaited(loadList());
    }
    return snapshot;
  }

  Future<void> create({
    Map<String, Object?>? initialModelSelection,
    String? initialReasoningEffort,
  }) async {
    final current = _conversationScope(id).isCurrent;
    final includeApprovalMode =
        _draftApprovalOverride != null || approvalSettings != null;
    final normalizedEffort = normalizeAgentEffort(initialReasoningEffort);
    try {
      final data = await _createConversation({
        'operationId': _uuid.v4(),
        'initialModelSelection': ?initialModelSelection,
        if (includeApprovalMode) 'initialApprovalMode': approvalMode,
        if (normalizedEffort != null &&
            isCanonicalAgentEffort(normalizedEffort))
          'initialReasoningEffort': normalizedEffort,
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

  Future<void> restoreFirstSubmission() => _outbox.restoreFirstSubmission();

  void clearSelection() {
    _generation++;
    _observer.cancelObservation();
    snapshot = null;
    schedules?.close();
    schedules = null;
    _selectedGoalScope = null;
    _outbox.resetOnClearSelection();
    approvalModeBusy = false;
    approvalModeError = null;
    reasoningEffortBusy = false;
    reasoningEffortError = null;
    _observer.seedSeenApplied(null);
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
    final goalScope = _goals.scopeFor(conversationId);
    try {
      final fresh = initialSnapshot ?? await _readSnapshot(conversationId);
      if (generation != _generation ||
          _goals.scopeFor(conversationId) != goalScope) {
        return;
      }
      _selectedGoalScope = goalScope;
      snapshot = fresh;
      _observer.seedSeenApplied(fresh);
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
            _workspaceVersion++;
            _notify();
          },
        );
        unawaited(schedules!.reload());
      }
      _outbox.recoveringSubmissions = submissionStore != null;
      _notify();
      await _outbox.restoreSubmissions(conversationId, generation);
      if (generation != _generation) return;
      unawaited(loadModels());
      unawaited(_observer.observe(conversationId, generation));
    } catch (e) {
      if (generation == _generation &&
          _goals.scopeFor(conversationId) == goalScope) {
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
    String? initialReasoningEffort,
    AgentConversationCreated? onConversationCreated,
  }) => _outbox.submit(
    content,
    action: action,
    documentId: documentId,
    captureId: captureId,
    documentIds: documentIds,
    localSentReferences: localSentReferences,
    captureIds: captureIds,
    contextRefs: contextRefs,
    targetRef: targetRef,
    documentDraft: documentDraft,
    rework: rework,
    skillIds: skillIds,
    inputAssetIds: inputAssetIds,
    timeZone: timeZone,
    workflow: workflow,
    onAcceptedTask: onAcceptedTask,
    onQueued: onQueued,
    onRejected: onRejected,
    createConversation: createConversation,
    initialModelSelection: initialModelSelection,
    initialReasoningEffort: initialReasoningEffort,
    onConversationCreated: onConversationCreated,
  );

  Future<bool> retryPendingSubmission() => _outbox.retryPendingSubmission();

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

  AgentGoalOperation? get pendingSteer => _goals.pendingSteer;
  AgentGoalOperation? pendingEdit(String taskId) => _goals.pendingEdit(taskId);
  AgentGoalTarget? get steerableGoal => _goals.steerableGoal;
  bool canEditGoal(Map<String, dynamic> task) => _goals.canEditGoal(task);
  AgentQueueOperation? pendingQueueAction(String taskId) =>
      _goals.pendingQueueAction(taskId);
  AgentGoalTarget? get runningQueueTarget => _goals.runningQueueTarget;

  Future<void> changeQueuedTask(
    AgentGoalTarget source,
    AgentQueueAction action, {
    AgentGoalTarget? target,
  }) => _goals.changeQueuedTask(source, action, target: target);

  Future<AgentGoalOutcome> changeGoal(
    AgentGoalKind kind,
    AgentGoalTarget target,
    String rawInstruction,
  ) => _goals.changeGoal(kind, target, rawInstruction);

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

  Future<void> chooseModel(String profileId, {bool retry = false}) async {
    final conversationId = id;
    final scope = _conversationScope(conversationId);
    reasoningEffortError = null;
    await _modelSelection.choose(
      conversationId,
      scope,
      profileId,
      retry: retry,
    );
    if (!scope.isCurrent()) return;
    final current = snapshot;
    final currentEffort = current?.reasoningEffort;
    if (current == null || currentEffort == null) return;
    final activeId =
        agentMap(conversationModel?['selection'])['profileId'] ??
        catalog?['defaultProfileId'];
    final activeProfile = agentList(catalog?['items'])
        .where((p) => p['id'] == activeId)
        .firstOrNull;
    if (activeProfile == null) return;
    final supported = resolveProfileEffectiveEfforts(activeProfile).efforts;
    if (!supported.contains(currentEffort)) {
      snapshot = current.withConversation({
        ...current.conversation,
        'reasoningEffort': null,
      });
      _notify();
    }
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

  Future<Map<String, dynamic>> delegatedTaskDetail(
    String taskId,
    String childId, {
    int? afterStep,
    CancelToken? cancelToken,
  }) => taskRequests.delegatedTaskDetail(
    taskId,
    childId,
    afterStep: afterStep,
    cancelToken: cancelToken,
  );

  Future<Map<String, dynamic>?> cancelDelegatedTask(
    String taskId,
    String childId,
  ) => taskRequests.cancelDelegatedTask(taskId, childId);

  bool isCancellingDelegatedTask(String taskId, String childId) =>
      taskRequests.isCancellingDelegated(taskId, childId);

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

  bool get compacting => taskRequests.compacting;

  Future<Map<String, dynamic>?> compactConversation({
    String? instruction,
  }) async {
    final result = await taskRequests.compactConversation(
      instruction: instruction,
    );
    if (result != null && !_disposed) {
      unawaited(loadList());
    }
    return result;
  }

  @override
  void dispose() {
    _disposed = true;
    schedules?.close();
    _generation++;
    _observer.dispose();
    _outbox.dispose();
    for (final notifier in _taskStreams.values) {
      notifier.dispose();
    }
    _taskStreams.clear();
    super.dispose();
  }
}
