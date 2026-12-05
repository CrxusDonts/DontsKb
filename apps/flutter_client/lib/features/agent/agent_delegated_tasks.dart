// Shares Flutter Material primitives with the task timeline.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';

/// Shared display helpers for delegated subagent summaries and details.
String agentDelegatedRoleLabel(Map<String, dynamic> task) {
  final raw = task['role'];
  final trimmed = raw is String ? raw.trim() : '';
  return trimmed.isEmpty ? '子任务' : trimmed;
}

String? agentDelegatedFormatDuration(Object? rawMs) {
  if (rawMs is! num || rawMs < 0) return null;
  final ms = rawMs.round();
  if (ms < 1000) return '${ms}ms';
  final seconds = (ms / 1000).round();
  if (seconds < 600) return '${seconds}s';
  final minutes = seconds ~/ 60;
  final rem = seconds % 60;
  return rem == 0 ? '${minutes}m' : '${minutes}m ${rem}s';
}

String agentDelegatedFormatCount(int value) {
  final raw = '$value';
  if (raw.length <= 3) return raw;
  final buffer = StringBuffer();
  for (var i = 0; i < raw.length; i++) {
    if (i > 0 && (raw.length - i) % 3 == 0) buffer.write(',');
    buffer.write(raw[i]);
  }
  return buffer.toString();
}

String? agentDelegatedShortErrorLabel(Object? errorCode, {Object? durationMs}) {
  final dur = agentDelegatedFormatDuration(durationMs);
  return switch (errorCode) {
    'timeout' => dur == null ? '超时' : '超时 $dur',
    'max_iterations' => '轮次上限',
    'budget_exhausted' => '预算用尽',
    'model_gate_timeout' => '排队超时',
    'model_error' => '模型异常',
    'empty_result' => '未产出结果',
    'cancelled_by_user' => '已手动停止',
    'parent_cancelled' => '随父任务停止',
    'internal_error' => '执行异常',
    _ => null,
  };
}

String agentDelegatedFailureHeadline(Map<String, dynamic> task) {
  final dur = agentDelegatedFormatDuration(task['durationMs']);
  final maxIter = task['maxIterations'];
  return switch (task['errorCode']) {
    'timeout' => dur == null ? '执行超时' : '执行超时（达到 $dur 上限）',
    'max_iterations' => maxIter is int ? '已达到 $maxIter 轮迭代上限' : '已达到迭代轮次上限',
    'budget_exhausted' => '执行预算已用尽',
    'model_gate_timeout' => '等待模型调度超时',
    'model_error' => '模型调用出现异常',
    'empty_result' => '子任务未返回有效结果',
    'cancelled_by_user' => '已手动停止此子任务',
    'parent_cancelled' => '父任务已停止，此子任务随之结束',
    'internal_error' => '执行过程遇到内部异常',
    _ => task['status'] == 'cancelled' ? '此子任务已取消' : '子任务未能完成',
  };
}

({
  String label,
  KbStatusTone tone,
  bool showDot,
  bool breathing,
  IconData? icon,
})
agentDelegatedStatusMeta(Map<String, dynamic> task) {
  final status = task['status'];
  return switch (status) {
    'running' => (
      label: '运行中',
      tone: KbStatusTone.primary,
      showDot: true,
      breathing: true,
      icon: null,
    ),
    'succeeded' => (
      label: '已完成',
      tone: KbStatusTone.success,
      showDot: false,
      breathing: false,
      icon: LucideIcons.check,
    ),
    'failed' => (
      label:
          agentDelegatedShortErrorLabel(
            task['errorCode'],
            durationMs: task['durationMs'],
          ) ??
          '失败',
      tone: KbStatusTone.danger,
      showDot: false,
      breathing: false,
      icon: LucideIcons.x,
    ),
    'cancelled' => (
      label: '已取消',
      tone: KbStatusTone.neutral,
      showDot: false,
      breathing: false,
      icon: LucideIcons.ban,
    ),
    _ => (
      label: '状态未知',
      tone: KbStatusTone.neutral,
      showDot: false,
      breathing: false,
      icon: null,
    ),
  };
}

