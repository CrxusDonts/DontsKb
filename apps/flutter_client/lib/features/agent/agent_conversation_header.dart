// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/workspace_shell.dart';
import '../../platform/window_chrome.dart';
import '../../ui/core/ui_core.dart';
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
      workspaceOpen;
  final VoidCallback onToggleSidebar,
      onToggleWorkspace,
      onCreateConversation,
      onSettings;
  final ValueChanged<String> onSelectConversation;
  final VoidCallback? onExpand, onClose, onOpenHistory, onRenameConversation;

  @override
  State<AgentConversationHeader> createState() =>
      _AgentConversationHeaderState();
}

class _AgentConversationHeaderState extends State<AgentConversationHeader> {
  static const _topbarHeight = 44.0;

  final _usagePopover = ShadPopoverController();
  final _companionConversationPopover = ShadPopoverController();

  @override
  void dispose() {
    _usagePopover.dispose();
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
        final popoverMaxWidth = (constraints.maxWidth - 20).clamp(196.0, 280.0);
        return Container(
          height: _topbarHeight,
          color: kb.paper,
          padding: const EdgeInsets.symmetric(horizontal: 10),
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
              if (widget.onRenameConversation != null) _renameButton(),
              const SizedBox(width: 6),
              if (openHistory != null)
                WorkspaceIconButton(
                  tooltip: 'Agent 设置',
                  icon: LucideIcons.slidersHorizontal,
                  size: 32,
                  iconSize: 15,
                  onPressed: widget.onSettings,
                ),
              WorkspaceIconButton(
                tooltip: '展开为完整页',
                icon: LucideIcons.maximize2,
                size: 28,
                iconSize: 14,
                onPressed: widget.onExpand,
              ),
              const SizedBox(width: 2),
              WorkspaceIconButton(
                tooltip: '新对话',
                icon: LucideIcons.squarePen,
                size: 28,
                iconSize: 14,
                onPressed: widget.onCreateConversation,
              ),
              const SizedBox(width: 2),
              WorkspaceIconButton(
                tooltip: '关闭 Agent',
                icon: LucideIcons.x,
                size: 28,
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
    final tasks = widget.snapshot?.tasks ?? const <Map<String, dynamic>>[];
    final canvasMeta = _canvasToggleMeta(tasks);
    final openHistory = widget.onOpenHistory;

    return Container(
      height: _topbarHeight,
      color: kb.paper,
      padding: const EdgeInsets.symmetric(horizontal: 10),
      child: Row(
        children: <Widget>[
          if (openHistory != null)
            WorkspaceIconButton(
              tooltip: '会话历史',
              icon: LucideIcons.panelLeftOpen,
              size: 44,
              iconSize: 19,
              onPressed: openHistory,
            )
          else if (widget.unifiedSidebar && widget.hideSidebar) ...<Widget>[
            const MacTrafficLightSpacer(),
            const SizedBox(width: 40),
          ] else if (!widget.hideSidebar && !widget.unifiedSidebar) ...<Widget>[
            WorkspaceIconButton(
              tooltip: widget.sidebarVisible ? '隐藏会话' : '显示会话',
              icon: widget.sidebarVisible
                  ? LucideIcons.panelLeftClose
                  : LucideIcons.panelLeftOpen,
              size: 28,
              iconSize: 16,
              onPressed: widget.onToggleSidebar,
            ),
            const SizedBox(width: 4),
          ],
          Expanded(
            child: WindowDragArea(
              child: LayoutBuilder(
                builder: (context, constraints) => Row(
                  children: [
                    Flexible(
                      child: Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 4),
                        child: Text(
                          '${widget.snapshot?.conversation['title'] ?? 'Agent'}',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: kb.uiTextStyle(
                            fontSize: 13.5,
                            fontWeight: FontWeight.w600,
                            color: widget.heroEmpty ? kb.fgMuted : kb.fg,
                          ),
                        ),
                      ),
                    ),
                    if (widget.onRenameConversation != null)
                      _renameButton(
                        width: constraints.maxWidth.clamp(0, 28).toDouble(),
                      ),
                  ],
                ),
              ),
            ),
          ),
          if (tasks.isNotEmpty) ...<Widget>[
            _sessionUsageButton(context, tasks),
            const SizedBox(width: 2),
          ],
          WorkspaceIconButton(
            tooltip: 'Agent 设置',
            icon: LucideIcons.slidersHorizontal,
            size: 28,
            iconSize: 15,
            onPressed: widget.onSettings,
          ),
          const SizedBox(width: 2),
          WorkspaceIconButton(
            tooltip: '新对话',
            icon: LucideIcons.squarePen,
            size: 28,
            iconSize: 15,
            onPressed: widget.onCreateConversation,
          ),
          if (canvasMeta != null) ...<Widget>[
            const SizedBox(width: 6),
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
      ),
    );
  }

  Widget _sessionUsageButton(
    BuildContext context,
    List<Map<String, dynamic>> tasks,
  ) {
    final kb = context.kb;
    var toolCalls = 0;
    var proposals = 0;
    var materials = 0;
    for (final task in tasks) {
      if (task['toolCalls'] case final int count) toolCalls += count;
      proposals += agentList(task['proposals']).length;
      materials += agentList(task['materials']).length;
    }
    return ShadPopover(
      controller: _usagePopover,
      padding: const EdgeInsets.all(12),
      decoration: ShadDecoration(
        color: kb.surface,
        shadows: kb.shadowOverlay,
        border: ShadBorder.all(
          radius: kb.borderRadiusCard,
          color: Colors.transparent,
          width: 0,
        ),
      ),
      popover: (_) => SizedBox(
        width: 210,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            Text(
              '当前会话统计',
              style: kb.uiTextStyle(
                fontSize: 12,
                fontWeight: FontWeight.w600,
                color: kb.fg,
              ),
            ),
            const SizedBox(height: 8),
            _usageRow(kb, LucideIcons.listChecks, '任务数', '${tasks.length}'),
            _usageRow(kb, LucideIcons.wrench, '工具调用', '$toolCalls'),
            _usageRow(kb, LucideIcons.fileDiff, '提案数', '$proposals'),
            _usageRow(kb, LucideIcons.bookOpen, '参考材料', '$materials'),
          ],
        ),
      ),
      child: WorkspaceIconButton(
        tooltip: '会话用量',
        icon: LucideIcons.info,
        size: 28,
        iconSize: 15,
        onPressed: _usagePopover.toggle,
      ),
    );
  }

