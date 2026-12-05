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
import 'agent_ui_kit.dart';
import 'agent_workspace_article_flow.dart';
import 'agent_workspace_asset.dart';
import 'agent_workspace_data.dart';
import 'agent_workspace_inspection.dart';
import 'agent_workspace_output_actions.dart';
import 'agent_workspace_selection.dart';
import 'agent_workspace_skill.dart';
import 'agent_workspace_text.dart';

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
    final activeItem = isCompactViewport(context) && widget.browsingFiles
        ? null
        : active.item;
    final activeProposal = active.proposal;
    final activeDelegated = active.delegatedTask;
    final isSubagentsTab = resolvedTab == AgentWorkspaceTab.subagents;
    final isTraceTab = resolvedTab == AgentWorkspaceTab.trace;
    final isOutput = active.isOutput;
    final outputPath = active.outputPath;
    final kb = context.kb;
    final compactViewport = isCompactViewport(context);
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
      final bypass = widget.approvalMode == 'bypass';
      final delegatedList =
          view?.delegatedTasks ?? const <Map<String, dynamic>>[];
      final activeDelegatedIndex = activeDelegated == null
          ? -1
          : delegatedList.indexWhere(
              (item) => item['id'] == activeDelegated['id'],
            );
      final sections = <({String key, String label, VoidCallback select})>[
        for (final entry in tabs.where(
          (entry) => entry.tab != AgentWorkspaceTab.outputs,
        ))
          (
            key: 'agent-canvas-tab-${entry.tab.name}',
            label: entry.count > 0
                ? '${entry.label} (${entry.count})'
                : entry.label,
            select: () => widget.onSelectTab(entry.tab),
          ),
        for (final item in docProposals)
          (
            key: 'agent-canvas-proposal-${item['id']}',
            label: '${item['summary'] ?? '变更审阅'}',
            select: () => widget.onReviewProposal(item),
          ),
        for (final item in view?.outputs ?? const <Map<String, dynamic>>[])
          (
            key: 'agent-canvas-output-${item['id']}',
            label:
                '${item['fileName'] ?? '产物'}${item['version'] is int ? ' · v${item['version']}' : ''}',
            select: () => widget.onSelectOutput(item['id'] as String?),
          ),
      ];
      final actions = <({String label, VoidCallback? select})>[
        if (articleSource != null && onWriteArticle != null && view != null)
          for (final action in AgentWorkspaceArticleAction.values)
            (
              label: action == AgentWorkspaceArticleAction.create
                  ? (bypass ? '生成新文章（自动写入）' : '生成新文章')
                  : (bypass ? '插入到已有文章…（自动写入）' : '插入到已有文章…'),
              select: widget.articleActionBusy
                  ? null
                  : () => onWriteArticle(action, view.task, articleSource),
            ),
        if (canSaveSkill)
          (
            label: '保存为技能',
            select: _savingSkill ? null : () => _saveSkill(activeItem),
          ),
        if (hasOutputPath && canModify)
          (label: '基于此版本继续修改', select: () => onModify(view.task, activeItem)),
        if (hasOutputPath || hasAsset)
          (
            label: widget.asset.text != null ? '复制文本内容' : '复制工作区路径',
            select: widget.asset.loading
                ? null
                : () => widget.asset.copy(copyTarget),
          ),
        if (hasAsset)
          (
            label: '下载',
            select: widget.asset.loading || widget.asset.downloading
                ? null
                : () => widget.asset.save(activeItem),
          ),
        if (activeProposal == null && !isSubagentsTab)
          (label: '刷新内容', select: widget.loading ? null : widget.onRefresh),
        if (isSubagentsTab && widget.onLocateTask != null)
          (label: '定位到对话', select: widget.onLocateTask),
      ];
      return Material(
        color: Colors.transparent,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                IconButton(
                  tooltip: '关闭预览',
                  icon: const Icon(LucideIcons.arrowLeft),
                  onPressed: widget.onClose,
                ),
                Expanded(
                  child: Row(
                    children: [
                      Flexible(
                        child: Semantics(
                          header: true,
                          child: Text(
                            title,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: kb.uiTextStyle(
                              fontSize: 15,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ),
                      ),
                      if (isSubagentsTab && activeDelegated != null) ...[
                        const SizedBox(width: 6),
                        _SubagentCompactStatusIcon(
                          status: activeDelegated['status'],
                        ),
                      ],
                    ],
                  ),
                ),
                if (isSubagentsTab &&
                    delegatedList.length > 1 &&
                    activeDelegatedIndex >= 0 &&
                    widget.onSelectDelegatedTask != null)
                  PopupMenuButton<String>(
                    key: const ValueKey('agent-subagent-compact-switcher'),
                    tooltip: '切换子任务',
                    onSelected: widget.onSelectDelegatedTask,
                    itemBuilder: (menuContext) => [
                      for (final (index, item) in delegatedList.indexed)
                        kbPopupMenuItem<String>(
                          menuContext,
                          value: '${item['id']}',
                          label:
                              '${index + 1}. ${agentDelegatedRoleLabel(item)}',
                          selected: item['id'] == activeDelegated?['id'],
                          trailing: _SubagentCompactStatusIcon(
                            status: item['status'],
                          ),
                        ),
                    ],
                    child: Padding(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 8,
                        vertical: 10,
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Text(
                            '${activeDelegatedIndex + 1} / ${delegatedList.length}',
                            style: kb.monoTextStyle(
                              fontSize: 12,
                              color: kb.fgMuted,
                            ),
                          ),
                          const SizedBox(width: 2),
                          Icon(
                            LucideIcons.chevronDown,
                            size: 13,
                            color: kb.fgMuted,
                          ),
                        ],
                      ),
                    ),
                  ),
                if (activeProposal != null) ...[
                  const SizedBox(width: 6),
                  _proposalStatusPill(activeProposal['status']),
                ] else if (isOutput && activeItem?['version'] is int)
                  Text(
                    'v${activeItem!['version']}',
                    style: kb.monoTextStyle(fontSize: 12, color: kb.fgMuted),
                  ),
                if (actions.isNotEmpty || tasks.length > 1)
                  PopupMenuButton<VoidCallback>(
                    tooltip: '更多产物操作',
                    icon: Icon(LucideIcons.ellipsis, size: 17, color: kb.ink2),
                    onSelected: (select) => select(),
                    itemBuilder: (menuContext) => [
                      for (final action in actions)
                        kbPopupMenuItem<VoidCallback>(
                          menuContext,
                          value: action.select ?? () {},
                          enabled: action.select != null,
                          label: action.label,
                        ),
                      if (tasks.length > 1) ...[
                        kbPopupMenuDivider(menuContext),
                        kbPopupMenuHeader<VoidCallback>(menuContext, '切换任务'),
                        for (final task in tasks)
                          kbPopupMenuItem<VoidCallback>(
                            menuContext,
                            value: () =>
                                widget.onSelectTask(task['id'] as String),
                            label: '${task['goal'] ?? '任务'}',
                            selected: task['id'] == widget.taskId,
                            maxLines: 2,
                          ),
                      ],
                    ],
                  ),
              ],
            ),
            if (isSubagentsTab &&
                delegatedList.length > 1 &&
                widget.onSelectDelegatedTask != null)
              _SubagentBatchStrip(
                tasks: delegatedList,
                activeId: activeDelegated?['id'] as String?,
                onSelect: widget.onSelectDelegatedTask!,
              ),
            if (canToggleSource || sections.length > 1)
              Row(
                children: [
                  if (canToggleSource)
                    AgentWorkspacePreviewMode(
                      label: '显示方式',
                      primary: '预览',
                      showSource: widget.asset.showSource,
                      compact: true,
                      onChanged: widget.asset.setShowSource,
                    ),
                  const Spacer(),
                  if (sections.length > 1)
                    PopupMenuButton<VoidCallback>(
                      tooltip: '浏览产物、文件和终端',
                      onSelected: (select) => select(),
                      itemBuilder: (menuContext) => [
                        for (final entry in sections)
                          kbPopupMenuItem<VoidCallback>(
                            menuContext,
                            key: ValueKey(entry.key),
                            value: entry.select,
                            label: entry.label,
                          ),
                      ],
                      child: const Padding(
                        padding: EdgeInsets.symmetric(
                          horizontal: 12,
                          vertical: 12,
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Icon(LucideIcons.folderOpen, size: 16),
                            SizedBox(width: 6),
                            Text('浏览文件'),
                          ],
                        ),
                      ),
                    ),
                ],
              ),
            if (widget.asset.actionStatus case final status?)
              Semantics(
                liveRegion: true,
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(14, 0, 14, 6),
                  child: Text(
                    status,
                    style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
                  ),
                ),
              ),
          ],
        ),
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
                                _proposalStatusPill(activeProposal['status']),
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
                          _HeaderSegmentedTabs(
                            tabs: tabs,
                            resolvedTab: resolvedTab,
                            hideInactiveCounts: hideInactiveCounts,
                            onSelectTab: widget.onSelectTab,
                          ),
                        ],
                        if (tasks.length > 1) ...[
                          const SizedBox(width: 4),
                          _buildTaskSwitcher(context, tasks),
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
            _SubagentBatchStrip(
              tasks: view.delegatedTasks,
              activeId: activeDelegated?['id'] as String?,
              onSelect: (childId) =>
                  widget.onSelectDelegatedTask?.call(childId),
              onLocateTask: widget.onLocateTask,
            ),
          if (showSecondaryStrip)
            Container(
              decoration: BoxDecoration(
                color: kb.well.withValues(alpha: 0.35),
                border: Border(top: BorderSide(color: kb.hairline, width: 0.5)),
              ),
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
              child: SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: Row(
                  children: [
                    if (showMultiOutputPills) ...[
                      for (final item in docProposals) ...[
                        AgentWorkspaceItemPill(
                          key: ValueKey('agent-canvas-proposal-${item['id']}'),
                          icon: LucideIcons.fileDiff,
                          label: '${item['summary'] ?? '变更审阅'}',
                          selected: identical(item, activeProposal),
                          onTap: () => widget.onReviewProposal(item),
                        ),
                        const SizedBox(width: 4),
                      ],
                      for (final item in view.outputs) ...[
                        AgentWorkspaceItemPill(
                          key: ValueKey('agent-canvas-output-${item['id']}'),
                          icon: agentWorkspaceAssetIcon(item),
                          label: '${item['fileName'] ?? '文件'}',
                          badge:
                              classifyWorkspaceOutput(
                                    item,
                                    taskId: view.task['id'],
                                    deliveries: view.deliveries,
                                  ) ==
                                  WorkspaceOutputCategory.draft
                              ? '草稿'
                              : item['version'] is int
                              ? 'v${item['version']}'
                              : null,
                          selected:
                              activeProposal == null &&
                              identical(item, activeItem),
                          onTap: () =>
                              widget.onSelectOutput(item['id'] as String?),
                        ),
                        const SizedBox(width: 4),
                      ],
                      if (hasActionToolbar) ...[
                        const SizedBox(width: 4),
                        Container(width: 0.5, height: 16, color: kb.hairline),
                        const SizedBox(width: 8),
                      ],
                    ],
                    if (canToggleSource) ...[
                      AgentWorkspacePreviewMode(
                        label: '显示方式',
                        primary: '预览',
                        showSource: widget.asset.showSource,
                        compact: true,
                        onChanged: widget.asset.setShowSource,
                      ),
                      const SizedBox(width: 6),
                    ],
                    if (hasArticleWriteAction) ...[
                      AgentWorkspaceArticleMenu(
                        compact: true,
                        approvalMode: widget.approvalMode,
                        busy: widget.articleActionBusy,
                        onSelect: (action) =>
                            onWriteArticle(action, view.task, articleSource),
                      ),
                      const SizedBox(width: 4),
                    ],
                    if (canSaveSkill)
                      WorkspaceIconButton(
                        tooltip: '保存为技能',
                        icon: LucideIcons.bookmarkPlus,
                        size: 30,
                        iconSize: 14,
                        onPressed: _savingSkill
                            ? null
                            : () => unawaited(_saveSkill(activeItem)),
                      ),
                    if (hasCopyAction)
                      WorkspaceIconButton(
                        tooltip: widget.asset.copiedRecently ? '已复制' : '复制',
                        icon: widget.asset.copiedRecently
                            ? LucideIcons.check
                            : LucideIcons.copy,
                        color: widget.asset.copiedRecently ? kb.success : null,
                        size: 30,
                        iconSize: 14,
                        onPressed: widget.asset.loading
                            ? null
                            : () => widget.asset.copy(copyTarget),
                      ),
                    if (hasAsset)
                      WorkspaceIconButton(
                        tooltip: widget.asset.downloading ? '下载中…' : '下载',
                        busy: widget.asset.downloading,
                        icon: LucideIcons.download,
                        size: 30,
                        iconSize: 14,
                        onPressed:
                            widget.asset.loading || widget.asset.downloading
                            ? null
                            : () => widget.asset.save(activeItem),
                      ),
                    if (hasOutputPath)
                      AgentWorkspaceOutputMenu(
                        hasText: widget.asset.text != null,
                        onModify: canModify
                            ? () => onModify(view.task, activeItem)
                            : null,
                        onCopy: () => unawaited(widget.asset.copy(outputPath)),
                        onRefresh: widget.onRefresh,
                      )
                    else if (hasStandaloneRefresh)
                      WorkspaceIconButton(
                        tooltip: '刷新内容',
                        busy: widget.loading,
                        icon: LucideIcons.refreshCw,
                        size: 30,
                        iconSize: 14,
                        onPressed: widget.loading ? null : widget.onRefresh,
                      ),
                    if (widget.asset.actionStatus case final status?) ...[
                      const SizedBox(width: 6),
                      Semantics(
                        liveRegion: true,
                        child: KbStatusPill(
                          label: status,
                          tone: status.contains('失败')
                              ? KbStatusTone.danger
                              : KbStatusTone.success,
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }

  Widget _proposalStatusPill(Object? status) {
    final meta = agentProposalStatusMeta(status);
    return KbStatusPill(
      label: meta.label,
      tone: meta.tone,
      showDot: status == 'pending',
    );
  }

  Widget _buildTaskSwitcher(
    BuildContext context,
    List<Map<String, dynamic>> tasks,
  ) {
    final kb = context.kb;
    return ShadPopover(
      controller: _taskPopover,
      effects: KbMotion.overlayInEffects(context),
      reverseDuration: KbMotion.overlayOf(context),
      padding: const EdgeInsets.all(6),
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
              ListTile(
                dense: true,
                selected: t['id'] == widget.taskId,
                title: Text(
                  '${t['goal'] ?? '任务'}',
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                ),
                trailing: t['id'] == widget.taskId
                    ? const Icon(LucideIcons.check, size: 14)
                    : null,
                onTap: () {
                  _taskPopover.hide();
                  if (t['id'] case final String id) widget.onSelectTask(id);
                },
              ),
          ],
        ),
      ),
      child: WorkspaceIconButton(
        tooltip: '切换任务',
        icon: LucideIcons.chevronsUpDown,
        size: 26,
        iconSize: 13.5,
        onPressed: _taskPopover.toggle,
      ),
    );
  }
}

class _HeaderSegmentedTabs extends StatelessWidget {
  const _HeaderSegmentedTabs({
    required this.tabs,
    required this.resolvedTab,
    required this.onSelectTab,
    this.hideInactiveCounts = false,
  });

  final List<({AgentWorkspaceTab tab, String label, int count})> tabs;
  final AgentWorkspaceTab resolvedTab;
  final ValueChanged<AgentWorkspaceTab> onSelectTab;
  final bool hideInactiveCounts;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final selectedIndex = tabs.indexWhere((entry) => entry.tab == resolvedTab);
    return Container(
      padding: const EdgeInsets.all(2),
      decoration: BoxDecoration(
        color: kb.well,
        borderRadius: kb.borderRadiusFull,
      ),
      child: KbSlidingTrack(
        selectedIndex: selectedIndex,
        duration: KbMotion.segment,
        curve: KbMotion.curve,
        thumb: DecoratedBox(
          decoration: BoxDecoration(
            color: kb.segmentThumb,
            borderRadius: kb.borderRadiusFull,
            boxShadow: kb.shadowSegment,
          ),
        ),
        children: [
          for (final entry in tabs)
            _HeaderSegmentedTabItem(
              key: ValueKey('agent-canvas-tab-${entry.tab.name}'),
              label: entry.label,
              count:
                  entry.tab == AgentWorkspaceTab.subagents &&
                      (!hideInactiveCounts || entry.tab == resolvedTab)
                  ? entry.count
                  : 0,
              selected: entry.tab == resolvedTab,
              onTap: () => onSelectTab(entry.tab),
            ),
        ],
      ),
    );
  }
}

class _HeaderSegmentedTabItem extends StatefulWidget {
  const _HeaderSegmentedTabItem({
    super.key,
    required this.label,
    required this.count,
    required this.selected,
    required this.onTap,
  });

  final String label;
  final int count;
  final bool selected;
  final VoidCallback onTap;

  @override
  State<_HeaderSegmentedTabItem> createState() =>
      _HeaderSegmentedTabItemState();
}

class _HeaderSegmentedTabItemState extends State<_HeaderSegmentedTabItem> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final fg = widget.selected
        ? kb.fg
        : _hovered
        ? kb.fg
        : kb.fgMuted;
    return Semantics(
      button: true,
      selected: widget.selected,
      child: MouseRegion(
        cursor: SystemMouseCursors.click,
        onEnter: (_) => setState(() => _hovered = true),
        onExit: (_) => setState(() => _hovered = false),
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: widget.onTap,
          child: AnimatedContainer(
            duration: KbMotion.overlayOf(context),
            curve: KbMotion.curve,
            padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
            decoration: BoxDecoration(
              color: !widget.selected && _hovered
                  ? kb.hover
                  : Colors.transparent,
              borderRadius: kb.borderRadiusFull,
            ),
            child: TweenAnimationBuilder<Color?>(
              tween: ColorTween(end: fg),
              duration: KbMotion.segmentOf(context),
              curve: KbMotion.curve,
              builder: (context, animatedColor, _) {
                final resolvedFg = animatedColor ?? fg;
                return Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      widget.label,
                      style: kb.uiTextStyle(
                        fontSize: 11.5,
                        fontWeight: widget.selected
                            ? FontWeight.w600
                            : FontWeight.w400,
                        color: resolvedFg,
                      ),
                    ),
                    if (widget.count > 0) ...[
                      const SizedBox(width: 3),
                      Text(
                        '(${widget.count})',
                        style: kb.monoTextStyle(
                          fontSize: 10.5,
                          color: widget.selected ? kb.fgMuted : kb.fgFaint,
                        ),
                      ),
                    ],
                  ],
                );
              },
            ),
          ),
        ),
      ),
    );
  }
}