String? agentDelegatedIterationsLabel(Map<String, dynamic> task) {
  final iter = task['iterationCount'];
  final maxIter = task['maxIterations'];
  if (iter is int && maxIter is int && maxIter > 0) {
    return '$iter/$maxIter 轮';
  }
  if (iter is int && iter > 0) {
    return '$iter 轮';
  }
  return null;
}

String agentDelegatedCardMetrics(Map<String, dynamic> task) {
  final status = task['status'];
  final iterations = agentDelegatedIterationsLabel(task);
  final duration = agentDelegatedFormatDuration(task['durationMs']);
  if (status == 'succeeded') {
    return duration ?? iterations ?? '';
  }
  if (status == 'failed' &&
      task['errorCode'] == 'timeout' &&
      duration != null) {
    return iterations ?? '';
  }
  return [?iterations, ?duration].join(' · ');
}

String agentDelegatedRedelegatePrompt(Map<String, dynamic> task) {
  final role = agentDelegatedRoleLabel(task);
  final goal = '${task['goal'] ?? ''}'.trim();
  return '请重新委派「$role」子任务，目标：$goal。如已有冻结材料可直接复用。';
}

String agentDelegatedAdjustPrompt(Map<String, dynamic> task) {
  final role = agentDelegatedRoleLabel(task);
  final goal = '${task['goal'] ?? ''}'.trim();
  return '请调整「$role」子任务的要求后重新委派（原目标：$goal）：';
}

String agentDelegatedFollowUpPrompt(Map<String, dynamic> task) {
  final role = agentDelegatedRoleLabel(task);
  final goal = '${task['goal'] ?? ''}'.trim();
  return '基于「$role」子任务的结果（$goal），继续分析：';
}

/// A parent task's server-projected child jobs, in delegation order.
class AgentDelegatedTasks extends StatelessWidget {
  const AgentDelegatedTasks({
    super.key,
    required this.tasks,
    this.selectedTaskId,
    this.cancellingIds = const <String>{},
    this.onSelect,
    this.onCancel,
    this.onRetry,
  });

  final List<Map<String, dynamic>> tasks;
  final String? selectedTaskId;
  final Set<String> cancellingIds;
  final ValueChanged<String>? onSelect;
  final ValueChanged<String>? onCancel;
  final ValueChanged<Map<String, dynamic>>? onRetry;

  @override
  Widget build(BuildContext context) {
    if (tasks.isEmpty) return const SizedBox.shrink();
    final kb = context.kb;
    var running = 0;
    var succeeded = 0;
    var failed = 0;
    var timeouts = 0;
    var cancelled = 0;
    for (final task in tasks) {
      switch (task['status']) {
        case 'running':
          running++;
        case 'succeeded':
          succeeded++;
        case 'failed':
          failed++;
          if (task['errorCode'] == 'timeout') timeouts++;
        case 'cancelled':
          cancelled++;
      }
    }
    final phaseLabel = running > 0
        ? (tasks.length > 1 ? '并行执行中' : '执行中')
        : tasks.length > 1
        ? '并行委派'
        : null;
    final showBreakdown = running == 0
        ? (failed > 0 || cancelled > 0)
        : (failed > 0);
    final issueLabel = failed > 0
        ? (timeouts == failed ? '$timeouts 超时' : '$failed 失败')
        : null;

    return Padding(
      padding: const EdgeInsets.only(top: 10, bottom: 4),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Row(
              children: [
                Expanded(
                  child: Semantics(
                    header: true,
                    child: Text.rich(
                      TextSpan(
                        style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
                        children: [
                          TextSpan(text: '子任务 · ${tasks.length} 项'),
                          if (showBreakdown && succeeded > 0)
                            TextSpan(text: ' · $succeeded 完成'),
                          if (showBreakdown && issueLabel != null) ...[
                            const TextSpan(text: ' · '),
                            TextSpan(
                              text: issueLabel,
                              style: kb.uiTextStyle(
                                fontSize: 12,
                                color: kb.danger,
                              ),
                            ),
                          ],
                          if (showBreakdown && cancelled > 0)
                            TextSpan(text: ' · $cancelled 已取消'),
                        ],
                      ),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                ),
                if (phaseLabel != null) ...[
                  const SizedBox(width: 8),
                  Text(
                    phaseLabel,
                    style: kb.uiTextStyle(fontSize: 11.5, color: kb.fgFaint),
                  ),
                ],
              ],
            ),
          ),
          for (var i = 0; i < tasks.length; i++) ...[
            if (i > 0) const SizedBox(height: 8),
            _DelegatedTaskCard(
              key: ValueKey(tasks[i]['id'] as String),
              task: tasks[i],
              selected:
                  selectedTaskId != null && tasks[i]['id'] == selectedTaskId,
              cancelling: cancellingIds.contains(tasks[i]['id']),
              onSelect: onSelect == null
                  ? null
                  : () => onSelect!(tasks[i]['id'] as String),
              onCancel: onCancel == null
                  ? null
                  : () => onCancel!(tasks[i]['id'] as String),
              onRetry: onRetry == null ? null : () => onRetry!(tasks[i]),
            ),
          ],
        ],
      ),
    );
  }
}

