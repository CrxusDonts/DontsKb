import 'package:flutter/foundation.dart' show ValueListenable;
// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_controller.dart';
import 'agent_inline_ref.dart';
import 'agent_local_submission_bar.dart';
import 'agent_memory_update_pill.dart';
import 'agent_protocol.dart';
import 'agent_schedule_time.dart';
import 'agent_thread_support.dart';
import 'agent_thread_widgets.dart';
import 'agent_transcript.dart';
import 'agent_ui_kit.dart';

Widget? buildAgentThreadMessageMenu(
  BuildContext context, {
  required AgentForkAnchor? anchor,
  required ValueChanged<AgentForkAnchor>? onFork,
  required bool forkEnabled,
}) {
  final kb = context.kb;
  if (anchor == null || onFork == null) return null;
  return PopupMenuButton<AgentForkAnchor>(
    tooltip: '消息操作',
    constraints: const BoxConstraints(minWidth: 32, minHeight: 32),
    padding: EdgeInsets.zero,
    enabled: forkEnabled,
    icon: Icon(LucideIcons.ellipsis, size: 16, color: kb.fgMuted),
    onSelected: onFork,
    itemBuilder: (menuContext) => [
      kbPopupMenuItem<AgentForkAnchor>(
        menuContext,
        value: anchor,
        icon: LucideIcons.gitFork,
        label: '从这里另开对话',
      ),
    ],
  );
}

