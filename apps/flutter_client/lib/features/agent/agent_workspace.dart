import 'dart:async';

// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../../data/api_client.dart';
import 'agent_controller.dart';
import 'agent_material_viewer.dart';
import 'agent_ui_kit.dart';
import 'agent_workspace_article_flow.dart';
import 'agent_workspace_asset.dart';
import 'agent_workspace_canvas.dart';
import 'agent_workspace_data.dart';
import 'agent_workspace_selection.dart';

export 'agent_workspace_data.dart'
    show AgentOutputVersion, workspaceOutputVersion;
export 'agent_workspace_selection.dart'
    show AgentWorkspaceSelection, AgentWorkspaceTab;

part 'agent_workspace_actions.dart';

/// Right-side Artifact & Diff split canvas (Native reading sheet).
///
/// Features ONE crisp 44px single-row header (left: artifact filename + muted
/// `vN` chip or compact multi-item pills; right: `预览 | 源码`, compact `文件`
/// / `终端` switcher when multiple tabs exist, and concise action icons) over
/// a calm `kb.readingSurface` / `kb.glassSolid` canvas.
class AgentWorkspace extends StatefulWidget {
  const AgentWorkspace({
    super.key,
    required this.api,
    required this.controller,
    required this.initialTaskId,
    required this.onReviewProposal,
    this.isMaterialScopeCurrent,
    this.onOpenDocument,
    this.allowArticleActions = false,
    this.onClose,
    this.onToggleFullScreen,
    this.fullScreen = false,
    this.onArticleRequest,
    this.onModifyOutput,
    this.selection,
    this.onSelectionChanged,
    this.buildProposalReview,
    this.articleActionBusy = false,
    this.onLocateTask,
    this.onDelegatedRedelegate,
    this.onDelegatedAdjust,
    this.onDelegatedFollowUp,
    this.onWorkspaceLoaded,
  });

  final ApiClient api;
  final AgentController controller;
  final String initialTaskId;
  final Future<void> Function(Map<String, dynamic>) onReviewProposal;
  final bool Function()? isMaterialScopeCurrent;
  final void Function(String)? onOpenDocument;
  final bool allowArticleActions;
  final VoidCallback? onClose, onToggleFullScreen;
  final bool fullScreen;
  final ValueChanged<AgentWorkspaceArticleRequest>? onArticleRequest;
  final void Function(Map<String, dynamic> task, Map<String, dynamic> output)?
  onModifyOutput;
  final AgentWorkspaceSelection? selection;
  final ValueChanged<AgentWorkspaceSelection>? onSelectionChanged;
  final Widget Function(Map<String, dynamic>, VoidCallback)?
  buildProposalReview;
  final bool articleActionBusy;
  final ValueChanged<String>? onLocateTask;
  final ValueChanged<Map<String, dynamic>>? onDelegatedRedelegate;
  final ValueChanged<Map<String, dynamic>>? onDelegatedAdjust;
  final ValueChanged<Map<String, dynamic>>? onDelegatedFollowUp;
  final void Function(String taskId, Map<String, dynamic> detail)?
  onWorkspaceLoaded;

  @override
  State<AgentWorkspace> createState() => _AgentWorkspaceState();
}

class _AgentWorkspaceState extends State<AgentWorkspace> {
  late final AgentWorkspaceRepository repository;
  late AgentWorkspaceSelection _localSelection;
  late final AgentWorkspaceAsset _outputAsset;
  late final AgentWorkspaceAsset _fileAsset;
  final Set<AgentWorkspaceTab> _mountedTabs = <AgentWorkspaceTab>{};

  AgentWorkspaceData? data;
  bool loading = false;
  bool _browsingFiles = false;
  final _fileTreeScope = FocusScopeNode(
    traversalEdgeBehavior: TraversalEdgeBehavior.parentScope,
  );
  String? error;
  int generation = 0;
  int _lastWorkspaceVersion = -1;
  String? _requestedTaskId;
  Object? _requestedGoalRevision;
  ({
    AgentWorkspaceData? base,
    Map<String, dynamic>? latest,
    AgentWorkspaceData? view,
  })?
  _cachedCurrent;

  AgentWorkspaceSelection get _selection => widget.selection ?? _localSelection;
  String get taskId => _selection.taskId;

  void _updateState(VoidCallback fn) => setState(fn);

