import 'dart:async';

// Shares Flutter Material primitives with the workbench.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../app/workspace_shell.dart';
import '../../platform/window_chrome.dart';
import '../../ui/core/ui_core.dart';
import 'agent_delegated_tasks.dart';
import 'agent_workspace_article_flow.dart';
import 'agent_workspace_asset.dart';
import 'agent_workspace_data.dart';
import 'agent_workspace_header_compact.dart';
import 'agent_workspace_header_strip.dart';
import 'agent_workspace_header_widgets.dart';
import 'agent_workspace_selection.dart';
import 'agent_workspace_skill.dart';

class AgentWorkspaceHeader extends StatefulWidget {
  const AgentWorkspaceHeader({
    super.key,
    required this.tasks,
    required this.taskId,
    required this.view,
    required this.projection,
    required this.browsingFiles,
    required this.asset,
    required this.loading,
    required this.onSelectTask,
    required this.onSelectTab,
    required this.onSelectOutput,
    required this.onReviewProposal,
    required this.onWriteArticle,
    required this.onModifyOutput,
    required this.onRefresh,
    required this.onClose,
    this.onSelectDelegatedTask,
    this.onLocateTask,
    this.fullScreen = false,
    this.onToggleFullScreen,
    this.approvalMode = 'default',
    this.articleActionBusy = false,
  });

  final List<Map<String, dynamic>> tasks;
  final String taskId;
  final AgentWorkspaceData? view;
  final AgentWorkspaceView projection;
  final bool browsingFiles;
  final AgentWorkspaceAsset asset;
  final bool loading;
  final ValueChanged<String> onSelectTask;
  final ValueChanged<AgentWorkspaceTab> onSelectTab;
  final ValueChanged<String?> onSelectOutput;
  final ValueChanged<Map<String, dynamic>> onReviewProposal;
  final ValueChanged<String>? onSelectDelegatedTask;
  final VoidCallback? onLocateTask;
  final void Function(
    AgentWorkspaceArticleAction action,
    Map<String, dynamic> task,
    AgentWorkspaceArticleSource source,
  )?
  onWriteArticle;
  final void Function(Map<String, dynamic> task, Map<String, dynamic> output)?
  onModifyOutput;
  final VoidCallback onRefresh, onClose;
  final VoidCallback? onToggleFullScreen;
  final bool fullScreen;
  final String approvalMode;
  final bool articleActionBusy;

  @override
  State<AgentWorkspaceHeader> createState() => _AgentWorkspaceHeaderState();
}

class _AgentWorkspaceHeaderState extends State<AgentWorkspaceHeader> {
  final _taskPopover = ShadPopoverController();
  bool _savingSkill = false;

  Future<void> _saveSkill(Map<String, dynamic> output) async {
    if (_savingSkill) return;
    setState(() => _savingSkill = true);
    try {
      await previewWorkspaceSkill(context, widget.asset.repository, output);
    } finally {
      if (mounted) setState(() => _savingSkill = false);
    }
  }

