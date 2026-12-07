part of 'agent_controller.dart';

extension _AgentControllerInternals on AgentController {
  AgentConversationSettingsCoordinator _buildSettingsCoordinator() =>
      AgentConversationSettingsCoordinator(
        api: api,
        goalOwner: goalOwner,
        isDisposed: () => _disposed,
        currentId: () => id,
        hasCurrentConversation: () => hasCurrentConversation,
        scopeFor: _conversationScope,
        readSnapshot: () => snapshot,
        writeSnapshot: (next) => snapshot = next,
        readConversations: () => _conversations.conversations,
        writeConversations: (next) => _conversations.conversations = next,
        bumpWorkspaceVersion: () => _workspaceVersion++,
        notifyChanged: _notify,
      );

  AgentConversationOperations _buildConversationOperations() =>
      AgentConversationOperations(
        api: api,
        submissionStore: submissionStore,
        goalOwner: goalOwner,
        feedback: feedback,
        isDisposed: () => _disposed,
        currentId: () => id,
        hasCurrentConversation: () => hasCurrentConversation,
        goalScopeFor: (conversationId) => _goals.scopeFor(conversationId),
        conversationScopeFor: _conversationScope,
        readSnapshot: () => snapshot,
        writeSnapshot: (next) => snapshot = next,
        hasApprovalConfig: () => _settings.hasApprovalConfig,
        readApprovalMode: () => approvalMode,
        clearDraftApprovalOverride: () =>
            _settings.draftApprovalOverride = null,
        selectConversation: (conversationId) => select(conversationId),
        nextOperationId: _uuid.v4,
        notifyChanged: _notify,
      );

  AgentGoalController _buildGoalController() => AgentGoalController(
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
    readSnapshotFromServer: (conversationId) =>
        _conversations.readSnapshotFromServer(conversationId),
    hasPendingTaskSubmission: () => hasPendingTaskSubmission,
    hasUnresolvedSubmission: () => hasUnresolvedSubmission,
    isBusy: () => busy,
    setBusy: (value) => busy = value,
    bumpExecutionHistoryVersion: () => executionHistoryVersion++,
    nextOperationId: _uuid.v4,
    notifyChanged: _notify,
  );

  AgentConversationObserver _buildObserver() => AgentConversationObserver(
    api: api,
    feedback: feedback,
    isDisposed: () => _disposed,
    currentGeneration: () => _generation,
    scopeFor: (conversationId) => _goals.scopeFor(conversationId),
    readSnapshot: () => snapshot,
    writeSnapshot: _writeSnapshotFromObserver,
    readSnapshotFromServer: (conversationId) =>
        _conversations.readSnapshotFromServer(conversationId),
    readSchedules: () => schedules,
    confirmObservedSubmission: () => _outbox.confirmObservedSubmission(),
    onAutoAppliedBusiness: onAutoAppliedBusiness,
    bumpExecutionHistoryVersion: () => executionHistoryVersion++,
    loadList: loadList,
    notifyChanged: () {
      _syncTaskStreams();
      _notify();
    },
    onConversationTitleChanged: _conversations.applyLiveTitle,
    onStreamDeltasFlushed: _handleStreamDeltasFlushed,
  );

  AgentOutboxCoordinator _buildOutboxCoordinator() => AgentOutboxCoordinator(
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
    readSnapshotFromServer: (conversationId) =>
        _conversations.readSnapshotFromServer(conversationId),
    createConversation: (body) => _conversations.createConversationRaw(body),
    selectConversation: (conversationId) => select(conversationId),
    loadList: loadList,
    hasPendingSteer: () => pendingSteer != null,
    readApprovalMode: () => approvalMode,
    hasApprovalConfig: () => _settings.hasApprovalConfig,
    clearDraftApprovalOverride: () => _settings.draftApprovalOverride = null,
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

  void _clearSelectionImpl() {
    _generation++;
    _observer.cancelObservation();
    snapshot = null;
    schedules?.close();
    schedules = null;
    _selectedGoalScope = null;
    _outbox.resetOnClearSelection();
    _settings.resetConversation();
    _observer.seedSeenApplied(null);
    _modelSelection.resetConversation();
    feedback.leaveConversation();
    taskRequests.clear();
    _notify();
  }

  Future<void> _selectImpl(
    String conversationId, {
    AgentSnapshot? initialSnapshot,
    VoidCallback? onSnapshotSelected,
  }) async {
    clearSelection();
    final generation = _generation;
    final goalScope = _goals.scopeFor(conversationId);
    try {
      final fresh =
          initialSnapshot ??
          await _conversations.readSnapshotFromServer(conversationId);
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

  Future<void> _chooseModelImpl(String profileId, {bool retry = false}) async {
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

  Future<Map<String, dynamic>> _verifyDecisionImpl(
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

  Future<void> _cancelTaskImpl(Map<String, dynamic> task) async {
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

  Future<AgentMemoryRevokeResult> _revokeMemoryUpdateImpl(
    String memoryId,
    int baseRevision,
  ) async {
    final trimmedId = memoryId.trim();
    if (trimmedId.isEmpty) {
      return const AgentMemoryRevokeResult(revoked: false, message: '无效的记忆标识');
    }
    final scope = _conversationScope(id);
    try {
      await api.delete(
        '/api/v1/agent/memories/${Uri.encodeComponent(trimmedId)}',
        data: <String, dynamic>{
          'operationId': _uuid.v4(),
          'baseRevision': baseRevision,
        },
      );
      if (scope.isCurrent()) {
        final current = snapshot;
        if (current != null) {
          final updated = current.withMemoryRevoked(trimmedId);
          if (!identical(updated, current)) {
            snapshot = updated;
            _notify();
          }
        }
      }
      return const AgentMemoryRevokeResult(revoked: true, message: '已撤销这条记忆');
    } on ApiException catch (e) {
      if (e.statusCode == 404) {
        if (scope.isCurrent()) {
          final current = snapshot;
          if (current != null) {
            final updated = current.withMemoryRevoked(trimmedId);
            if (!identical(updated, current)) {
              snapshot = updated;
              _notify();
            }
          }
        }
        return const AgentMemoryRevokeResult(
          revoked: true,
          message: '这条记忆已被撤销',
        );
      }
      if (e.statusCode == 409) {
        return const AgentMemoryRevokeResult(
          revoked: false,
          message: '记忆内容已变化，请前往「管理记忆」处理',
        );
      }
      return AgentMemoryRevokeResult(
        revoked: false,
        message: e.message.isNotEmpty ? e.message : '撤销记忆失败，请重试',
      );
    } catch (_) {
      return const AgentMemoryRevokeResult(
        revoked: false,
        message: '撤销记忆失败，请稍后重试',
      );
    }
  }
}
