// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import 'agent_checkpoint.dart';
import 'agent_checkpoint_group.dart';
import 'agent_compaction_status.dart';
import 'agent_controller.dart';
import 'agent_delegated_tasks.dart';
import 'agent_execution_details.dart';
import 'agent_mcp_access_card.dart';
import 'agent_protocol.dart';
import 'agent_schedule_receipt.dart';
import 'agent_system_action_card.dart';
import 'agent_task_answer_footer.dart';
import 'agent_task_deliveries.dart';
import 'agent_task_execution.dart';
import 'agent_task_proposal_summary.dart';
import 'agent_timeline_read.dart';
import 'agent_ui_kit.dart';
import 'agent_user_input_card.dart';

String? agentWorkflowTaskProgress(Map<String, dynamic> task) {
  if (!['queued', 'running'].contains(task['status'])) return null;
  final workflow = agentMap(task['workflow']);
  return switch (workflow['step']) {
    'read_source' => '正在读取来源',
    'draft' => workflow['type'] == 'organize_capture' ? '正在起草内容' : '正在生成新图',
    'render' => '正在渲染新图',
    'visual_review' => '正在检查图表预览',
    'prepare_review' => '正在准备待确认的修改',
    _ => null,
  };
}

List<Widget> agentWorkflowTaskRecovery(
  Map<String, dynamic> task, {
  required bool loadingCaptureSource,
  required void Function(String captureId, {required bool supplement})
  onReadCapture,
  required void Function(String documentId, String? blockId)? onReviewDocument,
}) {
  if (task['status'] != 'blocked') return const [];
  final workflow = agentMap(task['workflow']);
  final blocker = agentTaskBlockerCode(task);
  final capture = workflow['captureId'];
  final document = workflow['documentId'];
  if (workflow['type'] == 'organize_capture' &&
      capture is String &&
      [
        'capture_source_unavailable',
        'tavily_not_configured',
        'scope_required',
        'proposal_rejected',
      ].contains(blocker)) {
    return [
      ShadButton.outline(
        size: ShadButtonSize.sm,
        onPressed: loadingCaptureSource
            ? null
            : () => onReadCapture(capture, supplement: false),
        child: const Text('重新读取并生成'),
      ),
      if (blocker != 'proposal_rejected')
        ShadButton.ghost(
          size: ShadButtonSize.sm,
          onPressed: loadingCaptureSource
              ? null
              : () => onReadCapture(capture, supplement: true),
          child: const Text('补充正文'),
        ),
    ];
  }
  if (workflow['type'] == 'replace_article_diagram' &&
      document is String &&
      onReviewDocument != null &&
      ['revision_conflict', 'proposal_rejected'].contains(blocker)) {
    final blockId = workflow['blockId'];
    return [
      ShadButton.outline(
        size: ShadButtonSize.sm,
        onPressed: () => onReviewDocument(
          document,
          blocker == 'proposal_rejected' && blockId is String ? blockId : null,
        ),
        child: Text(blocker == 'revision_conflict' ? '查看最新版本' : '回到文章重新选图'),
      ),
    ];
  }
  return const [];
}

/// The execution and its answer share the task's native turn and identity.
class AgentRunView extends StatelessWidget {
  const AgentRunView({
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
    this.answer,
    this.selectedDelegatedTaskId,
    this.onOpenDelegatedTask,
    this.onCancelDelegatedTask,
    this.onRetryDelegatedTask,
    this.onScheduleRuns,
    this.onOpenWorkRef,
    this.onOpenDocument,
    this.onOpenCapture,
    this.onBusinessApplied,
    this.onModifyOutput,
    this.onOpenTrace,
  });

