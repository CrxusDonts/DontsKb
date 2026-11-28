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

/// Scope allowing [AgentMessageStream] to defer [AgentTaskAnswerFooter] until
/// after the final assistant Markdown answer while preserving standalone
/// [AgentTaskCard] rendering when used directly.
class AgentStreamTaskLayoutScope extends InheritedWidget {
  const AgentStreamTaskLayoutScope({
    super.key,
    required this.deferAnswerFooter,
    required super.child,
  });

  final bool deferAnswerFooter;

  static AgentStreamTaskLayoutScope? maybeOf(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<AgentStreamTaskLayoutScope>();

  @override
  bool updateShouldNotify(AgentStreamTaskLayoutScope oldWidget) =>
      deferAnswerFooter != oldWidget.deferAnswerFooter;
}

/// Zero-chrome Warm Editorial task card:
/// - No repetitive per-task completion status bar or side-pane chrome button.
/// - Lightweight inline control strip ONLY when attention/action is needed.
/// - Whisper-thin Thought & Action timeline (auto-collapsed when completed).
/// - Compact `+N -M` Document Proposal cards & interactive ASK cards.
/// - Claude-style clickable Artifact Entry Cards (`kb.surface`, 12px, 40x40 badge).
/// - Clean answer footer with quiet single-line collapsible `N 份参考来源 ⌄`
///   (rendered inline when standalone, or deferred below the final answer inside
///   [AgentMessageStream]).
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
    this.onOpenWorkRef,
    this.onModifyOutput,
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
  final ValueChanged<Map<String, dynamic>>? onOpenWorkRef;
  final ValueChanged<Map<String, dynamic>>? onModifyOutput;

  String? get _blockerCode =>
      task['blocker'] is String && (task['blocker'] as String).trim().isNotEmpty
      ? (task['blocker'] as String).trim()
      : null;

  bool get _hasTrace =>
      (task['toolCalls'] is int && (task['toolCalls'] as int) > 0) ||
      agentList(task['liveExecutionItems']).isNotEmpty ||
      task['thinkingSummary'] is String;

  bool _canResume(List<Map<String, dynamic>> deliveries) =>
      ['blocked', 'cancelled'].contains(task['status']) &&
      _blockerCode != 'external_outcome_unknown' &&
      !deliveries.any((item) => item['status'] == 'unknown') &&
      !(task['workflow'] is Map &&
          const [
            'revision_conflict',
            'tavily_not_configured',
            'proposal_rejected',
          ].contains(_blockerCode));

  @override
  Widget build(BuildContext context) {
    return ensureAgentShadTheme(context, child: Builder(builder: _buildBody));
  }

  String? _buildGapBannerMessage(
    List<Map<String, dynamic>> gapDeliveries,
    String? blockerCode,
  ) {
    if (gapDeliveries.isEmpty && blockerCode == null) return null;
    if (gapDeliveries.isEmpty) return agentBlockerLabel(blockerCode);
    final lines = <String>[
      if (blockerCode != null) agentBlockerLabel(blockerCode),
      for (final item in gapDeliveries)
        () {
          final label = '${item['label'] ?? '交付项'}';
          final statusMeta = agentDeliveryStatusMeta(item['status']);
          final reason = item['reason'];
          final reasonText = reason is String && reason.trim().isNotEmpty
              ? '：${agentBlockerLabel(reason)}'
              : '';
          final next = agentNextActionLabel(item['nextAction']);
          final nextText = next.isNotEmpty ? ' · 下一步：$next' : '';
          return '• $label（${statusMeta.label}）$reasonText$nextText';
        }(),
    ];
    return lines.join('\n');
  }

