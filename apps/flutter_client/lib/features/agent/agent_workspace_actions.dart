part of 'agent_workspace.dart';

extension _AgentWorkspaceActions on _AgentWorkspaceState {
  void _updateSelection(AgentWorkspaceSelection next) {
    if (widget.selection != null) {
      widget.onSelectionChanged?.call(next);
    } else {
      _updateState(() => _localSelection = next);
      _syncActiveAsset();
    }
  }

  void _selectTask(String id) {
    if (taskId == id) return;
    final next = (
      taskId: id,
      tab: AgentWorkspaceTab.outputs,
      outputId: null,
      outputVersion: null,
      filePath: null,
      proposalId: null,
      delegatedTaskId: null,
    );
    if (widget.selection != null) {
      widget.onSelectionChanged?.call(next);
      return;
    }
    _updateState(() {
      _localSelection = next;
      _browsingFiles = false;
      _cachedCurrent = null;
      _lastWorkspaceVersion = widget.controller.workspaceVersion;
    });
    unawaited(_load());
  }

  void _browseFiles() {
    _updateState(() => _browsingFiles = true);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted || !_browsingFiles || _fileTreeScope.context == null) return;
      final entry =
          _fileTreeScope.focusedChild ??
          _fileTreeScope.traversalDescendants.firstOrNull;
      entry?.requestFocus();
    });
  }

  void _selectTab(AgentWorkspaceTab next) {
    if (next == AgentWorkspaceTab.files) {
      _browseFiles();
    } else {
      _browsingFiles = false;
    }
    final currentSelection = _selection;
    _updateSelection((
      taskId: currentSelection.taskId,
      tab: next,
      outputId: currentSelection.outputId,
      outputVersion: currentSelection.outputVersion,
      filePath: currentSelection.filePath,
      proposalId: next == AgentWorkspaceTab.outputs
          ? currentSelection.proposalId
          : null,
      delegatedTaskId: currentSelection.delegatedTaskId,
    ));
  }

  void _selectDelegatedTask(String childId) {
    _browsingFiles = false;
    final currentSelection = _selection;
    _updateSelection((
      taskId: currentSelection.taskId,
      tab: AgentWorkspaceTab.subagents,
      outputId: currentSelection.outputId,
      outputVersion: currentSelection.outputVersion,
      filePath: currentSelection.filePath,
      proposalId: null,
      delegatedTaskId: childId,
    ));
  }

  void _finishArticleAction(
    AgentWorkspaceArticleAction action,
    Map<String, dynamic> originalTask,
    AgentWorkspaceArticleSource source,
  ) {
    if (!widget.allowArticleActions ||
        widget.isMaterialScopeCurrent?.call() == false) {
      return;
    }
    final latest = task;
    if (latest == null ||
        latest['id'] != originalTask['id'] ||
        latest['goalRevision'] != originalTask['goalRevision']) {
      _updateState(() => error = '产物已变更，请刷新后重新选择。');
      return;
    }
    final request = workspaceArticleRequest(
      action,
      source,
      originalTask['goalRevision'],
      current,
    );
    if (request == null) {
      _updateState(() => error = '产物已变更，请刷新后重新选择。');
      return;
    }
    if (widget.onArticleRequest case final handle?) {
      handle(request);
    } else {
      Navigator.of(context).pop<AgentWorkspaceArticleRequest>(request);
    }
  }

  void _clearProposalSelection() {
    _updateSelection((
      taskId: _selection.taskId,
      tab: AgentWorkspaceTab.outputs,
      outputId: _selection.outputId,
      outputVersion: _selection.outputVersion,
      filePath: _selection.filePath,
      proposalId: null,
      delegatedTaskId: _selection.delegatedTaskId,
    ));
  }

  void _chooseOutput({String? outputId, String? proposalId}) {
    final selection = _selection;
    _updateSelection((
      taskId: selection.taskId,
      tab: AgentWorkspaceTab.outputs,
      outputId: outputId ?? selection.outputId,
      outputVersion: outputId == null
          ? selection.outputVersion
          : workspaceOutputVersion(
              current?.outputs
                      .where((item) => item['id'] == outputId)
                      .firstOrNull ??
                  {},
            ),
      filePath: selection.filePath,
      proposalId: proposalId,
      delegatedTaskId: selection.delegatedTaskId,
    ));
  }

  void _reviewProposal(Map<String, dynamic> proposal) {
    if (widget.buildProposalReview == null) {
      unawaited(widget.onReviewProposal(proposal));
    } else {
      _chooseOutput(proposalId: proposal['id'] as String?);
    }
  }

  void _selectFile(String path) {
    _updateState(() => _browsingFiles = false);
    _updateSelection((
      taskId: taskId,
      tab: AgentWorkspaceTab.files,
      outputId: _selection.outputId,
      outputVersion: _selection.outputVersion,
      filePath: path,
      proposalId: null,
      delegatedTaskId: _selection.delegatedTaskId,
    ));
  }

  void _openSubagentMaterial(
    BuildContext context,
    AgentWorkspaceData view,
    Map<String, dynamic> material,
  ) {
    _selectTab(AgentWorkspaceTab.files);
    final materialId = material['id'];
    final existing = materialId is String
        ? view.materials.where((item) => item['id'] == materialId).firstOrNull
        : null;
    final merged = existing == null
        ? material
        : <String, dynamic>{...material, ...existing};
    _openMaterial(context, merged);
  }

  void _openMaterial(BuildContext context, Map<String, dynamic> material) {
    unawaited(
      showAgentMaterial(
        context,
        repository: repository,
        taskId: agentMaterialSourceTaskId(
          taskId,
          material,
          widget.controller.snapshot?.visibleRefs ?? const [],
        ),
        material: material,
        isScopeCurrent: widget.isMaterialScopeCurrent,
        onOpenDocument: widget.onOpenDocument,
      ),
    );
  }
}