  final Widget? answer;
  final String? selectedDelegatedTaskId;
  final ValueChanged<String>? onOpenDelegatedTask;
  final ValueChanged<String>? onCancelDelegatedTask;
  final ValueChanged<Map<String, dynamic>>? onRetryDelegatedTask;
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
  final ValueChanged<Map<String, dynamic>> onOpenWorkspaceOutput;
  final VoidCallback onLoadHistory;
  final VoidCallback onEditQueuedGoal;
  final VoidCallback onCancelTask;
  final VoidCallback onResumeTask;
  final ValueChanged<Map<String, dynamic>> onShowProposal;
  final ValueChanged<Map<String, dynamic>> onShowMaterial;
  final ValueChanged<String>? onScheduleRuns;
  final ValueChanged<Map<String, dynamic>>? onOpenWorkRef;
  final ValueChanged<String>? onOpenDocument;
  final ValueChanged<String>? onOpenCapture;
  final VoidCallback? onBusinessApplied;
  final ValueChanged<Map<String, dynamic>>? onModifyOutput;
  final VoidCallback? onOpenTrace;

  bool get _hasTrace =>
      (task['toolCalls'] is int && (task['toolCalls'] as int) > 0) ||
      agentList(task['liveExecutionItems']).isNotEmpty ||
      task['thinkingSummary'] is String ||
      (task['plan'] is String && (task['plan'] as String).trim().isNotEmpty);

  @override
  Widget build(BuildContext context) {
    return ensureKbShadTheme(context, child: Builder(builder: _buildBody));
  }