  Widget _buildBody(BuildContext context) {
    final kb = context.kb;
    final status = task['status'];
    final statusMeta = agentTaskStatusMeta(status);
    final proposals = agentList(task['proposals']);
    final materials = agentList(task['materials']);
    final deliveries = agentList(task['deliveries']);
    final deliverables =
        agentList(task['workspaceOutputs'])
            .where(isWorkspaceDeliverable)
            .toList()
          ..sort((a, b) {
            final ca = classifyWorkspaceOutput(a, deliveries: deliveries);
            final cb = classifyWorkspaceOutput(b, deliveries: deliveries);
            return ca.index.compareTo(cb.index);
          });
    final deliverableIds = {
      for (final output in deliverables)
        if (output['id'] is String) output['id'] as String,
    };
    final extraOpenableDeliveries = deliveries.where((item) {
      if (!const {'delivered', 'draft'}.contains(item['status'])) return false;
      final ref = agentMap(item['ref']);
      if (ref.isEmpty) return false;
      if (ref['refType'] == 'output' &&
          deliverableIds.contains(ref['outputId'])) {
        return false;
      }
      return true;
    }).toList();
    final hasEarlierMessages =
        agentMap(task['messageHistory'])['nextCursor'] is String;
    final currentAction =
        workflowProgress ??
        (task['currentAction'] is String &&
                (task['currentAction'] as String).isNotEmpty &&
                task['currentAction'] != 'model'
            ? '${task['currentAction']}'
            : null);

    final isQueued = status == 'queued';
    final isRunning = status == 'running';
    final isStopping = status == 'stopping';
    final isBlockedOrCancelled = status == 'blocked' || status == 'cancelled';
    final isWaitingWithoutCards =
        status == 'waiting_confirmation' && proposals.isEmpty;

    final gapDeliveries = deliveries
        .where(
          (item) =>
              const {
                'incomplete',
                'failed',
                'unknown',
              }.contains(item['status']) ||
              (isBlockedOrCancelled && item['status'] == 'pending'),
        )
        .toList();
    final blockerCode = _blockerCode;
    final gapBannerMessage = _buildGapBannerMessage(gapDeliveries, blockerCode);
    final canResume = _canResume(deliveries);
    final hasFailedGap = gapDeliveries.any((d) => d['status'] == 'failed');

    final deferFooter =
        AgentStreamTaskLayoutScope.maybeOf(context)?.deferAnswerFooter ?? false;
    final showRunningControlBar =
        (isRunning || isStopping) && (!_hasTrace || workflowProgress != null);
    final showInlineControlBar =
        isQueued ||
        showRunningControlBar ||
        (isBlockedOrCancelled && gapBannerMessage == null) ||
        isWaitingWithoutCards ||
        canEditQueuedGoal;
    final showFooter =
        !deferFooter &&
        (completedAnswerActions != null || materials.isNotEmpty);

    final children = <Widget>[
      if (showInlineControlBar)
        Padding(
          padding: const EdgeInsets.only(top: 2, bottom: 4),
          child: () {
            final leadingChildren = <Widget>[
              if (isRunning && currentAction == null) ...<Widget>[
                const AgentPresenceSpark(),
                const Spacer(),
              ] else if (isRunning || isStopping) ...<Widget>[
                KbBreathingDot(
                  color: kb.accent,
                  size: 6.5,
                  breathing: isRunning,
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    currentAction ?? '正在停止…',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
                  ),
                ),
              ] else if (isQueued) ...<Widget>[
                Tooltip(
                  message: '当前任务完成后自动开始',
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: <Widget>[
                      Icon(LucideIcons.clock, size: 13, color: kb.fgFaint),
                      const SizedBox(width: 6),
                      Text(
                        '排队中',
                        style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
                      ),
                    ],
                  ),
                ),
                const Spacer(),
              ] else ...<Widget>[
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
              ],
            ];
            final actions = <Widget>[
              if (canEditQueuedGoal)
                ShadButton.ghost(
                  size: ShadButtonSize.sm,
                  onPressed: canChooseSendMode ? onEditQueuedGoal : null,
                  child: const Text('编辑'),
                ),
              if (isQueued)
                ShadButton.ghost(
                  size: ShadButtonSize.sm,
                  onPressed: onCancelTask,
                  child: Text(
                    '撤销',
                    style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
                  ),
                ),
              if (isBlockedOrCancelled && gapBannerMessage == null && canResume)
                ShadButton.ghost(
                  size: ShadButtonSize.sm,
                  onPressed: onResumeTask,
                  leading: Icon(LucideIcons.play, size: 12, color: kb.primary),
                  child: Text(
                    '继续',
                    style: kb.uiTextStyle(fontSize: 12, color: kb.primary),
                  ),
                ),
            ];
            return LayoutBuilder(
              builder: (context, constraints) {
                if (constraints.maxWidth < 220 && actions.isNotEmpty) {
                  return Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    mainAxisSize: MainAxisSize.min,
                    children: <Widget>[
                      Row(children: leadingChildren),
                      const SizedBox(height: 2),
                      Wrap(
                        alignment: WrapAlignment.end,
                        spacing: 4,
                        runSpacing: 4,
                        children: actions,
                      ),
                    ],
                  );
                }
                return Row(
                  children: <Widget>[
                    ...leadingChildren,
                    if (actions.isNotEmpty) const SizedBox(width: 6),
                    ...actions,
                  ],
                );
              },
            );
          }(),
        ),
      if (hasEarlierMessages)
        Padding(
          padding: const EdgeInsets.only(top: 4, bottom: 2),
          child: Align(
            alignment: Alignment.centerLeft,
            child: ShadButton.ghost(
              size: ShadButtonSize.sm,
              onPressed: onLoadHistory,
              leading: Icon(LucideIcons.history, size: 13, color: kb.fgMuted),
              child: const Text('加载更早消息'),
            ),
          ),
        ),
      if (_hasTrace)
        Padding(
          padding: const EdgeInsets.only(top: 4),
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
            padding: const EdgeInsets.only(top: 10),
            child: AgentUserInputCard(
              key: ValueKey(proposal['id']),
              controller: controller,
              proposal: proposal,
            ),
          )
        else
          Padding(
            padding: const EdgeInsets.only(top: 10),
            child: _ProposalSummaryCard(
              proposal: proposal,
              onTap: () => onShowProposal(proposal),
            ),
          ),
      // Openable deliverables & delivered/draft WorkRefs render BEFORE gap/blocker banner.
      if (deliverables.isNotEmpty)
        Padding(
          padding: const EdgeInsets.only(top: 10),
          child: LayoutBuilder(
            builder: (context, constraints) {
              final twoCol =
                  constraints.maxWidth >= 560 && deliverables.length > 1;
              final cardWidth = twoCol
                  ? (constraints.maxWidth - 10) / 2
                  : constraints.maxWidth.clamp(0.0, 440.0);
              return Wrap(
                spacing: 10,
                runSpacing: 8,
                children: <Widget>[
                  for (final output in deliverables)
                    Builder(
                      builder: (context) {
                        final matchedDelivery = findMatchingOutputDelivery(
                          output,
                          deliveries,
                        );
                        final category = classifyWorkspaceOutput(
                          output,
                          deliveries: deliveries,
                        );
                        final statusBadge = matchedDelivery != null
                            ? agentDeliveryStatusMeta(matchedDelivery['status'])
                            : category == WorkspaceOutputCategory.draft
                            ? agentDeliveryStatusMeta('draft')
                            : null;
                        return SizedBox(
                          width: cardWidth,
                          child: _ArtifactEntryCard(
                            output: output,
                            deliveryStatus: statusBadge,
                            onTap: output['id'] is String
                                ? () => onOpenWorkspaceOutput(
                                    output['id'] as String,
                                  )
                                : null,
                            onModify:
                                onModifyOutput != null && output['id'] is String
                                ? () => onModifyOutput!(output)
                                : null,
                          ),
                        );
                      },
                    ),
                ],
              );
            },
          ),
        ),
      if (extraOpenableDeliveries.isNotEmpty)
        Padding(
          padding: const EdgeInsets.only(top: 8),
          child: Wrap(
            spacing: 8,
            runSpacing: 6,
            children: <Widget>[
              for (final item in extraOpenableDeliveries)
                _DeliveryRefEntryCard(
                  delivery: item,
                  onTap: onOpenWorkRef == null
                      ? null
                      : () => onOpenWorkRef!(agentMap(item['ref'])),
                ),
            ],
          ),
        ),
      if (gapBannerMessage != null)
        AgentStatusBanner(
          key: ValueKey('agent-task-gap-banner-${task['id']}'),
          message: gapBannerMessage,
          tone: hasFailedGap || status == 'cancelled'
              ? KbStatusTone.danger
              : KbStatusTone.warning,
          margin: const EdgeInsets.only(top: 10),
          action: canResume
              ? ShadButton.outline(
                  size: ShadButtonSize.sm,
                  onPressed: onResumeTask,
                  leading: Icon(LucideIcons.play, size: 12, color: kb.primary),
                  child: const Text('继续'),
                )
              : null,
        ),
      if (workflowRecovery.isNotEmpty)
        Padding(
          padding: const EdgeInsets.only(top: 8),
          child: Wrap(spacing: 8, runSpacing: 6, children: workflowRecovery),
        ),
      if (showFooter)
        AgentTaskAnswerFooter(
          completedAnswerActions: completedAnswerActions,
          materials: materials,
          onShowMaterial: onShowMaterial,
        ),
    ];

    if (children.isEmpty) return const SizedBox.shrink();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: children,
    );
  }
}

