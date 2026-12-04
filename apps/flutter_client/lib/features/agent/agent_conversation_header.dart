// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../app/workspace_shell.dart';
import '../../platform/window_chrome.dart';
import '../../ui/core/ui_core.dart';
import 'agent_context_meter.dart';
import 'agent_protocol.dart';
import 'agent_ui_kit.dart';
import 'agent_workspace_data.dart';

class AgentConversationHeader extends StatefulWidget {
  const AgentConversationHeader({
    super.key,
    required this.snapshot,
    required this.conversations,
    required this.hideSidebar,
    required this.sidebarVisible,
    required this.unifiedSidebar,
    required this.heroEmpty,
    required this.workspaceOpen,
    required this.onToggleSidebar,
    required this.onToggleWorkspace,
    required this.onSelectConversation,
    required this.onCreateConversation,
    required this.onSettings,
    this.onRenameConversation,
    this.compacting = false,
    this.switching = false,
    this.hasPendingSubmission = false,
    this.onCompactConversation,
    this.onOpenHistory,
    this.onExpand,
    this.onClose,
  });

  final AgentSnapshot? snapshot;
  final List<Map<String, dynamic>> conversations;
  final bool hideSidebar,
      sidebarVisible,
      unifiedSidebar,
      heroEmpty,
      workspaceOpen,
      compacting,
      switching,
      hasPendingSubmission;
  final VoidCallback onToggleSidebar,
      onToggleWorkspace,
      onCreateConversation,
      onSettings;
  final ValueChanged<String> onSelectConversation;
  final VoidCallback? onExpand, onClose, onOpenHistory, onRenameConversation;
  final Future<Map<String, dynamic>?> Function({String? instruction})?
  onCompactConversation;

  @override
  State<AgentConversationHeader> createState() =>
      _AgentConversationHeaderState();
}

class _AgentConversationHeaderState extends State<AgentConversationHeader> {
  static const _topbarHeight = 44.0;

  final _companionConversationPopover = ShadPopoverController();

  @override
  void dispose() {
    _companionConversationPopover.dispose();
    super.dispose();
  }

  ({String label, String kindLabel, IconData icon, bool emphasize})?
  _canvasToggleMeta(List<Map<String, dynamic>> tasks) {
    var pendingReviews = 0;
    var totalReviews = 0;
    var deliverableCount = 0;
    var fileCount = 0;
    var hasSandbox = false;
    for (final task in tasks) {
      for (final proposal in agentList(task['proposals'])) {
        if (proposal['kind'] == 'document_create' ||
            proposal['kind'] == 'document_edit') {
          totalReviews++;
          if (proposal['status'] == 'pending') pendingReviews++;
        }
      }
      deliverableCount += agentList(task['workspaceOutputs'])
          .where(isWorkspaceDeliverable)
          .length;
      fileCount +=
          agentList(task['inputAssets']).length +
          agentList(task['sandboxCommands']).length;
      final sandbox = agentMap(task['sandbox']);
      if (sandbox.isNotEmpty && sandbox['status'] != 'not_started') {
        hasSandbox = true;
      }
    }
    if (pendingReviews > 0) {
      return (
        label: '审阅 · $pendingReviews',
        kindLabel: '变更审阅',
        icon: LucideIcons.fileDiff,
        emphasize: true,
      );
    }
    if (deliverableCount > 0) {
      return (
        label: '产物 · $deliverableCount',
        kindLabel: '产物预览',
        icon: LucideIcons.layers,
        emphasize: false,
      );
    }
    if (totalReviews > 0) {
      return (
        label: '审阅 · $totalReviews',
        kindLabel: '变更审阅',
        icon: LucideIcons.fileDiff,
        emphasize: false,
      );
    }
    if (fileCount > 0 || hasSandbox) {
      return (
        label: fileCount > 0 ? '文件 · $fileCount' : '文件',
        kindLabel: '文件与终端',
        icon: LucideIcons.folderOpen,
        emphasize: false,
      );
    }
    return null;
  }

  Widget _renameButton({double width = 28}) => SizedBox(
    width: width,
    child: WorkspaceIconButton(
      tooltip: '重命名对话',
      icon: LucideIcons.pencil,
      size: 28,
      iconSize: 14,
      onPressed: widget.onRenameConversation,
    ),
  );

  Widget _contextMeter({bool tight = false}) => AgentContextMeter(
    snapshot: widget.snapshot,
    compacting: widget.compacting,
    switching: widget.switching,
    hasPendingSubmission: widget.hasPendingSubmission,
    onCompact: widget.onCompactConversation,
    tight: tight,
  );

