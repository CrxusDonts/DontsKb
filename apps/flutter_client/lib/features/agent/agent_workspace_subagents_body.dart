// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../ui/core/ui_core.dart';
import 'agent_delegated_tasks.dart';
import 'agent_protocol.dart';
import 'agent_ui_kit.dart';
import 'agent_workspace_subagents_header.dart';
import 'agent_workspace_subagents_helpers.dart';
import 'agent_workspace_subagents_sections.dart';
import 'agent_workspace_subagents_trace.dart';

class AgentWorkspaceSubagentsBody extends StatelessWidget {
  const AgentWorkspaceSubagentsBody({
    super.key,
    required this.displaySummary,
    required this.displayDetail,
    required this.switchingChild,
    required this.loading,
    required this.updating,
    required this.initialError,
    required this.incrementalError,
    required this.cancelError,
    required this.isCancelling,
    required this.contextExpanded,
    required this.diagnosticExpanded,
    required this.traceManualExpanded,
    required this.copied,
    required this.onStopChild,
    required this.onCopyOutput,
    required this.onToggleContext,
    required this.onToggleDiagnostic,
    required this.onToggleTrace,
    required this.onRetryInitial,
    required this.onRetryIncremental,
    required this.onOpenMaterial,
    required this.onRedelegate,
    required this.onAdjustAndRerun,
    required this.onFollowUp,
  });

  final Map<String, dynamic> displaySummary;
  final Map<String, dynamic>? displayDetail;
  final bool switchingChild;
  final bool loading;
  final bool updating;
  final bool initialError;
  final bool incrementalError;
  final bool cancelError;
  final bool isCancelling;
  final bool contextExpanded;
  final bool diagnosticExpanded;
  final bool? traceManualExpanded;
  final bool copied;
  final ValueChanged<String> onStopChild;
  final ValueChanged<String> onCopyOutput;
  final VoidCallback onToggleContext;
  final VoidCallback onToggleDiagnostic;
  final ValueChanged<bool> onToggleTrace;
  final VoidCallback onRetryInitial;
  final VoidCallback onRetryIncremental;
  final ValueChanged<Map<String, dynamic>> onOpenMaterial;
  final ValueChanged<Map<String, dynamic>>? onRedelegate;
  final ValueChanged<Map<String, dynamic>>? onAdjustAndRerun;
  final ValueChanged<Map<String, dynamic>>? onFollowUp;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final compact = isCompactViewport(context);

    final task = resolveEffectiveDelegatedTask(displaySummary, displayDetail);
    final childId = '${task['id'] ?? ''}';
    final status = task['status'];
    final isRunning = status == 'running';
    final isFailed = status == 'failed';
    final isCancelled = status == 'cancelled';
    final isSucceeded = status == 'succeeded';

    final role = agentDelegatedDisplayTitle(task);
    final goal = '${task['goal'] ?? ''}'.trim();
    final contextText = kbNonEmptyString(displayDetail?['context']) ?? '';
    final fullOutputRaw = kbNonEmptyString(displayDetail?['fullOutput']) ?? '';
    final fallbackSummary = kbNonEmptyString(task['summary']) ?? '';
    final outputText = fullOutputRaw.isNotEmpty
        ? fullOutputRaw
        : (isSucceeded ? fallbackSummary : '');
    final outputTruncated = displayDetail?['outputTruncated'] == true;
    final summaryTruncated = task['truncated'] == true;
    final outputChars = task['fullResultChars'] is int
        ? task['fullResultChars'] as int
        : (outputText.isNotEmpty ? outputText.characters.length : null);
    final steps = agentList(displayDetail?['steps']);
    final materials = agentList(displayDetail?['materials']);
    final errorDiagnostic =
        kbNonEmptyString(displayDetail?['errorDiagnostic']) ?? '';

    final defaultTraceExpanded = !(isSucceeded && outputText.isNotEmpty);
    final traceExpanded = traceManualExpanded ?? defaultTraceExpanded;

    final iterations = agentDelegatedIterationsLabel(task);
    final duration = agentDelegatedFormatDuration(task['durationMs']);
    final toolCalls = task['toolCallCount'];
    final toolCallsLabel = toolCalls is int && toolCalls > 0
        ? '$toolCalls 次工具调用'
        : null;
    final metaParts = <String>[
      if (isRunning)
        '运行中'
      else if (isSucceeded)
        '已完成'
      else if (isCancelled)
        '已取消'
      else
        '${agentDelegatedShortErrorLabel(task['errorCode']) ?? '执行'}失败',
      ?iterations,
      if (duration != null) isRunning ? '已用 $duration' : duration,
      if (isSucceeded && outputChars != null)
        '${agentDelegatedFormatCount(outputChars)} 字'
      else
        ?toolCallsLabel,
    ];

    final showCompactBottomBar =
        compact && isSucceeded && outputText.isNotEmpty;