class _DelegatedTaskCard extends StatefulWidget {
  const _DelegatedTaskCard({
    required super.key,
    required this.task,
    required this.selected,
    required this.cancelling,
    this.onSelect,
    this.onCancel,
    this.onRetry,
  });

  final Map<String, dynamic> task;
  final bool selected;
  final bool cancelling;
  final VoidCallback? onSelect;
  final VoidCallback? onCancel;
  final VoidCallback? onRetry;

  @override
  State<_DelegatedTaskCard> createState() => _DelegatedTaskCardState();
}

class _DelegatedTaskCardState extends State<_DelegatedTaskCard> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final task = widget.task;
    final id = '${task['id'] ?? ''}';
    final status = task['status'];
    final isRunning = status == 'running';
    final isFailed = status == 'failed';
    final isCancelled = status == 'cancelled';
    final role = agentDelegatedRoleLabel(task);
    final statusMeta = agentDelegatedStatusMeta(task);
    final metrics = agentDelegatedCardMetrics(task);
    final goal = '${task['goal'] ?? ''}'.trim();
    final thirdLine = _resolveThirdLine(task);

    final borderColor = widget.selected
        ? (isFailed ? kb.danger.withValues(alpha: 0.75) : kb.amber)
        : kb.rimFlat;
    final borderWidth = widget.selected ? 1.2 : 0.5;
    final backgroundColor = widget.selected
        ? kb.glassSolid
        : _hovered
        ? Color.alphaBlend(kb.hover, kb.glassSolid)
        : kb.glassSolid;

    final showStop = isRunning && widget.onCancel != null;
    final showRetry = (isFailed || isCancelled) && widget.onRetry != null;

    return Semantics(
      button: widget.onSelect != null,
      selected: widget.selected,
      child: MouseRegion(
        cursor: widget.onSelect != null
            ? SystemMouseCursors.click
            : MouseCursor.defer,
        onEnter: (_) => setState(() => _hovered = true),
        onExit: (_) => setState(() => _hovered = false),
        child: DecoratedBox(
          decoration: BoxDecoration(
            borderRadius: kb.borderRadiusTile,
            boxShadow: kb.shadowGlass,
          ),
          child: Material(
            color: backgroundColor,
            shape: RoundedRectangleBorder(
              borderRadius: kb.borderRadiusTile,
              side: BorderSide(color: borderColor, width: borderWidth),
            ),
            clipBehavior: Clip.antiAlias,
            child: InkWell(
              onTap: widget.onSelect,
              hoverColor: Colors.transparent,
              child: Padding(
                padding: const EdgeInsets.symmetric(
                  horizontal: 16,
                  vertical: 12,
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.center,
                      children: [
                        Expanded(
                          child: Wrap(
                            spacing: 6,
                            runSpacing: 4,
                            crossAxisAlignment: WrapCrossAlignment.center,
                            children: [
                              Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 9,
                                  vertical: 3,
                                ),
                                decoration: BoxDecoration(
                                  color: kb.well,
                                  borderRadius: kb.borderRadiusFull,
                                ),
                                child: Text(
                                  role,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: kb.uiTextStyle(
                                    fontSize: 11.5,
                                    fontWeight: FontWeight.w500,
                                    height: 1.2,
                                    color: kb.ink,
                                  ),
                                ),
                              ),
                              Semantics(
                                liveRegion: true,
                                child: KbStatusPill(
                                  label: statusMeta.label,
                                  tone: statusMeta.tone,
                                  showDot: statusMeta.showDot,
                                  breathing: statusMeta.breathing,
                                  icon: statusMeta.icon,
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 7,
                                    vertical: 2.5,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                        if (metrics.isNotEmpty || showStop || showRetry) ...[
                          const SizedBox(width: 8),
                          Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              if (metrics.isNotEmpty)
                                Text(
                                  metrics,
                                  style: kb.monoTextStyle(
                                    fontSize: 11.5,
                                    color: isFailed ? kb.danger : kb.fgMuted,
                                  ),
                                ),
                              if (showStop) ...[
                                if (metrics.isNotEmpty)
                                  const SizedBox(width: 8),
                                _CardQuickAction(
                                  key: ValueKey('agent-delegated-stop-$id'),
                                  label: widget.cancelling ? '停止中' : '单停',
                                  color: kb.fgMuted,
                                  busy: widget.cancelling,
                                  onTap: widget.cancelling
                                      ? null
                                      : widget.onCancel,
                                ),
                              ] else if (showRetry) ...[
                                if (metrics.isNotEmpty)
                                  const SizedBox(width: 8),
                                _CardQuickAction(
                                  key: ValueKey('agent-delegated-retry-$id'),
                                  label: '重试',
                                  color: isFailed ? kb.danger : kb.fg,
                                  onTap: widget.onRetry,
                                ),
                              ],
                            ],
                          ),
                        ],
                      ],
                    ),
                    const SizedBox(height: 6),
                    Text(
                      goal,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: kb.uiTextStyle(
                        fontSize: 13.5,
                        fontWeight: FontWeight.w600,
                        height: 1.38,
                        color: kb.fg,
                      ),
                    ),
                    if (thirdLine != null) ...[
                      const SizedBox(height: 3),
                      Text(
                        thirdLine.text,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: thirdLine.mono
                            ? kb.monoTextStyle(
                                fontSize: 11.5,
                                height: 1.35,
                                color: thirdLine.danger
                                    ? kb.danger
                                    : kb.fgMuted,
                              )
                            : kb.uiTextStyle(
                                fontSize: 12,
                                height: 1.38,
                                color: thirdLine.danger
                                    ? kb.danger
                                    : kb.fgMuted,
                              ),
                      ),
                    ],
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }

  ({String text, bool mono, bool danger})? _resolveThirdLine(
    Map<String, dynamic> task,
  ) {
    final status = task['status'];
    final activity = _nonEmpty(task['currentActivity']);
    final errorMessage = _nonEmpty(task['errorMessage']);
    final summary = _nonEmpty(task['summary']);

    if (status == 'running') {
      if (activity != null) {
        return (text: '↳ $activity', mono: true, danger: false);
      }
      if (summary != null) {
        return (text: summary, mono: false, danger: false);
      }
      return null;
    }
    if (status == 'failed' || status == 'cancelled') {
      final reason = errorMessage ?? summary;
      if (reason == null) return null;
      return (
        text: _singleLine(reason),
        mono: false,
        danger: status == 'failed' && !widget.selected,
      );
    }
    if (summary != null) {
      return (text: _singleLine(summary), mono: false, danger: false);
    }
    return null;
  }
}

class _CardQuickAction extends StatelessWidget {
  const _CardQuickAction({
    super.key,
    required this.label,
    required this.color,
    this.busy = false,
    this.onTap,
  });

  final String label;
  final Color color;
  final bool busy;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Material(
      color: Colors.transparent,
      child: InkWell(
        borderRadius: kb.borderRadiusFull,
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 3),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (busy) ...[
                KbSpinner(size: 10, color: color),
                const SizedBox(width: 4),
              ],
              Text(
                label,
                style: kb.uiTextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w500,
                  color: onTap == null ? kb.fgFaint : color,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

String? _nonEmpty(Object? raw) {
  if (raw is! String) return null;
  final trimmed = raw.trim();
  return trimmed.isEmpty ? null : trimmed;
}

String _singleLine(String raw) => raw.replaceAll(RegExp(r'\s*\r?\n\s*'), ' ');
