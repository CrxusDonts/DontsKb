import 'dart:async';
import 'dart:math' as math;

// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import 'agent_controller.dart';
import 'agent_material_viewer.dart';
import 'agent_protocol.dart';
import 'agent_trace_waterfall.dart';
import 'agent_ui_kit.dart';
import 'agent_workspace_article_flow.dart';
import 'agent_workspace_asset.dart';
import 'agent_workspace_data.dart';
import 'agent_workspace_inspection.dart';
import 'agent_workspace_selection.dart';
import 'agent_workspace_header.dart';
import 'agent_workspace_subagents.dart';

export 'agent_workspace_data.dart'
    show AgentOutputVersion, workspaceOutputVersion;
export 'agent_workspace_selection.dart'
    show AgentWorkspaceSelection, AgentWorkspaceTab;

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

  void _updateSelection(AgentWorkspaceSelection next) {
    if (widget.selection != null) {
      widget.onSelectionChanged?.call(next);
    } else {
      setState(() => _localSelection = next);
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
    setState(() {
      _localSelection = next;
      _browsingFiles = false;
      _cachedCurrent = null;
      _lastWorkspaceVersion = widget.controller.workspaceVersion;
    });
    unawaited(_load());
  }

  void _browseFiles() {
    setState(() => _browsingFiles = true);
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
      if ((_selection.tab == AgentWorkspaceTab.subagents &&
              agentList(latest['delegatedTasks']).isNotEmpty) ||
          _selection.tab == AgentWorkspaceTab.trace) {
        return AgentWorkspaceData.fromJson(latest, {
          'taskId': latest['id'],
          'goalRevision': latest['goalRevision'],
          'sandbox': latest['sandbox'],
          'outputs': latest['workspaceOutputs'] ?? const [],
          'inputAssets': latest['inputAssets'] ?? const [],
          'files': const [],
          'commands': latest['sandboxCommands'] ?? const [],
        });
      }
      return null;
    }
    if (base.task['id'] != latest['id']) {
      _cachedCurrent = null;
      if ((_selection.tab == AgentWorkspaceTab.subagents &&
              agentList(latest['delegatedTasks']).isNotEmpty) ||
          _selection.tab == AgentWorkspaceTab.trace) {
        return AgentWorkspaceData.fromJson(latest, {
          'taskId': latest['id'],
          'goalRevision': latest['goalRevision'],
          'sandbox': latest['sandbox'],
          'outputs': latest['workspaceOutputs'] ?? const [],
          'inputAssets': latest['inputAssets'] ?? const [],
          'files': const [],
          'commands': latest['sandboxCommands'] ?? const [],
        });
      }
      return loading ? base : null;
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
      setState(() => error = '产物已变更，请刷新后重新选择。');
      return;
    }
    final request = workspaceArticleRequest(
      action,
      source,
      originalTask['goalRevision'],
      current,
    );
    if (request == null) {
      setState(() => error = '产物已变更，请刷新后重新选择。');
      return;
    }
    if (widget.onArticleRequest case final handle?) {
      handle(request);
    } else {
      Navigator.of(context).pop<AgentWorkspaceArticleRequest>(request);
    }
  }

  @override
  Widget build(BuildContext context) {
    return ensureKbShadTheme(context, child: Builder(builder: _buildBody));
  }

  Widget _buildBody(BuildContext context) {
    final kb = context.kb;
    final tasks = widget.controller.snapshot?.tasks ?? <Map<String, dynamic>>[];
    final view = current;
    final projection = _project(view);
    final resolvedTab = projection.resolvedTab;
    final activeAsset = resolvedTab == AgentWorkspaceTab.files
        ? _fileAsset
        : _outputAsset;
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

    final content = Material(
      color: widget.onClose != null
          ? Colors.transparent
          : kb.readingSurfaceSolid,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          AgentWorkspaceHeader(
            tasks: tasks,
            fullScreen: widget.fullScreen,
            onToggleFullScreen: widget.onToggleFullScreen,
            taskId: taskId,
            view: view,
            projection: projection,
            browsingFiles:
                resolvedTab == AgentWorkspaceTab.files &&
                (_browsingFiles || _selection.filePath == null),
            asset: activeAsset,
            loading: loading,
            onSelectTask: _selectTask,
            onSelectTab: _selectTab,
            onSelectOutput: (id) => _chooseOutput(outputId: id),
            onSelectDelegatedTask: _selectDelegatedTask,
            onLocateTask: widget.onLocateTask == null
                ? null
                : () => widget.onLocateTask!(taskId),
            onReviewProposal: _reviewProposal,
            onWriteArticle: widget.allowArticleActions
                ? _finishArticleAction
                : null,
            onModifyOutput: widget.allowArticleActions
                ? widget.onModifyOutput
                : null,
            onRefresh: () => _load(reloadAsset: true),
            onClose: widget.onClose ?? () => Navigator.pop(context),
            approvalMode: widget.controller.approvalMode,
            articleActionBusy: widget.articleActionBusy,
          ),
          Divider(height: 0.5, thickness: 0.5, color: kb.hairline),
          if (error != null)
            KbBanner(
              message: error!,
              tone: KbStatusTone.danger,
              margin: const EdgeInsets.fromLTRB(12, 8, 12, 4),
              trailing: ShadButton.outline(
                size: ShadButtonSize.sm,
                onPressed: loading ? null : () => _load(reloadAsset: true),
                child: const Text('重试'),
              ),
              rounded: true,
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
            ),
          Expanded(
            child: view == null
                ? Center(
                    child: loading
                        ? const Padding(
                            padding: EdgeInsets.all(24),
                            child: AgentLoadingPlaceholder(lines: 4),
                          )
                        : KbEmptyState(
                            icon: LucideIcons.circleAlert,
                            title: '无法读取当前内容',
                            action: ShadButton.outline(
                              size: ShadButtonSize.sm,
                              onPressed: () => _load(reloadAsset: true),
                              child: const Text('重新读取'),
                            ),
                          ),
                  )
                : KbAnimatedIndexedStack(
                    index: resolvedTab.index,
                    unanimatedIndices: <int>{
                      AgentWorkspaceTab.outputs.index,
                      AgentWorkspaceTab.files.index,
                    },
                    children: <Widget>[
                      outputsProjection != null
                          ? ExcludeFocus(
                              excluding:
                                  resolvedTab != AgentWorkspaceTab.outputs,
                              child: _buildOutputsCanvas(
                                context,
                                view: view,
                                docProposals: outputsProjection.docProposals,
                                selected: outputsProjection.active.item,
                                review: outputsProjection.active.proposal,
                              ),
                            )
                          : const SizedBox.shrink(),
                      filesProjection != null
                          ? ExcludeFocus(
                              excluding: resolvedTab != AgentWorkspaceTab.files,
                              child: AgentWorkspaceFiles(
                                key: ValueKey(view.task['id'] ?? taskId),
                                view: view,
                                browsingFiles: _browsingFiles,
                                fileTreeScope: _fileTreeScope,
                                onBrowseFiles: _browseFiles,
                                selected: filesProjection.active.item,
                                selectedPath: filesProjection.active.filePath,
                                requestedPath: _selection.filePath,
                                iconForItem: agentWorkspaceAssetIcon,
                                buildAssetPreview: (_, item) =>
                                    AgentWorkspaceAssetPreview(
                                      asset: _fileAsset,
                                      item: item,
                                    ),
                                onSelectFile: _selectFile,
                                onOpenMaterial: (material) =>
                                    _openMaterial(context, material),
                              ),
                            )
                          : const SizedBox.shrink(),
                      _mountedTabs.contains(AgentWorkspaceTab.subagents)
                          ? ExcludeFocus(
                              excluding:
                                  resolvedTab != AgentWorkspaceTab.subagents,
                              child: AgentWorkspaceSubagents(
                                controller: widget.controller,
                                taskId: '${view.task['id'] ?? taskId}',
                                delegatedTasks: view.delegatedTasks,
                                selectedDelegatedTaskId:
                                    _selection.delegatedTaskId,
                                active:
                                    resolvedTab == AgentWorkspaceTab.subagents,
                                onOpenMaterial: (material) =>
                                    _openSubagentMaterial(
                                      context,
                                      view,
                                      material,
                                    ),
                                onRedelegate: widget.onDelegatedRedelegate,
                                onAdjustAndRerun: widget.onDelegatedAdjust,
                                onFollowUp: widget.onDelegatedFollowUp,
                              ),
                            )
                          : const SizedBox.shrink(),
                      _mountedTabs.contains(AgentWorkspaceTab.trace)
                          ? ExcludeFocus(
                              excluding: resolvedTab != AgentWorkspaceTab.trace,
                              child: AgentWorkspaceTrace(
                                api: widget.api,
                                controller: widget.controller,
                                task: view.task,
                                active: resolvedTab == AgentWorkspaceTab.trace,
                                onOpenSubagent: _selectDelegatedTask,
                                onOpenFile: _selectFile,
                              ),
                            )
                          : const SizedBox.shrink(),
                      _mountedTabs.contains(AgentWorkspaceTab.terminal)
                          ? ExcludeFocus(
                              excluding:
                                  resolvedTab != AgentWorkspaceTab.terminal,
                              child: AgentWorkspaceTerminal(view: view),
                            )
                          : const SizedBox.shrink(),
                    ],
                  ),
          ),
        ],
      ),
    );

    if (widget.onClose != null) return content;
    final viewport = MediaQuery.sizeOf(context);
    return Dialog(
      backgroundColor: kb.readingSurfaceSolid,
      shape: RoundedRectangleBorder(
        borderRadius: kb.borderRadiusHeroPanel,
        side: BorderSide(color: kb.rimFlat, width: 0.5),
      ),
      clipBehavior: Clip.antiAlias,
      child: ConstrainedBox(
        constraints: BoxConstraints(
          maxWidth: math.min(viewport.width - 24, 1000.0),
          maxHeight: math.min(viewport.height * 0.86, 680.0),
        ),
        child: content,
      ),
    );
  }

  Widget _buildOutputsCanvas(
    BuildContext context, {
    required AgentWorkspaceData view,
    required List<Map<String, dynamic>> docProposals,
    required Map<String, dynamic>? selected,
    required Map<String, dynamic>? review,
  }) {
    if (review != null && widget.buildProposalReview != null) {
      return KeyedSubtree(
        key: ValueKey((taskId, view.task['goalRevision'], review['id'])),
        child: widget.buildProposalReview!(review, () {
          if (view.outputs.isEmpty) {
            (widget.onClose ?? () => Navigator.of(context).pop())();
          } else {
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
        }),
      );
    }
    if (selected != null) {
      return AgentWorkspaceAssetPreview(asset: _outputAsset, item: selected);
    }
    if (_selection.outputId != null && review == null) {
      return KbEmptyState(
        icon: LucideIcons.fileX,
        title: _selection.outputVersion == null
            ? '此文件不可用'
            : '此文件的 v${_selection.outputVersion!.version} 版本不可用',
      );
    }
    if (docProposals.isNotEmpty) {
      return ListView(
        padding: const EdgeInsets.all(14),
        children: <Widget>[
          SettingsGroup(
            children: <Widget>[
              for (final p in docProposals)
                SettingsRow(
                  leading: Icon(
                    LucideIcons.fileDiff,
                    size: 16,
                    color: context.kb.amber,
                  ),
                  title: '${p['summary'] ?? '提案'}',
                  description:
                      '变更审阅 · ${agentProposalStatusMeta(p['status']).label}',
                  trailing: Icon(
                    LucideIcons.chevronRight,
                    size: 15,
                    color: context.kb.fgFaint,
                  ),
                  onTap: () => _reviewProposal(p),
                ),
            ],
          ),
        ],
      );
    }
    return const KbEmptyState(icon: LucideIcons.packageOpen, title: '暂无产物');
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
    setState(() => _browsingFiles = false);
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
