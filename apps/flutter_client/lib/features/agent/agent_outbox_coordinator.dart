import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';

import '../../data/api_client.dart';
import 'agent_feedback.dart';
import 'agent_protocol.dart';
import 'agent_submission_store.dart';
import 'agent_workflow.dart';

typedef AgentConversationCreated = void Function(
  String conversation,
  String operation,
);

Map<String, dynamic> _pendingAgentMessage(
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
  final AgentConversationCreated? onConversationCreated;
  final ValueChanged<String>? onAcceptedTask;
  final VoidCallback? onRejected;
}

class _QueuedSubmission {
  _QueuedSubmission(this.completer, this.run);

  final Completer<bool> completer;
  final Future<void> Function() run;
}

const _firstSubmissionScope = '__new__';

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
  final ({
    bool modelLoaded,
    bool modelBusy,
    bool hasPendingModel,
    Map<String, dynamic>? conversationModel,
  })
  Function()
  readModelState;
  final Future<void> Function() loadModels;
  final VoidCallback invalidateModels;
  final String Function() nextOperationId;
  final VoidCallback notifyChanged;

  bool recoveringSubmissions = false;
  _PendingAgentSubmission? _pendingSubmission;
  _FirstAgentSubmission? _firstSubmission;
  String? _confirmedSubmissionOperation;
  final List<_QueuedSubmission> _queuedSubmissions = [];

  _FirstAgentSubmission? get _currentFirstSubmission {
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
    return _pendingAgentMessage(
      first.body,
      conversation: conversation ?? '__pending__',
      createdAt: first.createdAt,
    );
  }

  void resetOnClearSelection() {
    recoveringSubmissions = false;
  }

  Future<void> restoreFirstSubmission() async {
    final owner = goalOwner?.call();
    if (submissionStore == null || owner is! String || owner.isEmpty) return;
    final generation = currentGeneration();
    bool current() =>
        !isDisposed() &&
        generation == currentGeneration() &&
        goalOwner?.call() == owner;
    recoveringSubmissions = true;
    notifyChanged();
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
        notifyChanged();
      }
    }
  }

  Future<bool> _sendFirst(_FirstAgentSubmission first) async {
    bool current() =>
        !isDisposed() && identical(_currentFirstSubmission, first);
    var handedOff = false;
    setBusy(true);
    feedback.set(AgentFeedbackSource.submission, null);
    notifyChanged();
    try {
      final reply = await createConversation(first.createBody);
      if (!current()) return false;
      final conversation = reply['id'];
      if (conversation is! String || conversation.isEmpty) {
        throw const FormatException('创建会话缺少回执');
      }
      first.conversation = conversation;
      if (currentId() != conversation || !hasCurrentConversation()) {
        await selectConversation(conversation);
      }
      if (!current()) return false;
      clearDraftApprovalOverride();
      if (currentId() != conversation ||
          !hasCurrentConversation() ||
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
      final snapshot = readSnapshot()!;
      final observed = snapshot.messages.any(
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
      writeSnapshot(snapshot.withPendingMessage(uncreatedMessage!));
      final following = _pendingSubmission;
      if (following != null) {
        final noopCompleter = Completer<bool>();
        _queuedSubmissions.insert(
          0,
          _QueuedSubmission(noopCompleter, () async {
            final result = _isCurrentSubmission(following)
                ? await _sendPending(following)
                : false;
            if (!noopCompleter.isCompleted) noopCompleter.complete(result);
          }),
        );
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
        setBusy(false);
        notifyChanged();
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

  Future<void> restoreSubmissions(String conversation, int generation) async {
    if (submissionStore == null) return;
    final owner = goalOwner?.call();
    if (owner is! String || owner.isEmpty) {
      if (generation == currentGeneration()) {
        feedback.set(AgentFeedbackSource.submission, '账号不可用，无法恢复待发送消息。');
        notifyChanged();
      }
      return;
    }
    try {
      final records = await submissionStore!.list(
        api.origin,
        owner,
        conversation,
      );
      if (isDisposed() ||
          generation != currentGeneration() ||
          goalOwner?.call() != owner ||
          readSnapshot() == null) {
        return;
      }
      for (final record in records) {
        final body = Map<String, dynamic>.from(record)
          ..remove('_localCreatedAt');
        final modelParent = body.remove('_localDefaultModelParent') as String?;
        final operation = body['operationId'] as String;
        final current = readSnapshot()!;
        if (current.messages.any(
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
        writeSnapshot(
          current.withPendingMessage(
            _pendingAgentMessage(
              body,
              conversation: conversation,
              createdAt: record['_localCreatedAt'] as String?,
              queued: _pendingSubmission != null,
            ),
          ),
        );
        if (_pendingSubmission == null) {
          _pendingSubmission = pending;
          feedback.set(AgentFeedbackSource.submission, '有未确认的消息，请核实并重试。');
        } else {
          final completer = Completer<bool>();
          _queuedSubmissions.add(
            _QueuedSubmission(completer, () async {
              if (!_isCurrentSubmission(pending)) {
                if (!completer.isCompleted) completer.complete(false);
                return;
              }
              final result = await _sendPending(pending);
              if (!completer.isCompleted) completer.complete(result);
            }),
          );
        }
      }
      recoveringSubmissions = false;
      notifyChanged();
    } catch (_) {
      if (!isDisposed() && generation == currentGeneration()) {
        feedback.set(
          AgentFeedbackSource.submission,
          '无法读取待发送消息。',
          retry: () => selectConversation(conversation),
        );
        notifyChanged();
      }
    }
  }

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
    if (trimmed.length > 18000) {
      feedback.set(
        AgentFeedbackSource.submission,
        '发送内容最多 18000 个字符（含选区）。请缩短问题或移除选区。',
      );
      notifyChanged();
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
      notifyChanged();
      return false;
    }
    final workflowPayload = workflow?.toJson();
    final documentDraftPayload = documentDraft?.toJson();
    if (docs.length + captures.length > 5 ||
        refs.length > 10 ||
        skills.length > 5 ||
        assets.length > 5) {
      feedback.set(AgentFeedbackSource.submission, '最多添加 5 个页面或收集，以及 5 个技能。');
      notifyChanged();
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
      notifyChanged();
      return false;
    }
    final selectedApprovalMode = readApprovalMode();
    final modelState = readModelState();
    final body = <String, dynamic>{
      'operationId': nextOperationId(),
      'content': trimmed,
      if (localSentReferences.isNotEmpty)
        '_localSentReferences': localSentReferences,
      'action': action,
      'expectedApprovalMode': selectedApprovalMode,
      if (modelState.modelLoaded)
        'expectedSelectionRevision':
            modelState.conversationModel?['revision'] ?? 0,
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
    final includeInitialApprovalMode = hasApprovalConfig();
    final createBody = creating
        ? <String, dynamic>{
            'operationId': nextOperationId(),
            'initialModelSelection': ?initialModelSelection,
            if (includeInitialApprovalMode)
              'initialApprovalMode': selectedApprovalMode,
            if (initialReasoningEffort != null &&
                initialReasoningEffort.trim().isNotEmpty)
              'initialReasoningEffort': initialReasoningEffort.trim(),
          }
        : null;
    final storageScope = conversationId ?? _firstSubmissionScope;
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
      writeSnapshot(
        readSnapshot()?.withPendingMessage(
          _pendingAgentMessage(
            body,
            conversation: conversationId,
            createdAt: createdAt,
            queued: true,
          ),
        ),
      );
      onQueued?.call(operation);
      notifyChanged();
      _queuedSubmissions.add(
        _QueuedSubmission(queued, () async {
          if (!_isCurrentSubmission(pending)) {
            if (!queued.isCompleted) queued.complete(false);
            return;
          }
          writeSnapshot(
            readSnapshot()?.withPendingMessage(
              _pendingAgentMessage(
                body,
                conversation: conversationId,
                createdAt: createdAt,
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
    writeSnapshot(
      readSnapshot()?.withPendingMessage(
        _pendingAgentMessage(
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

  bool _isCurrentSubmission(_PendingAgentSubmission pending) =>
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

  Future<void> _confirmQueuedModel(_PendingAgentSubmission pending) async {
    final parent = pending.defaultModelParent;
    if (parent == null) return;
    if (readModelState().conversationModel == null) {
      invalidateModels();
      await loadModels();
    }
    if (!_isCurrentSubmission(pending)) return;
    final confirmedParent = readSnapshot()!.messages.any(
      (message) =>
          message['operationId'] == parent &&
          message['_localPending'] != true &&
          message['linkedTaskId'] is String,
    );
    final modelState = readModelState();
    final revision = modelState.conversationModel?['revision'];
    if (!modelState.modelLoaded || (confirmedParent && revision == null)) {
      throw StateError('未能读取会话模型，请重试原消息');
    }
    if (modelState.modelBusy ||
        modelState.hasPendingModel ||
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
    setBusy(true);
    notifyChanged();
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
      var approvalModeMismatch = false;
      if (e is ApiException &&
          e.statusCode == 409 &&
          e.code == 'operation_conflict' &&
          body['expectedApprovalMode'] != null) {
        try {
          final fresh = await readSnapshotFromServer(conversationId);
          if (!current()) return false;
          final serverMode = fresh.conversation['approvalMode'] == 'bypass'
              ? 'bypass'
              : 'default';
          if (serverMode != body['expectedApprovalMode']) {
            approvalModeMismatch = true;
            if (readSnapshot() case final previous?) {
              writeSnapshot(fresh.retainingActivityFrom(previous));
            } else {
              writeSnapshot(fresh);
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
          writeSnapshot(
            readSnapshot()?.markMessageFailed('${body['operationId']}'),
          );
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