/// Quiet answer footer with copy/action pills and collapsible `N 份参考来源`.
class AgentTaskAnswerFooter extends StatefulWidget {
  const AgentTaskAnswerFooter({
    super.key,
    required this.completedAnswerActions,
    required this.materials,
    required this.onShowMaterial,
  });

  final Widget? completedAnswerActions;
  final List<Map<String, dynamic>> materials;
  final ValueChanged<Map<String, dynamic>> onShowMaterial;

  @override
  State<AgentTaskAnswerFooter> createState() => _AgentTaskAnswerFooterState();
}

class _AgentTaskAnswerFooterState extends State<AgentTaskAnswerFooter> {
  bool _sourcesExpanded = false;
  bool _triggerHovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final hasActions = widget.completedAnswerActions != null;
    final hasMaterials = widget.materials.isNotEmpty;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        if (hasActions)
          Padding(
            padding: const EdgeInsets.only(top: 10),
            child: Divider(height: 1, color: kb.line),
          ),
        Padding(
          padding: EdgeInsets.only(top: hasActions ? 6 : 8),
          child: Wrap(
            spacing: 6,
            runSpacing: 6,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: <Widget>[
              ?widget.completedAnswerActions,
              if (hasMaterials)
                Semantics(
                  expanded: _sourcesExpanded,
                  button: true,
                  child: MouseRegion(
                    cursor: SystemMouseCursors.click,
                    onEnter: (_) => setState(() => _triggerHovered = true),
                    onExit: (_) => setState(() => _triggerHovered = false),
                    child: InkWell(
                      key: const ValueKey('agent-sources-toggle'),
                      borderRadius: kb.borderRadiusControl,
                      onTap: () =>
                          setState(() => _sourcesExpanded = !_sourcesExpanded),
                      child: AnimatedContainer(
                        duration: KbMotion.fastOf(context),
                        padding: const EdgeInsets.symmetric(
                          horizontal: 8,
                          vertical: 5,
                        ),
                        decoration: BoxDecoration(
                          color: _sourcesExpanded
                              ? kb.subtle
                              : (_triggerHovered
                                    ? kb.hover
                                    : Colors.transparent),
                          borderRadius: kb.borderRadiusControl,
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: <Widget>[
                            Icon(
                              LucideIcons.bookOpen,
                              size: 13,
                              color: kb.fgMuted,
                            ),
                            const SizedBox(width: 5),
                            Text(
                              '${widget.materials.length} 份参考来源',
                              style: kb.uiTextStyle(
                                fontSize: 12,
                                fontWeight: FontWeight.w500,
                                color: _sourcesExpanded || _triggerHovered
                                    ? kb.fg
                                    : kb.fgMuted,
                              ),
                            ),
                            const SizedBox(width: 3),
                            AnimatedRotation(
                              turns: _sourcesExpanded ? 0.5 : 0,
                              duration: KbMotion.fastOf(context),
                              curve: KbMotion.curve,
                              child: Icon(
                                LucideIcons.chevronDown,
                                size: 12.5,
                                color: kb.fgFaint,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
            ],
          ),
        ),
        AnimatedSize(
          duration: KbMotion.expandOf(context),
          curve: KbMotion.curve,
          alignment: Alignment.topCenter,
          child: _sourcesExpanded && hasMaterials
              ? Padding(
                  padding: const EdgeInsets.only(top: 6),
                  child: Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: <Widget>[
                      for (final material in widget.materials)
                        _SourceChip(
                          title: '${material['title'] ?? '参考材料'}',
                          summary:
                              agentMap(material['card'])['summary'] as String?,
                          onTap: () => widget.onShowMaterial(material),
                        ),
                    ],
                  ),
                )
              : const SizedBox.shrink(),
        ),
      ],
    );
  }
}

class _SourceChip extends StatefulWidget {
  const _SourceChip({required this.title, this.summary, required this.onTap});

  final String title;
  final String? summary;
  final VoidCallback onTap;

  @override
  State<_SourceChip> createState() => _SourceChipState();
}

class _SourceChipState extends State<_SourceChip> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final chip = Container(
      constraints: const BoxConstraints(maxWidth: 260),
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5.5),
      decoration: BoxDecoration(
        color: _hovered ? kb.subtle : kb.surface,
        borderRadius: kb.borderRadiusControl,
        boxShadow: kb.shadowCard,
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          Icon(LucideIcons.bookOpen, size: 12.5, color: kb.fgMuted),
          const SizedBox(width: 6),
          Flexible(
            child: Text(
              widget.title,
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

    final wrapped = widget.summary?.trim().isNotEmpty == true
        ? Tooltip(message: widget.summary!.trim(), child: chip)
        : chip;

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

/// Claude Artifacts-style clickable entry card for generated outputs.
class _ArtifactEntryCard extends StatefulWidget {
  const _ArtifactEntryCard({
    required this.output,
    this.deliveryStatus,
    this.onTap,
    this.onModify,
  });

  final Map<String, dynamic> output;
  final ({String label, KbStatusTone tone})? deliveryStatus;
  final VoidCallback? onTap;
  final VoidCallback? onModify;

  @override
  State<_ArtifactEntryCard> createState() => _ArtifactEntryCardState();
}

class _ArtifactEntryCardState extends State<_ArtifactEntryCard> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final output = widget.output;
    final id = output['id'];
    final fileName = '${output['fileName'] ?? '产物文件'}';
    final version = output['version'];
    final versionLabel = version is int && version >= 1 ? 'v$version' : null;
    final meta = _artifactTypeMeta(
      fileName: fileName,
      contentType: output['contentType'] as String?,
    );
    final sizeText = _formatByteSize(output['size']);
    final subtitle = sizeText == null
        ? meta.typeLabel
        : '${meta.typeLabel} · $sizeText';
    final interactive = widget.onTap != null;

    final card = AnimatedContainer(
      key: id is String ? ValueKey('agent-artifact-card-$id') : null,
      duration: KbMotion.fastOf(context),
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      decoration: BoxDecoration(
        color: kb.surface,
        borderRadius: kb.borderRadiusCard,
        boxShadow: _hovered && interactive ? kb.shadowSurface : kb.shadowCard,
      ),
      child: Row(
        children: <Widget>[
          Container(
            width: 40,
            height: 40,
            decoration: BoxDecoration(
              color: kb.subtle,
              borderRadius: kb.borderRadiusControl,
            ),
            alignment: Alignment.center,
            child: Icon(meta.icon, size: 18, color: kb.fg),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                Row(
                  children: <Widget>[
                    Flexible(
                      child: Text(
                        fileName,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: kb.uiTextStyle(
                          fontSize: 13.5,
                          fontWeight: FontWeight.w600,
                          height: 1.3,
                          color: kb.fg,
                        ),
                      ),
                    ),
                    if (versionLabel != null) ...<Widget>[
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
                          versionLabel,
                          style: kb.monoTextStyle(
                            fontSize: 10.5,
                            height: 1.2,
                            color: kb.fgMuted,
                          ),
                        ),
                      ),
                    ],
                    if (widget.deliveryStatus case final status?) ...<Widget>[
                      const SizedBox(width: 6),
                      KbStatusPill(
                        label: status.label,
                        tone: status.tone,
                        padding: const EdgeInsets.symmetric(
                          horizontal: 6,
                          vertical: 1.5,
                        ),
                      ),
                    ],
                  ],
                ),
                const SizedBox(height: 2),
                Text(
                  subtitle,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: kb.uiTextStyle(
                    fontSize: 12,
                    height: 1.3,
                    color: kb.fgMuted,
                  ),
                ),
              ],
            ),
          ),
          if (widget.onModify case final modify?) ...<Widget>[
            const SizedBox(width: 4),
            Tooltip(
              message: '基于此版本继续修改',
              child: InkResponse(
                key: id is String
                    ? ValueKey('agent-artifact-modify-$id')
                    : null,
                onTap: modify,
                radius: 16,
                child: Padding(
                  padding: const EdgeInsets.all(6),
                  child: Icon(
                    LucideIcons.gitBranch,
                    size: 14,
                    color: kb.fgMuted,
                  ),
                ),
              ),
            ),
          ],
          if (interactive) ...<Widget>[
            const SizedBox(width: 4),
            Icon(
              LucideIcons.chevronRight,
              size: 16,
              color: _hovered ? kb.primary : kb.fgFaint,
            ),
          ],
        ],
      ),
    );

    if (!interactive) return card;
    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: Material(
        color: Colors.transparent,
        borderRadius: kb.borderRadiusCard,
        child: InkWell(
          borderRadius: kb.borderRadiusCard,
          onTap: widget.onTap,
          child: card,
        ),
      ),
    );
  }
}

