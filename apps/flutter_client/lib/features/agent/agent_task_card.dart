// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import 'agent_controller.dart';
import 'agent_protocol.dart';
import 'agent_task_execution.dart';
import 'agent_ui_kit.dart';
import 'agent_user_input_card.dart';
import 'agent_workspace_data.dart';

/// Decluttered Warm Editorial task card:
/// compact status header (`KbStatusPill` + `KbBreathingDot`) -> collapsible
/// execution trace -> 14px-radius `kb.surface` proposal cards -> compact
/// clickable material & deliverable pills -> answer actions.
class AgentTaskCard extends StatelessWidget {
  const AgentTaskCard({
    super.key,
    required this.api,
    required this.controller,
    required this.task,
    required this.canEditQueuedGoal,
    required this.canChooseSendMode,
    required this.standaloneMode,
    required this.workflowProgress,
    required this.workflowRecovery,
    required this.completedAnswerActions,
    required this.onOpenWorkspace,
    required this.onOpenWorkspaceFile,
    required this.onOpenWorkspaceOutput,
    required this.onLoadHistory,
    required this.onEditQueuedGoal,
    required this.onCancelTask,
    required this.onResumeTask,
    required this.onShowProposal,
    required this.onShowMaterial,
  });

  final ApiClient api;
  final AgentController controller;
  final Map<String, dynamic> task;
  final bool canEditQueuedGoal;
  final bool canChooseSendMode;
  final bool standaloneMode;
  final String? workflowProgress;
  final List<Widget> workflowRecovery;
  final Widget? completedAnswerActions;
  final VoidCallback onOpenWorkspace;
  final ValueChanged<String> onOpenWorkspaceFile;
  final ValueChanged<String> onOpenWorkspaceOutput;
  final VoidCallback onLoadHistory;
  final VoidCallback onEditQueuedGoal;
  final VoidCallback onCancelTask;
  final VoidCallback onResumeTask;
  final ValueChanged<Map<String, dynamic>> onShowProposal;
  final ValueChanged<Map<String, dynamic>> onShowMaterial;

  Object? get _blocker =>
      agentMap(task['outcome'])['blocker'] ?? task['blocker'];

  bool get _hasTrace =>
      (task['toolCalls'] is int && (task['toolCalls'] as int) > 0) ||
      agentList(task['liveExecutionItems']).isNotEmpty ||
      task['thinkingSummary'] is String;

  bool get _canResume =>
      ['blocked', 'cancelled'].contains(task['status']) &&
      !(task['workflow'] is Map &&
          const [
            'revision_conflict',
            'tavily_not_configured',
            'proposal_rejected',
          ].contains(_blocker));

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final statusMeta = agentTaskStatusMeta(task['status']);
    final proposals = agentList(task['proposals']);
    final materials = agentList(task['materials']);
    final deliverables = agentList(task['workspaceOutputs'])
        .where(isWorkspaceDeliverable)
        .toList();
    final hasEarlierMessages =
        agentMap(task['messageHistory'])['nextCursor'] is String;
    final currentAction =
        workflowProgress ??
        (task['currentAction'] is String &&
                (task['currentAction'] as String).isNotEmpty
            ? '${task['currentAction']}'
            : null);
    final blockerText = task['blocker'] is String ? '${task['blocker']}' : null;
    final isActive = ['queued', 'running'].contains(task['status']);

