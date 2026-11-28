import 'dart:async';

// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/workspace_shell.dart';
import '../../data/api_client.dart';
import '../../platform/window_chrome.dart';
import '../../ui/core/ui_core.dart';
import 'agent_controller.dart';
import 'agent_material_viewer.dart';
import 'agent_ui_kit.dart';
import 'agent_workspace_article_flow.dart';
import 'agent_workspace_asset.dart';
import 'agent_workspace_data.dart';
import 'agent_workspace_inspection.dart';
import 'agent_workspace_selection.dart';
import 'agent_workspace_text.dart';

export 'agent_workspace_selection.dart'
    show AgentWorkspaceSelection, AgentWorkspaceTab;

/// Right-side Artifact & Diff split canvas (Scheme 2 Light Editorial Paper).
///
/// Features ONE crisp 44px single-row header (left: artifact filename + muted
/// `vN` chip or compact multi-item pills; right: `预览 | 源码`, compact `文件`
/// / `终端` switcher when multiple tabs exist, and concise action icons) over
/// a calm `kb.paper` / `kb.surface` canvas.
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
    this.onArticleRequest,
    this.onModifyOutput,
    this.selection,
    this.onSelectionChanged,
    this.buildProposalReview,
  });

  final ApiClient api;
  final AgentController controller;
  final String initialTaskId;
  final Future<void> Function(Map<String, dynamic>) onReviewProposal;
  final bool Function()? isMaterialScopeCurrent;
  final void Function(String)? onOpenDocument;
  final bool allowArticleActions;
  final VoidCallback? onClose;
  final ValueChanged<AgentWorkspaceArticleRequest>? onArticleRequest;
  final void Function(Map<String, dynamic> task, Map<String, dynamic> output)?
  onModifyOutput;
  final AgentWorkspaceSelection? selection;
  final ValueChanged<AgentWorkspaceSelection>? onSelectionChanged;
  final Widget Function(Map<String, dynamic>, VoidCallback)?
  buildProposalReview;

  @override
  State<AgentWorkspace> createState() => _AgentWorkspaceState();
}

class _AgentWorkspaceState extends State<AgentWorkspace> {
  static const double _primaryHeaderHeight = 44.0;

  late final AgentWorkspaceRepository repository;
  late AgentWorkspaceSelection _localSelection;
  late final AgentWorkspaceAsset _asset;
  final ShadPopoverController _taskPopover = ShadPopoverController();

  AgentWorkspaceData? data;
  bool loading = false;
  String? error;
  int generation = 0;

  AgentWorkspaceSelection get _selection => widget.selection ?? _localSelection;
  String get taskId => _selection.taskId;

  @override
  void initState() {
    super.initState();
    repository = AgentWorkspaceRepository(widget.api);
    _asset = AgentWorkspaceAsset(repository)..addListener(_assetChanged);
    _localSelection = (
      taskId: widget.initialTaskId,
      tab: AgentWorkspaceTab.outputs,
      outputId: null,
      filePath: null,
      proposalId: null,
    );
    widget.controller.addListener(_changed);
    unawaited(_load());
  }

  @override
  void dispose() {
    generation++;
    _asset.dispose();
    _taskPopover.dispose();
    widget.controller.removeListener(_changed);
    super.dispose();
  }

  @override
  void didUpdateWidget(covariant AgentWorkspace oldWidget) {
    super.didUpdateWidget(oldWidget);
    final previousTask = oldWidget.selection?.taskId ?? oldWidget.initialTaskId;
    if (previousTask != taskId) {
      data = null;
      _asset.clear();
      unawaited(_load());
    } else if (oldWidget.selection != widget.selection) {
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
      filePath: null,
      proposalId: null,
    );
    if (widget.selection != null) {
      widget.onSelectionChanged?.call(next);
      return;
    }
    setState(() {
      _localSelection = next;
      data = null;
      _asset.clear();
    });
    unawaited(_load());
  }