  @override
  void dispose() {
    _taskPopover.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final tasks = widget.tasks;
    final view = widget.view;
    final (
      docProposals: docProposals,
      visibleTabs: tabs,
      resolvedTab: resolvedTab,
      active: active,
    ) = widget.projection;
    final compactViewport = isCompactViewport(context);
    final activeItem = compactViewport && widget.browsingFiles
        ? null
        : active.item;
    final activeProposal = active.proposal;
    final activeDelegated = active.delegatedTask;
    final isSubagentsTab = resolvedTab == AgentWorkspaceTab.subagents;
    final isTraceTab = resolvedTab == AgentWorkspaceTab.trace;
    final isOutput = active.isOutput;
    final outputPath = active.outputPath;
    final kb = context.kb;
    final canToggleSource =
        activeItem != null && widget.asset.supportsSourceToggle(activeItem);
    final hasAsset = activeItem != null && activeItem['assetId'] is String;
    final hasOutputPath =
        isOutput && outputPath != null && outputPath.isNotEmpty;
    final onWriteArticle = widget.onWriteArticle;
    final articleSource =
        isOutput && onWriteArticle != null && activeItem != null && view != null
        ? workspaceArticleSource(view.task, activeItem)
        : null;
    final onModify = widget.onModifyOutput;
    final canModify =
        onModify != null &&
        view != null &&
        activeItem != null &&
        activeItem['id'] is String &&
        workspaceOutputVersion(activeItem) != null;
    final canSaveSkill =
        isOutput && activeItem != null && canSaveWorkspaceSkill(activeItem);
    final copyTarget =
        outputPath ?? (activeItem == null ? '' : workspaceFilePath(activeItem));
    final showMultiOutputPills =
        view != null &&
        resolvedTab == AgentWorkspaceTab.outputs &&
        view.outputs.length + docProposals.length > 1;
    final showCompactTabs = view != null && tabs.length > 1;

    final IconData titleIcon;
    final Color iconColor;
    final String title;
    if (activeProposal != null) {
      titleIcon = LucideIcons.fileDiff;
      iconColor = kb.amber;
      title = '${activeProposal['summary'] ?? '变更审阅'}';
    } else if (activeItem != null) {
      titleIcon = agentWorkspaceAssetIcon(activeItem);
      iconColor = isOutput ? kb.fg : kb.fgMuted;
      title = '${activeItem['fileName'] ?? workspaceFilePath(activeItem)}';
    } else if (isSubagentsTab) {
      final failed = activeDelegated?['status'] == 'failed';
      titleIcon = failed ? LucideIcons.circleAlert : LucideIcons.gitBranch;
      iconColor = failed ? kb.danger : kb.fg;
      title = activeDelegated == null
          ? '子任务'
          : compactViewport
          ? agentDelegatedRoleLabel(activeDelegated)
          : '${activeDelegated['goal'] ?? agentDelegatedRoleLabel(activeDelegated)}';
    } else if (isTraceTab) {
      titleIcon = LucideIcons.activity;
      iconColor = kb.fgMuted;
      title = '执行过程';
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

    if (compactViewport) {
      return AgentWorkspaceCompactHeader(
        tasks: tasks,
        taskId: widget.taskId,
        view: view,
        tabs: tabs,
        docProposals: docProposals,
        title: title,
        activeItem: activeItem,
        activeProposal: activeProposal,
        activeDelegated: activeDelegated,
        isSubagentsTab: isSubagentsTab,
        isOutput: isOutput,
        canToggleSource: canToggleSource,
        hasAsset: hasAsset,
        hasOutputPath: hasOutputPath,
        articleSource: articleSource,
        canModify: canModify,
        canSaveSkill: canSaveSkill,
        savingSkill: _savingSkill,
        copyTarget: copyTarget,
        asset: widget.asset,
        loading: widget.loading,
        approvalMode: widget.approvalMode,
        articleActionBusy: widget.articleActionBusy,
        onSelectTask: widget.onSelectTask,
        onSelectTab: widget.onSelectTab,
        onSelectOutput: widget.onSelectOutput,
        onSelectDelegatedTask: widget.onSelectDelegatedTask,
        onLocateTask: widget.onLocateTask,
        onReviewProposal: widget.onReviewProposal,
        onWriteArticle: widget.onWriteArticle,
        onModifyOutput: widget.onModifyOutput,
        onSaveSkill: (item) => unawaited(_saveSkill(item)),
        onRefresh: widget.onRefresh,
        onClose: widget.onClose,
      );
    }

    final hasArticleWriteAction =
        view != null && articleSource != null && onWriteArticle != null;
    final hasCopyAction = hasAsset && !hasOutputPath;
    final hasStandaloneRefresh = activeProposal == null && !hasOutputPath;
    final hasActionToolbar =
        canToggleSource ||
        hasArticleWriteAction ||
        canSaveSkill ||
        hasCopyAction ||
        hasAsset ||
        hasOutputPath ||
        hasStandaloneRefresh ||
        widget.asset.actionStatus != null;

    final showSubagentStrip =
        isSubagentsTab &&
        view != null &&
        (view.delegatedTasks.isNotEmpty || widget.onLocateTask != null);
    final showSecondaryStrip =
        !isSubagentsTab &&
        !isTraceTab &&
        (showMultiOutputPills || hasActionToolbar);

    return Material(
      color: Colors.transparent,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          WindowDragArea(
            child: SizedBox(
              height: widget.fullScreen ? kMacTitlebarHeight : 44,
              child: LayoutBuilder(
                builder: (context, headerConstraints) {
                  final hideInactiveCounts =
                      tabs.length >= 4 && headerConstraints.maxWidth < 560;
                  return Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 12),
                    child: Row(
                      children: [
                        if (widget.fullScreen &&
                            WorkspaceSidebarChromeScope.isCollapsedOf(
                              context,
                            )) ...const [
                          MacTrafficLightSpacer(),
                          SizedBox(width: 44),
                        ],
                        Icon(titleIcon, size: 16, color: iconColor),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Row(
                            children: [
                              Flexible(
                                child: Text(
                                  title,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: kb.uiTextStyle(
                                    fontSize: 13.5,
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                              ),
                              if (activeProposal != null) ...[
                                const SizedBox(width: 6),
                                AgentWorkspaceProposalStatusPill(
                                  status: activeProposal['status'],
                                ),
                              ] else if (isSubagentsTab &&
                                  activeDelegated != null &&
                                  activeDelegated['status'] == 'running') ...[
                                const SizedBox(width: 6),
                                const KbStatusPill(
                                  label: '执行中',
                                  tone: KbStatusTone.primary,
                                  padding: EdgeInsets.symmetric(
                                    horizontal: 7,
                                    vertical: 2,
                                  ),
                                ),
                              ] else if (isOutput &&
                                  activeItem?['version'] is int) ...[
                                const SizedBox(width: 6),
                                Container(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 7,
                                    vertical: 1.5,
                                  ),
                                  decoration: BoxDecoration(
                                    color: kb.well,
                                    borderRadius: kb.borderRadiusFull,
                                  ),
                                  child: Text(
                                    'v${activeItem!['version']}',
                                    style: kb
                                        .monoTextStyle(
                                          fontSize: 11,
                                          color: kb.fgMuted,
                                        )
                                        .copyWith(
                                          fontFeatures: const [
                                            FontFeature.tabularFigures(),
                                          ],
                                        ),
                                  ),
                                ),
                              ],
                              if (widget.loading) ...[
                                const SizedBox(width: 6),
                                KbSpinner(size: 12, color: kb.fgFaint),
                              ],
                            ],
                          ),
                        ),
                        if (showCompactTabs) ...[
                          const SizedBox(width: 8),
                          AgentWorkspaceHeaderSegmentedTabs(
                            tabs: tabs,
                            resolvedTab: resolvedTab,
                            hideInactiveCounts: hideInactiveCounts,
                            onSelectTab: widget.onSelectTab,
                          ),
                        ],
                        if (tasks.length > 1) ...[
                          const SizedBox(width: 4),
                          AgentWorkspaceTaskSwitcher(
                            controller: _taskPopover,
                            tasks: tasks,
                            taskId: widget.taskId,
                            onSelectTask: widget.onSelectTask,
                          ),
                        ],
                        if (widget.onToggleFullScreen != null)
                          WorkspaceIconButton(
                            tooltip: widget.fullScreen ? '退出全屏' : '全屏预览',
                            icon: widget.fullScreen
                                ? LucideIcons.minimize2
                                : LucideIcons.maximize2,
                            size: 28,
                            iconSize: 15,
                            onPressed: widget.onToggleFullScreen,
                          ),
                        WorkspaceIconButton(
                          tooltip: '关闭预览',
                          icon: LucideIcons.x,
                          size: 28,
                          iconSize: 16,
                          onPressed: widget.onClose,
                        ),
                      ],
                    ),
                  );
                },
              ),
            ),
          ),
          if (showSubagentStrip)
            AgentWorkspaceSubagentBatchStrip(
              tasks: view.delegatedTasks,
              activeId: activeDelegated?['id'] as String?,
              onSelect: (childId) =>
                  widget.onSelectDelegatedTask?.call(childId),
              onLocateTask: widget.onLocateTask,
            ),
          if (showSecondaryStrip)
            AgentWorkspaceDesktopSecondaryStrip(
              view: view,
              docProposals: docProposals,
              activeProposal: activeProposal,
              activeItem: activeItem,
              showMultiOutputPills: showMultiOutputPills,
              hasActionToolbar: hasActionToolbar,
              canToggleSource: canToggleSource,
              hasArticleWriteAction: hasArticleWriteAction,
              articleSource: articleSource,
              canSaveSkill: canSaveSkill,
              savingSkill: _savingSkill,
              hasCopyAction: hasCopyAction,
              hasAsset: hasAsset,
              hasOutputPath: hasOutputPath,
              outputPath: outputPath,
              canModify: canModify,
              hasStandaloneRefresh: hasStandaloneRefresh,
              copyTarget: copyTarget,
              asset: widget.asset,
              loading: widget.loading,
              approvalMode: widget.approvalMode,
              articleActionBusy: widget.articleActionBusy,
              onReviewProposal: widget.onReviewProposal,
              onSelectOutput: widget.onSelectOutput,
              onWriteArticle: widget.onWriteArticle,
              onModifyOutput: widget.onModifyOutput,
              onSaveSkill: (item) => unawaited(_saveSkill(item)),
              onRefresh: widget.onRefresh,
            ),
        ],
      ),
    );
  }
}
