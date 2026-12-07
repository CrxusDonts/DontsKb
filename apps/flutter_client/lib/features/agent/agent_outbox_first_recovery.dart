part of 'agent_outbox_coordinator.dart';

extension _AgentOutboxRecoveryMethods on AgentOutboxCoordinator {
  Future<bool> _enqueuePendingImpl(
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
      QueuedAgentSubmission(pending, queued, () async {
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

  Future<void> _restoreFirstSubmissionImpl() async {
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
      final restored = await loadFirstStoredAgentSubmission(
        submissionStore: submissionStore!,
        origin: api.origin,
        owner: owner,
      );
      if (!current()) return;
      if (restored == null) {
        feedback.set(AgentFeedbackSource.submission, null);
        return;
      }
      _firstSubmission = restored;
      feedback.set(AgentFeedbackSource.submission, null);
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

  Future<bool> _sendFirstImpl(FirstAgentSubmission first) async {
    bool current() =>
        !isDisposed() && identical(_currentFirstSubmission, first);
    var handedOff = false;
    first.localStatus = 'sending';
    first.errorReason = null;
    first.errorCode = null;
    first.actionHint = null;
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
        first.localStatus = 'unconfirmed';
        first.errorReason = '未能确认是否送达，可重试核实';
        feedback.set(AgentFeedbackSource.submission, null);
        return false;
      }
      final pending = PendingAgentSubmission(
        fingerprint: 'first:${first.body['operationId']}',
        body: first.body,
        conversation: conversation,
        owner: first.owner,
        createdAt: first.createdAt,
        createBody: first.createBody,
        storageScope: agentFirstSubmissionScope,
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
          _removeStored(
            agentFirstSubmissionScope,
            first.owner,
            pending.operation,
          ),
        );
        _firstSubmission = null;
        return true;
      }
      writeSnapshot(
        snapshot.withPendingMessage(
          buildPendingAgentMessage(
            first.body,
            conversation: conversation,
            createdAt: first.createdAt,
            localStatus: 'sending',
          ),
        ),
      );
      final following = _pendingSubmission;
      if (following != null) {
        final noopCompleter = Completer<bool>();
        _queuedSubmissions.insert(
          0,
          QueuedAgentSubmission(following, noopCompleter, () async {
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
    } catch (e) {
      if (current()) {
        final failure = classifyAgentSubmissionFailure(
          e,
          approvalModeMismatch: false,
        );
        if (failure.rejected) {
          unawaited(
            _removeStored(
              agentFirstSubmissionScope,
              first.owner,
              first.operation,
            ),
          );
          first.localStatus = 'rejected';
          first.errorReason = failure.reason;
          first.errorCode = failure.code;
          first.actionHint = failure.actionHint;
          feedback.set(AgentFeedbackSource.submission, null);
          first.onRejected?.call();
          if (failure.shouldReloadModels) {
            unawaited(loadModels());
          }
        } else {
          first.localStatus = 'unconfirmed';
          first.errorReason = failure.reason;
          first.errorCode = failure.code;
          first.actionHint = failure.actionHint;
          unawaited(
            persistUnconfirmedAgentSubmissionError(
              submissionStore: submissionStore,
              origin: api.origin,
              conversation: agentFirstSubmissionScope,
              owner: first.owner,
              body: first.body,
              createdAt: first.createdAt,
              createBody: first.createBody,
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
      if (!handedOff) {
        setBusy(false);
        notifyChanged();
      }
    }
  }

  Future<void> _restoreSubmissionsImpl(
    String conversation,
    int generation,
  ) async {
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
          ..remove('_localCreatedAt')
          ..remove('_localErrorReason')
          ..remove('_localErrorCode')
          ..remove('_localActionHint');
        final modelParent = body.remove('_localDefaultModelParent') as String?;
        final operation = body['operationId'] as String;
        final current = readSnapshot()!;
        if (current.messages.any(
          (m) => m['operationId'] == operation && m['_localPending'] != true,
        )) {
          unawaited(_removeStored(conversation, owner, operation));
          continue;
        }
        final isQueued = _pendingSubmission != null;
        final storedReason = record['_localErrorReason'] as String?;
        final errorReason = isQueued
            ? null
            : (storedReason != null && storedReason.trim().isNotEmpty
                  ? storedReason.trim()
                  : agentRestoredUnconfirmedReason);
        final errorCode = isQueued ? null : record['_localErrorCode'] as String?;
        final actionHint = isQueued
            ? null
            : record['_localActionHint'] as String?;
        final pending = PendingAgentSubmission(
          fingerprint: 'restored:$operation',
          body: body,
          conversation: conversation,
          owner: owner,
          createdAt: record['_localCreatedAt'] as String?,
          defaultModelParent: modelParent,
          localStatus: isQueued ? 'sending' : 'unconfirmed',
          errorReason: errorReason,
          errorCode: errorCode,
          actionHint: actionHint,
        );
        writeSnapshot(
          current.withPendingMessage(
            buildPendingAgentMessage(
              body,
              conversation: conversation,
              createdAt: record['_localCreatedAt'] as String?,
              queued: isQueued,
              localStatus: pending.localStatus,
              errorReason: pending.errorReason,
              errorCode: pending.errorCode,
              actionHint: pending.actionHint,
            ),
          ),
        );
        if (!isQueued) {
          _pendingSubmission = pending;
          feedback.set(AgentFeedbackSource.submission, null);
        } else {
          final completer = Completer<bool>();
          _queuedSubmissions.add(
            QueuedAgentSubmission(pending, completer, () async {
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

  Future<String?> _discardLocalSubmissionImpl(String operationId) async {
    if (_currentFirstSubmission case final first?
        when first.operation == operationId) {
      if (isBusy() && first.localStatus == 'sending') return null;
      final status = first.localStatus;
      _firstSubmission = null;
      if (status != 'rejected') {
        await _removeStored(agentFirstSubmissionScope, first.owner, operationId);
      }
      if (readSnapshot() case final current?) {
        writeSnapshot(current.removeLocalMessage(operationId));
      }
      feedback.set(AgentFeedbackSource.submission, null);
      notifyChanged();
      return status;
    }
    if (_pendingSubmission case final pending?
        when pending.operation == operationId && _isCurrentSubmission(pending)) {
      if (isBusy() && pending.localStatus == 'sending') return null;
      final status = pending.localStatus;
      _pendingSubmission = null;
      await _removeStored(pending.storedIn, pending.owner, operationId);
      if (readSnapshot() case final current?) {
        writeSnapshot(current.removeLocalMessage(operationId));
      }
      feedback.set(AgentFeedbackSource.submission, null);
      notifyChanged();
      _drainNextQueued();
      return status;
    }
    final queuedIndex = _queuedSubmissions.indexWhere(
      (entry) => entry.pending.operation == operationId,
    );
    if (queuedIndex >= 0) {
      final entry = _queuedSubmissions.removeAt(queuedIndex);
      if (!entry.completer.isCompleted) entry.completer.complete(false);
      await _removeStored(
        entry.pending.storedIn,
        entry.pending.owner,
        operationId,
      );
      if (readSnapshot() case final current?) {
        writeSnapshot(current.removeLocalMessage(operationId));
      }
      notifyChanged();
      return 'queued';
    }
    final removedRejected = _rejectedBodies.remove(operationId);
    final current = readSnapshot();
    final hasLocalInSnapshot =
        current?.messages.any(
          (m) => m['operationId'] == operationId && m['_localPending'] == true,
        ) ==
        true;
    if (removedRejected != null || hasLocalInSnapshot) {
      if (current != null) {
        writeSnapshot(current.removeLocalMessage(operationId));
      }
      feedback.set(AgentFeedbackSource.submission, null);
      notifyChanged();
      return 'rejected';
    }
    return null;
  }

  Future<({Map<String, dynamic> body, String status})?>
  _takeLocalSubmissionForEditImpl(String operationId) async {
    Map<String, dynamic>? body;
    if (_currentFirstSubmission case final first?
        when first.operation == operationId) {
      if (isBusy() && first.localStatus == 'sending') return null;
      body = Map<String, dynamic>.of(first.body);
    } else if (_pendingSubmission case final pending?
        when pending.operation == operationId && _isCurrentSubmission(pending)) {
      if (isBusy() && pending.localStatus == 'sending') return null;
      body = Map<String, dynamic>.of(pending.body);
    } else {
      final queuedIndex = _queuedSubmissions.indexWhere(
        (entry) => entry.pending.operation == operationId,
      );
      if (queuedIndex >= 0) {
        body = Map<String, dynamic>.of(
          _queuedSubmissions[queuedIndex].pending.body,
        );
      } else if (_rejectedBodies[operationId] case final rejected?) {
        body = Map<String, dynamic>.of(rejected.body);
      } else if (readSnapshot()?.messages
              .where(
                (m) =>
                    m['operationId'] == operationId &&
                    m['_localPending'] == true,
              )
              .firstOrNull
          case final msg?) {
        body = <String, dynamic>{
          'operationId': operationId,
          'content': '${msg['content'] ?? ''}',
          if (msg['sentReferences'] is List)
            '_localSentReferences': msg['sentReferences'],
        };
      }
    }
    if (body == null) return null;
    final status = await _discardLocalSubmissionImpl(operationId);
    if (status == null) return null;
    return (body: body, status: status);
  }
}