class _SubagentBatchStrip extends StatelessWidget {
  const _SubagentBatchStrip({
    required this.tasks,
    required this.activeId,
    required this.onSelect,
    this.onLocateTask,
  });

  final List<Map<String, dynamic>> tasks;
  final String? activeId;
  final ValueChanged<String> onSelect;
  final VoidCallback? onLocateTask;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Container(
      decoration: BoxDecoration(
        color: kb.well.withValues(alpha: 0.35),
        border: Border(top: BorderSide(color: kb.hairline, width: 0.5)),
      ),
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
      child: Row(
        children: [
          Expanded(
            child: SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  for (var i = 0; i < tasks.length; i++) ...[
                    if (i > 0) const SizedBox(width: 6),
                    _SubagentBatchChip(
                      key: ValueKey('agent-subagent-chip-${tasks[i]['id']}'),
                      index: i + 1,
                      task: tasks[i],
                      selected: tasks[i]['id'] == activeId,
                      onTap: () => onSelect('${tasks[i]['id']}'),
                    ),
                  ],
                ],
              ),
            ),
          ),
          if (onLocateTask != null) ...[
            const SizedBox(width: 8),
            ShadButton.ghost(
              key: const ValueKey('agent-subagent-locate-button'),
              size: ShadButtonSize.sm,
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
              onPressed: onLocateTask,
              leading: Icon(
                LucideIcons.locateFixed,
                size: 13,
                color: kb.fgMuted,
              ),
              child: Text(
                '定位到对话',
                style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _SubagentBatchChip extends StatefulWidget {
  const _SubagentBatchChip({
    super.key,
    required this.index,
    required this.task,
    required this.selected,
    required this.onTap,
  });

  final int index;
  final Map<String, dynamic> task;
  final bool selected;
  final VoidCallback onTap;

  @override
  State<_SubagentBatchChip> createState() => _SubagentBatchChipState();
}

class _SubagentBatchChipState extends State<_SubagentBatchChip> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final status = widget.task['status'];
    final failed = status == 'failed';
    final role = agentDelegatedRoleLabel(widget.task);
    final bg = widget.selected
        ? (failed ? kb.dangerTint : kb.segmentThumb)
        : _hovered
        ? kb.hover
        : Colors.transparent;
    final borderColor = widget.selected
        ? (failed ? kb.danger.withValues(alpha: 0.4) : kb.rimFlat)
        : Colors.transparent;
    final fg = widget.selected ? (failed ? kb.danger : kb.fg) : kb.fgMuted;

    return Semantics(
      button: true,
      selected: widget.selected,
      child: MouseRegion(
        cursor: SystemMouseCursors.click,
        onEnter: (_) => setState(() => _hovered = true),
        onExit: (_) => setState(() => _hovered = false),
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: widget.onTap,
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
            decoration: BoxDecoration(
              color: bg,
              borderRadius: kb.borderRadiusFull,
              border: Border.all(color: borderColor, width: 0.5),
              boxShadow: widget.selected && !failed ? kb.shadowSegment : null,
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  '${widget.index}',
                  style: kb.monoTextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w500,
                    color: widget.selected && failed ? kb.danger : kb.fgFaint,
                  ),
                ),
                const SizedBox(width: 4),
                ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 112),
                  child: Text(
                    role,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: kb.uiTextStyle(
                      fontSize: 12,
                      fontWeight: widget.selected
                          ? FontWeight.w600
                          : FontWeight.w400,
                      color: fg,
                    ),
                  ),
                ),
                const SizedBox(width: 5),
                _SubagentCompactStatusIcon(status: status),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _SubagentCompactStatusIcon extends StatelessWidget {
  const _SubagentCompactStatusIcon({required this.status});

  final Object? status;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return switch (status) {
      'running' => KbBreathingDot(color: kb.amber, size: 6, breathing: true),
      'succeeded' => Icon(LucideIcons.check, size: 12, color: kb.success),
      'failed' => Icon(LucideIcons.x, size: 12, color: kb.danger),
      'cancelled' => Icon(LucideIcons.ban, size: 11, color: kb.fgFaint),
      _ => Icon(LucideIcons.circle, size: 8, color: kb.fgFaint),
    };
  }
}