    return Container(
      decoration: BoxDecoration(
        color: kb.panel,
        borderRadius: kb.borderRadiusGroup,
        border: Border.all(color: kb.line),
      ),
      padding: const EdgeInsets.fromLTRB(12, 10, 12, 10),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          Row(
            children: <Widget>[
              KbStatusPill(
                label: statusMeta.label,
                tone: statusMeta.tone,
                showDot: statusMeta.showDot,
                breathing: statusMeta.breathing,
              ),
              if (currentAction != null) ...<Widget>[
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    currentAction,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
                  ),
                ),
              ] else
                const Spacer(),
              const SizedBox(width: 6),
              if (canEditQueuedGoal)
                ShadButton.ghost(
                  size: ShadButtonSize.sm,
                  onPressed: canChooseSendMode ? onEditQueuedGoal : null,
                  child: const Text('编辑'),
                ),
              if (isActive)
                ShadButton.ghost(
                  size: ShadButtonSize.sm,
                  onPressed: onCancelTask,
                  leading: Icon(LucideIcons.square, size: 12, color: kb.danger),
                  child: Text(
                    '停止',
                    style: kb.uiTextStyle(fontSize: 12, color: kb.danger),
                  ),
                ),
              if (_canResume)
                ShadButton.ghost(
                  size: ShadButtonSize.sm,
                  onPressed: onResumeTask,
                  leading: Icon(LucideIcons.play, size: 12, color: kb.primary),
                  child: Text(
                    '继续',
                    style: kb.uiTextStyle(fontSize: 12, color: kb.primary),
                  ),
                ),
              ShadButton.outline(
                size: ShadButtonSize.sm,
                onPressed: onOpenWorkspace,
                leading: Icon(
                  LucideIcons.panelRightOpen,
                  size: 13,
                  color: kb.fgMuted,
                ),
                child: const Text('工作台'),
              ),
            ],
          ),
          if (hasEarlierMessages)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Align(
                alignment: Alignment.centerLeft,
                child: ShadButton.ghost(
                  size: ShadButtonSize.sm,
                  onPressed: onLoadHistory,
                  leading: Icon(
                    LucideIcons.history,
                    size: 13,
                    color: kb.fgMuted,
                  ),
                  child: const Text('加载更早消息'),
                ),
              ),
            ),
          if (blockerText != null)
            AgentStatusBanner(
              message: blockerText,
              tone: task['status'] == 'blocked'
                  ? KbStatusTone.warning
                  : KbStatusTone.danger,
              margin: const EdgeInsets.only(top: 8),
            ),
          if (workflowRecovery.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Wrap(
                spacing: 8,
                runSpacing: 6,
                children: workflowRecovery,
              ),
            ),
          if (_hasTrace)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: AgentTaskExecution(
                key: ValueKey((task['id'], task['goalRevision'])),
                api: api,
                task: task,
                historyVersion: controller.executionHistoryVersion,
                onOpenFile: onOpenWorkspaceFile,
              ),
            ),
          for (final proposal in proposals)
            if (proposal['kind'] == 'user_input')
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: AgentUserInputCard(
                  key: ValueKey(proposal['id']),
                  controller: controller,
                  proposal: proposal,
                ),
              )
            else
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: _ProposalSummaryCard(
                  proposal: proposal,
                  onTap: () => onShowProposal(proposal),
                ),
              ),
          if (materials.isNotEmpty || deliverables.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 10),
              child: Wrap(
                spacing: 6,
                runSpacing: 6,
                children: <Widget>[
                  for (final material in materials)
                    _CompactResourcePill(
                      icon: LucideIcons.bookOpen,
                      label: '${material['title'] ?? '参考材料'}',
                      subtitle:
                          agentMap(material['card'])['summary'] as String?,
                      onTap: () => onShowMaterial(material),
                    ),
                  for (final output in deliverables)
                    if (output['id'] case final String outputId
                        when standaloneMode)
                      _CompactResourcePill(
                        icon: LucideIcons.fileOutput,
                        label: '产物：${output['fileName'] ?? ''}',
                        accent: true,
                        onTap: () => onOpenWorkspaceOutput(outputId),
                      )
                    else
                      _CompactResourcePill(
                        icon: LucideIcons.fileOutput,
                        label: '产物：${output['fileName'] ?? ''}',
                        accent: true,
                      ),
                ],
              ),
            ),
          if (completedAnswerActions != null) ...<Widget>[
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Divider(height: 1, color: kb.line),
            ),
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: completedAnswerActions!,
            ),
          ],
        ],
      ),
    );
  }
}

class _ProposalSummaryCard extends StatefulWidget {
  const _ProposalSummaryCard({required this.proposal, required this.onTap});

  final Map<String, dynamic> proposal;
  final VoidCallback onTap;

  @override
  State<_ProposalSummaryCard> createState() => _ProposalSummaryCardState();
}