  void _selectTab(AgentWorkspaceTab next) {
    final currentSelection = _selection;
    _updateSelection((
      taskId: currentSelection.taskId,
      tab: next,
      outputId: currentSelection.outputId,
      filePath: currentSelection.filePath,
      proposalId: next == AgentWorkspaceTab.outputs
          ? currentSelection.proposalId
          : null,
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
    setState(() {});
    _syncActiveAsset();
  }

  Future<void> _load({bool reloadAsset = false}) async {
    final target = task;
    if (target == null) return;
    final currentGen = ++generation;
    setState(() {
      loading = true;
      error = null;
    });
    try {
      final result = await repository.load(target);
      if (!mounted || currentGen != generation) return;
      setState(() {
        data = result;
        loading = false;
      });
      _syncActiveAsset(force: reloadAsset);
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
    if (base == null ||
        latest == null ||
        base.task['id'] != latest['id'] ||
        base.task['goalRevision'] != latest['goalRevision']) {
      return null;
    }
    return AgentWorkspaceData.fromJson(latest, {
      'taskId': latest['id'],
      'goalRevision': latest['goalRevision'],
      'sandbox': base.sandbox,
      'outputs': base.outputs,
      'inputAssets': base.inputs,
      'files': base.files,
      'commands': base.commands,
    });
  }

  AgentWorkspaceView _project(AgentWorkspaceData? view) => agentWorkspaceView(
    view,
    _selection,
    canReviewProposal: widget.buildProposalReview != null,
  );

  void _syncActiveAsset({bool force = false}) {
    final view = current;
    final active = _project(view).active;
    _asset.select(
      active.item,
      taskId: taskId,
      goalRevision: view?.task['goalRevision'],
      isOutput: active.isOutput,
      force: force,
    );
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
    return ensureAgentShadTheme(context, child: Builder(builder: _buildBody));
  }

  Widget _buildBody(BuildContext context) {
    final kb = context.kb;
    final tasks = widget.controller.snapshot?.tasks ?? <Map<String, dynamic>>[];
    final view = current;
    final (:docProposals, :visibleTabs, :resolvedTab, :active) = _project(view);

    final content = Material(
      color: kb.paper,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          _buildPrimaryHeader(
            context,
            tasks: tasks,
            view: view,
            tabs: visibleTabs,
            resolvedTab: resolvedTab,
            docProposals: docProposals,
            activeItem: active.item,
            activeProposal: active.proposal,
            isOutput: active.isOutput,
            outputPath: active.outputPath,
          ),
          Divider(height: 1, thickness: 1, color: kb.line),
          if (loading && view != null)
            const AgentLoadingPlaceholder(
              lines: 1,
              padding: EdgeInsets.symmetric(horizontal: 14, vertical: 6),
            ),
          if (error != null)
            AgentStatusBanner(
              message: error!,
              tone: KbStatusTone.danger,
              margin: const EdgeInsets.fromLTRB(12, 8, 12, 4),
            ),
          Expanded(
            child: view == null
                ? Center(
                    child: loading
                        ? const Padding(
                            padding: EdgeInsets.all(24),
                            child: AgentLoadingPlaceholder(lines: 3),
                          )
                        : const KbEmptyState(
                            icon: LucideIcons.circleAlert,
                            title: '无法读取当前内容',
                          ),
                  )
                : switch (resolvedTab) {
                    AgentWorkspaceTab.outputs => _buildOutputsCanvas(
                      context,
                      view: view,
                      docProposals: docProposals,
                      selected: active.item,
                      review: active.proposal,
                    ),
                    AgentWorkspaceTab.files => AgentWorkspaceFiles(
                      view: view,
                      selected: active.item,
                      selectedPath: active.filePath,
                      requestedPath: _selection.filePath,
                      iconForItem: agentWorkspaceAssetIcon,
                      buildAssetPreview: (_, item) =>
                          AgentWorkspaceAssetPreview(asset: _asset, item: item),
                      onSelectFile: _selectFile,
                      onOpenMaterial: (material) =>
                          _openMaterial(context, material),
                    ),
                    AgentWorkspaceTab.terminal => AgentWorkspaceTerminal(
                      view: view,
                    ),
                  },
          ),
        ],
      ),
    );

    if (widget.onClose != null) return content;
    final viewport = MediaQuery.sizeOf(context);
    return Dialog(
      clipBehavior: Clip.antiAlias,
      child: ConstrainedBox(
        constraints: BoxConstraints(
          maxWidth: (viewport.width - 48).clamp(360.0, 1000.0),
          maxHeight: (viewport.height * 0.86).clamp(400.0, 680.0),
        ),
        child: content,
      ),
    );
  }

  Widget _buildPrimaryHeader(
    BuildContext context, {
    required List<Map<String, dynamic>> tasks,
    required AgentWorkspaceData? view,
    required List<({AgentWorkspaceTab tab, String label, int count})> tabs,
    required AgentWorkspaceTab resolvedTab,
    required List<Map<String, dynamic>> docProposals,
    required Map<String, dynamic>? activeItem,
    required Map<String, dynamic>? activeProposal,
    required bool isOutput,
    required String? outputPath,
  }) {
    final kb = context.kb;
    final canToggleSource =
        activeItem != null && _asset.supportsSourceToggle(activeItem);
    final hasAsset = activeItem != null && activeItem['assetId'] is String;
    final hasOutputPath =
        isOutput && outputPath != null && outputPath.isNotEmpty;
    final articleSource =
        isOutput &&
            widget.allowArticleActions &&
            activeItem != null &&
            view != null
        ? workspaceArticleSource(view.task, activeItem)
        : null;
    final copyTarget =
        outputPath ?? (activeItem == null ? '' : workspaceFilePath(activeItem));
    final showMultiOutputPills =
        view != null &&
        resolvedTab == AgentWorkspaceTab.outputs &&
        view.outputs.length + docProposals.length > 1;
    final showCompactTabs = view != null && tabs.length > 1;

    void chooseOutput({String? outputId, String? proposalId}) {
      final sel = _selection;
      _updateSelection((
        taskId: sel.taskId,
        tab: AgentWorkspaceTab.outputs,
        outputId: outputId ?? sel.outputId,
        filePath: sel.filePath,
        proposalId: proposalId,
      ));
    }

    final IconData titleIcon;
    final Color iconColor;
    final String title;
    if (activeProposal != null) {
      titleIcon = LucideIcons.fileDiff;
      iconColor = kb.accent;
      title = '${activeProposal['summary'] ?? '变更审阅'}';
    } else if (activeItem != null) {
      titleIcon = agentWorkspaceAssetIcon(activeItem);
      iconColor = isOutput ? kb.fg : kb.fgMuted;
      title = '${activeItem['fileName'] ?? workspaceFilePath(activeItem)}';
    } else if (resolvedTab == AgentWorkspaceTab.terminal) {
      titleIcon = LucideIcons.terminal;
      iconColor = kb.fgMuted;
      title = '终端记录';
    } else if (resolvedTab == AgentWorkspaceTab.files) {
      titleIcon = LucideIcons.folderOpen;
      iconColor = kb.fgMuted;
      title = '文件';
    } else {
      titleIcon = LucideIcons.layers;
      iconColor = kb.fgMuted;
      title = '产物预览';
    }

    return WindowDragArea(
      child: LayoutBuilder(
        builder: (context, constraints) {
          final spacious = constraints.maxWidth >= 540;
          final showTabLabels = constraints.maxWidth >= 620;
          final showMetaChips =
              constraints.maxWidth >= 460 &&
              (!showCompactTabs || constraints.maxWidth >= 580);
          final showInlineStatus = constraints.maxWidth >= 540;
          final showCopyButton = hasAsset && (!hasOutputPath || spacious);

          return Container(
            height: _primaryHeaderHeight,
            color: kb.paper,
            padding: const EdgeInsets.symmetric(horizontal: 12),
            child: Row(
              children: <Widget>[
                Expanded(
                  child: showMultiOutputPills
                      ? SingleChildScrollView(
                          scrollDirection: Axis.horizontal,
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: <Widget>[
                              for (final proposal in docProposals) ...<Widget>[
                                AgentWorkspaceItemPill(
                                  key: ValueKey(
                                    'agent-canvas-proposal-${proposal['id']}',
                                  ),
                                  icon: LucideIcons.fileDiff,
                                  label: '${proposal['summary'] ?? '变更审阅'}',
                                  selected: identical(activeProposal, proposal),
                                  onTap: () {
                                    if (widget.buildProposalReview == null) {
                                      unawaited(
                                        widget.onReviewProposal(proposal),
                                      );
                                    } else {
                                      chooseOutput(
                                        proposalId: proposal['id'] as String?,
                                      );
                                    }
                                  },
                                ),
                                const SizedBox(width: 6),
                              ],
                              for (final item in view.outputs) ...<Widget>[
                                AgentWorkspaceItemPill(
                                  key: ValueKey(
                                    'agent-canvas-output-${item['id']}',
                                  ),
                                  icon: agentWorkspaceAssetIcon(item),
                                  label: '${item['fileName'] ?? '文件'}',
                                  badge:
                                      classifyWorkspaceOutput(
                                            item,
                                            deliveries: view.deliveries,
                                          ) ==
                                          WorkspaceOutputCategory.draft
                                      ? '草稿'
                                      : (item['version'] is int &&
                                                (item['version'] as int) >= 1
                                            ? 'v${item['version']}'
                                            : null),
                                  selected:
                                      activeProposal == null &&
                                      identical(item, activeItem),
                                  onTap: () => chooseOutput(
                                    outputId: item['id'] as String?,
                                  ),
                                ),
                                const SizedBox(width: 6),
                              ],
                              if (tasks.length >= 2)
                                _buildTaskSwitcher(context, tasks),
                            ],
                          ),
                        )
                      : Row(
                          mainAxisSize: MainAxisSize.min,
                          children: <Widget>[
                            Icon(titleIcon, size: 15, color: iconColor),
                            const SizedBox(width: 8),
                            Flexible(
                              child: Text(
                                title,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: kb.uiTextStyle(
                                  fontSize: 13.5,
                                  fontWeight: FontWeight.w600,
                                  color: kb.fg,
                                ),
                              ),
                            ),
                            if (showMetaChips &&
                                isOutput &&
                                activeItem != null &&
                                activeItem['version'] is int &&
                                (activeItem['version'] as int) >=
                                    1) ...<Widget>[
                              const SizedBox(width: 6),
                              Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 6,
                                  vertical: 2,
                                ),
                                decoration: BoxDecoration(
                                  color: kb.subtle,
                                  borderRadius: BorderRadius.circular(6),
                                ),
                                child: Text(
                                  'v${activeItem['version']}',
                                  style: kb.monoTextStyle(
                                    fontSize: 10.5,
                                    height: 1.2,
                                    color: kb.fgMuted,
                                  ),
                                ),
                              ),
                            ],
                            if (showMetaChips &&
                                isOutput &&
                                activeItem != null &&
                                view != null &&
                                classifyWorkspaceOutput(
                                      activeItem,
                                      deliveries: view.deliveries,
                                    ) ==
                                    WorkspaceOutputCategory.draft) ...<Widget>[
                              const SizedBox(width: 6),
                              const KbStatusPill(
                                label: '草稿',
                                tone: KbStatusTone.warning,
                                padding: EdgeInsets.symmetric(
                                  horizontal: 6,
                                  vertical: 1.5,
                                ),
                              ),
                            ],
                            if (tasks.length >= 2) ...<Widget>[
                              const SizedBox(width: 6),
                              _buildTaskSwitcher(context, tasks),
                            ],
                          ],
                        ),
                ),
                if (canToggleSource) ...<Widget>[
                  const SizedBox(width: 8),
                  AgentWorkspacePreviewMode(
                    label: '显示方式',
                    primary: '预览',
                    showSource: _asset.showSource,
                    compact: true,
                    onChanged: _asset.setShowSource,
                  ),
                ],
                if (showCompactTabs) ...<Widget>[
                  const SizedBox(width: 6),
                  _HeaderTabPillGroup(
                    tabs: tabs,
                    selectedTab: resolvedTab,
                    compact: !showTabLabels,
                    onSelect: _selectTab,
                  ),
                ],
                const SizedBox(width: 8),
                if (_asset.actionStatus case final status?
                    when showInlineStatus) ...<Widget>[
                  Semantics(
                    liveRegion: true,
                    child: Text(
                      status,
                      style: kb.uiTextStyle(fontSize: 11.5, color: kb.fgMuted),
                    ),
                  ),
                  const SizedBox(width: 8),
                ] else if (_asset.actionStatus case final status?)
                  Semantics(
                    liveRegion: true,
                    label: status,
                    child: const SizedBox.shrink(),
                  ),
                if (view != null && articleSource != null) ...<Widget>[
                  _articleMenu(view.task, articleSource, compact: !spacious),
                  const SizedBox(width: 4),
                ],
                if (showCopyButton) ...<Widget>[
                  WorkspaceIconButton(
                    tooltip: _asset.copiedRecently ? '已复制' : '复制',
                    icon: _asset.copiedRecently
                        ? LucideIcons.check
                        : LucideIcons.copy,
                    color: _asset.copiedRecently ? kb.success : null,
                    size: 26,
                    iconSize: 14,
                    onPressed: _asset.loading
                        ? null
                        : () => _asset.copy(copyTarget),
                  ),
                  const SizedBox(width: 2),
                ],
                if (hasAsset) ...<Widget>[
                  WorkspaceIconButton(
                    tooltip: _asset.downloading ? '下载中…' : '下载',
                    icon: LucideIcons.download,
                    size: 26,
                    iconSize: 14,
                    onPressed: _asset.loading || _asset.downloading
                        ? null
                        : () => _asset.save(activeItem),
                  ),
                  const SizedBox(width: 2),
                ],
                if (hasOutputPath)
                  _buildMoreOutputMenu(
                    context,
                    outputPath,
                    task: view?.task,
                    output: activeItem,
                  )
                else if (activeProposal == null)
                  WorkspaceIconButton(
                    tooltip: '刷新内容',
                    icon: LucideIcons.refreshCw,
                    size: 26,
                    iconSize: 14,
                    onPressed: loading ? null : () => _load(reloadAsset: true),
                  ),
                if (spacious) ...<Widget>[
                  const SizedBox(width: 6),
                  Container(width: 1, height: 14, color: kb.line),
                  const SizedBox(width: 6),
                ] else
                  const SizedBox(width: 4),
                WorkspaceIconButton(
                  tooltip: '关闭预览',
                  icon: LucideIcons.x,
                  size: 26,
                  iconSize: 15,
                  onPressed: widget.onClose ?? () => Navigator.pop(context),
                ),
              ],
            ),
          );
        },
      ),
    );
  }

  Widget _buildTaskSwitcher(
    BuildContext context,
    List<Map<String, dynamic>> tasks,
  ) {
    final kb = context.kb;
    return ShadPopover(
      controller: _taskPopover,
      padding: const EdgeInsets.all(4),
      decoration: ShadDecoration(
        color: kb.surface,
        shadows: kb.shadowOverlay,
        border: ShadBorder.all(
          radius: kb.borderRadiusCard,
          color: Colors.transparent,
          width: 0,
        ),
      ),
      popover: (_) => ConstrainedBox(
        constraints: const BoxConstraints(minWidth: 180, maxWidth: 280),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Padding(
              padding: const EdgeInsets.fromLTRB(8, 4, 8, 4),
              child: Text(
                '切换任务',
                style: kb.uiTextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.w600,
                  color: kb.fgMuted,
                ),
              ),
            ),
            for (final t in tasks)
              _CanvasMenuOption(
                label: '${t['goal'] ?? '任务'}',
                selected: t['id'] == taskId,
                onTap: () {
                  _taskPopover.hide();
                  final id = t['id'];
                  if (id is String) _selectTask(id);
                },
              ),
          ],
        ),
      ),
      child: WorkspaceIconButton(
        tooltip: '切换任务',
        icon: LucideIcons.chevronsUpDown,
        size: 22,
        iconSize: 13,
        onPressed: _taskPopover.toggle,
      ),
    );
  }

  Widget _articleMenu(
    Map<String, dynamic> originalTask,
    AgentWorkspaceArticleSource source, {
    required bool compact,
  }) => MenuAnchor(
    builder: (context, controller, _) => ShadButton(
      size: ShadButtonSize.sm,
      padding: EdgeInsets.symmetric(horizontal: compact ? 8 : 10, vertical: 0),
      onPressed: controller.isOpen ? controller.close : controller.open,
      leading: compact ? null : const Icon(LucideIcons.filePlus2, size: 13),
      child: const Text('写入文章'),
    ),
    menuChildren: <Widget>[
      MenuItemButton(
        onPressed: () => _finishArticleAction(
          AgentWorkspaceArticleAction.create,
          originalTask,
          source,
        ),
        child: const Text('作为新文章草稿（进入审批）'),
      ),
      MenuItemButton(
        onPressed: () => _finishArticleAction(
          AgentWorkspaceArticleAction.insert,
          originalTask,
          source,
        ),
        child: const Text('插入到已有文章（进入审批）'),
      ),
    ],
  );

  Widget _buildMoreOutputMenu(
    BuildContext context,
    String outputPath, {
    Map<String, dynamic>? task,
    Map<String, dynamic>? output,
  }) {
    final kb = context.kb;
    final canModify =
        widget.onModifyOutput != null &&
        widget.allowArticleActions &&
        task != null &&
        output != null &&
        output['id'] is String;
    return PopupMenuButton<String>(
      tooltip: '更多产物操作',
      padding: EdgeInsets.zero,
      constraints: const BoxConstraints(minWidth: 26, minHeight: 26),
      iconSize: 15,
      icon: Icon(LucideIcons.ellipsis, size: 15, color: kb.fgMuted),
      color: kb.surface,
      onSelected: (value) {
        if (value == 'modify' && canModify) {
          widget.onModifyOutput!(task, output);
        } else if (value == 'copy') {
          unawaited(_asset.copy(outputPath));
        } else if (value == 'refresh') {
          unawaited(_load(reloadAsset: true));
        }
      },
      itemBuilder: (_) => <PopupMenuEntry<String>>[
        if (canModify)
          const PopupMenuItem<String>(
            value: 'modify',
            child: Text('基于此版本继续修改'),
          ),
        PopupMenuItem<String>(
          value: 'copy',
          child: Text(_asset.text == null ? '复制工作区路径' : '复制文本内容'),
        ),
        const PopupMenuItem<String>(value: 'refresh', child: Text('刷新内容')),
      ],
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
              filePath: _selection.filePath,
              proposalId: null,
            ));
          }
        }),
      );
    }
    if (selected != null) {
      return AgentWorkspaceAssetPreview(asset: _asset, item: selected);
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
                    color: context.kb.primary,
                  ),
                  title: '${p['summary'] ?? '提案'}',
                  description:
                      '变更审阅 · ${agentProposalStatusMeta(p['status']).label}',
                  trailing: Icon(
                    LucideIcons.chevronRight,
                    size: 15,
                    color: context.kb.fgFaint,
                  ),
                  onTap: () {
                    if (widget.buildProposalReview != null) {
                      _updateSelection((
                        taskId: _selection.taskId,
                        tab: AgentWorkspaceTab.outputs,
                        outputId: _selection.outputId,
                        filePath: _selection.filePath,
                        proposalId: p['id'] as String?,
                      ));
                    } else {
                      unawaited(widget.onReviewProposal(p));
                    }
                  },
                ),
            ],
          ),
        ],
      );
    }
    return const KbEmptyState(icon: LucideIcons.packageOpen, title: '暂无产物');
  }

  void _selectFile(String path) {
    _updateSelection((
      taskId: taskId,
      tab: AgentWorkspaceTab.files,
      outputId: _selection.outputId,
      filePath: path,
      proposalId: null,
    ));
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

class _HeaderTabPillGroup extends StatelessWidget {
  const _HeaderTabPillGroup({
    required this.tabs,
    required this.selectedTab,
    required this.compact,
    required this.onSelect,
  });

  final List<({AgentWorkspaceTab tab, String label, int count})> tabs;
  final AgentWorkspaceTab selectedTab;
  final bool compact;
  final ValueChanged<AgentWorkspaceTab> onSelect;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Container(
      padding: const EdgeInsets.all(2),
      decoration: BoxDecoration(
        color: kb.subtle,
        borderRadius: kb.borderRadiusControl,
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          for (final entry in tabs)
            _HeaderTabPillItem(
              key: ValueKey('agent-canvas-tab-${entry.tab.name}'),
              label: entry.label,
              icon: switch (entry.tab) {
                AgentWorkspaceTab.outputs => LucideIcons.layers,
                AgentWorkspaceTab.files => LucideIcons.folder,
                AgentWorkspaceTab.terminal => LucideIcons.terminal,
              },
              compact: compact,
              selected: entry.tab == selectedTab,
              onTap: () => onSelect(entry.tab),
            ),
        ],
      ),
    );
  }
}