  @override
  void initState() {
    super.initState();
    repository = AgentWorkspaceRepository(widget.api);
    _outputAsset = AgentWorkspaceAsset(repository)..addListener(_assetChanged);
    _fileAsset = AgentWorkspaceAsset(repository)..addListener(_assetChanged);
    _localSelection = (
      taskId: widget.initialTaskId,
      tab: AgentWorkspaceTab.outputs,
      outputId: null,
      outputVersion: null,
      filePath: null,
      proposalId: null,
      delegatedTaskId: null,
    );
    _lastWorkspaceVersion = widget.controller.workspaceVersion;
    widget.controller.addListener(_changed);
    unawaited(_load());
  }

  @override
  void dispose() {
    generation++;
    _fileTreeScope.dispose();
    _outputAsset.dispose();
    _fileAsset.dispose();
    widget.controller.removeListener(_changed);
    super.dispose();
  }

  @override
  void didUpdateWidget(covariant AgentWorkspace oldWidget) {
    super.didUpdateWidget(oldWidget);
    final previousTask = oldWidget.selection?.taskId ?? oldWidget.initialTaskId;
    if (previousTask != taskId) {
      _browsingFiles = false;
      _cachedCurrent = null;
      _lastWorkspaceVersion = widget.controller.workspaceVersion;
      unawaited(_load());
    } else if (oldWidget.selection != widget.selection) {
      if (oldWidget.selection?.filePath != widget.selection?.filePath) {
        _browsingFiles = false;
      }
      _syncActiveAsset();
    }
  }

  Map<String, dynamic>? get task {
    final matches =
        (widget.controller.snapshot?.tasks ?? <Map<String, dynamic>>[]).where(
          (t) => t['id'] == taskId,
        );
    return matches.isEmpty ? null : matches.first;
  }

  void _assetChanged() {
    if (mounted) setState(() {});
  }

  void _changed() {
    if (!mounted) return;
    final nextVersion = widget.controller.workspaceVersion;
    if (nextVersion == _lastWorkspaceVersion) return;
    _lastWorkspaceVersion = nextVersion;
    final latest = task;
    final needsReload =
        latest != null &&
        (data == null ||
            data!.task['id'] != latest['id'] ||
            data!.task['goalRevision'] != latest['goalRevision']) &&
        (_requestedTaskId != latest['id'] ||
            _requestedGoalRevision != latest['goalRevision']);
    setState(() {});
    if (needsReload) {
      unawaited(_load());
    } else {
      _syncActiveAsset();
    }
  }

  Future<void> _load({bool reloadAsset = false}) async {
    final target = task;
    if (target == null) return;
    final currentGen = ++generation;
    final targetId = target['id'] as String?;
    final targetGoalRevision = target['goalRevision'];
    _requestedTaskId = targetId;
    _requestedGoalRevision = targetGoalRevision;
    setState(() {
      loading = true;
      error = null;
    });
    try {
      final result = await repository.load(target);
      if (!mounted || currentGen != generation || result.task['id'] != taskId) {
        return;
      }
      final switchedTask =
          data != null && data!.task['id'] != result.task['id'];
      _cachedCurrent = null;
      if (switchedTask) {
        _mountedTabs.clear();
        _outputAsset.clear();
        _fileAsset.clear();
      }
      setState(() {
        data = result;
        loading = false;
      });
      if (result.task['id'] case final String loadedTaskId) {
        widget.onWorkspaceLoaded?.call(loadedTaskId, <String, dynamic>{
          'sandbox': result.sandbox,
          'outputs': result.outputs,
          'inputAssets': result.inputs,
          'files': result.files,
          'commands': result.commands,
        });
      }
      _syncActiveAsset(force: reloadAsset);
      final latest = task;
      if (latest != null &&
          latest['id'] == taskId &&
          latest['goalRevision'] != result.task['goalRevision']) {
        unawaited(_load());
      }
    } catch (e) {
      if (mounted && currentGen == generation) {
        setState(() {
          error = '$e';
          loading = false;
        });
      }
    }
  }

  AgentWorkspaceData? get current {
    final base = data, latest = task;
    if (latest == null) {
      _cachedCurrent = null;
      return null;
    }
    if (base == null) {
      _cachedCurrent = null;
      return buildFallbackAgentWorkspaceData(latest, _selection.tab);
    }
    if (base.task['id'] != latest['id']) {
      _cachedCurrent = null;
      return buildFallbackAgentWorkspaceData(latest, _selection.tab) ??
          (loading ? base : null);
    }
    if (base.task['goalRevision'] != latest['goalRevision']) {
      _cachedCurrent = null;
      return base;
    }
    final cached = _cachedCurrent;
    if (cached != null &&
        identical(cached.base, base) &&
        identical(cached.latest, latest)) {
      return cached.view;
    }
    final computed = AgentWorkspaceData.fromJson(latest, {
      'taskId': latest['id'],
      'goalRevision': latest['goalRevision'],
      'sandbox': base.sandbox,
      'outputs': base.outputs,
      'inputAssets': base.inputs,
      'files': base.files,
      'commands': base.commands,
    });
    _cachedCurrent = (base: base, latest: latest, view: computed);
    return computed;
  }