class _ProposalSummaryCardState extends State<_ProposalSummaryCard> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final proposal = widget.proposal;
    final meta = agentProposalStatusMeta(proposal['status']);
    final kind = proposal['kind'];
    final icon = switch (kind) {
      'document_create' || 'document_edit' => LucideIcons.fileText,
      'capture_create' => LucideIcons.inbox,
      _ => LucideIcons.shieldCheck,
    };
    final pending = proposal['status'] == 'pending';
    final summary = '${proposal['summary'] ?? '提案'}';
    final preview = proposal['preview'] is String
        ? (proposal['preview'] as String).trim()
        : null;

    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: Material(
        color: _hovered ? kb.paper : kb.surface,
        borderRadius: kb.borderRadiusGroup,
        child: InkWell(
          borderRadius: kb.borderRadiusGroup,
          onTap: widget.onTap,
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
            decoration: BoxDecoration(
              borderRadius: kb.borderRadiusGroup,
              border: Border.all(
                color: pending
                    ? kb.warning.withValues(alpha: 0.45)
                    : _hovered
                    ? kb.lineStrong
                    : kb.line,
              ),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                Row(
                  children: <Widget>[
                    Container(
                      width: 28,
                      height: 28,
                      decoration: BoxDecoration(
                        color: pending ? kb.warningTint : kb.subtle,
                        borderRadius: kb.borderRadiusMenuItem,
                      ),
                      alignment: Alignment.center,
                      child: Icon(
                        icon,
                        size: 15,
                        color: pending ? kb.warning : kb.fgMuted,
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: <Widget>[
                          Text(
                            summary,
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: kb.uiTextStyle(
                              fontSize: 13,
                              fontWeight: FontWeight.w500,
                              color: kb.fg,
                            ),
                          ),
                          const SizedBox(height: 3),
                          Row(
                            children: <Widget>[
                              KbStatusPill(
                                label: meta.label,
                                tone: meta.tone,
                                showDot: pending,
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 6,
                                  vertical: 2,
                                ),
                              ),
                              if (proposal['status'] is String &&
                                  proposal['status'] != meta.label) ...<Widget>[
                                const SizedBox(width: 6),
                                Text(
                                  '${proposal['status']}',
                                  style: kb.uiTextStyle(
                                    fontSize: 11,
                                    color: kb.fgFaint,
                                  ),
                                ),
                              ],
                            ],
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 8),
                    if (pending)
                      ShadButton(
                        size: ShadButtonSize.sm,
                        onPressed: widget.onTap,
                        child: const Text('审阅'),
                      )
                    else
                      Icon(
                        LucideIcons.chevronRight,
                        size: 16,
                        color: kb.fgFaint,
                      ),
                  ],
                ),
                if (preview != null && preview.isNotEmpty) ...<Widget>[
                  const SizedBox(height: 8),
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.symmetric(
                      horizontal: 8,
                      vertical: 6,
                    ),
                    decoration: BoxDecoration(
                      color: kb.paper,
                      borderRadius: kb.borderRadiusMenuItem,
                      border: Border.all(color: kb.line),
                    ),
                    child: Text(
                      preview,
                      maxLines: 3,
                      overflow: TextOverflow.ellipsis,
                      style: kb.uiTextStyle(
                        fontSize: 12,
                        height: 1.45,
                        color: kb.fgMuted,
                      ),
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

class _CompactResourcePill extends StatefulWidget {
  const _CompactResourcePill({
    required this.icon,
    required this.label,
    this.subtitle,
    this.accent = false,
    this.onTap,
  });

  final IconData icon;
  final String label;
  final String? subtitle;
  final bool accent;
  final VoidCallback? onTap;

  @override
  State<_CompactResourcePill> createState() => _CompactResourcePillState();
}

class _CompactResourcePillState extends State<_CompactResourcePill> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final interactive = widget.onTap != null;
    final bg = widget.accent
        ? (_hovered ? kb.tint : kb.surface)
        : (_hovered ? kb.subtle : kb.surface);
    final border = widget.accent && _hovered
        ? kb.primary.withValues(alpha: 0.35)
        : kb.line;

    final pill = Container(
      constraints: const BoxConstraints(maxWidth: 260),
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: kb.borderRadiusControl,
        border: Border.all(color: border),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          Icon(
            widget.icon,
            size: 13,
            color: widget.accent ? kb.primary : kb.fgMuted,
          ),
          const SizedBox(width: 6),
          Flexible(
            child: Text(
              widget.label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: kb.uiTextStyle(
                fontSize: 12,
                fontWeight: FontWeight.w500,
                color: kb.fg,
              ),
            ),
          ),
        ],
      ),
    );

    final wrapped = widget.subtitle?.trim().isNotEmpty == true
        ? Tooltip(message: widget.subtitle!.trim(), child: pill)
        : pill;

    if (!interactive) return wrapped;
    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: Material(
        color: Colors.transparent,
        borderRadius: kb.borderRadiusControl,
        child: InkWell(
          borderRadius: kb.borderRadiusControl,
          onTap: widget.onTap,
          child: wrapped,
        ),
      ),
    );
  }
}
