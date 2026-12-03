import 'dart:async';

// Shares Flutter Material primitives with the workbench.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/workspace_shell.dart';
import '../../app/responsive_layout.dart';
import '../../platform/window_chrome.dart';
import '../../ui/core/ui_core.dart';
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
    this.fullScreen = false,
    this.onToggleFullScreen,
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

    if (isCompactViewport(context)) {
      final sections = <({String key, String label, VoidCallback select})>[
        for (final entry in tabs.where(
          (entry) => entry.tab != AgentWorkspaceTab.outputs,
        ))
          (
            key: 'agent-canvas-tab-${entry.tab.name}',
            label: entry.label,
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
                  ? '作为新文章草稿（进入审批）'
                  : '插入到已有文章（进入审批）',
              select: () => onWriteArticle(action, view.task, articleSource),
            ),
        if (isOutput && activeItem != null && canSaveWorkspaceSkill(activeItem))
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
        if (activeProposal == null)
          (label: '刷新内容', select: widget.loading ? null : widget.onRefresh),
      ];
      return Material(
        color: kb.surface,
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
                if (isOutput && activeItem?['version'] is int)
                  Text(
                    'v${activeItem!['version']}',
                    style: kb.monoTextStyle(fontSize: 12, color: kb.fgMuted),
                  ),
                if (actions.isNotEmpty || tasks.length > 1)
                  PopupMenuButton<VoidCallback>(
                    tooltip: '更多产物操作',
                    icon: const Icon(LucideIcons.ellipsis),
                    onSelected: (select) => select(),
                    itemBuilder: (_) => [
                      for (final action in actions)
                        PopupMenuItem(
                          value: action.select,
                          enabled: action.select != null,
                          child: Text(action.label),
                        ),
                      if (tasks.length > 1) ...[
                        const PopupMenuDivider(),
                        const PopupMenuItem(
                          enabled: false,
                          child: Text('切换任务'),
                        ),
                        for (final task in tasks)
                          PopupMenuItem(
                            value: () =>
                                widget.onSelectTask(task['id'] as String),
                            child: Text(
                              '${task['goal'] ?? '任务'}',
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                            ),
                          ),
                      ],
                    ],
                  ),
              ],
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
                      itemBuilder: (_) => [
                        for (final entry in sections)
                          PopupMenuItem(
                            key: ValueKey(entry.key),
                            value: entry.select,
                            child: Text(entry.label),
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
                child: Text(
                  status,
                  style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
                ),
              ),
          ],
        ),
      );
    }
    return Material(
      color: kb.surface,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          WindowDragArea(
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 12),
              child: Row(
                children: [
                  Icon(titleIcon, size: 18, color: iconColor),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      title,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: kb.uiTextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                  if (isOutput && activeItem?['version'] is int)
                    Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 6),
                      child: Text(
                        'v${activeItem!['version']}',
                        style: kb.monoTextStyle(
                          fontSize: 11,
                          color: kb.fgMuted,
                        ),
                      ),
                    ),
                  if (tasks.length > 1) _buildTaskSwitcher(context, tasks),
                  if (widget.onToggleFullScreen != null)
                    IconButton(
                      tooltip: widget.fullScreen ? '退出全屏' : '全屏预览',
                      icon: Icon(
                        widget.fullScreen
                            ? LucideIcons.minimize2
                            : LucideIcons.maximize2,
                        size: 16,
                      ),
                      onPressed: widget.onToggleFullScreen,
                    ),
                  IconButton(
                    tooltip: '关闭预览',
                    icon: const Icon(LucideIcons.x, size: 17),
                    onPressed: widget.onClose,
                  ),
                ],
              ),
            ),
          ),
          if (showCompactTabs || showMultiOutputPills)
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 10),
              child: Row(
                children: [
                  if (showCompactTabs)
                    for (final entry in tabs)
                      Padding(
                        padding: const EdgeInsets.only(right: 4),
                        child: ChoiceChip(
                          key: ValueKey('agent-canvas-tab-${entry.tab.name}'),
                          label: Text(entry.label),
                          showCheckmark: false,
                          selected: entry.tab == resolvedTab,
                          onSelected: (_) => widget.onSelectTab(entry.tab),
                        ),
                      ),
                  if (showMultiOutputPills) ...[
                    for (final item in docProposals)
                      AgentWorkspaceItemPill(
                        key: ValueKey('agent-canvas-proposal-${item['id']}'),
                        icon: LucideIcons.fileDiff,
                        label: '${item['summary'] ?? '变更审阅'}',
                        selected: identical(item, activeProposal),
                        onTap: () => widget.onReviewProposal(item),
                      ),
                    for (final item in view.outputs)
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
                  ],
                ],
              ),
            ),
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.fromLTRB(10, 0, 10, 4),
            child: Row(
              children: [
                if (canToggleSource)
                  AgentWorkspacePreviewMode(
                    label: '显示方式',
                    primary: '预览',
                    showSource: widget.asset.showSource,
                    compact: true,
                    onChanged: widget.asset.setShowSource,
                  ),
                if (view != null &&
                    articleSource != null &&
                    onWriteArticle != null) ...<Widget>[
                  AgentWorkspaceArticleMenu(
                    compact: true,
                    onSelect: (action) =>
                        onWriteArticle(action, view.task, articleSource),
                  ),
                  const SizedBox(width: 4),
                ],
                if (isOutput &&
                    activeItem != null &&
                    canSaveWorkspaceSkill(activeItem))
                  WorkspaceIconButton(
                    tooltip: '保存为技能',
                    icon: LucideIcons.bookmarkPlus,
                    size: 36,
                    iconSize: 14,
                    onPressed: _savingSkill
                        ? null
                        : () => unawaited(_saveSkill(activeItem)),
                  ),
                if (hasAsset && !hasOutputPath) ...<Widget>[
                  WorkspaceIconButton(
                    tooltip: widget.asset.copiedRecently ? '已复制' : '复制',
                    icon: widget.asset.copiedRecently
                        ? LucideIcons.check
                        : LucideIcons.copy,
                    color: widget.asset.copiedRecently ? kb.success : null,
                    size: 36,
                    iconSize: 14,
                    onPressed: widget.asset.loading
                        ? null
                        : () => widget.asset.copy(copyTarget),
                  ),
                  const SizedBox(width: 2),
                ],
                if (hasAsset) ...<Widget>[
                  WorkspaceIconButton(
                    tooltip: widget.asset.downloading ? '下载中…' : '下载',
                    busy: widget.asset.downloading,
                    icon: LucideIcons.download,
                    size: 36,
                    iconSize: 14,
                    onPressed: widget.asset.loading || widget.asset.downloading
                        ? null
                        : () => widget.asset.save(activeItem),
                  ),
                  const SizedBox(width: 2),
                ],
                if (hasOutputPath)
                  AgentWorkspaceOutputMenu(
                    hasText: widget.asset.text != null,
                    onModify: canModify
                        ? () => onModify(view.task, activeItem)
                        : null,
                    onCopy: () => unawaited(widget.asset.copy(outputPath)),
                    onRefresh: widget.onRefresh,
                  )
                else if (activeProposal == null)
                  WorkspaceIconButton(
                    tooltip: '刷新内容',
                    busy: widget.loading,
                    icon: LucideIcons.refreshCw,
                    size: 36,
                    iconSize: 14,
                    onPressed: widget.loading ? null : widget.onRefresh,
                  ),

                if (widget.asset.actionStatus case final status?)
                  Semantics(
                    liveRegion: true,
                    child: Text(
                      status,
                      style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
                    ),
                  ),
              ],
            ),
          ),
        ],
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
        size: 22,
        iconSize: 13,
        onPressed: _taskPopover.toggle,
      ),
    );
  }
}
