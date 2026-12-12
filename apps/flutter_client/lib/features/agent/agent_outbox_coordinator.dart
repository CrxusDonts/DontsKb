import 'dart:async';

import 'package:flutter/foundation.dart';

import '../../data/api_client.dart';
import 'agent_feedback.dart';
import 'agent_outbox_payload.dart';
import 'agent_outbox_recovery.dart';
import 'agent_protocol.dart';
import 'agent_replace_task_support.dart';
import 'agent_submission_store.dart';
import 'agent_workflow.dart';

export 'agent_outbox_payload.dart' show AgentConversationCreated;

part 'agent_outbox_first_recovery.dart';

/// Coordinates local outbox persistence, first-message conversation creation,
/// queued submission ordering, and idempotent retry/recovery.
class AgentOutboxCoordinator {
  AgentOutboxCoordinator({
    required this.api,
    required this.submissionStore,
    required this.goalOwner,
    required this.feedback,
    required this.isDisposed,
    required this.currentGeneration,
    required this.currentId,
    required this.hasCurrentConversation,
    required this.isBusy,
    required this.setBusy,
    required this.readSnapshot,
    required this.writeSnapshot,
    required this.readSnapshotFromServer,
    required this.createConversation,
    required this.selectConversation,
    required this.loadList,
    required this.hasPendingSteer,
    required this.readApprovalMode,
    required this.hasApprovalConfig,
    required this.clearDraftApprovalOverride,
    required this.readModelState,
    required this.loadModels,
    required this.invalidateModels,
    required this.nextOperationId,
    required this.notifyChanged,
  });

  final ApiClient api;
  final AgentSubmissionStore? submissionStore;
  final Object? Function()? goalOwner;
  final AgentFeedback feedback;
  final bool Function() isDisposed;
  final int Function() currentGeneration;
  final String? Function() currentId;
  final bool Function() hasCurrentConversation;
  final bool Function() isBusy;
  final void Function(bool value) setBusy;
  final AgentSnapshot? Function() readSnapshot;
  final void Function(AgentSnapshot? next) writeSnapshot;
  final Future<AgentSnapshot> Function(String conversationId)
  readSnapshotFromServer;
  final Future<Map<String, dynamic>> Function(Map<String, dynamic> body)
  createConversation;
  final Future<void> Function(String conversationId) selectConversation;
  final Future<void> Function() loadList;
  final bool Function() hasPendingSteer;
  final String Function() readApprovalMode;
  final bool Function() hasApprovalConfig;
  final VoidCallback clearDraftApprovalOverride;
  final AgentOutboxModelState Function() readModelState;
  final Future<void> Function() loadModels;
  final VoidCallback invalidateModels;
  final String Function() nextOperationId;
  final VoidCallback notifyChanged;

  bool recoveringSubmissions = false;
  PendingAgentSubmission? _pendingSubmission;
  FirstAgentSubmission? _firstSubmission;
  String? _confirmedSubmissionOperation;
  final List<QueuedAgentSubmission> _queuedSubmissions = [];
  final Map<
    String,
    ({String? conversation, Object? owner, Map<String, dynamic> body})
  >
  _rejectedBodies = {};

  FirstAgentSubmission? get _currentFirstSubmission {
    final first = _firstSubmission;
    return first != null && first.owner == goalOwner?.call() ? first : null;
  }

  bool get hasUncreatedSubmission {
    final first = _currentFirstSubmission;
    return first != null && first.localStatus != 'rejected';
  }

  bool get canQueueSubmission =>
      isBusy() && _pendingSubmission != null && !hasPendingSteer();

  bool get hasPendingTaskSubmission =>
      _pendingSubmission != null || hasUncreatedSubmission;

  Map<String, dynamic>? get uncreatedMessage {
    final first = _currentFirstSubmission;
    final conversation = currentId();
    if (first == null ||
        (conversation != null &&
            (!hasCurrentConversation() ||
                conversation != first.conversation))) {
      return null;
    }
    return buildPendingAgentMessage(
      first.body,
      conversation: conversation ?? '__pending__',
      createdAt: first.createdAt,
      localStatus: first.localStatus,
      errorReason: first.errorReason,
      errorCode: first.errorCode,
      actionHint: first.actionHint,
    );
  }

