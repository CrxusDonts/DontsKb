part of 'agent_screen.dart';

extension _AgentScreenRunComposer on _AgentScreenState {
  Widget _draftStart({
    bool showHeading = true,
    bool centered = true,
    EdgeInsetsGeometry padding = const EdgeInsets.symmetric(horizontal: 16),
  }) => AgentDraftStart(
    showHeading: showHeading,
    centered: centered,
    padding: padding,
    fill: _composer.fillPrompt,
    document: widget.documentId != null,
    capture: _singleCaptureId != null,
    organize: _singleCaptureId == null
        ? null
        : () => _composerRequests.organizeCapture(context, _singleCaptureId!),
    organizing: _composerRequests.loadingCaptureSource,
  );

  AgentMobileComposerConfig _buildMobileComposerConfig(
    AgentSnapshot? snapshot,
  ) {
    final pickerState = resolveAgentModelPickerState(_model);
    final baseLabel = pickerState.currentChoice != null
        ? '${pickerState.currentChoice!['name']}'
        : (pickerState.choices.isEmpty ? '默认模型' : '选择模型');
    final eff = pickerState.supportedEfforts.length >= 2
        ? pickerState.effortState.effectiveEffort
        : null;
    final modelSummary = eff != null
        ? '$baseLabel · ${agentEffortShortLabel(eff)}'
        : baseLabel;
    final contextPct = computeAgentContextPct(snapshot?.contextUsage);
    final prefillCompact =
        vm.hasCurrentConversation && !_navigation.switching
        ? _composer.prefillCompactCommand
        : null;
    return AgentMobileComposerConfig(
      modelSummary: modelSummary,
      bypassApproval: vm.approvalMode == 'bypass',
      contextPct: contextPct,
      hasContextSnapshot: snapshot != null,
      inActiveConversation: vm.hasCurrentConversation,
      autoCompacting: vm.autoCompacting,
      onOpenModelSheet: () => unawaited(
        showAgentModelPickerSheet(context, _model),
      ),
      onOpenApprovalSheet: () => unawaited(
        showAgentApprovalModeSheet(context, vm),
      ),
      onOpenContextSheet: () => unawaited(
        showAgentContextMeterSheet(
          context,
          snapshot: snapshot,
          compacting: vm.compacting,
          autoCompacting: vm.autoCompacting,
          switching: _navigation.switching,
          hasPendingSubmission:
              vm.hasUnresolvedSubmission || _submission.preparing,
          onPrefillCompact: prefillCompact,
        ),
      ),
      onApplySkill: _composer.insertSlashTrigger,
      onOpenQuickCapture: widget.onOpenQuickCapture,
      onFillQuickCapturePrompt: () =>
          _composer.fillPrompt('请帮我把下面内容整理并保存为一条收集卡片：'),
    );
  }

  Widget _buildComposer({double maxWidth = kAgentMainColumnSplitMaxWidth}) {
    final snapshot = vm.snapshot;
    final hasRunningTask =
        snapshot?.tasks.any(
          (task) =>
              !isAgentTaskHiddenInLineage(task) &&
              const {'running', 'stopping'}.contains(task['status']),
        ) ??
        false;
    final ultraCramped =
        isCompactViewport(context) && hasRunningTask && widget.onClose != null;
    return _composer.build(
      context: context,
      maxWidth: maxWidth,
      onOrganizeCapture: _singleCaptureId == null
          ? null
          : () => _composerRequests.organizeCapture(context, _singleCaptureId!),
      mobileConfig: _buildMobileComposerConfig(snapshot),
      contextMeterControl: snapshot == null
          ? null
          : AgentContextMeter(
              snapshot: snapshot,
              compacting: vm.compacting,
              autoCompacting: vm.autoCompacting,
              switching: _navigation.switching,
              hasPendingSubmission:
                  vm.hasUnresolvedSubmission || _submission.preparing,
              onPrefillCompact:
                  vm.hasCurrentConversation && !_navigation.switching
                  ? _composer.prefillCompactCommand
                  : null,
              tight: true,
              showPercent: !ultraCramped,
            ),
    );
  }

