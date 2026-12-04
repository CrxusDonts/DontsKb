// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../app/workspace_shell.dart';
import '../../platform/window_chrome.dart';
import '../../ui/core/ui_core.dart';
import 'agent_draft_start.dart';
import 'agent_protocol.dart';

class AgentHome extends StatelessWidget {
  const AgentHome({
    super.key,
    required this.conversations,
    this.loading = false,
    required this.onSchedules,
    required this.onSettings,
    required this.onConversation,
    required this.onHistory,
    this.onNewConversation,
    this.onFillPrompt,
    this.composer,
    this.starterPills,
  });

  final List<Map<String, dynamic>> conversations;
  final bool loading;
  final VoidCallback onSchedules, onSettings, onHistory;
  final VoidCallback? onNewConversation;
  final ValueChanged<String> onConversation;
  final ValueChanged<String>? onFillPrompt;
  final Widget? composer;
  final Widget? starterPills;

  static List<Map<String, dynamic>> _prioritizedConversations(
    List<Map<String, dynamic>> conversations, {
    required int limit,
  }) {
    final sorted = List<Map<String, dynamic>>.of(conversations)
      ..sort((a, b) {
        final aAttention = agentList(a['attention']);
        final bAttention = agentList(b['attention']);
        final aApproval = aAttention.any((item) => item['kind'] == 'approval');
        final bApproval = bAttention.any((item) => item['kind'] == 'approval');
        if (aApproval != bApproval) return aApproval ? -1 : 1;
        if (aAttention.isNotEmpty != bAttention.isNotEmpty) {
          return aAttention.isNotEmpty ? -1 : 1;
        }
        return '${b['updatedAt'] ?? ''}'.compareTo('${a['updatedAt'] ?? ''}');
      });
    return sorted.take(limit).toList(growable: false);
  }

  @override
  Widget build(BuildContext context) {
    final compact = isCompactViewport(context);
    return compact ? _buildMobile(context) : _buildDesktop(context);
  }