  void resetOnClearSelection() {
    recoveringSubmissions = false;
    _rejectedBodies.clear();
    if (_firstSubmission?.localStatus == 'rejected') {
      _firstSubmission = null;
    }
  }

  Future<void> _removeStored(
    String conversation,
    Object? owner,
    String operation,
  ) => removeStoredAgentSubmission(
    submissionStore: submissionStore,
    origin: api.origin,
    conversation: conversation,
    owner: owner,
    operation: operation,
  );

  Future<void> restoreFirstSubmission() => _restoreFirstSubmissionImpl();

  Future<bool> _sendFirst(FirstAgentSubmission first) => _sendFirstImpl(first);

  Future<void> restoreSubmissions(String conversation, int generation) =>
      _restoreSubmissionsImpl(conversation, generation);

  void confirmObservedSubmission() {
    final pending = _pendingSubmission;
    final current = readSnapshot();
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
    _rejectedBodies.remove(pending.operation);
    feedback.set(AgentFeedbackSource.submission, null);
    unawaited(
      _removeStored(pending.storedIn, pending.owner, pending.operation),
    );
    _pendingSubmission = null;
    _drainNextQueued();
  }

  void _rememberRejectedBody(
    String operationId, {
    required String? conversation,
    required Object? owner,
    required Map<String, dynamic> body,
  }) {
    _rejectedBodies[operationId] = (
      conversation: conversation,
      owner: owner,
      body: Map<String, dynamic>.of(body),
    );
    while (_rejectedBodies.length > 20) {
      _rejectedBodies.remove(_rejectedBodies.keys.first);
    }
  }

  Future<String?> discardLocalSubmission(String operationId) =>
      _discardLocalSubmissionImpl(operationId);

  Future<({Map<String, dynamic> body, String status})?>
  takeLocalSubmissionForEdit(String operationId) =>
      _takeLocalSubmissionForEditImpl(operationId);

