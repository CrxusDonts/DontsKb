import 'dart:async';

// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/workspace_shell.dart';
import '../../ui/core/ui_core.dart';
import 'agent_compaction_status.dart';
import 'agent_context_meter.dart';
import 'agent_overview_summary.dart';
import 'agent_protocol.dart';
import 'agent_ui_kit.dart';

/// Slim 48dp mobile conversation header (`< 720dp`):
/// left `[←]` (44×44 back to Agent home), tappable title opening a clean
/// Bottom Sheet (`重命名对话`, `切换会话`, `压缩上下文`; disabled on draft),
/// compact Overview trigger (icon-only when idle, badge pill when active/pending),
/// and 1-tap `[✎]` New Chat button.
class AgentMobileConversationHeader extends StatelessWidget {
  const AgentMobileConversationHeader({
    super.key,
    required this.snapshot,
    required this.summary,
    required this.overviewHub,
    required this.onBackToHome,
    required this.onCreateConversation,
    this.onOpenHistory,
    this.onRenameConversation,
    this.onCompactConversation,
    this.compacting = false,
    this.autoCompacting = false,
    this.switching = false,
    this.hasPendingSubmission = false,
  });

  final AgentSnapshot? snapshot;
  final AgentOverviewSummary summary;
  final Widget overviewHub;
  final VoidCallback onBackToHome;
  final VoidCallback onCreateConversation;
  final VoidCallback? onOpenHistory;
  final VoidCallback? onRenameConversation;
  final Future<Map<String, dynamic>?> Function({String? instruction})?
  onCompactConversation;
  final bool compacting;
  final bool autoCompacting;
  final bool switching;
  final bool hasPendingSubmission;

  bool get _isDraft =>
      snapshot == null ||
      snapshot!.conversation['id'] is! String ||
      (snapshot!.conversation['id'] as String).isEmpty;

  String get _title {
    if (_isDraft) return '新对话';
    final raw = '${snapshot?.conversation['title'] ?? ''}'.trim();
    return raw.isEmpty ? '新对话' : raw;
  }