  Widget _buildCompanionHeader(BuildContext context) {
    final kb = context.kb;
    final currentTitle = '${widget.snapshot?.conversation['title'] ?? 'Agent'}';
    final openHistory = widget.onOpenHistory;
    final conversations = List<Map<String, dynamic>>.of(widget.conversations)
      ..sort(
        (a, b) =>
            '${b['updatedAt'] ?? ''}'.compareTo('${a['updatedAt'] ?? ''}'),
      );

    return LayoutBuilder(
      builder: (context, constraints) {
        final tight = constraints.maxWidth < 260;
        final actionSize = tight ? 24.0 : 28.0;
        final gap = tight ? 0.0 : 2.0;
        final popoverMaxWidth = (constraints.maxWidth - 20).clamp(196.0, 280.0);
        return Container(
          height: _topbarHeight,
          color: kb.paper,
          padding: EdgeInsets.symmetric(horizontal: tight ? 6 : 10),
          child: Row(
            children: <Widget>[
              Expanded(
                child: Align(
                  alignment: Alignment.centerLeft,
                  child: openHistory != null
                      ? SizedBox(
                          height: _topbarHeight,
                          child: _CompanionConversationTrigger(
                            key: const ValueKey(
                              'agent-companion-conversation-trigger',
                            ),
                            title: currentTitle,
                            tooltip: '会话历史',
                            onTap: openHistory,
                          ),
                        )
                      : ShadPopover(
                          controller: _companionConversationPopover,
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
                            constraints: BoxConstraints(
                              minWidth: 196,
                              maxWidth: popoverMaxWidth,
                              maxHeight: 288,
                            ),
                            child: Column(
                              mainAxisSize: MainAxisSize.min,
                              crossAxisAlignment: CrossAxisAlignment.stretch,
                              children: <Widget>[
                                if (conversations.isNotEmpty)
                                  Padding(
                                    padding: const EdgeInsets.fromLTRB(
                                      8,
                                      4,
                                      8,
                                      4,
                                    ),
                                    child: Text(
                                      '最近会话',
                                      style: kb.uiTextStyle(
                                        fontSize: 11,
                                        fontWeight: FontWeight.w600,
                                        color: kb.fgMuted,
                                      ),
                                    ),
                                  ),
                                if (conversations.isEmpty)
                                  Padding(
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 10,
                                      vertical: 8,
                                    ),
                                    child: Text(
                                      '暂无历史会话',
                                      style: kb.uiTextStyle(
                                        fontSize: 12,
                                        color: kb.fgFaint,
                                      ),
                                    ),
                                  )
                                else
                                  Flexible(
                                    child: ListView(
                                      shrinkWrap: true,
                                      children: <Widget>[
                                        for (final conv in conversations.take(
                                          20,
                                        ))
                                          AgentMenuOption(
                                            label:
                                                '${conv['title'] ?? '未命名会话'}',
                                            selected:
                                                conv['id'] ==
                                                widget
                                                    .snapshot
                                                    ?.conversation['id'],
                                            onTap: () {
                                              _companionConversationPopover
                                                  .hide();
                                              final id = conv['id'];
                                              if (id is String) {
                                                widget.onSelectConversation(id);
                                              }
                                            },
                                          ),
                                      ],
                                    ),
                                  ),
                                Divider(
                                  height: 8,
                                  thickness: 1,
                                  color: kb.line,
                                ),
                                _CompanionMenuAction(
                                  icon: LucideIcons.plus,
                                  label: '新对话',
                                  onTap: () {
                                    _companionConversationPopover.hide();
                                    widget.onCreateConversation();
                                  },
                                ),
                                _CompanionMenuAction(
                                  icon: LucideIcons.slidersHorizontal,
                                  label: 'Agent 设置',
                                  onTap: () {
                                    _companionConversationPopover.hide();
                                    widget.onSettings();
                                  },
                                ),
                              ],
                            ),
                          ),
                          child: _CompanionConversationTrigger(
                            key: const ValueKey(
                              'agent-companion-conversation-trigger',
                            ),
                            title: currentTitle,
                            onTap: _companionConversationPopover.toggle,
                          ),
                        ),
                ),
              ),
              if (widget.onRenameConversation != null)
                _renameButton(width: actionSize),
              SizedBox(width: tight ? 2 : 6),
              if (widget.snapshot != null) ...<Widget>[
                _contextMeter(tight: tight),
                SizedBox(width: gap),
              ],
              if (openHistory != null)
                WorkspaceIconButton(
                  tooltip: 'Agent 设置',
                  icon: LucideIcons.slidersHorizontal,
                  size: tight ? 26 : 32,
                  iconSize: 15,
                  onPressed: widget.onSettings,
                ),
              WorkspaceIconButton(
                tooltip: '展开为完整页',
                icon: LucideIcons.maximize2,
                size: actionSize,
                iconSize: 14,
                onPressed: widget.onExpand,
              ),
              SizedBox(width: gap),
              WorkspaceIconButton(
                tooltip: '新对话',
                icon: LucideIcons.squarePen,
                size: actionSize,
                iconSize: 14,
                onPressed: widget.onCreateConversation,
              ),
              SizedBox(width: gap),
              WorkspaceIconButton(
                tooltip: '关闭 Agent',
                icon: LucideIcons.x,
                size: actionSize,
                iconSize: 15,
                onPressed: widget.onClose,
              ),
            ],
          ),
        );
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    if (widget.onClose != null) {
      return _buildCompanionHeader(context);
    }
    final compact = isCompactViewport(context);
    final tasks = widget.snapshot?.tasks ?? const <Map<String, dynamic>>[];
    final canvasMeta = _canvasToggleMeta(tasks);
    final openHistory = widget.onOpenHistory;
    final sidebarCollapsed =
        WorkspaceSidebarChromeScope.isCollapsedOf(context) ||
        (widget.unifiedSidebar && widget.hideSidebar);
    final drawer = WorkspaceMobileDrawerScope.maybeOf(context);
    final hasCompactDrawer =
        drawer != null && drawer.isCompact && drawer.hasDrawer;

    return LayoutBuilder(
      builder: (context, constraints) {
        final tight = constraints.maxWidth < 220;
        final actionSize = compact ? 44.0 : (tight ? 24.0 : 28.0);
        final gap = tight ? 0.0 : 2.0;
        return Container(
          height: compact ? 52.0 : _topbarHeight,
          color: kb.paper,
          padding: EdgeInsets.symmetric(
            horizontal: tight ? 4 : (compact ? 6 : 10),
          ),
          child: Row(
            children: <Widget>[
              const WorkspaceMobileDrawerButton(),
              if (openHistory != null)
                WorkspaceIconButton(
                  tooltip: '会话历史',
                  icon: hasCompactDrawer
                      ? LucideIcons.history
                      : LucideIcons.panelLeftOpen,
                  size: compact ? 44 : (tight ? 30 : 34),
                  iconSize: tight ? 16 : 18,
                  onPressed: openHistory,
                )
              else if (sidebarCollapsed) ...<Widget>[
                const MacTrafficLightSpacer(),
                const SizedBox(width: 40),
              ] else if (!widget.hideSidebar &&
                  !widget.unifiedSidebar) ...<Widget>[
                WorkspaceIconButton(
                  tooltip: widget.sidebarVisible ? '隐藏会话' : '显示会话',
                  icon: widget.sidebarVisible
                      ? LucideIcons.panelLeftClose
                      : LucideIcons.panelLeftOpen,
                  size: actionSize,
                  iconSize: 16,
                  onPressed: widget.onToggleSidebar,
                ),
                SizedBox(width: tight ? 2 : 4),
              ],
              Expanded(
                child: WindowDragArea(
                  child: LayoutBuilder(
                    builder: (context, titleConstraints) => Row(
                      children: [
                        Flexible(
                          child: Padding(
                            padding: const EdgeInsets.symmetric(horizontal: 4),
                            child: Text(
                              '${widget.snapshot?.conversation['title'] ?? 'Agent'}',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: kb.uiTextStyle(
                                fontSize: compact ? 14.5 : 13.5,
                                fontWeight: FontWeight.w600,
                                color: widget.heroEmpty ? kb.fgMuted : kb.fg,
                              ),
                            ),
                          ),
                        ),
                        if (!compact && widget.onRenameConversation != null)
                          _renameButton(
                            width: titleConstraints.maxWidth
                                .clamp(0, actionSize)
                                .toDouble(),
                          ),
                      ],
                    ),
                  ),
                ),
              ),
              if (widget.snapshot != null) ...<Widget>[
                _contextMeter(tight: tight),
                SizedBox(width: gap),
              ],
              if (compact) ...<Widget>[
                if (canvasMeta != null) ...<Widget>[
                  _TopbarCanvasTogglePill(
                    key: const ValueKey('agent-canvas-toggle'),
                    icon: canvasMeta.icon,
                    label: canvasMeta.label,
                    tooltip: widget.workspaceOpen
                        ? '收起预览'
                        : '打开${canvasMeta.kindLabel}',
                    open: widget.workspaceOpen,
                    emphasize: canvasMeta.emphasize,
                    onTap: widget.onToggleWorkspace,
                  ),
                  SizedBox(width: gap),
                ],
                PopupMenuButton<String>(
                  key: const ValueKey('agent-mobile-header-overflow'),
                  tooltip: '更多操作',
                  constraints: const BoxConstraints(
                    minWidth: 44,
                    minHeight: 44,
                  ),
                  padding: EdgeInsets.zero,
                  icon: Icon(LucideIcons.ellipsis, size: 18, color: kb.fgMuted),
                  onSelected: (action) {
                    switch (action) {
                      case 'rename':
                        widget.onRenameConversation?.call();
                      case 'new':
                        widget.onCreateConversation();
                      case 'settings':
                        widget.onSettings();
                    }
                  },
                  itemBuilder: (_) => <PopupMenuEntry<String>>[
                    if (widget.onRenameConversation != null)
                      const PopupMenuItem<String>(
                        value: 'rename',
                        child: Text('重命名对话'),
                      ),
                    const PopupMenuItem<String>(
                      value: 'new',
                      child: Text('新对话'),
                    ),
                    const PopupMenuItem<String>(
                      value: 'settings',
                      child: Text('Agent 设置'),
                    ),
                  ],
                ),
              ] else ...<Widget>[
                WorkspaceIconButton(
                  tooltip: 'Agent 设置',
                  icon: LucideIcons.slidersHorizontal,
                  size: actionSize,
                  iconSize: 15,
                  onPressed: widget.onSettings,
                ),
                SizedBox(width: gap),
                WorkspaceIconButton(
                  tooltip: '新对话',
                  icon: LucideIcons.squarePen,
                  size: actionSize,
                  iconSize: 15,
                  onPressed: widget.onCreateConversation,
                ),
                if (canvasMeta != null) ...<Widget>[
                  SizedBox(width: tight ? 2 : 6),
                  _TopbarCanvasTogglePill(
                    key: const ValueKey('agent-canvas-toggle'),
                    icon: canvasMeta.icon,
                    label: canvasMeta.label,
                    tooltip: widget.workspaceOpen
                        ? '收起预览'
                        : '打开${canvasMeta.kindLabel}',
                    open: widget.workspaceOpen,
                    emphasize: canvasMeta.emphasize,
                    onTap: widget.onToggleWorkspace,
                  ),
                ],
              ],
            ],
          ),
        );
      },
    );
  }
}