  Widget _usageRow(KbTokens kb, IconData icon, String label, String value) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 2),
      child: Row(
        children: <Widget>[
          Icon(icon, size: 13, color: kb.fgMuted),
          const SizedBox(width: 6),
          Expanded(
            child: Text(
              label,
              style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
            ),
          ),
          Text(
            value,
            style: kb.monoTextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w500,
              color: kb.fg,
            ),
          ),
        ],
      ),
    );
  }
}

class _TopbarCanvasTogglePill extends StatefulWidget {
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
  final String label;
  final String tooltip;
  final bool open;
  final bool emphasize;
  final VoidCallback onTap;

  @override
  State<_TopbarCanvasTogglePill> createState() =>
      _TopbarCanvasTogglePillState();
}

class _TopbarCanvasTogglePillState extends State<_TopbarCanvasTogglePill> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final active = widget.open || widget.emphasize;
    final bg = widget.open
        ? kb.surface
        : widget.emphasize
        ? (_hovered ? kb.accentSoft : kb.accentSoft.withValues(alpha: 0.82))
        : _hovered
        ? kb.hover
        : kb.subtle;
    final iconColor = widget.emphasize
        ? kb.accent
        : widget.open
        ? kb.fg
        : kb.fgMuted;
    final textColor = widget.emphasize ? kb.accentFg : kb.fg;

    return Tooltip(
      message: widget.tooltip,
      child: Semantics(
        button: true,
        selected: widget.open,
        label: widget.tooltip,
        child: MouseRegion(
          cursor: SystemMouseCursors.click,
          onEnter: (_) => setState(() => _hovered = true),
          onExit: (_) => setState(() => _hovered = false),
          child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTap: widget.onTap,
            child: AnimatedContainer(
              duration: KbMotion.fastOf(context),
              curve: KbMotion.curve,
              height: 28,
              padding: const EdgeInsets.symmetric(horizontal: 10),
              decoration: BoxDecoration(
                color: bg,
                borderRadius: BorderRadius.circular(999),
                boxShadow: widget.open ? kb.shadowCard : null,
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  if (widget.emphasize && !widget.open) ...<Widget>[
                    KbBreathingDot(color: kb.accent, size: 6),
                    const SizedBox(width: 6),
                  ] else ...<Widget>[
                    Icon(widget.icon, size: 13.5, color: iconColor),
                    const SizedBox(width: 5),
                  ],
                  Text(
                    widget.label,
                    style: kb.uiTextStyle(
                      fontSize: 12,
                      fontWeight: active ? FontWeight.w600 : FontWeight.w500,
                      color: textColor,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _CompanionConversationTrigger extends StatefulWidget {
  const _CompanionConversationTrigger({
    super.key,
    required this.title,
    required this.onTap,
    this.tooltip = '切换会话',
  });

  final String title;
  final String tooltip;
  final VoidCallback onTap;

  @override
  State<_CompanionConversationTrigger> createState() =>
      _CompanionConversationTriggerState();
}

class _CompanionConversationTriggerState
    extends State<_CompanionConversationTrigger> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Tooltip(
      message: widget.tooltip,
      child: MouseRegion(
        cursor: SystemMouseCursors.click,
        onEnter: (_) => setState(() => _hovered = true),
        onExit: (_) => setState(() => _hovered = false),
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: widget.onTap,
          child: AnimatedContainer(
            duration: KbMotion.fastOf(context),
            curve: KbMotion.curve,
            padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 5),
            decoration: BoxDecoration(
              color: _hovered ? kb.hover : Colors.transparent,
              borderRadius: kb.borderRadiusMenuItem,
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                Icon(LucideIcons.sparkles, size: 13.5, color: kb.accent),
                const SizedBox(width: 6),
                Flexible(
                  child: Text(
                    widget.title,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: kb.uiTextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w600,
                      color: kb.fg,
                    ),
                  ),
                ),
                const SizedBox(width: 4),
                Icon(LucideIcons.chevronDown, size: 13, color: kb.fgMuted),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _CompanionMenuAction extends StatefulWidget {
  const _CompanionMenuAction({
    required this.icon,
    required this.label,
    required this.onTap,
  });

  final IconData icon;
  final String label;
  final VoidCallback onTap;

  @override
  State<_CompanionMenuAction> createState() => _CompanionMenuActionState();
}

class _CompanionMenuActionState extends State<_CompanionMenuAction> {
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
            color: _hovered ? kb.hover : Colors.transparent,
            borderRadius: kb.borderRadiusMenuItem,
          ),
          child: Row(
            children: <Widget>[
              Icon(widget.icon, size: 13.5, color: kb.fgMuted),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  widget.label,
                  style: kb.uiTextStyle(fontSize: 12.5, color: kb.fg),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