Widget buildAgentThreadEntry(
  BuildContext context, {
  required AgentStreamEntry entry,
  required double contentWidth,
  required bool compact,
  required bool forkEnabled,
  required ValueChanged<AgentForkAnchor>? onFork,
  required ValueChanged<String>? onScheduledTask,
  required ValueChanged<Map<String, dynamic>>? onOpenWorkRef,
  required ValueChanged<Map<String, dynamic>>? onOpenSentReference,
  required ValueChanged<Map<String, dynamic>>? onShowMaterial,
  required ValueListenable<AgentTaskStreamState> Function(String taskId)?
  taskStreamFor,
  required ({String title, String? versionLabel}) Function(
    Map<String, dynamic> ref,
  )
  describeWorkRef,
  required GlobalKey Function(String taskId) keyForTask,
  required Widget Function(
    BuildContext context,
    Map<String, dynamic> task,
    Widget? answer,
    Widget? menu,
  )
  runBuilder,
  ValueChanged<String>? onRetryLocalMessage,
  ValueChanged<String>? onEditLocalMessage,
  ValueChanged<String>? onDiscardLocalMessage,
  VoidCallback? onEditLatestTask,
  bool isEditingLatestTask = false,
  VoidCallback? onOpenSettings,
  List<AgentMemoryUpdateEvent> memoryUpdates = const [],
  AgentMemoryRevokeCallback? onRevokeMemory,
  VoidCallback? onOpenMemorySettings,
  bool inlineMenu = true,
  bool isLastEntry = false,
  bool hasActiveTask = false,
  List<Map<String, dynamic>> usedSources = const [],
  String? streamTaskId,
  Map<String, dynamic>? currentTask,
  List<Map<String, dynamic>> conversationTasks = const [],
  void Function(String taskId, Map<String, dynamic> output)?
  onOpenWorkspaceOutput,
}) {
  final kb = context.kb;
  final handleInlineRef = onOpenWorkspaceOutput != null || onOpenWorkRef != null
      ? (AgentInlineRef ref) => dispatchAgentInlineRef(
          ref,
          currentTask: currentTask,
          conversationTasks: conversationTasks,
          onOpenWorkspaceOutput: onOpenWorkspaceOutput,
          onOpenWorkRef: onOpenWorkRef,
        )
      : null;
  Map<String, dynamic>? resolveInlineOutput(String taskId, String outputId) =>
      resolveAgentInlineOutputRef(
        taskId,
        outputId,
        currentTask: currentTask,
        conversationTasks: conversationTasks,
      )?.output;
  final menu = inlineMenu
      ? buildAgentThreadMessageMenu(
          context,
          anchor: entry.forkAnchor,
          onFork: onFork,
          forkEnabled: forkEnabled,
        )
      : null;
  return switch (entry) {
    AgentScheduleEvent(
      :final taskId,
      :final instruction,
      :final scheduledFor,
    ) =>
      ListTile(
        contentPadding: EdgeInsets.zero,
        leading: const Icon(LucideIcons.calendarClock, size: 18),
        title: const Text('定时任务已触发'),
        subtitle: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(instruction),
            if (scheduledFor != null)
              Text(
                localScheduleInstant(scheduledFor),
                style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
              ),
            Wrap(
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                if (taskId != null && onScheduledTask != null)
                  TextButton(
                    onPressed: () => onScheduledTask(taskId),
                    child: const Text('查看本次运行'),
                  ),
                IconButton(
                  tooltip: '复制定时任务指令',
                  icon: const Icon(LucideIcons.copy, size: 14),
                  onPressed: () async {
                    try {
                      await Clipboard.setData(ClipboardData(text: instruction));
                    } on PlatformException {
                      if (context.mounted) {
                        showKbToast(
                          context,
                          '无法复制指令。',
                          tone: KbStatusTone.warning,
                        );
                      }
                    }
                  },
                ),
                ?menu,
              ],
            ),
          ],
        ),
      ),
    AgentStreamGoal(
      :final text,
      :final taskId,
      :final sourceRef,
      :final sentReferences,
      :final isActiveTask,
      :final authoredByUser,
      :final pending,
      :final failed,
      :final waiting,
      :final localStatus,
      :final errorReason,
      :final actionHint,
      :final operationId,
    ) =>
      Padding(
        padding: const EdgeInsets.only(top: 12, bottom: 10),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            Align(
              alignment: authoredByUser
                  ? Alignment.centerRight
                  : Alignment.centerLeft,
              child: Column(
                crossAxisAlignment: authoredByUser
                    ? CrossAxisAlignment.end
                    : CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  if (sourceRef != null &&
                      agentMap(sourceRef['ref']).isNotEmpty) ...<Widget>[
                    ConstrainedBox(
                      constraints: BoxConstraints(
                        maxWidth: (contentWidth * 0.80).clamp(180.0, 608.0),
                      ),
                      child: AgentThreadSourceRefBadgePill(
                        key: taskId == null
                            ? null
                            : ValueKey('agent-source-ref-badge-$taskId'),
                        title: '${sourceRef['title'] ?? '引用对象'}',
                        versionLabel: sourceRef['versionLabel'] as String?,
                        active: isActiveTask,
                        onTap: onOpenWorkRef == null
                            ? null
                            : () => onOpenWorkRef(agentMap(sourceRef['ref'])),
                      ),
                    ),
                    const SizedBox(height: 6),
                  ],
                  if (!authoredByUser)
                    Text(
                      '任务目标',
                      style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
                    ),
                  AgentThreadGoalBubble(
                    authoredByUser: authoredByUser,
                    menu: menu,
                    text: text,
                    compact: compact,
                    maxBubbleWidth: (contentWidth * 0.80).clamp(180.0, 608.0),
                    allowCopy: !pending && text.trim().isNotEmpty,
                    onEdit: onEditLatestTask,
                    isEditing: isEditingLatestTask,
                  ),
                  if (sentReferences.isNotEmpty)
                    Wrap(
                      alignment: WrapAlignment.end,
                      spacing: 4,
                      runSpacing: 4,
                      children: [
                        for (final item in sentReferences)
                          AgentThreadWorkRefPill(
                            ref: agentMap(item['ref']),
                            title: '${item['title'] ?? '引用对象'}',
                            prefix: item['purpose'] == 'edit_target'
                                ? '要修改的${agentMap(item['ref'])['refType'] == 'document' ? '文章' : '内容'}'
                                : '我附带的${agentMap(item['ref'])['refType'] == 'document' ? '文章' : '上下文'}',
                            versionLabel: item['versionLabel'] as String?,
                            onTap: onOpenSentReference == null
                                ? null
                                : () => onOpenSentReference(
                                    agentMap(item['ref']),
                                  ),
                          ),
                      ],
                    ),
                  if (localStatus == 'unconfirmed' ||
                      localStatus == 'rejected' ||
                      failed)
                    AgentLocalSubmissionBar(
                      localStatus: localStatus == 'unconfirmed'
                          ? 'unconfirmed'
                          : 'rejected',
                      maxWidth: (contentWidth * 0.80).clamp(180.0, 608.0),
                      errorReason: errorReason,
                      actionHint: actionHint,
                      operationId: operationId,
                      onRetry: onRetryLocalMessage,
                      onEdit: onEditLocalMessage,
                      onDiscard: onDiscardLocalMessage,
                      onOpenSettings: onOpenSettings,
                    ),
                  if (localStatus != 'unconfirmed' &&
                      localStatus != 'rejected' &&
                      !failed &&
                      waiting)
                    Padding(
                      padding: const EdgeInsets.only(top: 4),
                      child: Semantics(
                        label: '等待发送',
                        child: Tooltip(
                          message: '等待发送',
                          child: Icon(
                            LucideIcons.clock,
                            size: 13,
                            color: kb.fgFaint,
                          ),
                        ),
                      ),
                    ),
                ],
              ),
            ),
            if (pending &&
                localStatus == 'sending' &&
                !failed &&
                !waiting &&
                !hasActiveTask &&
                isLastEntry)
              const Padding(
                padding: EdgeInsets.only(top: 8),
                child: Align(
                  alignment: Alignment.centerLeft,
                  child: Padding(
                    padding: EdgeInsets.symmetric(vertical: 6),
                    child: KbSpinner(label: 'Agent 正在响应'),
                  ),
                ),
              ),
          ],
        ),
      ),
    AgentStreamAssistant(
      :final text,
      :final isStreaming,
      :final isProcessNote,
      :final references,
    ) =>
      Padding(
        padding: EdgeInsets.only(
          top: isProcessNote ? 2 : 6,
          bottom: isProcessNote ? 6 : 6,
        ),
        child: Align(
          alignment: Alignment.centerLeft,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: [
              if (isProcessNote)
                Container(
                  padding: const EdgeInsets.only(left: 11),
                  decoration: BoxDecoration(
                    border: Border(
                      left: BorderSide(color: kb.hairline, width: 0.5),
                    ),
                  ),
                  child: AgentMarkdownView(
                    data: text,
                    isStreaming: false,
                    compact: true,
                    muted: true,
                    usedSources: usedSources,
                    onShowMaterial: onShowMaterial,
                    onOpenInlineRef: handleInlineRef,
                    resolveInlineRefOutput: resolveInlineOutput,
                  ),
                )
              else ...[
                if (isStreaming &&
                    streamTaskId != null &&
                    taskStreamFor != null)
                  ValueListenableBuilder<AgentTaskStreamState>(
                    valueListenable: taskStreamFor(streamTaskId),
                    builder: (context, live, _) => AgentMarkdownView(
                      data: live.currentText.isNotEmpty
                          ? live.currentText
                          : text,
                      isStreaming: true,
                      compact: compact,
                      usedSources: usedSources,
                      onShowMaterial: onShowMaterial,
                      onOpenInlineRef: handleInlineRef,
                      resolveInlineRefOutput: resolveInlineOutput,
                    ),
                  )
                else
                  AgentMarkdownView(
                    data: text,
                    isStreaming: isStreaming,
                    compact: compact,
                    usedSources: usedSources,
                    onShowMaterial: onShowMaterial,
                    onOpenInlineRef: handleInlineRef,
                    resolveInlineRefOutput: resolveInlineOutput,
                  ),
                if (references.isNotEmpty) ...<Widget>[
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: <Widget>[
                      for (final ref in references)
                        Builder(
                          builder: (context) {
                            final info = describeWorkRef(ref);
                            return AgentThreadWorkRefPill(
                              ref: ref,
                              title: info.title,
                              versionLabel: info.versionLabel,
                              onTap: onOpenWorkRef == null
                                  ? null
                                  : () => onOpenWorkRef(ref),
                            );
                          },
                        ),
                    ],
                  ),
                ],
              ],
              ?menu,
            ],
          ),
        ),
      ),
    AgentRunTurn(:final task, :final interim, :final answer) => Padding(
      key: keyForTask(task['id'] as String),
      padding: const EdgeInsets.only(bottom: 16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          runBuilder(
            context,
            task,
            interim.isEmpty && answer == null
                ? null
                : Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      for (final note in interim)
                        KeyedSubtree(
                          key: ValueKey(note.id),
                          child: buildAgentThreadEntry(
                            context,
                            entry: note,
                            contentWidth: contentWidth,
                            compact: compact,
                            forkEnabled: forkEnabled,
                            onFork: onFork,
                            onScheduledTask: onScheduledTask,
                            onOpenWorkRef: onOpenWorkRef,
                            onOpenSentReference: onOpenSentReference,
                            onShowMaterial: onShowMaterial,
                            taskStreamFor: taskStreamFor,
                            describeWorkRef: describeWorkRef,
                            keyForTask: keyForTask,
                            runBuilder: runBuilder,
                            usedSources: agentList(task['usedSources']),
                            currentTask: task,
                            conversationTasks: conversationTasks,
                            onOpenWorkspaceOutput: onOpenWorkspaceOutput,
                          ),
                        ),
                      if (answer != null)
                        KeyedSubtree(
                          key: ValueKey(answer.id),
                          child: buildAgentThreadEntry(
                            context,
                            entry: answer,
                            contentWidth: contentWidth,
                            compact: compact,
                            forkEnabled: forkEnabled,
                            onFork: onFork,
                            onScheduledTask: onScheduledTask,
                            onOpenWorkRef: onOpenWorkRef,
                            onOpenSentReference: onOpenSentReference,
                            onShowMaterial: onShowMaterial,
                            taskStreamFor: taskStreamFor,
                            describeWorkRef: describeWorkRef,
                            keyForTask: keyForTask,
                            runBuilder: runBuilder,
                            inlineMenu: false,
                            usedSources: agentList(task['usedSources']),
                            streamTaskId: task['id'] as String?,
                            currentTask: task,
                            conversationTasks: conversationTasks,
                            onOpenWorkspaceOutput: onOpenWorkspaceOutput,
                          ),
                        ),
                    ],
                  ),
            buildAgentThreadMessageMenu(
              context,
              anchor: answer?.forkAnchor,
              onFork: onFork,
              forkEnabled: forkEnabled,
            ),
          ),
          if (memoryUpdates.isNotEmpty)
            Padding(
              padding: EdgeInsets.only(left: compact ? 0 : 40, top: 8),
              child: Align(
                alignment: Alignment.centerLeft,
                child: AgentMemoryUpdatePill(
                  events: memoryUpdates,
                  onRevokeMemory: onRevokeMemory,
                  onOpenMemorySettings: onOpenMemorySettings,
                ),
              ),
            ),
        ],
      ),
    ),
    AgentCompactionSummary(
      :final id,
      :final summary,
      :final compactedTurns,
      :final sourceChars,
      :final summaryChars,
      :final instruction,
    ) =>
      Padding(
        padding: const EdgeInsets.symmetric(vertical: 12),
        child: AgentThreadCompactionDivider(
          entryId: id,
          summary: summary,
          compactedTurns: compactedTurns,
          sourceChars: sourceChars,
          summaryChars: summaryChars,
          instruction: instruction,
        ),
      ),
  };
}
