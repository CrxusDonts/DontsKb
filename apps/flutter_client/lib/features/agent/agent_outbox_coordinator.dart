import 'dart:async';

import 'package:flutter/foundation.dart';

import '../../data/api_client.dart';
import 'agent_feedback.dart';
import 'agent_outbox_payload.dart';
import 'agent_outbox_recovery.dart';
import 'agent_protocol.dart';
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

  FirstAgentSubmission? get _currentFirstSubmission {
    final first = _firstSubmission;
    return first != null && first.owner == goalOwner?.call() ? first : null;
  }

  bool get hasUncreatedSubmission => _currentFirstSubmission != null;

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
    );
  }

  void resetOnClearSelection() {
    recoveringSubmissions = false;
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
    feedback.set(AgentFeedbackSource.submission, null);
    unawaited(
      _removeStored(pending.storedIn, pending.owner, pending.operation),
    );
    _pendingSubmission = null;
    _drainNextQueued();
  }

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
    String? timeZone,
    AgentWorkflow? workflow,
    ValueChanged<String>? onAcceptedTask,
    ValueChanged<String>? onQueued,
    VoidCallback? onRejected,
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
      workflow: workflow,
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
  }) {
    final queued = Completer<bool>();
    writeSnapshot(
      readSnapshot()?.withPendingMessage(
        buildPendingAgentMessage(
          pending.body,
          conversation: pending.conversation,
          createdAt: pending.createdAt,
          queued: true,
        ),
      ),
    );
    onQueued?.call(pending.operation);
    notifyChanged();
    _queuedSubmissions.add(
      QueuedAgentSubmission(queued, () async {
        if (!_isCurrentSubmission(pending)) {
          if (!queued.isCompleted) queued.complete(false);
          return;
        }
        writeSnapshot(
          readSnapshot()?.withPendingMessage(
            buildPendingAgentMessage(
              pending.body,
              conversation: pending.conversation,
              createdAt: pending.createdAt,
            ),
          ),
        );
        final result = await _sendPending(pending);
        if (!queued.isCompleted) queued.complete(result);
      }),
    );
    _drainNextQueued();
    return queued.future;
  }

  bool _isCurrentSubmission(PendingAgentSubmission pending) =>
      !isDisposed() &&
      hasCurrentConversation() &&
      currentId() == pending.conversation &&
      (goalOwner == null || goalOwner!() == pending.owner);

  Future<bool> retryPendingSubmission() async {
    if (isBusy()) return false;
    if (_currentFirstSubmission case final first?) return _sendFirst(first);
    final pending = _pendingSubmission;
    if (pending == null || !_isCurrentSubmission(pending)) {
      return false;
    }
    return _sendPending(pending);
  }

  Future<bool> _sendPending(PendingAgentSubmission pending) async {
    final conversationId = pending.conversation;
    final owner = pending.owner;
    final body = pending.body;
    bool current() => _isCurrentSubmission(pending);
    _pendingSubmission = pending;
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
        ..remove('_localSentReferences');
      final accepted = agentMap(await api.post(path, data: request));
      unawaited(
        _removeStored(pending.storedIn, owner, '${body['operationId']}'),
      );
      if (identical(_pendingSubmission, pending)) _pendingSubmission = null;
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
      final rejected = isAgentSubmissionRejected(
        e,
        approvalModeMismatch: conflict.mismatch,
      );
      if (rejected) {
        if (current()) {
          unawaited(
            _removeStored(pending.storedIn, owner, '${body['operationId']}'),
          );
        }
        if (identical(_pendingSubmission, pending)) _pendingSubmission = null;
        if (current()) {
          pending.onRejected?.call();
          writeSnapshot(
            readSnapshot()?.markMessageFailed('${body['operationId']}'),
          );
          final outcome = classifyAgentSubmissionRejection(
            e,
            approvalModeMismatch: conflict.mismatch,
          );
          feedback.set(AgentFeedbackSource.submission, outcome.message);
          if (outcome.shouldReloadModels) {
            unawaited(loadModels());
          }
        }
      } else if (current()) {
        feedback.set(AgentFeedbackSource.submission, '发送结果尚未确认，请重试原消息：$e');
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
  }
}