  Future<void> _openTaskWorkspace(
    String taskId, {
    AgentWorkspaceTab? tab,
    String? outputId,
    AgentOutputVersion? outputVersion,
    String? filePath,
    String? proposalId,
    String? delegatedTaskId,
  }) async {
    final conversationId = vm.id;
    if (conversationId == null) return;
    final account = widget.authenticatedScope?.call();
    final initial = _workspacePane.selectTask(
      taskId,
      tab: tab,
      outputId: outputId,
      outputVersion: outputVersion,
      filePath: filePath,
      proposalId: proposalId,
      delegatedTaskId: delegatedTaskId,
    );
    if (initial == null) return;
    if (widget.onClose == null) {
      _workspacePane.show(initial);
      return;
    }
    final request = await showAgentWorkspaceDialog(
      context,
      api: widget.api,
      controller: vm,
      taskId: taskId,
      initialSelection: initial,
      conversationId: conversationId,
      account: account,
      proposalFlow: _proposalFlow,
      matchesScope: _navigation.matchesScope,
      onReviewProposal: _showProposal,
      onOpenDocument: widget.onOpenDocument,
      allowArticleActions: _workspaceArticle.canUseOutput,
      articleActionBusy:
          _workspaceArticle.selectingDocument ||
          _workspaceArticle.submitting ||
          _submission.preparing,
      onModifyOutput: _composer.selectOutputAsTarget,
      onLocateTask: _scrollToTask,
      onPrefillDelegatedPrompt: _prefillDelegatedPrompt,
      onWorkspaceLoaded: (loadedTaskId, detail) {
        if (mounted) {
          _updateState(() => _cachedWorkspaces[loadedTaskId] = detail);
        }
      },
    );
    if (request != null && _navigation.matchesScope(conversationId, account)) {
      await _stageWorkspaceArticle(request, conversationId, account);
    }
  }

  Future<bool> _stageWorkspaceArticle(
    AgentWorkspaceArticleRequest request,
    String? conversation,
    Object? owner,
  ) => _workspaceArticle.stage(
    request,
    conversation: conversation,
    owner: owner,
    openDocumentId: widget.documentId,
    saveOpenDocument: widget.beforeSend,
    autoSubmitIfEmpty: true,
    bypassApproval: vm.approvalMode == 'bypass',
    onAutoSubmit: _composer.send,
  );

  Widget _buildRun(Map<String, dynamic> task, Widget? answer, Widget? menu) {
    final taskId = '${task['id']}';
    final currentPaneSelection = _workspacePane.isOpen
        ? _workspacePane.currentSelection
        : null;
    final selectedDelegatedTaskId =
        currentPaneSelection != null &&
            currentPaneSelection.taskId == taskId &&
            currentPaneSelection.tab == AgentWorkspaceTab.subagents
        ? (currentPaneSelection.delegatedTaskId ??
              agentList(task['delegatedTasks']).firstOrNull?['id'] as String?)
        : null;
    return AgentRunView(
      answer: answer,
      selectedDelegatedTaskId: selectedDelegatedTaskId,
      onOpenDelegatedTask: (childId) =>
          unawaited(_openDelegatedTask(taskId, childId)),
      onCancelDelegatedTask: (childId) =>
          unawaited(vm.cancelDelegatedTask(taskId, childId)),
      onRetryDelegatedTask: (child) =>
          _prefillDelegatedPrompt(agentDelegatedRedelegatePrompt(child)),
      api: widget.api,
      controller: vm,
      task: task,
      canEditQueuedGoal: vm.canEditGoal(task) || vm.pendingEdit(taskId) != null,
      canChooseSendMode: _composer.canChooseSendMode,
      standaloneMode: widget.onClose == null,
      workflowProgress: agentWorkflowTaskProgress(task),
      workflowRecovery: agentWorkflowTaskRecovery(
        task,
        loadingCaptureSource: _composerRequests.loadingCaptureSource,
        onReadCapture: (captureId, {required supplement}) =>
            _composerRequests.organizeCapture(
              context,
              captureId,
              restart: task,
              supplement: supplement,
            ),
        onReviewDocument:
            widget.onReviewWorkflowDocument == null &&
                widget.onOpenDocument == null
            ? null
            : _reviewWorkflowDocument,
      ),
      completedAnswerActions: _answers.build(
        context,
        task,
        messageMenu: menu,
        insert: widget.onInsertAnswer,
        open: widget.onOpenDocument,
        onOpenCapture: widget.onOpenCapture,
        onCaptureCreated: widget.onCaptureCreated,
        beforeSend: widget.beforeSend,
        onQuickSend: _composer.canQuickSend
            ? (prompt) => unawaited(_composer.sendQuickPrompt(prompt))
            : null,
      ),
      onOpenWorkspace: () => _openTaskWorkspace(taskId),
      onOpenWorkspaceFile: (path) => _openTaskWorkspace(taskId, filePath: path),
      onOpenWorkspaceOutput: (output) => _openTaskWorkspace(
        taskId,
        outputId: output['id'] as String,
        outputVersion: workspaceOutputVersion(output),
      ),
      onLoadHistory: () => vm.loadHistory(task),
      onEditQueuedGoal: () => _editQueuedGoal(task),
      onCancelTask: () => vm.cancelTask(task),
      onResumeTask: () => vm.resumeTask(task),
      onShowProposal: _showProposal,
      onScheduleRuns: (schedule) =>
          _go(agentLocation(AgentView.runs, schedule: schedule)),
      onShowMaterial: _showMaterial,
      onOpenWorkRef: _openWorkRef,
      onOpenDocument: widget.onOpenDocument,
      onOpenCapture: widget.onOpenCapture,
      onBusinessApplied: _handleBusinessApplied,
      onModifyOutput: _workspaceArticle.canUseOutput
          ? (output) => _composer.selectOutputAsTarget(task, output)
          : null,
      onOpenTrace: () =>
          unawaited(_openTaskWorkspace(taskId, tab: AgentWorkspaceTab.trace)),
    );
  }

