// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../app/workspace_shell.dart';
import '../../platform/window_chrome.dart';
import '../../ui/core/ui_core.dart';
import 'agent_mobile_conversation_header.dart';
import 'agent_mobile_layout.dart';
import 'agent_overview_hub.dart';
import 'agent_overview_summary.dart';
import 'agent_protocol.dart';
import 'agent_ui_kit.dart';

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
    required this.onSelectConversation,
    required this.onCreateConversation,
    required this.onSettings,
    this.overviewSummary,
    this.cachedWorkspaces = const <String, Map<String, dynamic>>{},
    this.approvalMode,
    this.schedulesCount = 0,
    this.activeSubagent,
    this.onOpenReview,
    this.onLocatePendingOther,
    this.onOpenOutputsOrFiles,
    this.onOpenTerminal,
    this.onOpenTrace,
    this.onOpenSubagent,
    this.onOpenSkills,
    this.onOpenConnections,
    this.onOpenSchedules,
    this.onCloseWorkspace,
    this.overviewDockedMode = false,
    this.overviewDockedOpen = false,
    this.onToggleOverviewRail,
    this.onRenameConversation,
    this.compacting = false,
    this.autoCompacting = false,
    this.switching = false,
    this.loadingConversationId,
    this.hasPendingSubmission = false,
    this.onCompactConversation,
    this.onOpenHistory,
    this.onBackToHome,
    this.onExpand,
    this.onClose,
  });

  final AgentSnapshot? snapshot;
  final List<Map<String, dynamic>> conversations;
  final bool hideSidebar, sidebarVisible, unifiedSidebar, heroEmpty,
      workspaceOpen, compacting, autoCompacting, switching, hasPendingSubmission;
  final VoidCallback onToggleSidebar, onCreateConversation, onSettings;
  final ValueChanged<String> onSelectConversation;
  final AgentOverviewSummary? overviewSummary;
  final Map<String, Map<String, dynamic>> cachedWorkspaces;
  final String? approvalMode, loadingConversationId;
  final int schedulesCount;
  final ({String taskId, String childId})? activeSubagent;
  final void Function(String taskId, String proposalId)? onOpenReview;
  final void Function(String taskId, String proposalId)? onLocatePendingOther;
  final void Function(String taskId, {required bool openOutputs})?
  onOpenOutputsOrFiles;
  final ValueChanged<String>? onOpenTerminal;
  final ValueChanged<String>? onOpenTrace;
  final void Function(String taskId, String childId)? onOpenSubagent;
  final VoidCallback? onOpenSkills,
      onOpenConnections,
      onOpenSchedules,
      onCloseWorkspace,
      onToggleOverviewRail;
  final bool overviewDockedMode, overviewDockedOpen;
  final VoidCallback? onExpand,
      onClose,
      onOpenHistory,
      onBackToHome,
      onRenameConversation;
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

  AgentOverviewSummary _resolveOverviewSummary() {
    if (widget.overviewSummary case final explicit?) {
      return explicit;
    }
    final tasks = widget.snapshot?.tasks ?? const <Map<String, dynamic>>[];
    return AgentOverviewSummary.fromTasks(
      tasks,
      cachedWorkspaces: widget.cachedWorkspaces,
      approvalMode:
          widget.approvalMode ??
          widget.snapshot?.conversation['approvalMode'] as String?,
      schedulesCount: widget.schedulesCount,
    );
  }

  Widget _buildOverviewHub(
    AgentOverviewSummary summary, {
    required bool companion,
    required bool iconOnly,
    required bool narrowBadge,
  }) => AgentOverviewHub(
    summary: summary,
    workspaceOpen: widget.workspaceOpen,
    avoidBackdropBlur: widget.workspaceOpen || companion,
    companion: companion,
    iconOnly: iconOnly,
    narrowBadge: narrowBadge,
    dockedMode: !companion && widget.overviewDockedMode,
    dockedOpen: !companion && widget.overviewDockedOpen,
    onToggleDocked: companion ? null : widget.onToggleOverviewRail,
    activeSubagent: widget.activeSubagent,
    onOpenReview: widget.onOpenReview ?? (_, _) {},
    onLocatePendingOther: widget.onLocatePendingOther,
    onOpenOutputsOrFiles:
        widget.onOpenOutputsOrFiles ?? (_, {required bool openOutputs}) {},
    onOpenTerminal: widget.onOpenTerminal ?? (_) {},
    onOpenTrace: widget.onOpenTrace ?? (_) {},
    onOpenSubagent: widget.onOpenSubagent ?? (_, _) {},
    onOpenSkills: widget.onOpenSkills ?? widget.onSettings,
    onOpenConnections: widget.onOpenConnections ?? widget.onSettings,
    onOpenSchedules: widget.onOpenSchedules ?? () {},
    onOpenSettings: widget.onSettings,
    onCloseWorkspace: widget.onCloseWorkspace,
  );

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

  String get _displayTitle {
    final loadingId = widget.loadingConversationId;
    if (loadingId != null) {
      for (final item in widget.conversations) {
        if (item['id'] == loadingId) {
          final title = '${item['title'] ?? ''}'.trim();
          if (title.isNotEmpty) return title;
        }
      }
    }
    return '${widget.snapshot?.conversation['title'] ?? 'Agent'}';
  }

  Widget _buildCompanionHeader(BuildContext context) {
    final kb = context.kb;
    final currentTitle = _displayTitle;
    final openHistory = widget.onOpenHistory;
    final summary = _resolveOverviewSummary();
    final conversations = List<Map<String, dynamic>>.of(widget.conversations)
      ..sort(
        (a, b) =>
            '${b['updatedAt'] ?? ''}'.compareTo('${a['updatedAt'] ?? ''}'),
      );

    return LayoutBuilder(
      builder: (context, constraints) {
        final tight = constraints.maxWidth < 260;
        final iconOnlyOverview = constraints.maxWidth < 300;
        final actionSize = tight ? 24.0 : 28.0;
        final gap = tight ? 0.0 : 2.0;
        final popoverMaxWidth = (constraints.maxWidth - 20).clamp(196.0, 280.0);
        return Container(
          height: _topbarHeight,
          color: Colors.transparent,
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
                          padding: const EdgeInsets.all(6),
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
                                  thickness: 0.5,
                                  color: kb.hairline,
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
              if (summary.activeTaskCount > 0) ...<Widget>[
                _buildOverviewHub(
                  summary,
                  companion: true,
                  iconOnly: iconOnlyOverview,
                  narrowBadge: true,
                ),
                SizedBox(width: gap),
              ] else if (openHistory != null)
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
    final compactMobile = agentIsCompactMobile(context);
    final foldableWide = agentIsFoldableWide(context);
    final summary = _resolveOverviewSummary();
    if (compactMobile) {
      final hasActivity =
          summary.totalPendingCount > 0 || summary.runningActivityCount > 0;
      return AgentMobileConversationHeader(
        snapshot: widget.snapshot,
        summary: summary,
        overviewHub: _buildOverviewHub(
          summary,
          companion: false,
          iconOnly: !hasActivity,
          narrowBadge: true,
        ),
        onBackToHome: widget.onBackToHome ?? widget.onCreateConversation,
        onCreateConversation: widget.onCreateConversation,
        onOpenHistory: widget.onOpenHistory,
        onRenameConversation: widget.onRenameConversation,
        onCompactConversation: widget.onCompactConversation,
        compacting: widget.compacting,
        autoCompacting: widget.autoCompacting,
        switching: widget.switching,
        hasPendingSubmission: widget.hasPendingSubmission,
      );
    }
    if (foldableWide) {
      final hasActivity =
          summary.totalPendingCount > 0 || summary.runningActivityCount > 0;
      return AgentFoldableConversationHeader(
        snapshot: widget.snapshot,
        sidebarVisible: widget.sidebarVisible,
        overviewHub: _buildOverviewHub(
          summary,
          companion: false,
          iconOnly: !hasActivity,
          narrowBadge: true,
        ),
        onToggleSidebar: widget.onToggleSidebar,
        onCreateConversation: widget.onCreateConversation,
        onRenameConversation: widget.onRenameConversation,
      );
    }
    final compact = isCompactViewport(context);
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
          height: compact ? 52.0 : _topbarHeight + 4,
          color: Colors.transparent,
          padding: EdgeInsets.symmetric(
            horizontal: tight ? 4 : (compact ? 10 : 14),
          ),
          child: Row(
            children: <Widget>[
              const WorkspaceMobileDrawerButton(),
              if (openHistory != null && !hasCompactDrawer)
                WorkspaceIconButton(
                  tooltip: '会话历史',
                  icon: LucideIcons.panelLeftOpen,
                  size: compact ? 40 : (tight ? 30 : 34),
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
                              _displayTitle,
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
              if (compact) ...<Widget>[
                _buildOverviewHub(
                  summary,
                  companion: false,
                  iconOnly: false,
                  narrowBadge: true,
                ),
                SizedBox(width: gap),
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
                    }
                  },
                  itemBuilder: (menuContext) => <PopupMenuEntry<String>>[
                    if (widget.onRenameConversation != null)
                      kbPopupMenuItem<String>(
                        menuContext,
                        value: 'rename',
                        icon: LucideIcons.pencil,
                        label: '重命名对话',
                      ),
                    kbPopupMenuItem<String>(
                      menuContext,
                      value: 'new',
                      icon: LucideIcons.squarePen,
                      label: '新对话',
                    ),
                  ],
                ),
              ] else
                AnimatedSwitcher(
                  duration: KbMotion.crossFadeOf(context),
                  switchInCurve: KbMotion.curve,
                  switchOutCurve: KbMotion.curve,
                  child: (widget.overviewDockedMode && widget.overviewDockedOpen)
                      ? const SizedBox.shrink(key: ValueKey('agent-overview-hidden'))
                      : KeyedSubtree(
                          key: const ValueKey('agent-overview-visible'),
                          child: _buildOverviewHub(
                            summary,
                            companion: false,
                            iconOnly: tight,
                            narrowBadge: constraints.maxWidth < 460,
                          ),
                        ),
                ),
            ],
          ),
        );
      },
    );
  }
}

class _CompanionConversationTrigger extends StatelessWidget {
  const _CompanionConversationTrigger({super.key, required this.title, required this.onTap, this.tooltip = '切换会话'});
  final String title, tooltip;
  final VoidCallback onTap;
  @override
  Widget build(BuildContext context) => Tooltip(
    message: tooltip,
    child: TextButton(
      onPressed: onTap,
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        Flexible(child: Text(title, maxLines: 1, overflow: TextOverflow.ellipsis)),
        const SizedBox(width: 4),
        const Icon(LucideIcons.chevronDown, size: 14),
      ]),
    ),
  );
}

class _CompanionMenuAction extends StatelessWidget {
  const _CompanionMenuAction({required this.icon, required this.label, required this.onTap});
  final IconData icon;
  final String label;
  final VoidCallback onTap;
  @override
  Widget build(BuildContext context) => TextButton.icon(
    style: TextButton.styleFrom(alignment: Alignment.centerLeft, foregroundColor: context.kb.fg),
    onPressed: onTap,
    icon: Icon(icon, size: 15),
    label: Text(label),
  );
}