  Future<void> _openTitleSheet(BuildContext context) async {
    if (_isDraft) return;
    final eligibility = resolveAgentCompactionEligibility(
      snapshot,
      compacting: compacting,
      autoCompacting: autoCompacting || isAgentSnapshotAutoCompacting(snapshot),
      switching: switching,
      hasPendingSubmission: hasPendingSubmission,
      hasHandler: onCompactConversation != null,
    );
    await showAgentAdaptiveSheet<void>(
      context: context,
      title: _title,
      contentPadding: const EdgeInsets.fromLTRB(12, 6, 12, 14),
      builder: (sheetContext) {
        return Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            _MobileHeaderSheetRow(
              key: const ValueKey('agent-mobile-sheet-rename'),
              icon: LucideIcons.pencil,
              label: '重命名对话',
              enabled: onRenameConversation != null,
              onTap: () {
                Navigator.of(sheetContext).pop();
                onRenameConversation?.call();
              },
            ),
            _MobileHeaderSheetRow(
              key: const ValueKey('agent-mobile-sheet-switch'),
              icon: LucideIcons.history,
              label: '切换会话',
              enabled: true,
              onTap: () {
                Navigator.of(sheetContext).pop();
                final drawer = WorkspaceMobileDrawerScope.maybeOf(context);
                if (drawer != null && drawer.hasDrawer) {
                  drawer.openDrawer();
                } else {
                  onOpenHistory?.call();
                }
              },
            ),
            _MobileHeaderSheetRow(
              key: const ValueKey('agent-mobile-sheet-compact'),
              icon: LucideIcons.minimize2,
              label: '压缩上下文',
              subtitle: eligibility.canCompact ? null : eligibility.reason,
              enabled: eligibility.canCompact && onCompactConversation != null,
              onTap: () {
                Navigator.of(sheetContext).pop();
                final compact = onCompactConversation;
                if (compact != null) {
                  unawaited(compact());
                }
              },
            ),
          ],
        );
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final isDraft = _isDraft;
    return Container(
      key: const ValueKey('agent-mobile-conversation-header'),
      height: 48,
      color: Colors.transparent,
      padding: const EdgeInsets.symmetric(horizontal: 6),
      child: Row(
        children: <Widget>[
          Semantics(
            button: true,
            label: '返回 Agent 首页',
            child: Tooltip(
              message: '返回 Agent 首页',
              child: SizedBox(
                width: 44,
                height: 44,
                child: IconButton(
                  key: const ValueKey('agent-mobile-back-home'),
                  padding: EdgeInsets.zero,
                  onPressed: onBackToHome,
                  icon: Icon(LucideIcons.arrowLeft, size: 20, color: kb.ink),
                ),
              ),
            ),
          ),
          Expanded(
            child: isDraft
                ? Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 4),
                    child: Text(
                      _title,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: kb.uiTextStyle(
                        fontSize: 15.5,
                        fontWeight: FontWeight.w600,
                        color: kb.ink,
                      ),
                    ),
                  )
                : Semantics(
                    button: true,
                    label: '$_title，对话操作',
                    child: InkWell(
                      key: const ValueKey('agent-mobile-title-trigger'),
                      borderRadius: kb.borderRadiusRibbon,
                      onTap: () => unawaited(_openTitleSheet(context)),
                      child: Container(
                        height: 44,
                        padding: const EdgeInsets.symmetric(horizontal: 6),
                        alignment: Alignment.centerLeft,
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: <Widget>[
                            Flexible(
                              child: Text(
                                _title,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: kb.uiTextStyle(
                                  fontSize: 15.5,
                                  fontWeight: FontWeight.w600,
                                  color: kb.ink,
                                ),
                              ),
                            ),
                            const SizedBox(width: 4),
                            Icon(
                              LucideIcons.chevronDown,
                              size: 13.5,
                              color: kb.ink2,
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
          ),
          overviewHub,
          const SizedBox(width: 2),
          Semantics(
            button: true,
            label: '新对话',
            child: Tooltip(
              message: '新对话',
              child: SizedBox(
                width: 44,
                height: 44,
                child: IconButton(
                  key: const ValueKey('agent-mobile-header-new-chat'),
                  padding: EdgeInsets.zero,
                  onPressed: onCreateConversation,
                  icon: Icon(LucideIcons.squarePen, size: 18, color: kb.ink),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// Slim 48dp conversation header for `FoldableWide` (`>= 720dp` touch):
/// left session-pane collapse toggle, conversation title (tappable for rename/
/// compact), Overview trigger, and 1-tap New Chat button.
class AgentFoldableConversationHeader extends StatelessWidget {
  const AgentFoldableConversationHeader({
    super.key,
    required this.snapshot,
    required this.sidebarVisible,
    required this.overviewHub,
    required this.onToggleSidebar,
    required this.onCreateConversation,
    this.onRenameConversation,
  });

  final AgentSnapshot? snapshot;
  final bool sidebarVisible;
  final Widget overviewHub;
  final VoidCallback onToggleSidebar;
  final VoidCallback onCreateConversation;
  final VoidCallback? onRenameConversation;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final rawTitle = '${snapshot?.conversation['title'] ?? ''}'.trim();
    final title = rawTitle.isEmpty ? '新对话' : rawTitle;
    return Container(
      key: const ValueKey('agent-foldable-conversation-header'),
      height: 48,
      color: Colors.transparent,
      padding: const EdgeInsets.symmetric(horizontal: 10),
      child: Row(
        children: <Widget>[
          Tooltip(
            message: sidebarVisible ? '收起会话列表' : '展开会话列表',
            child: SizedBox(
              width: 40,
              height: 40,
              child: IconButton(
                key: const ValueKey('agent-foldable-toggle-sidebar'),
                padding: EdgeInsets.zero,
                onPressed: onToggleSidebar,
                icon: Icon(
                  sidebarVisible
                      ? LucideIcons.panelLeftClose
                      : LucideIcons.panelLeftOpen,
                  size: 18,
                  color: kb.ink2,
                ),
              ),
            ),
          ),
          const SizedBox(width: 4),
          Expanded(
            child: Row(
              children: <Widget>[
                Flexible(
                  child: Text(
                    title,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: kb.uiTextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w600,
                      color: kb.ink,
                    ),
                  ),
                ),
                if (onRenameConversation != null) ...<Widget>[
                  const SizedBox(width: 2),
                  SizedBox(
                    width: 32,
                    height: 32,
                    child: IconButton(
                      tooltip: '重命名对话',
                      padding: EdgeInsets.zero,
                      onPressed: onRenameConversation,
                      icon: Icon(LucideIcons.pencil, size: 14, color: kb.ink2),
                    ),
                  ),
                ],
              ],
            ),
          ),
          overviewHub,
          const SizedBox(width: 4),
          Tooltip(
            message: '新对话',
            child: SizedBox(
              width: 40,
              height: 40,
              child: IconButton(
                key: const ValueKey('agent-foldable-header-new-chat'),
                padding: EdgeInsets.zero,
                onPressed: onCreateConversation,
                icon: Icon(LucideIcons.squarePen, size: 17, color: kb.ink),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _MobileHeaderSheetRow extends StatelessWidget {
  const _MobileHeaderSheetRow({
    super.key,
    required this.icon,
    required this.label,
    required this.enabled,
    required this.onTap,
    this.subtitle,
  });

  final IconData icon;
  final String label;
  final String? subtitle;
  final bool enabled;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return InkWell(
      borderRadius: kb.borderRadiusRibbon,
      onTap: enabled ? onTap : null,
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: 52),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
          child: Row(
            children: <Widget>[
              Icon(icon, size: 18, color: enabled ? kb.ink2 : kb.ink3),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: <Widget>[
                    Text(
                      label,
                      style: kb.uiTextStyle(
                        fontSize: 15,
                        fontWeight: FontWeight.w500,
                        color: enabled ? kb.ink : kb.ink3,
                      ),
                    ),
                    if (subtitle != null && subtitle!.isNotEmpty) ...<Widget>[
                      const SizedBox(height: 2),
                      Text(
                        subtitle!,
                        style: kb.uiTextStyle(fontSize: 12, color: kb.ink3),
                      ),
                    ],
                  ],
                ),
              ),
              Icon(LucideIcons.chevronRight, size: 15, color: kb.ink3),
            ],
          ),
        ),
      ),
    );
  }
}