  void _drainNextQueued() {
    if (!isDisposed() &&
        !isBusy() &&
        _pendingSubmission == null &&
        _queuedSubmissions.isNotEmpty) {
      unawaited(_queuedSubmissions.removeAt(0).run());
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
  }) async {
    final conversationId = currentId();
    final creating = conversationId == null && createConversation;
    final trimmed = content.trim();
    if ((!creating && conversationId == null) ||
        trimmed.isEmpty ||
        recoveringSubmissions ||
        hasUncreatedSubmission) {
      return false;
    }
    final queueing = isBusy();
    if (queueing && !canQueueSubmission) return false;
    if (hasPendingSteer()) return false;
    final validated = validateAgentSubmissionInput(
      conversationId: conversationId,
      trimmed: trimmed,
      action: action,
      documentId: documentId,
      captureId: captureId,
      documentIds: documentIds,
      captureIds: captureIds,
      contextRefs: contextRefs,
      targetRef: targetRef,
      documentDraft: documentDraft,
      rework: rework,
      skillIds: skillIds,
      inputAssetIds: inputAssetIds,
      readOnly: readOnly,
      workflow: workflow,
      replaceTask: replaceTask,
    );
    if (validated.error case final validationError?) {
      feedback.set(AgentFeedbackSource.submission, validationError);
      notifyChanged();
      return false;
    }
    final fingerprint = validated.fingerprint!;
    final unresolved = queueing ? null : _pendingSubmission;
    if (unresolved != null) {
      if (unresolved.fingerprint == fingerprint &&
          _isCurrentSubmission(unresolved)) {
        return retryPendingSubmission();
      }
      feedback.set(AgentFeedbackSource.submission, '上次发送结果未知，请返回原会话并使用原内容重试。');
      notifyChanged();
      return false;
    }
    final selectedApprovalMode = readApprovalMode();
    final body = buildAgentSubmissionBody(
      readOnly: readOnly,
      operationId: nextOperationId(),
      trimmed: trimmed,
      localSentReferences: localSentReferences,
      action: action,
      selectedApprovalMode: selectedApprovalMode,
      modelState: readModelState(),
      workflowPayload: validated.workflowPayload,
      refs: validated.refs,
      targetRef: targetRef,
      documentDraftPayload: validated.documentDraftPayload,
      rework: rework,
      skills: validated.skills,
      assets: validated.assets,
      timeZone: timeZone,
      replaceTask: replaceTask,
    );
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
    final createBody = creating
        ? <String, dynamic>{
            'operationId': nextOperationId(),
            'initialModelSelection': ?initialModelSelection,
            if (hasApprovalConfig())
              'initialApprovalMode': selectedApprovalMode,
            if (initialReasoningEffort != null &&
                initialReasoningEffort.trim().isNotEmpty)
              'initialReasoningEffort': initialReasoningEffort.trim(),
          }
        : null;
    final storageScope = conversationId ?? agentFirstSubmissionScope;
    final createdAt = DateTime.now().toUtc().toIso8601String();
    final generation = currentGeneration();
    if (submissionStore != null) {
      if (owner is! String || owner.isEmpty) {
        feedback.set(AgentFeedbackSource.submission, '当前账号不可用，消息仍保留在输入框。');
        notifyChanged();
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
        notifyChanged();
        return false;
      }
      if (isDisposed() ||
          generation != currentGeneration() ||
          currentId() != conversationId ||
          goalOwner?.call() != owner) {
        return false;
      }
    }
    if (createBody != null) {
      final first = FirstAgentSubmission(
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
    final pending = PendingAgentSubmission(
      fingerprint: fingerprint,
      body: body,
      conversation: conversationId!,
      owner: owner,
      createdAt: createdAt,
      defaultModelParent: modelParent,
      onAcceptedTask: onAcceptedTask,
      onRejected: onRejected,
      onReplaceConflict: onReplaceConflict,
    );
    if (queueing) {
      return _enqueuePending(pending, onQueued: onQueued);
    }
    writeSnapshot(
      readSnapshot()?.withPendingMessage(
        buildPendingAgentMessage(
          body,
          conversation: conversationId,
          createdAt: createdAt,
        ),
      ),
    );
    _pendingSubmission = pending;
    onQueued?.call(pending.operation);
    return _sendPending(pending);
  }

  Future<bool> _enqueuePending(
    PendingAgentSubmission pending, {
    ValueChanged<String>? onQueued,
  }) => _enqueuePendingImpl(pending, onQueued: onQueued);

  bool _isCurrentSubmission(PendingAgentSubmission pending) =>
      !isDisposed() &&
      hasCurrentConversation() &&
      currentId() == pending.conversation &&
      (goalOwner == null || goalOwner!() == pending.owner);

  Future<bool> retryPendingSubmission([String? operationId]) async {
    if (isBusy()) return false;
    if (_currentFirstSubmission case final first?) {
      if (first.localStatus == 'rejected') return false;
      if (operationId != null && first.operation != operationId) return false;
      return _sendFirst(first);
    }
    final pending = _pendingSubmission;
    if (pending == null || !_isCurrentSubmission(pending)) {
      return false;
    }
    if (operationId != null && pending.operation != operationId) return false;
    return _sendPending(pending);
  }

  Future<bool> _sendPending(PendingAgentSubmission pending) async {
    final conversationId = pending.conversation;
    final owner = pending.owner;
    final body = pending.body;
    bool current() => _isCurrentSubmission(pending);
    pending.localStatus = 'sending';
    pending.errorReason = null;
    pending.errorCode = null;
    pending.actionHint = null;
    _pendingSubmission = pending;
    if (current()) {
      writeSnapshot(
        readSnapshot()?.markMessageStatus(pending.operation, status: 'sending'),
      );
      feedback.set(AgentFeedbackSource.submission, null);
    }
    setBusy(true);
    notifyChanged();
    try {
      if (pending.defaultModelParent != null) {
        await confirmQueuedSubmissionModel(
          pending: pending,
          api: api,
          submissionStore: submissionStore,
          isCurrentSubmission: _isCurrentSubmission,
          readSnapshot: readSnapshot,
          readModelState: readModelState,
          invalidateModels: invalidateModels,
          loadModels: loadModels,
        );
        if (!current()) return false;
      }
      final path =
          '/api/v1/agent/conversations/${Uri.encodeComponent(conversationId)}/messages';
      final request = Map<String, dynamic>.of(body)
        ..removeWhere((key, _) => key.startsWith('_local'));
      final accepted = agentMap(await api.post(path, data: request));
      unawaited(
        _removeStored(pending.storedIn, owner, '${body['operationId']}'),
      );
      if (identical(_pendingSubmission, pending)) _pendingSubmission = null;
      _rejectedBodies.remove(pending.operation);
      if (current() && readSnapshot() != null) {
        final user = agentMap(accepted['userMessage']);
        if (user.isNotEmpty) {
          accepted['userMessage'] = {
            ...user,
            'operationId': body['operationId'],
          };
        }
        writeSnapshot(readSnapshot()!.withAcceptedMessages(accepted));
        feedback.set(AgentFeedbackSource.submission, null);
      }
      final acceptedTask = agentMap(accepted['task']);
      final taskId = acceptedTask['id'];
      if (current() && taskId is String && taskId.isNotEmpty) {
        pending.onAcceptedTask?.call(taskId);
      }
      if (current() &&
          readModelState().conversationModel == null &&
          taskId is String &&
          taskId.isNotEmpty) {
        invalidateModels();
        await loadModels();
      }
      return true;
    } catch (e) {
      if (_confirmedSubmissionOperation == body['operationId']) return true;
      final conflict = await checkApprovalModeMismatchOnConflict(
        error: e,
        body: body,
        conversationId: conversationId,
        readSnapshotFromServer: readSnapshotFromServer,
        isCurrent: current,
        readSnapshot: readSnapshot,
        writeSnapshot: writeSnapshot,
      );
      if (conflict.aborted) return false;
      final isReplace = body['replaceTaskId'] is String;
      final failure = classifyAgentSubmissionFailure(
        e,
        approvalModeMismatch: conflict.mismatch,
        isReplaceTask: isReplace,
      );
      if (failure.rejected) {
        if (current()) {
          unawaited(
            _removeStored(pending.storedIn, owner, '${body['operationId']}'),
          );
        }
        if (identical(_pendingSubmission, pending)) _pendingSubmission = null;
        if (current()) {
          final replaceConflict = isAgentReplaceStateConflict(
            e,
            body: body,
            approvalModeMismatch: conflict.mismatch,
          );
          if (replaceConflict && pending.onReplaceConflict != null) {
            writeSnapshot(
              readSnapshot()?.removeLocalMessage(pending.operation),
            );
            feedback.set(AgentFeedbackSource.submission, null);
            pending.onReplaceConflict!(failure.reason);
          } else {
            _rememberRejectedBody(
              pending.operation,
              conversation: conversationId,
              owner: owner,
              body: body,
            );
            pending.onRejected?.call();
            writeSnapshot(
              readSnapshot()?.markMessageStatus(
                pending.operation,
                status: 'rejected',
                errorReason: failure.reason,
                errorCode: failure.code,
                actionHint: failure.actionHint,
              ),
            );
            feedback.set(AgentFeedbackSource.submission, null);
          }
          if (failure.shouldReloadModels) {
            unawaited(loadModels());
          }
        }
      } else {
        pending.localStatus = 'unconfirmed';
        pending.errorReason = failure.reason;
        pending.errorCode = failure.code;
        pending.actionHint = failure.actionHint;
        unawaited(
          persistUnconfirmedAgentSubmissionError(
            submissionStore: submissionStore,
            origin: api.origin,
            conversation: pending.storedIn,
            owner: owner,
            body: body,
            createdAt: pending.createdAt,
            createBody: pending.createBody,
            errorReason: failure.reason,
            errorCode: failure.code,
            actionHint: failure.actionHint,
            defaultModelParent: pending.defaultModelParent,
          ),
        );
        if (current()) {
          writeSnapshot(
            readSnapshot()?.markMessageStatus(
              pending.operation,
              status: 'unconfirmed',
              errorReason: failure.reason,
              errorCode: failure.code,
              actionHint: failure.actionHint,
            ),
          );
          feedback.set(AgentFeedbackSource.submission, null);
        }
      }
      return false;
    } finally {
      setBusy(false);
      notifyChanged();
      _drainNextQueued();
    }
  }

  void dispose() {
    for (final queued in _queuedSubmissions) {
      if (!queued.completer.isCompleted) {
        queued.completer.complete(false);
      }
    }
    _queuedSubmissions.clear();
    _rejectedBodies.clear();
  }
}
