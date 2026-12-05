part of 'agent_outbox_coordinator.dart';

extension _AgentOutboxRecoveryMethods on AgentOutboxCoordinator {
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

  Future<bool> _sendFirstImpl(FirstAgentSubmission first) async {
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
      final pending = PendingAgentSubmission(
        fingerprint: 'first:${first.body['operationId']}',
        body: first.body,
        conversation: conversation,
        owner: first.owner,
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
      writeSnapshot(snapshot.withPendingMessage(uncreatedMessage!));
      final following = _pendingSubmission;
      if (following != null) {
        final noopCompleter = Completer<bool>();
        _queuedSubmissions.insert(
          0,
          QueuedAgentSubmission(noopCompleter, () async {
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
        final pending = PendingAgentSubmission(
          fingerprint: 'restored:$operation',
          body: body,
          conversation: conversation,
          owner: owner,
          createdAt: record['_localCreatedAt'] as String?,
          defaultModelParent: modelParent,
        );
        writeSnapshot(
          current.withPendingMessage(
            buildPendingAgentMessage(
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
            QueuedAgentSubmission(completer, () async {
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
}