class _TopbarCanvasTogglePill extends StatelessWidget {
  const _TopbarCanvasTogglePill({
    super.key,
    required this.icon,
    required this.label,
    required this.tooltip,
    required this.open,
    required this.emphasize,
    required this.onTap,
  });
  final IconData icon;
  final String label, tooltip;
  final bool open, emphasize;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final compact = isCompactViewport(context);
    return Semantics(
      selected: open,
      label: tooltip,
      child: Tooltip(
        message: tooltip,
        child: TextButton.icon(
          style: TextButton.styleFrom(
            foregroundColor: emphasize ? kb.accentFg : kb.fg,
            backgroundColor: open ? kb.subtle : null,
            padding: const EdgeInsets.symmetric(horizontal: 9),
            minimumSize: Size(compact ? 44 : 32, compact ? 44 : 32),
            shape: const StadiumBorder(),
          ),
          icon: Icon(icon, size: 15),
          label: Text(label),
          onPressed: onTap,
        ),
      ),
    );
  }
}

class _CompanionConversationTrigger extends StatelessWidget {
  const _CompanionConversationTrigger({
    super.key,
    required this.title,
    required this.onTap,
    this.tooltip = '切换会话',
  });
  final String title, tooltip;
  final VoidCallback onTap;
  @override
  Widget build(BuildContext context) => Tooltip(
    message: tooltip,
    child: TextButton(
      onPressed: onTap,
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Flexible(
            child: Text(title, maxLines: 1, overflow: TextOverflow.ellipsis),
          ),
          const SizedBox(width: 4),
          const Icon(LucideIcons.chevronDown, size: 14),
        ],
      ),
    ),
  );
}

class _CompanionMenuAction extends StatelessWidget {
  const _CompanionMenuAction({
    required this.icon,
    required this.label,
    required this.onTap,
  });
  final IconData icon;
  final String label;
  final VoidCallback onTap;
  @override
  Widget build(BuildContext context) => TextButton.icon(
    style: TextButton.styleFrom(
      alignment: Alignment.centerLeft,
      foregroundColor: context.kb.fg,
    ),
    onPressed: onTap,
    icon: Icon(icon, size: 15),
    label: Text(label),
  );
}
