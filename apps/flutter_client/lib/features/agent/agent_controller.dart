import 'dart:async';

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:uuid/uuid.dart';

import '../../data/api_client.dart';
import 'agent_checkpoint.dart';
import 'agent_compaction_status.dart';
import 'agent_conversation_model_selection.dart';
import 'agent_conversation_observer.dart';
import 'agent_conversation_operations.dart';
import 'agent_conversation_schedules.dart';
import 'agent_conversation_settings.dart';
import 'agent_effort_options.dart';
import 'agent_feedback.dart';
import 'agent_goal_controller.dart';
import 'agent_goal_operation.dart';
import 'agent_outbox_coordinator.dart';
import 'agent_proposal_decisions.dart';
import 'agent_protocol.dart';
import 'agent_replace_task_support.dart';
import 'agent_submission_store.dart';
import 'agent_task_requests.dart';
import 'agent_task_stream_hub.dart';
import 'agent_transcript.dart';
import 'agent_workflow.dart';

export 'agent_task_stream_hub.dart'
    show AgentTaskStreamState, agentTaskStreamStateFrom;

part 'agent_controller_actions.dart';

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
  final _taskStreams = AgentTaskStreamHub();

  /// Selective per-task live stream listenable updated on coalesced SSE token
  /// deltas so streaming text/thinking rebuilds only the active task widget.
  ValueListenable<AgentTaskStreamState> taskStreamListenable(String taskId) =>
      _taskStreams.listenableFor(taskId, _snapshot);

  void _syncTaskStreams([Iterable<String>? onlyTaskIds]) {
    if (_disposed) return;
    _taskStreams.sync(_snapshot, onlyTaskIds: onlyTaskIds);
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
    final needsFallbackNotify = _taskStreams.needsFallbackNotify(taskIds);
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
    readSnapshotFromServer: (conversationId) =>
        _conversations.readSnapshotFromServer(conversationId),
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

  bool _disposed = false;
  int _generation = 0;
  AgentGoalScope? _selectedGoalScope;
  late final _decisions = AgentProposalDecisions(api);

  late final AgentConversationSettingsCoordinator _settings =
      _buildSettingsCoordinator();
  late final AgentConversationOperations _conversations =
      _buildConversationOperations();
  late final AgentGoalController _goals = _buildGoalController();
  late final AgentConversationObserver _observer = _buildObserver();
  late final AgentOutboxCoordinator _outbox = _buildOutboxCoordinator();

  List<Map<String, dynamic>> get conversations => _conversations.conversations;
  set conversations(List<Map<String, dynamic>> next) =>
      _conversations.conversations = next;

  bool get loadingConversations => _conversations.loadingConversations;
  set loadingConversations(bool value) =>
      _conversations.loadingConversations = value;

  Map<String, dynamic>? get approvalSettings => _settings.approvalSettings;
  set approvalSettings(Map<String, dynamic>? value) =>
      _settings.approvalSettings = value;

  bool get approvalModeBusy => _settings.approvalModeBusy;
  set approvalModeBusy(bool value) => _settings.approvalModeBusy = value;

  String? get approvalModeError => _settings.approvalModeError;
  set approvalModeError(String? value) => _settings.approvalModeError = value;

  bool get reasoningEffortBusy => _settings.reasoningEffortBusy;
  set reasoningEffortBusy(bool value) => _settings.reasoningEffortBusy = value;

  String? get reasoningEffortError => _settings.reasoningEffortError;
  set reasoningEffortError(String? value) =>
      _settings.reasoningEffortError = value;

  String get approvalMode => _settings.approvalMode;
  String? get reasoningEffort => _settings.reasoningEffort;

  Future<bool> setReasoningEffort(String? nextEffort) =>
      _settings.setReasoningEffort(nextEffort);

  Future<void> loadApprovalSettings() => _settings.loadApprovalSettings();

  Future<bool> setApprovalMode(String nextMode) =>
      _settings.setApprovalMode(nextMode);

  Future<Map<String, dynamic>> restoreDocumentVersion(
    String documentId,
    int revision,
    int baseRevision,
  ) => restoreDocumentVersionApi(api, documentId, revision, baseRevision);

  Future<AgentMemoryRevokeResult> revokeMemoryUpdate(
    String memoryId,
    int baseRevision,
  ) => _revokeMemoryUpdateImpl(memoryId, baseRevision);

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

  Future<void> loadList() => _conversations.loadList();

  Future<void> renameConversation(String conversationId, String title) =>
      _conversations.renameConversation(conversationId, title);

  Future<AgentSnapshot> forkConversation(
    String source,
    AgentForkAnchor anchor,
  ) => _conversations.forkConversation(source, anchor);

  Future<void> create({
    Map<String, Object?>? initialModelSelection,
    String? initialReasoningEffort,
  }) => _conversations.create(
    initialModelSelection: initialModelSelection,
    initialReasoningEffort: initialReasoningEffort,
  );

  Future<void> restoreFirstSubmission() => _outbox.restoreFirstSubmission();

  void clearSelection() => _clearSelectionImpl();

  Future<void> select(
    String conversationId, {
    AgentSnapshot? initialSnapshot,
    VoidCallback? onSnapshotSelected,
  }) => _selectImpl(
    conversationId,
    initialSnapshot: initialSnapshot,
    onSnapshotSelected: onSnapshotSelected,
  );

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
    bool readOnly = false,
    String? timeZone,
    AgentWorkflow? workflow,
    AgentReplaceTaskTarget? replaceTask,
    ValueChanged<String>? onAcceptedTask,
    ValueChanged<String>? onQueued,
    VoidCallback? onRejected,
    ValueChanged<String>? onReplaceConflict,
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
    readOnly: readOnly,
    timeZone: timeZone,
    workflow: workflow,
    replaceTask: replaceTask,
    onAcceptedTask: onAcceptedTask,
    onQueued: onQueued,
    onRejected: onRejected,
    onReplaceConflict: onReplaceConflict,
    createConversation: createConversation,
    initialModelSelection: initialModelSelection,
    initialReasoningEffort: initialReasoningEffort,
    onConversationCreated: onConversationCreated,
  );

  Future<bool> retryPendingSubmission([String? operationId]) =>
      _outbox.retryPendingSubmission(operationId);

  Future<String?> discardLocalSubmission(String operationId) =>
      _outbox.discardLocalSubmission(operationId);

  Future<({Map<String, dynamic> body, String status})?>
  takeLocalSubmissionForEdit(String operationId) =>
      _outbox.takeLocalSubmissionForEdit(operationId);

  Future<List<Map<String, dynamic>>> searchReferences({
    String? query,
    String? type,
    int limit = 50,
  }) => _conversations.searchReferences(query: query, type: type, limit: limit);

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
    String rawInstruction, {
    bool readOnly = false,
  }) => _goals.changeGoal(kind, target, rawInstruction, readOnly: readOnly);

  AgentConversationScopeCheck _conversationScope(String? conversationId) {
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

  Future<void> chooseModel(String profileId, {bool retry = false}) =>
      _chooseModelImpl(profileId, retry: retry);

  Future<bool> waitForModel() => _modelSelection.waitFor(() => hasPendingModel);

  bool get hasPendingModel => _modelSelection.hasPending(id, goalOwner?.call());

  bool hasPendingDecision(String proposalId) =>
      _decisions.hasPending(proposalId);

  Future<Map<String, dynamic>> retryDecision(Map<String, dynamic> proposal) =>
      _verifyDecisionImpl(proposal, _decisions.retry);

  Future<Map<String, dynamic>> checkDecision(Map<String, dynamic> proposal) =>
      _verifyDecisionImpl(proposal, _decisions.check);

  Future<void> cancelTask(Map<String, dynamic> task) => _cancelTaskImpl(task);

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
  bool get autoCompacting => isAgentSnapshotAutoCompacting(snapshot);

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
    _taskStreams.dispose();
    super.dispose();
  }
}
