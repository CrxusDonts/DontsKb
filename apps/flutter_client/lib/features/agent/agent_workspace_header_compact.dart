// Shares Flutter Material primitives with the workbench.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_delegated_tasks.dart';
import 'agent_workspace_article_flow.dart';
import 'agent_workspace_asset.dart';
import 'agent_workspace_data.dart';
import 'agent_workspace_header_widgets.dart';
import 'agent_workspace_selection.dart';
import 'agent_workspace_text.dart';

class AgentWorkspaceCompactHeader extends StatelessWidget {
  const AgentWorkspaceCompactHeader({
    super.key,
    required this.tasks,
    required this.taskId,
    required this.view,
    required this.tabs,
    required this.docProposals,
    required this.title,
    required this.activeItem,
    required this.activeProposal,
    required this.activeDelegated,
    required this.isSubagentsTab,
    required this.isOutput,
    required this.canToggleSource,
    required this.hasAsset,
    required this.hasOutputPath,
    required this.articleSource,
    required this.canModify,
    required this.canSaveSkill,
    required this.savingSkill,
    required this.copyTarget,
    required this.asset,
    required this.loading,
    required this.approvalMode,
    required this.articleActionBusy,
    required this.onSelectTask,
    required this.onSelectTab,
    required this.onSelectOutput,
    required this.onSelectDelegatedTask,
    required this.onLocateTask,
    required this.onReviewProposal,
    required this.onWriteArticle,
    required this.onModifyOutput,
    required this.onSaveSkill,
    required this.onRefresh,
    required this.onClose,
  });

