import 'dart:async';

// Shares Flutter Material primitives with the workbench.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/workspace_shell.dart';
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
  });

  final List<Map<String, dynamic>> tasks;
  final String taskId;
  final AgentWorkspaceData? view;
  final AgentWorkspaceView projection;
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

  @override
  State<AgentWorkspaceHeader> createState() => _AgentWorkspaceHeaderState();
}

class _AgentWorkspaceHeaderState extends State<AgentWorkspaceHeader> {
  static const double _primaryHeaderHeight = 44;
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
    final activeItem = active.item;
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
        onModify != null && view != null && activeItem?['id'] is String;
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
                                  onTap: () =>
                                      widget.onReviewProposal(proposal),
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
                                  onTap: () => widget.onSelectOutput(
                                    item['id'] as String?,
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
                    showSource: widget.asset.showSource,
                    compact: true,
                    onChanged: widget.asset.setShowSource,
                  ),
                ],
                if (showCompactTabs) ...<Widget>[
                  const SizedBox(width: 6),
                  _HeaderTabPillGroup(
                    tabs: tabs,
                    selectedTab: resolvedTab,
                    compact: !showTabLabels,
                    onSelect: widget.onSelectTab,
                  ),
                ],
                const SizedBox(width: 8),
                if (widget.asset.actionStatus case final status?
                    when showInlineStatus) ...<Widget>[
                  Semantics(
                    liveRegion: true,
                    child: Text(
                      status,
                      style: kb.uiTextStyle(fontSize: 11.5, color: kb.fgMuted),
                    ),
                  ),
                  const SizedBox(width: 8),
                ] else if (widget.asset.actionStatus case final status?)
                  Semantics(
                    liveRegion: true,
                    label: status,
                    child: const SizedBox.shrink(),
                  ),
                if (view != null &&
                    articleSource != null &&
                    onWriteArticle != null) ...<Widget>[
                  AgentWorkspaceArticleMenu(
                    compact: !spacious,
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
                    size: 26,
                    iconSize: 14,
                    onPressed: _savingSkill
                        ? null
                        : () => unawaited(_saveSkill(activeItem)),
                  ),
                if (showCopyButton) ...<Widget>[
                  WorkspaceIconButton(
                    tooltip: widget.asset.copiedRecently ? '已复制' : '复制',
                    icon: widget.asset.copiedRecently
                        ? LucideIcons.check
                        : LucideIcons.copy,
                    color: widget.asset.copiedRecently ? kb.success : null,
                    size: 26,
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
                    icon: LucideIcons.download,
                    size: 26,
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
                        ? () => onModify(view.task, activeItem!)
                        : null,
                    onCopy: () => unawaited(widget.asset.copy(outputPath)),
                    onRefresh: widget.onRefresh,
                  )
                else if (activeProposal == null)
                  WorkspaceIconButton(
                    tooltip: '刷新内容',
                    icon: LucideIcons.refreshCw,
                    size: 26,
                    iconSize: 14,
                    onPressed: widget.loading ? null : widget.onRefresh,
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
                  onPressed: widget.onClose,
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
                selected: t['id'] == widget.taskId,
                onTap: () {
                  _taskPopover.hide();
                  final id = t['id'];
                  if (id is String) widget.onSelectTask(id);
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