class _HeaderTabPillItem extends StatefulWidget {
  const _HeaderTabPillItem({
    super.key,
    required this.label,
    required this.icon,
    required this.compact,
    required this.selected,
    required this.onTap,
  });

  final String label;
  final IconData icon;
  final bool compact;
  final bool selected;
  final VoidCallback onTap;

  @override
  State<_HeaderTabPillItem> createState() => _HeaderTabPillItemState();
}

class _HeaderTabPillItemState extends State<_HeaderTabPillItem> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Tooltip(
      message: widget.label,
      child: MouseRegion(
        cursor: SystemMouseCursors.click,
        onEnter: (_) => setState(() => _hovered = true),
        onExit: (_) => setState(() => _hovered = false),
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: widget.onTap,
          child: Container(
            padding: EdgeInsets.symmetric(
              horizontal: widget.compact ? 6 : 8,
              vertical: 3.5,
            ),
            decoration: BoxDecoration(
              color: widget.selected ? kb.surface : Colors.transparent,
              borderRadius: kb.borderRadiusMenuItem,
              boxShadow: widget.selected ? kb.shadowCard : null,
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                Icon(
                  widget.icon,
                  size: 12.5,
                  color: widget.selected
                      ? kb.fg
                      : _hovered
                      ? kb.fg
                      : kb.fgMuted,
                ),
                if (!widget.compact) ...<Widget>[
                  const SizedBox(width: 4),
                  Text(
                    widget.label,
                    style: kb.uiTextStyle(
                      fontSize: 11.5,
                      fontWeight: widget.selected
                          ? FontWeight.w600
                          : FontWeight.w400,
                      color: widget.selected
                          ? kb.fg
                          : _hovered
                          ? kb.fg
                          : kb.fgMuted,
                    ),
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _CanvasMenuOption extends StatefulWidget {
  const _CanvasMenuOption({
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  State<_CanvasMenuOption> createState() => _CanvasMenuOptionState();
}

class _CanvasMenuOptionState extends State<_CanvasMenuOption> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: widget.onTap,
        child: Container(
          constraints: const BoxConstraints(minHeight: 30),
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 5),
          decoration: BoxDecoration(
            color: widget.selected
                ? kb.tint
                : _hovered
                ? kb.hover
                : Colors.transparent,
            borderRadius: kb.borderRadiusMenuItem,
          ),
          child: Row(
            children: <Widget>[
              SizedBox(
                width: 16,
                child: widget.selected
                    ? Icon(LucideIcons.check, size: 13, color: kb.primary)
                    : null,
              ),
              Expanded(
                child: Text(
                  widget.label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: kb.uiTextStyle(
                    fontSize: 12.5,
                    fontWeight: widget.selected
                        ? FontWeight.w600
                        : FontWeight.w400,
                    color: widget.selected ? kb.tintFg : kb.fg,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