  final List<Map<String, dynamic>> tasks;
  final String taskId;
  final AgentWorkspaceData? view;
  final List<({AgentWorkspaceTab tab, String label, int count})> tabs;
  final List<Map<String, dynamic>> docProposals;
  final String title;
  final Map<String, dynamic>? activeItem;
  final Map<String, dynamic>? activeProposal;
  final Map<String, dynamic>? activeDelegated;
  final bool isSubagentsTab;
  final bool isOutput;
  final bool canToggleSource;
  final bool hasAsset;
  final bool hasOutputPath;
  final AgentWorkspaceArticleSource? articleSource;
  final bool canModify;
  final bool canSaveSkill;
  final bool savingSkill;
  final String copyTarget;
  final AgentWorkspaceAsset asset;
  final bool loading;
  final String approvalMode;
  final bool articleActionBusy;
  final ValueChanged<String> onSelectTask;
  final ValueChanged<AgentWorkspaceTab> onSelectTab;
  final ValueChanged<String?> onSelectOutput;
  final ValueChanged<String>? onSelectDelegatedTask;
  final VoidCallback? onLocateTask;
  final ValueChanged<Map<String, dynamic>> onReviewProposal;
  final void Function(
    AgentWorkspaceArticleAction action,
    Map<String, dynamic> task,
    AgentWorkspaceArticleSource source,
  )?
  onWriteArticle;
  final void Function(Map<String, dynamic> task, Map<String, dynamic> output)?
  onModifyOutput;
  final ValueChanged<Map<String, dynamic>> onSaveSkill;
  final VoidCallback onRefresh;
  final VoidCallback onClose;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final bypass = approvalMode == 'bypass';
    final delegatedList =
        view?.delegatedTasks ?? const <Map<String, dynamic>>[];
    final activeDelegatedIndex = activeDelegated == null
        ? -1
        : delegatedList.indexWhere(
            (item) => item['id'] == activeDelegated!['id'],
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
          select: () => onSelectTab(entry.tab),
        ),
      for (final item in docProposals)
        (
          key: 'agent-canvas-proposal-${item['id']}',
          label: '${item['summary'] ?? '变更审阅'}',
          select: () => onReviewProposal(item),
        ),
      for (final item in view?.outputs ?? const <Map<String, dynamic>>[])
        (
          key: 'agent-canvas-output-${item['id']}',
          label:
              '${item['fileName'] ?? '产物'}${item['version'] is int ? ' · v${item['version']}' : ''}',
          select: () => onSelectOutput(item['id'] as String?),
        ),
    ];
    final currentView = view;
    final currentItem = activeItem;
    final currentArticleSource = articleSource;
    final actions = <({String label, VoidCallback? select})>[
      if (currentArticleSource != null &&
          onWriteArticle != null &&
          currentView != null)
        for (final action in AgentWorkspaceArticleAction.values)
          (
            label: action == AgentWorkspaceArticleAction.create
                ? (bypass ? '生成新文章（自动写入）' : '生成新文章')
                : (bypass ? '插入到已有文章…（自动写入）' : '插入到已有文章…'),
            select: articleActionBusy
                ? null
                : () => onWriteArticle!(
                    action,
                    currentView.task,
                    currentArticleSource,
                  ),
          ),
      if (canSaveSkill && currentItem != null)
        (
          label: '保存为技能',
          select: savingSkill ? null : () => onSaveSkill(currentItem),
        ),
      if (hasOutputPath &&
          canModify &&
          onModifyOutput != null &&
          currentView != null &&
          currentItem != null)
        (
          label: '基于此版本继续修改',
          select: () => onModifyOutput!(currentView.task, currentItem),
        ),
      if (hasOutputPath || hasAsset)
        (
          label: asset.text != null ? '复制文本内容' : '复制工作区路径',
          select: asset.loading ? null : () => asset.copy(copyTarget),
        ),
      if (hasAsset && currentItem != null)
        (
          label: '下载',
          select: asset.loading || asset.downloading
              ? null
              : () => asset.save(currentItem),
        ),
      if (activeProposal == null && !isSubagentsTab)
        (label: '刷新内容', select: loading ? null : onRefresh),
      if (isSubagentsTab && onLocateTask != null)
        (label: '定位到对话', select: onLocateTask),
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
                onPressed: onClose,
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
                      AgentWorkspaceSubagentStatusIcon(
                        status: activeDelegated!['status'],
                      ),
                    ],
                  ],
                ),
              ),
              if (isSubagentsTab &&
                  delegatedList.length > 1 &&
                  activeDelegatedIndex >= 0 &&
                  onSelectDelegatedTask != null)
                PopupMenuButton<String>(
                  key: const ValueKey('agent-subagent-compact-switcher'),
                  tooltip: '切换子任务',
                  onSelected: onSelectDelegatedTask,
                  itemBuilder: (menuContext) => [
                    for (final (index, item) in delegatedList.indexed)
                      kbPopupMenuItem<String>(
                        menuContext,
                        value: '${item['id']}',
                        label: '${index + 1}. ${agentDelegatedRoleLabel(item)}',
                        selected: item['id'] == activeDelegated?['id'],
                        trailing: AgentWorkspaceSubagentStatusIcon(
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
                AgentWorkspaceProposalStatusPill(
                  status: activeProposal!['status'],
                ),
              ] else if (isOutput && currentItem?['version'] is int)
                Text(
                  'v${currentItem!['version']}',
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
                          value: () => onSelectTask(task['id'] as String),
                          label: '${task['goal'] ?? '任务'}',
                          selected: task['id'] == taskId,
                          maxLines: 2,
                        ),
                    ],
                  ],
                ),
            ],
          ),
          if (isSubagentsTab &&
              delegatedList.length > 1 &&
              onSelectDelegatedTask != null)
            AgentWorkspaceSubagentBatchStrip(
              tasks: delegatedList,
              activeId: activeDelegated?['id'] as String?,
              onSelect: onSelectDelegatedTask!,
            ),
          if (canToggleSource || sections.length > 1)
            Row(
              children: [
                if (canToggleSource)
                  AgentWorkspacePreviewMode(
                    label: '显示方式',
                    primary: '预览',
                    showSource: asset.showSource,
                    compact: true,
                    onChanged: asset.setShowSource,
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
          if (asset.actionStatus case final status?)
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
}