  Widget _buildDesktop(BuildContext context) {
    final kb = context.kb;
    final sidebarCollapsed = WorkspaceSidebarChromeScope.isCollapsedOf(context);
    final quickResume = _prioritizedConversations(conversations, limit: 2);
    final pills =
        starterPills ??
        AgentDraftStart(
          showHeading: false,
          centered: true,
          fill: onFillPrompt ?? (_) {},
        );

    return Material(
      color: kb.paper,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          WindowDragArea(
            child: Container(
              height: kMacTitlebarHeight,
              padding: const EdgeInsets.symmetric(horizontal: 14),
              decoration: BoxDecoration(
                color: kb.paper,
                border: Border(
                  bottom: BorderSide(color: kb.line.withValues(alpha: 0.55)),
                ),
              ),
              child: Row(
                children: <Widget>[
                  if (sidebarCollapsed) ...const <Widget>[
                    MacTrafficLightSpacer(),
                    SizedBox(width: 40),
                  ],
                  Expanded(
                    child: Text(
                      '新对话',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: kb.uiTextStyle(
                        fontSize: 13.5,
                        fontWeight: FontWeight.w500,
                        color: kb.fg,
                      ),
                    ),
                  ),
                  WorkspaceIconButton(
                    tooltip: '定时任务',
                    icon: LucideIcons.calendarClock,
                    size: 28,
                    iconSize: 15,
                    onPressed: onSchedules,
                  ),
                  const SizedBox(width: 2),
                  WorkspaceIconButton(
                    tooltip: 'Agent 设置',
                    icon: LucideIcons.slidersHorizontal,
                    size: 28,
                    iconSize: 15,
                    onPressed: onSettings,
                  ),
                ],
              ),
            ),
          ),
          Expanded(
            child: LayoutBuilder(
              builder: (context, constraints) => SingleChildScrollView(
                padding: const EdgeInsets.symmetric(
                  horizontal: 20,
                  vertical: 28,
                ),
                child: ConstrainedBox(
                  constraints: BoxConstraints(
                    minHeight: (constraints.maxHeight - 56).clamp(
                      0.0,
                      double.infinity,
                    ),
                  ),
                  child: Center(
                    child: ConstrainedBox(
                      constraints: const BoxConstraints(maxWidth: 680),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: <Widget>[
                          Semantics(
                            container: true,
                            header: true,
                            headingLevel: 1,
                            child: Text(
                              '有什么可以帮你？',
                              textAlign: TextAlign.center,
                              style: kb.serifTextStyle(
                                fontSize: 28,
                                fontWeight: FontWeight.w600,
                                height: 1.25,
                                color: kb.fg,
                              ),
                            ),
                          ),
                          const SizedBox(height: 16),
                          pills,
                          if (composer != null) ...<Widget>[
                            const SizedBox(height: 16),
                            composer!,
                          ],
                          if (quickResume.isNotEmpty) ...<Widget>[
                            const SizedBox(height: 8),
                            Padding(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 16,
                              ),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.stretch,
                                children: <Widget>[
                                  for (final conversation in quickResume)
                                    _QuickResumeRow(
                                      conversation: conversation,
                                      compact: false,
                                      onOpen: () => onConversation(
                                        conversation['id'] as String,
                                      ),
                                    ),
                                ],
                              ),
                            ),
                          ] else if (loading) ...<Widget>[
                            const SizedBox(height: 12),
                            const Center(child: KbLoadingStatus('正在读取最近会话')),
                          ],
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildMobile(BuildContext context) {
    final kb = context.kb;
    final quickResume = _prioritizedConversations(conversations, limit: 3);
    final pills =
        starterPills ??
        AgentDraftStart(
          showHeading: false,
          centered: false,
          padding: EdgeInsets.zero,
          fill: onFillPrompt ?? (_) {},
        );

    return Material(
      color: kb.paper,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Container(
            height: 52,
            padding: const EdgeInsets.symmetric(horizontal: 10),
            decoration: BoxDecoration(
              color: kb.paper,
              border: Border(
                bottom: BorderSide(color: kb.line.withValues(alpha: 0.6)),
              ),
            ),
            child: LayoutBuilder(
              builder: (context, constraints) {
                final narrow = constraints.maxWidth < 360;
                return Row(
                  children: <Widget>[
                    const WorkspaceMobileDrawerButton(),
                    Expanded(
                      child: Text(
                        'Agent',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: kb.serifTextStyle(
                          fontSize: 18,
                          fontWeight: FontWeight.w600,
                          height: 1.2,
                          color: kb.fg,
                        ),
                      ),
                    ),
                    WorkspaceIconButton(
                      tooltip: '历史对话',
                      icon: LucideIcons.history,
                      size: 44,
                      iconSize: 17,
                      onPressed: onHistory,
                    ),
                    WorkspaceIconButton(
                      tooltip: '定时任务',
                      icon: LucideIcons.calendarClock,
                      size: 44,
                      iconSize: 17,
                      onPressed: onSchedules,
                    ),
                    WorkspaceIconButton(
                      tooltip: 'Agent 设置',
                      icon: LucideIcons.slidersHorizontal,
                      size: 44,
                      iconSize: 17,
                      onPressed: onSettings,
                    ),
                    const SizedBox(width: 2),
                    if (narrow)
                      WorkspaceIconButton(
                        key: const ValueKey('agent-mobile-new-conversation'),
                        tooltip: '新对话',
                        icon: LucideIcons.plus,
                        size: 44,
                        iconSize: 17,
                        onPressed: onNewConversation ?? () {},
                      )
                    else
                      _MobileNewConversationPill(
                        key: const ValueKey('agent-mobile-new-conversation'),
                        onPressed: onNewConversation ?? () {},
                      ),
                  ],
                );
              },
            ),
          ),
          Expanded(
            child: ListView(
              padding: const EdgeInsets.fromLTRB(20, 24, 20, 16),
              children: <Widget>[
                Semantics(
                  container: true,
                  header: true,
                  headingLevel: 1,
                  child: Text(
                    '随时提问或整理收集',
                    style: kb.serifTextStyle(
                      fontSize: 25,
                      fontWeight: FontWeight.w600,
                      height: 1.25,
                      color: kb.fg,
                    ),
                  ),
                ),
                const SizedBox(height: 8),
                Text(
                  '基于你的个人知识库与近期灵感，保持专注与秩序。',
                  style: kb.uiTextStyle(
                    fontSize: 13.5,
                    height: 1.5,
                    color: kb.fgMuted,
                  ),
                ),
                const SizedBox(height: 18),
                pills,
                if (quickResume.isNotEmpty || loading) ...<Widget>[
                  const SizedBox(height: 24),
                  Row(
                    children: <Widget>[
                      Semantics(
                        container: true,
                        header: true,
                        headingLevel: 2,
                        child: Text(
                          '继续最近对话',
                          style: kb.uiTextStyle(
                            fontSize: 12.5,
                            fontWeight: FontWeight.w500,
                            color: kb.fgMuted,
                          ),
                        ),
                      ),
                      const Spacer(),
                      TextButton(
                        style: TextButton.styleFrom(
                          foregroundColor: kb.fgMuted,
                          padding: const EdgeInsets.symmetric(horizontal: 6),
                          minimumSize: const Size(0, 28),
                        ),
                        onPressed: onHistory,
                        child: Text(
                          '全部',
                          style: kb.uiTextStyle(
                            fontSize: 12,
                            color: kb.fgMuted,
                          ),
                        ),
                      ),
                    ],
                  ),
                  Divider(height: 1, color: kb.line.withValues(alpha: 0.7)),
                  if (quickResume.isEmpty && loading)
                    const Padding(
                      padding: EdgeInsets.symmetric(vertical: 14),
                      child: KbLoadingStatus('正在读取最近会话'),
                    )
                  else
                    for (final conversation in quickResume) ...<Widget>[
                      _QuickResumeRow(
                        conversation: conversation,
                        compact: true,
                        onOpen: () =>
                            onConversation(conversation['id'] as String),
                      ),
                      Divider(
                        height: 1,
                        color: kb.line.withValues(alpha: 0.55),
                      ),
                    ],
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _MobileNewConversationPill extends StatelessWidget {
  const _MobileNewConversationPill({super.key, required this.onPressed});

  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Semantics(
      button: true,
      label: '新对话',
      child: Tooltip(
        message: '新对话',
        child: Material(
          color: kb.surface,
          shape: StadiumBorder(side: BorderSide(color: kb.lineStrong)),
          clipBehavior: Clip.antiAlias,
          child: InkWell(
            onTap: onPressed,
            child: Container(
              constraints: const BoxConstraints(minHeight: 36),
              padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 7),
              alignment: Alignment.center,
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  Icon(LucideIcons.plus, size: 13.5, color: kb.fg),
                  const SizedBox(width: 4),
                  Text(
                    '新对话',
                    style: kb.uiTextStyle(
                      fontSize: 12.5,
                      fontWeight: FontWeight.w500,
                      height: 1.2,
                      color: kb.fg,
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

class _QuickResumeRow extends StatefulWidget {
  const _QuickResumeRow({
    required this.conversation,
    required this.compact,
    required this.onOpen,
  });

  final Map<String, dynamic> conversation;
  final bool compact;
  final VoidCallback onOpen;

  @override
  State<_QuickResumeRow> createState() => _QuickResumeRowState();
}

class _QuickResumeRowState extends State<_QuickResumeRow> {
  bool _hovered = false;

  String? _shortDate(DateTime? updated, DateTime now) {
    if (updated == null) return null;
    final today = DateTime(now.year, now.month, now.day);
    final day = DateTime(updated.year, updated.month, updated.day);
    final diffDays = today.difference(day).inDays;
    if (diffDays == 0) {
      final diff = now.difference(updated);
      if (!diff.isNegative && diff.inMinutes < 1) return '刚刚';
      if (!diff.isNegative && diff.inHours < 1) return '${diff.inMinutes} 分钟前';
      return '今天';
    }
    if (diffDays == 1) return '昨天';
    if (updated.year == now.year) return '${updated.month}/${updated.day}';
    return '${updated.year}/${updated.month}/${updated.day}';
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final title = '${widget.conversation['title'] ?? '未命名对话'}';
    final updated = DateTime.tryParse('${widget.conversation['updatedAt']}')
        ?.toLocal();
    final semanticDate = updated == null
        ? null
        : '${updated.year}/${updated.month}/${updated.day}';
    final displayDate = _shortDate(updated, DateTime.now());
    final attention = agentList(widget.conversation['attention']);
    final hasApproval = attention.any((item) => item['kind'] == 'approval');
    final hasAttention = attention.isNotEmpty;
    final attentionLabel = hasApproval ? '待确认' : '处理中';

    final semanticParts = <String>[
      if (hasAttention) attentionLabel,
      if (semanticDate != null) '更新时间 $semanticDate',
    ];

    return Semantics(
      container: true,
      excludeSemantics: true,
      button: true,
      label: title,
      value: semanticParts.isEmpty ? null : semanticParts.join(' · '),
      onTap: widget.onOpen,
      child: MouseRegion(
        cursor: SystemMouseCursors.click,
        onEnter: (_) => setState(() => _hovered = true),
        onExit: (_) => setState(() => _hovered = false),
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: widget.onOpen,
          child: AnimatedContainer(
            duration: KbMotion.fastOf(context),
            curve: KbMotion.curve,
            padding: EdgeInsets.symmetric(
              horizontal: widget.compact ? 2 : 10,
              vertical: widget.compact ? 12 : 8,
            ),
            decoration: BoxDecoration(
              color: !widget.compact && _hovered
                  ? kb.hover
                  : Colors.transparent,
              borderRadius: kb.borderRadiusMenuItem,
            ),
            child: Row(
              children: <Widget>[
                if (widget.compact) ...<Widget>[
                  SizedBox.square(
                    dimension: 6.5,
                    child: DecoratedBox(
                      decoration: BoxDecoration(
                        color: hasAttention
                            ? kb.accent
                            : kb.fgFaint.withValues(alpha: 0.55),
                        shape: BoxShape.circle,
                      ),
                    ),
                  ),
                  const SizedBox(width: 10),
                ] else ...<Widget>[
                  if (hasAttention)
                    KbBreathingDot(color: kb.accent, size: 6.5)
                  else
                    Icon(LucideIcons.history, size: 14, color: kb.fgFaint),
                  const SizedBox(width: 8),
                ],
                Expanded(
                  child: Text(
                    title,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: kb.uiTextStyle(
                      fontSize: widget.compact ? 14 : 13,
                      fontWeight: widget.compact
                          ? FontWeight.w400
                          : FontWeight.w400,
                      color: widget.compact ? kb.fg : kb.fgMuted,
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                if (hasAttention)
                  KbStatusPill(
                    label: attentionLabel,
                    tone: KbStatusTone.primary,
                    padding: const EdgeInsets.symmetric(
                      horizontal: 8,
                      vertical: 2.5,
                    ),
                  )
                else if (displayDate != null)
                  Text(
                    displayDate,
                    style: kb.uiTextStyle(fontSize: 12, color: kb.fgFaint),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