class _DeliveryRefEntryCard extends StatefulWidget {
  const _DeliveryRefEntryCard({required this.delivery, this.onTap});

  final Map<String, dynamic> delivery;
  final VoidCallback? onTap;

  @override
  State<_DeliveryRefEntryCard> createState() => _DeliveryRefEntryCardState();
}

class _DeliveryRefEntryCardState extends State<_DeliveryRefEntryCard> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final delivery = widget.delivery;
    final ref = agentMap(delivery['ref']);
    final statusMeta = agentDeliveryStatusMeta(delivery['status']);
    final label = '${delivery['label'] ?? '交付结果'}';
    final version = ref['refType'] == 'output' && ref['version'] is int
        ? 'v${ref['version']}'
        : ref['refType'] == 'document' &&
              ref['revision'] is int &&
              (ref['revision'] as int) > 0
        ? 'r${ref['revision']}'
        : null;
    final icon = switch (ref['refType']) {
      'document' => LucideIcons.fileText,
      'material' => LucideIcons.bookOpen,
      'capture' => LucideIcons.inbox,
      'output' => LucideIcons.fileOutput,
      _ => LucideIcons.checkCircle2,
    };
    final interactive = widget.onTap != null;
    final chip = AnimatedContainer(
      key: delivery['deliveryId'] is String
          ? ValueKey('agent-delivery-ref-${delivery['deliveryId']}')
          : null,
      duration: KbMotion.fastOf(context),
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
      decoration: BoxDecoration(
        color: _hovered && interactive ? kb.subtle : kb.surface,
        borderRadius: kb.borderRadiusControl,
        boxShadow: kb.shadowCard,
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          Icon(icon, size: 14, color: kb.primary),
          const SizedBox(width: 7),
          Flexible(
            child: Text(
              label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: kb.uiTextStyle(
                fontSize: 12.5,
                fontWeight: FontWeight.w500,
                color: kb.fg,
              ),
            ),
          ),
          if (version != null) ...<Widget>[
            const SizedBox(width: 6),
            Text(
              version,
              style: kb.monoTextStyle(fontSize: 11, color: kb.fgMuted),
            ),
          ],
          const SizedBox(width: 6),
          KbStatusPill(
            label: statusMeta.label,
            tone: statusMeta.tone,
            padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1.5),
          ),
        ],
      ),
    );
    if (!interactive) return chip;
    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: Material(
        color: Colors.transparent,
        borderRadius: BorderRadius.circular(10),
        child: InkWell(
          borderRadius: BorderRadius.circular(10),
          onTap: widget.onTap,
          child: chip,
        ),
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
    final isDocument = kind == 'document_create' || kind == 'document_edit';
    final icon = switch (kind) {
      'document_create' || 'document_edit' => LucideIcons.filePenLine,
      'capture_create' || 'capture_note' => LucideIcons.inbox,
      'mcp_action' => LucideIcons.plug,
      _ => LucideIcons.shieldCheck,
    };
    final pending = proposal['status'] == 'pending';
    final summary = '${proposal['summary'] ?? '提案'}';
    final preview = proposal['preview'] is String
        ? (proposal['preview'] as String).trim()
        : null;
    final diffStats = _extractProposalDiffCounts(proposal);
    final baseRevision = proposal['baseRevision'];
    final showRevision =
        kind == 'document_edit' && baseRevision is int && baseRevision > 0;

    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: Material(
        color: kb.surface,
        borderRadius: kb.borderRadiusCard,
        child: InkWell(
          borderRadius: kb.borderRadiusCard,
          onTap: widget.onTap,
          child: AnimatedContainer(
            duration: KbMotion.fastOf(context),
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
            decoration: BoxDecoration(
              color: kb.surface,
              borderRadius: kb.borderRadiusCard,
              boxShadow: _hovered ? kb.shadowSurface : kb.shadowCard,
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                Row(
                  children: <Widget>[
                    Container(
                      width: 36,
                      height: 36,
                      decoration: BoxDecoration(
                        color: pending ? kb.accentSoft : kb.subtle,
                        borderRadius: kb.borderRadiusControl,
                      ),
                      alignment: Alignment.center,
                      child: Icon(
                        icon,
                        size: 16,
                        color: pending ? kb.accent : kb.fgMuted,
                      ),
                    ),
                    const SizedBox(width: 11),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: <Widget>[
                          Text(
                            summary,
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: kb.uiTextStyle(
                              fontSize: 13.5,
                              fontWeight: FontWeight.w600,
                              height: 1.35,
                              color: kb.fg,
                            ),
                          ),
                          const SizedBox(height: 4),
                          Wrap(
                            spacing: 6,
                            runSpacing: 4,
                            crossAxisAlignment: WrapCrossAlignment.center,
                            children: <Widget>[
                              KbStatusPill(
                                label: meta.label,
                                tone: pending
                                    ? KbStatusTone.primary
                                    : meta.tone,
                                showDot: pending,
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 6,
                                  vertical: 2,
                                ),
                              ),
                              if (showRevision)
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
                                    'v$baseRevision',
                                    style: kb.monoTextStyle(
                                      fontSize: 11,
                                      height: 1.2,
                                      color: kb.fgMuted,
                                    ),
                                  ),
                                ),
                              if (diffStats != null && diffStats.added > 0)
                                _DiffCountPill(
                                  label: '+${diffStats.added}',
                                  added: true,
                                ),
                              if (diffStats != null && diffStats.removed > 0)
                                _DiffCountPill(
                                  label: '-${diffStats.removed}',
                                  added: false,
                                ),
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
                        child: Text(isDocument ? '查看差异' : '审阅'),
                      )
                    else
                      Icon(
                        LucideIcons.chevronRight,
                        size: 16,
                        color: _hovered ? kb.fgMuted : kb.fgFaint,
                      ),
                  ],
                ),
                if (preview != null && preview.isNotEmpty) ...<Widget>[
                  const SizedBox(height: 8),
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.symmetric(
                      horizontal: 9,
                      vertical: 6,
                    ),
                    decoration: BoxDecoration(
                      color: kb.paper,
                      borderRadius: kb.borderRadiusMenuItem,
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

class _DiffCountPill extends StatelessWidget {
  const _DiffCountPill({required this.label, required this.added});

  final String label;
  final bool added;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final bg = added ? kb.successTint : kb.dangerTint;
    final fg = added ? kb.success : kb.danger;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1.5),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(5),
      ),
      child: Text(
        label,
        style: kb.monoTextStyle(
          fontSize: 11,
          fontWeight: FontWeight.w600,
          height: 1.2,
          color: fg,
        ),
      ),
    );
  }
}

({IconData icon, String typeLabel}) _artifactTypeMeta({
  required String fileName,
  String? contentType,
}) {
  final lower = fileName.toLowerCase();
  final mime = contentType?.toLowerCase() ?? '';
  if (lower.endsWith('.html') ||
      lower.endsWith('.htm') ||
      mime.contains('text/html')) {
    return (icon: LucideIcons.globe, typeLabel: 'HTML 页面');
  }
  if (lower.endsWith('.svg') || mime.contains('image/svg+xml')) {
    return (icon: LucideIcons.shapes, typeLabel: 'SVG 矢量图');
  }
  if (lower.endsWith('.png') ||
      lower.endsWith('.jpg') ||
      lower.endsWith('.jpeg') ||
      lower.endsWith('.webp') ||
      lower.endsWith('.gif') ||
      mime.startsWith('image/')) {
    return (icon: LucideIcons.image, typeLabel: '图片');
  }
  if (lower.endsWith('.md') ||
      lower.endsWith('.markdown') ||
      mime.contains('markdown')) {
    return (icon: LucideIcons.fileText, typeLabel: 'Markdown 文档');
  }
  if (lower.endsWith('.csv') ||
      lower.endsWith('.tsv') ||
      mime.contains('csv') ||
      mime.contains('tab-separated')) {
    return (icon: LucideIcons.table, typeLabel: '数据表格');
  }
  if (lower.endsWith('.json') ||
      lower.endsWith('.yaml') ||
      lower.endsWith('.yml') ||
      lower.endsWith('.xml') ||
      mime.contains('json')) {
    return (icon: LucideIcons.fileCode, typeLabel: '结构化数据');
  }
  if (lower.endsWith('.dart') ||
      lower.endsWith('.ts') ||
      lower.endsWith('.tsx') ||
      lower.endsWith('.js') ||
      lower.endsWith('.py') ||
      lower.endsWith('.java') ||
      lower.endsWith('.sh') ||
      lower.endsWith('.css') ||
      lower.endsWith('.sql')) {
    return (icon: LucideIcons.fileCode, typeLabel: '代码文件');
  }
  if (lower.endsWith('.pdf') || mime.contains('pdf')) {
    return (icon: LucideIcons.fileText, typeLabel: 'PDF 文档');
  }
  return (icon: LucideIcons.fileOutput, typeLabel: '产物文件');
}

String? _formatByteSize(Object? raw) {
  if (raw is! int || raw < 0) return null;
  if (raw < 1024) return '$raw B';
  if (raw < 1024 * 1024) {
    final kb = raw / 1024;
    return kb >= 10 ? '${kb.round()} KB' : '${kb.toStringAsFixed(1)} KB';
  }
  final mb = raw / (1024 * 1024);
  return '${mb.toStringAsFixed(1)} MB';
}

({int added, int removed})? _extractProposalDiffCounts(
  Map<String, dynamic> proposal,
) {
  final stats = agentMap(proposal['diffStats']);
  final explicitAdded = proposal['addedLines'] ?? stats['added'];
  final explicitRemoved = proposal['removedLines'] ?? stats['removed'];
  if (explicitAdded is int || explicitRemoved is int) {
    final added = explicitAdded is int ? explicitAdded : 0;
    final removed = explicitRemoved is int ? explicitRemoved : 0;
    if (added > 0 || removed > 0) return (added: added, removed: removed);
  }
  final preview = proposal['preview'];
  if (preview is String && preview.isNotEmpty) {
    var added = 0;
    var removed = 0;
    for (final line in preview.split(RegExp(r'\r?\n'))) {
      if (line.startsWith('+') && !line.startsWith('+++')) {
        added++;
      } else if (line.startsWith('-') && !line.startsWith('---')) {
        removed++;
      }
    }
    if (added > 0 || removed > 0) return (added: added, removed: removed);
  }
  return null;
}