  AgentWorkspaceView _project(AgentWorkspaceData? view) => agentWorkspaceView(
    view,
    _selection,
    canReviewProposal: widget.buildProposalReview != null,
  );

  AgentWorkspaceView _projectTab(
    AgentWorkspaceData? view,
    AgentWorkspaceTab tab,
  ) => agentWorkspaceView(view, (
    taskId: _selection.taskId,
    tab: tab,
    outputId: _selection.outputId,
    outputVersion: _selection.outputVersion,
    filePath: _selection.filePath,
    proposalId: tab == AgentWorkspaceTab.outputs ? _selection.proposalId : null,
    delegatedTaskId: _selection.delegatedTaskId,
  ), canReviewProposal: widget.buildProposalReview != null);

  void _syncActiveAsset({bool force = false}) {
    final view = current;
    final projection = _project(view);
    final resolvedTab = projection.resolvedTab;
    final active = projection.active;
    final viewTaskId = view?.task['id'] as String? ?? taskId;
    if (resolvedTab == AgentWorkspaceTab.outputs) {
      _outputAsset.select(
        active.item,
        taskId: viewTaskId,
        goalRevision: view?.task['goalRevision'],
        isOutput: active.isOutput,
        force: force,
      );
    } else if (resolvedTab == AgentWorkspaceTab.files) {
      _fileAsset.select(
        active.item,
        taskId: viewTaskId,
        goalRevision: view?.task['goalRevision'],
        isOutput: active.isOutput,
        force: force,
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    return ensureKbShadTheme(
      context,
      child: Builder(
        builder: (context) {
          final tasks =
              widget.controller.snapshot?.tasks ?? <Map<String, dynamic>>[];
          final view = current;
          final projection = _project(view);
          final resolvedTab = projection.resolvedTab;
          if (view != null) {
            _mountedTabs.add(resolvedTab);
          }
          final outputsProjection =
              view == null || !_mountedTabs.contains(AgentWorkspaceTab.outputs)
              ? null
              : resolvedTab == AgentWorkspaceTab.outputs
              ? projection
              : _projectTab(view, AgentWorkspaceTab.outputs);
          final filesProjection =
              view == null || !_mountedTabs.contains(AgentWorkspaceTab.files)
              ? null
              : resolvedTab == AgentWorkspaceTab.files
              ? projection
              : _projectTab(view, AgentWorkspaceTab.files);
          return AgentWorkspaceBody(
            api: widget.api,
            controller: widget.controller,
            tasks: tasks,
            taskId: taskId,
            selection: _selection,
            view: view,
            projection: projection,
            outputsProjection: outputsProjection,
            filesProjection: filesProjection,
            mountedTabs: _mountedTabs,
            outputAsset: _outputAsset,
            fileAsset: _fileAsset,
            browsingFiles: _browsingFiles,
            fileTreeScope: _fileTreeScope,
            loading: loading,
            error: error,
            fullScreen: widget.fullScreen,
            allowArticleActions: widget.allowArticleActions,
            articleActionBusy: widget.articleActionBusy,
            onSelectTask: _selectTask,
            onSelectTab: _selectTab,
            onSelectOutput: (id) => _chooseOutput(outputId: id),
            onSelectDelegatedTask: _selectDelegatedTask,
            onSelectFile: _selectFile,
            onBrowseFiles: _browseFiles,
            onLocateTask: widget.onLocateTask == null
                ? null
                : () => widget.onLocateTask!(taskId),
            onReviewProposal: _reviewProposal,
            onClearProposal: _clearProposalSelection,
            onWriteArticle: _finishArticleAction,
            onModifyOutput: widget.onModifyOutput,
            onOpenMaterial: (material) => _openMaterial(context, material),
            onOpenSubagentMaterial: (v, material) =>
                _openSubagentMaterial(context, v, material),
            onRefresh: () => _load(reloadAsset: true),
            onClose: widget.onClose,
            onToggleFullScreen: widget.onToggleFullScreen,
            buildProposalReview: widget.buildProposalReview,
            onDelegatedRedelegate: widget.onDelegatedRedelegate,
            onDelegatedAdjust: widget.onDelegatedAdjust,
            onDelegatedFollowUp: widget.onDelegatedFollowUp,
          );
        },
      ),
    );
  }
}