    return ColoredBox(
      color: Colors.transparent,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Expanded(
            child: SelectionArea(
              child: ListView(
                padding: const EdgeInsets.fromLTRB(16, 14, 16, 24),
                children: [
                  if (switchingChild) ...[
                    Padding(
                      padding: const EdgeInsets.only(bottom: 10),
                      child: KbLoadingStatus(
                        '正在加载子任务详情…',
                        style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
                      ),
                    ),
                  ],
                  AgentWorkspaceSubagentsMetaHeader(
                    compact: compact,
                    role: role,
                    metaText: metaParts.join(' · '),
                    isRunning: isRunning,
                    isFailed: isFailed,
                    isCancelled: isCancelled,
                    isSucceeded: isSucceeded,
                    isCancelling: isCancelling,
                    copied: copied,
                    outputText: outputText,
                    task: task,
                    onStop: () => onStopChild(childId),
                    onCopyOutput: () => onCopyOutput(outputText),
                    onFollowUp: onFollowUp,
                  ),
                  if (cancelError) ...[
                    const SizedBox(height: 10),
                    const KbBanner(
                      message: '停止请求尚未确认，请稍后重试。',
                      tone: KbStatusTone.danger,
                      rounded: true,
                      margin: EdgeInsets.zero,
                    ),
                  ],
                  const SizedBox(height: 12),
                  AgentWorkspaceSubagentsGoalBlock(
                    goal: goal,
                    compact: compact,
                  ),
                  if (contextText.isNotEmpty) ...[
                    const SizedBox(height: 10),
                    AgentWorkspaceSubagentsContextDisclosure(
                      contextText: contextText,
                      expanded: contextExpanded,
                      onToggle: onToggleContext,
                    ),
                  ],
                  if (isFailed || isCancelled) ...[
                    const SizedBox(height: 14),
                    AgentWorkspaceSubagentsDiagnosticBanner(
                      task: task,
                      isFailed: isFailed,
                      materialsCount: materials.length,
                      errorDiagnostic: errorDiagnostic,
                      expanded: diagnosticExpanded,
                      onToggleExpanded: onToggleDiagnostic,
                      onRedelegate: onRedelegate,
                      onAdjustAndRerun: onAdjustAndRerun,
                    ),
                  ],
                  if (loading && displayDetail == null) ...[
                    const SizedBox(height: 14),
                    const AgentLoadingPlaceholder(lines: 4),
                  ] else if (initialError && displayDetail == null) ...[
                    const SizedBox(height: 14),
                    KbBanner(
                      message: '无法读取子任务详情与执行轨迹。',
                      tone: KbStatusTone.danger,
                      rounded: true,
                      margin: EdgeInsets.zero,
                      trailing: ShadButton.outline(
                        size: ShadButtonSize.sm,
                        onPressed: onRetryInitial,
                        child: const Text('重试'),
                      ),
                    ),
                  ],
                  if (incrementalError && displayDetail != null) ...[
                    const SizedBox(height: 12),
                    KbBanner(
                      message: '最新轨迹步骤尚未同步，请重试。',
                      tone: KbStatusTone.warning,
                      rounded: true,
                      margin: EdgeInsets.zero,
                      trailing: ShadButton.outline(
                        size: ShadButtonSize.sm,
                        onPressed: onRetryIncremental,
                        child: const Text('重新同步'),
                      ),
                    ),
                  ],
                  if (displayDetail != null) ...[
                    const SizedBox(height: 16),
                    AgentWorkspaceSubagentsTraceSection(
                      steps: steps,
                      materials: materials,
                      expanded: traceExpanded,
                      collapsedCompactStyle:
                          isSucceeded && outputText.isNotEmpty,
                      updating: updating || switchingChild,
                      onToggleExpanded: () => onToggleTrace(!traceExpanded),
                      onOpenMaterial: onOpenMaterial,
                    ),
                  ],
                  if (outputText.isNotEmpty) ...[
                    const SizedBox(height: 18),
                    AgentWorkspaceSubagentsOutputSection(
                      outputText: outputText,
                      outputChars: outputChars,
                      summaryTruncated: summaryTruncated,
                      outputTruncated: outputTruncated,
                      compact: compact,
                    ),
                  ],
                  if (materials.isNotEmpty) ...[
                    const SizedBox(height: 18),
                    Divider(height: 0.5, thickness: 0.5, color: kb.hairline),
                    const SizedBox(height: 14),
                    AgentWorkspaceSubagentsMaterialsSection(
                      materials: materials,
                      preserved: isFailed || isCancelled,
                      onOpenMaterial: onOpenMaterial,
                    ),
                  ],
                ],
              ),
            ),
          ),
          if (showCompactBottomBar) ...[
            Divider(height: 0.5, thickness: 0.5, color: kb.hairline),
            SafeArea(
              top: false,
              child: Container(
                color: kb.readingSurfaceSolid,
                padding: const EdgeInsets.fromLTRB(16, 10, 16, 10),
                child: Row(
                  children: [
                    if (onFollowUp != null) ...[
                      Expanded(
                        child: ShadButton(
                          key: const ValueKey(
                            'agent-subagent-mobile-followup-button',
                          ),
                          onPressed: () => onFollowUp!(task),
                          child: const Text('基于此结果追问'),
                        ),
                      ),
                      const SizedBox(width: 10),
                    ],
                    ShadButton.outline(
                      key: const ValueKey('agent-subagent-mobile-copy-button'),
                      onPressed: () => onCopyOutput(outputText),
                      child: Text(copied ? '已复制' : '复制 Markdown'),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}