  void _showMaterial(Map<String, dynamic> source) => _references.openMaterial(
    context,
    source['sourceTaskId'] as String,
    agentMap(source['material']),
    exactSource: true,
  );

  void _reviewWorkflowDocument(String document, String? blockId) {
    if (widget.onReviewWorkflowDocument case final review?) {
      unawaited(review(document, blockId));
    } else {
      widget.onOpenDocument?.call(document);
    }
  }

  void _openWorkRef(Map<String, dynamic> ref) => _references.open(context, ref);

  Future<void> _editQueuedGoal(Map<String, dynamic> task) =>
      showAgentQueuedGoalEditor(
        context,
        controller: vm,
        task: task,
        account: _navigation.account(),
        isCurrent: _navigation.matchesScope,
        canChooseSendMode: _composer.canChooseSendMode,
      );

  Future<void> _showProposal(Map<String, dynamic> proposal) =>
      _references.openProposal(context, proposal);

  void _startReplaceLatestTask(Map<String, dynamic> task) {
    final snapshot = vm.snapshot;
    if (snapshot == null) return;
    if (!canEditLatestAgentTask(
      snapshot,
      task,
      hasPendingSubmission: vm.hasUnresolvedSubmission || _submission.preparing,
    )) {
      return;
    }
    final taskId = task['id'] as String;
    final goalRevision = task['goalRevision'] as int;
    final triggerMessage = findAgentTaskTriggerMessage(snapshot, task);
    final createdSchedules = vm.schedules?.forTask(taskId).length ?? 0;
    final hasSideEffects = agentTaskHasAppliedSideEffects(
      task,
      createdSchedules: createdSchedules,
      memoryUpdates: snapshot.memoryUpdates,
    );
    final restored = extractAgentReplaceContextRefs(
      task,
      triggerMessage,
      currentDocumentId: widget.documentId,
      currentCaptureId: _singleCaptureId,
    );
    _draft.startReplaceTask(
      AgentReplaceTaskTarget(
        taskId: taskId,
        goalRevision: goalRevision,
        hasSideEffects: hasSideEffects,
      ),
      text: agentReplaceInitialText(task, triggerMessage),
      documents: restored.documents,
      captures: restored.captures,
      targetRef: restored.target,
      currentUploads: uploads.entries,
    );
    uploads.selectDraft(_draft.files);
    _composer.dismissQuickMenu();
    _composer.focus.requestFocus();
    _refresh();
  }
}