  Widget _buildBody(BuildContext context) {
    final kb = context.kb;
    final status = task['status'];
    final statusMeta = agentTaskStatusMeta(status);
    final proposals = agentList(task['proposals']);
    final delegatedTasks = agentList(task['delegatedTasks']);
    final usedSources = agentList(task['usedSources']);
    final hasEarlierMessages =
        agentMap(task['messageHistory'])['nextCursor'] is String;
    final rawAction = task['currentAction'];
    final autoCompacting = isAgentTaskAutoCompacting(task);
    final currentAction =
        workflowProgress ??
        (rawAction is String && rawAction.isNotEmpty && rawAction != 'model'
            ? rawAction.startsWith('preparing:')
                  ? '正在准备：${agentExecutionToolLabel(rawAction)}'
                  : rawAction == 'context_compaction'
                  ? '正在自动压缩上下文'
                  : agentExecutionToolLabel(rawAction)
            : null);

    final isQueued = status == 'queued';
    final isRunning = status == 'running';
    final isStopping = status == 'stopping';
    final isBlockedOrCancelled = status == 'blocked' || status == 'cancelled';
    final isWaitingWithoutCards =
        status == 'waiting_confirmation' && proposals.isEmpty;

    final deliveries = AgentTaskDeliveries.fromTask(task);
    final canResume = deliveries.canResume;
    final showRunningControlBar =
        (isRunning || isStopping) &&
        (!_hasTrace || workflowProgress != null) &&
        !(autoCompacting && workflowProgress == null);
    final showInlineControlBar =
        isQueued ||
        showRunningControlBar ||
        (isBlockedOrCancelled && deliveries.gapMessage == null) ||
        isWaitingWithoutCards ||
        canEditQueuedGoal;
    final showFooter = completedAnswerActions != null || usedSources.isNotEmpty;

    String? articleTitle(Map<String, dynamic> proposal) {
      final ref = appliedArticleRef(proposal);
      if (ref == null) return null;
      final visibleRefs = controller.snapshot?.visibleRefs ?? const [];
      final key = agentWorkRefKey(ref);
      final exactTitle = visibleRefs
          .where((r) => agentWorkRefKey(agentMap(r['ref'])) == key)
          .firstOrNull?['title'];
      if (exactTitle is String && exactTitle.trim().isNotEmpty) {
        return exactTitle.trim();
      }
      final docId = ref['documentId'];
      if (docId is String && docId.isNotEmpty) {
        final sameDocTitle = visibleRefs.where((r) {
          final candidate = agentMap(r['ref']);
          return candidate['refType'] == 'document' &&
              candidate['documentId'] == docId;
        }).firstOrNull?['title'];
        if (sameDocTitle is String && sameDocTitle.trim().isNotEmpty) {
          return sameDocTitle.trim();
        }
      }
      return null;
    }

    final children = <Widget>[
      if (task['readOnly'] == true)
        Padding(
          padding: const EdgeInsets.only(top: 4, bottom: 2),
          child: Text(
            '任务只读',
            style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
          ),
        ),
      if (task['id'] case final String taskId)
        for (final issue in controller.taskRequests.failuresFor(taskId))
          KbBanner(
            message: issue.message,
            tone: KbStatusTone.danger,
            trailing: ShadButton.ghost(
              size: ShadButtonSize.sm,
              onPressed: issue.retry,
              child: const Text('重试'),
            ),
            rounded: true,
            margin: const EdgeInsets.fromLTRB(16, 8, 16, 4),
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
          ),
      if (showInlineControlBar)
        Padding(
          padding: const EdgeInsets.only(top: 2, bottom: 4),
          child: () {
            final leadingChildren = <Widget>[
              if (isRunning && currentAction == null) ...<Widget>[
                const Padding(
                  padding: EdgeInsets.symmetric(vertical: 6),
                  child: KbSpinner(label: 'Agent 正在响应'),
                ),
                const Spacer(),
              ] else if (isRunning || isStopping) ...<Widget>[
                KbSpinner(color: kb.amber),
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
              if (isBlockedOrCancelled &&
                  deliveries.gapMessage == null &&
                  canResume)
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
              onPressed: () {
                const AgentTimelineRead().dispatch(context);
                onLoadHistory();
              },
              leading: Icon(LucideIcons.history, size: 13, color: kb.fgMuted),
              child: const Text('加载更早消息'),
            ),
          ),
        ),
      if (_hasTrace || status == 'completed')
        Padding(
          padding: const EdgeInsets.only(top: 4),
          child: AgentTaskExecution(
            key: ValueKey((task['id'], task['goalRevision'])),
            api: api,
            task: task,
            historyVersion: controller.executionHistoryVersion,
            createdSchedule:
                controller.schedules?.forTask(task['id']).isNotEmpty == true,
            taskStream: task['id'] is String
                ? controller.taskStreamListenable(task['id'] as String)
                : null,
            onOpenFile: onOpenWorkspaceFile,
            onOpenTrace: onOpenTrace,
          ),
        ),
      AgentTaskCompactionStatus(
        task: task,
        taskStream: task['id'] is String
            ? controller.taskStreamListenable(task['id'] as String)
            : null,
        onOpenTrace: onOpenTrace,
      ),
      if (delegatedTasks.isNotEmpty)
        AgentDelegatedTasks(
          taskId: task['id'] as String?,
          tasks: delegatedTasks,
          selectedTaskId: selectedDelegatedTaskId,
          cancellingIds: {
            if (task['id'] case final String taskId)
              for (final child in delegatedTasks)
                if (child['id'] case final String childId
                    when controller.isCancellingDelegatedTask(taskId, childId))
                  childId,
          },
          onSelect: onOpenDelegatedTask,
          onCancel: onCancelDelegatedTask,
          onRetry: onRetryDelegatedTask,
        ),
      ?answer,
      for (final segment in groupAgentTaskProposals(proposals))
        if (segment case AgentCheckpointGroupSegment(
          proposals: final groupProposals,
        ))
          AgentCheckpointGroup(
            key: ValueKey('checkpoint-group-${groupProposals.first['id']}'),
            proposals: groupProposals,
            resolveTitle: articleTitle,
            restoreVersion: (documentId, revision, baseRevision) =>
                restoreDocumentVersionApi(
                  controller.api,
                  documentId,
                  revision,
                  baseRevision,
                ),
            onInspect: onShowProposal,
            onRestored: onBusinessApplied,
          )
        else if (segment case AgentSingleProposalSegment(:final proposal))
          if (proposal['kind'] == 'mcp_access')
            Padding(
              padding: const EdgeInsets.only(top: 10),
              child: AgentMcpAccessCard(
                key: ValueKey(proposal['id']),
                controller: controller,
                proposal: proposal,
              ),
            )
          else if (proposal['kind'] == 'user_input')
            Padding(
              padding: const EdgeInsets.only(top: 10),
              child: AgentUserInputCard(
                key: ValueKey(proposal['id']),
                controller: controller,
                proposal: proposal,
              ),
            )
          else if (proposal['kind'] == 'system_action')
            Padding(
              padding: const EdgeInsets.only(top: 10),
              child: AgentSystemActionCard(
                key: ValueKey(proposal['id']),
                controller: controller,
                proposal: proposal,
                onOpenWorkRef: onOpenWorkRef,
                onOpenDocument: onOpenDocument,
                onOpenCapture: onOpenCapture,
                onApplied: (_) => onBusinessApplied?.call(),
              ),
            )
          else if (isAutoAppliedCheckpointProposal(proposal))
            AgentCheckpoint(
              key: ValueKey('checkpoint-${proposal['id']}'),
              proposal: proposal,
              articleTitle: articleTitle(proposal),
              loadDetail: controller.proposal,
              restoreVersion: (documentId, revision, baseRevision) =>
                  restoreDocumentVersionApi(
                    controller.api,
                    documentId,
                    revision,
                    baseRevision,
                  ),
              onInspect: () => onShowProposal(proposal),
              onRestored: onBusinessApplied,
            )
          else
            Padding(
              padding: const EdgeInsets.only(top: 10),
              child: AgentTaskProposalSummary(
                key: ValueKey(proposal['id']),
                loadDetail: controller.proposal,
                proposal: proposal,
                articleTitle: articleTitle(proposal),
                onOpenArticle: switch (appliedArticleRef(proposal)) {
                  {'documentId': final String id} when onOpenDocument != null =>
                    () => onOpenDocument!(id),
                  _ => null,
                },
                onTap: () => onShowProposal(proposal),
              ),
            ),
      if (deliveries.hasOpenable)
        AgentTaskDeliveryEntries(
          key: ValueKey((task['id'], task['goalRevision'])),
          deliveries: deliveries,
          onOpenWorkspaceOutput: onOpenWorkspaceOutput,
          onOpenWorkRef: onOpenWorkRef,
          onModifyOutput: onModifyOutput,
        ),
      if (deliveries.gapMessage != null)
        AgentTaskDeliveryGap(
          key: ValueKey('agent-task-gap-banner-${task['id']}'),
          deliveries: deliveries,
          onResumeTask: onResumeTask,
        ),
      if (workflowRecovery.isNotEmpty)
        Padding(
          padding: const EdgeInsets.only(top: 8),
          child: Wrap(spacing: 8, runSpacing: 6, children: workflowRecovery),
        ),
      if (showFooter)
        AgentTaskAnswerFooter(
          completedAnswerActions: completedAnswerActions,
          usedSources: usedSources,
          answerText: task['answer'] is String ? task['answer'] as String : '',
          onShowMaterial: onShowMaterial,
        ),
      if (controller.schedules case final schedules?)
        for (final record in schedules.forTask(task['id']))
          AgentScheduleReceipt(
            key: ValueKey(record.id),
            record: record,
            store: schedules,
            onRuns: onScheduleRuns == null
                ? null
                : () => onScheduleRuns!(record.id),
          ),
    ];

    if (children.isEmpty) return const SizedBox.shrink();
    if (isCompactViewport(context)) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: children,
      );
    }
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        ExcludeSemantics(
          child: Container(
            width: 28,
            height: 28,
            decoration: BoxDecoration(
              color: kb.well,
              shape: BoxShape.circle,
              border: Border.all(color: kb.rimFlat, width: 0.5),
            ),
            alignment: Alignment.center,
            child: Icon(LucideIcons.bot, color: kb.ink2, size: 14),
          ),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: children,
          ),
        ),
      ],
    );
  }
}
