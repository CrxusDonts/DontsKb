import 'dart:async';
import 'dart:math' as math;

// Shares Flutter Material primitives with the task timeline.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../ui/core/ui_core.dart';
import 'agent_ui_kit.dart';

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
      icon: task['errorCode'] == 'timeout' ? LucideIcons.clock : LucideIcons.x,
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

String agentDelegatedCardMetrics(
  Map<String, dynamic> task, {
  int? liveElapsedMs,
}) {
  final status = task['status'];
  final iterations = agentDelegatedIterationsLabel(task);
  final rawMs = task['durationMs'];
  final effectiveMs = status == 'running' && liveElapsedMs != null
      ? (rawMs is num ? math.max(rawMs.round(), liveElapsedMs) : liveElapsedMs)
      : rawMs;
  final duration = agentDelegatedFormatDuration(effectiveMs);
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

class _DelegatedTaskCardState extends State<_DelegatedTaskCard>
    with TickerProviderStateMixin {
  bool _hovered = false;
  bool _inlineExpanded = false;
  Timer? _elapsedTimer;
  int? _liveElapsedMs;

  AnimationController? _popController;
  Animation<double>? _popScale;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _syncElapsedTimer();
  }

  @override
  void didUpdateWidget(covariant _DelegatedTaskCard oldWidget) {
    super.didUpdateWidget(oldWidget);
    final oldStatus = oldWidget.task['status'];
    final nextStatus = widget.task['status'];
    if (oldStatus == 'running' &&
        nextStatus == 'succeeded' &&
        !KbMotion.isReduced(context)) {
      _triggerCompletionPop();
    }
    if (oldStatus != nextStatus ||
        oldWidget.task['startedAt'] != widget.task['startedAt']) {
      _syncElapsedTimer();
    }
  }

  void _triggerCompletionPop() {
    final controller = _popController ??= AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 420),
    );
    _popScale ??= TweenSequence<double>(<TweenSequenceItem<double>>[
      TweenSequenceItem<double>(
        tween: Tween<double>(
          begin: 0.5,
          end: 1.06,
        ).chain(CurveTween(curve: Curves.easeOutCubic)),
        weight: 60,
      ),
      TweenSequenceItem<double>(
        tween: Tween<double>(
          begin: 1.06,
          end: 1.0,
        ).chain(CurveTween(curve: Curves.easeInOut)),
        weight: 40,
      ),
    ]).animate(controller);
    controller.forward(from: 0);
  }

  void _syncElapsedTimer() {
    final isRunning = widget.task['status'] == 'running';
    final allowAmbient = KbMotion.shouldAnimateAmbient(context);
    final startedAt = widget.task['startedAt'] is String
        ? DateTime.tryParse(widget.task['startedAt'] as String)
        : null;
    if (!isRunning || !allowAmbient || startedAt == null) {
      _elapsedTimer?.cancel();
      _elapsedTimer = null;
      if (!isRunning) _liveElapsedMs = null;
      return;
    }
    void update() {
      if (!mounted) return;
      final elapsed = DateTime.now().difference(startedAt).inMilliseconds;
      if (elapsed >= 0) {
        setState(() => _liveElapsedMs = elapsed);
      }
    }

    _elapsedTimer ??= Timer.periodic(
      const Duration(seconds: 1),
      (_) => update(),
    );
  }

  @override
  void dispose() {
    _elapsedTimer?.cancel();
    _popController?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final compact = isCompactViewport(context);
    final task = widget.task;
    final id = '${task['id'] ?? ''}';
    final status = task['status'];
    final isRunning = status == 'running';
    final isFailed = status == 'failed';
    final isCancelled = status == 'cancelled';
    final role = agentDelegatedRoleLabel(task);
    final statusMeta = agentDelegatedStatusMeta(task);
    final metrics = agentDelegatedCardMetrics(
      task,
      liveElapsedMs: _liveElapsedMs,
    );
    final goal = '${task['goal'] ?? ''}'.trim();
    final thirdLine = _resolveThirdLine(task);

    final baseBorderColor = widget.selected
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

    Widget statusPill = Semantics(
      liveRegion: true,
      child: KbStatusPill(
        label: statusMeta.label,
        tone: statusMeta.tone,
        showDot: statusMeta.showDot,
        breathing: statusMeta.breathing,
        icon: statusMeta.icon,
        padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2.5),
      ),
    );
    if (_popScale case final scale?) {
      statusPill = ScaleTransition(scale: scale, child: statusPill);
    }

    final primaryTap =
        widget.onSelect ??
        () => setState(() => _inlineExpanded = !_inlineExpanded);

    Widget buildCard(Color effectiveBorderColor) => Semantics(
      button: true,
      selected: widget.selected,
      child: MouseRegion(
        cursor: SystemMouseCursors.click,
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
              side: BorderSide(color: effectiveBorderColor, width: borderWidth),
            ),
            clipBehavior: Clip.antiAlias,
            child: Stack(
              children: <Widget>[
                if (widget.selected)
                  Positioned(
                    left: 0,
                    top: 0,
                    bottom: 0,
                    width: 3,
                    child: ColoredBox(color: isFailed ? kb.danger : kb.amber),
                  ),
                Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  mainAxisSize: MainAxisSize.min,
                  children: <Widget>[
                    InkWell(
                      onTap: primaryTap,
                      hoverColor: Colors.transparent,
                      child: Padding(
                        padding: EdgeInsets.fromLTRB(
                          widget.selected ? 17 : 16,
                          12,
                          12,
                          12,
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
                                    crossAxisAlignment:
                                        WrapCrossAlignment.center,
                                    children: [
                                      Icon(
                                        LucideIcons.bot,
                                        size: 14,
                                        color: isRunning ? kb.amber : kb.ink2,
                                      ),
                                      ConstrainedBox(
                                        constraints: const BoxConstraints(
                                          maxWidth: 160,
                                        ),
                                        child: Container(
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
                                      ),
                                      statusPill,
                                    ],
                                  ),
                                ),
                                const SizedBox(width: 6),
                                Row(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    if (metrics.isNotEmpty)
                                      Text(
                                        metrics,
                                        style: kb.tabularTextStyle(
                                          fontSize: 11.5,
                                          color: isFailed
                                              ? kb.danger
                                              : kb.fgMuted,
                                        ),
                                      ),
                                    if (showStop) ...[
                                      if (metrics.isNotEmpty)
                                        const SizedBox(width: 6),
                                      _CardQuickAction(
                                        key: ValueKey(
                                          'agent-delegated-stop-$id',
                                        ),
                                        label: widget.cancelling ? '停止中' : '单停',
                                        color: kb.fgMuted,
                                        busy: widget.cancelling,
                                        onTap: widget.cancelling
                                            ? null
                                            : widget.onCancel,
                                      ),
                                    ] else if (showRetry) ...[
                                      if (metrics.isNotEmpty)
                                        const SizedBox(width: 6),
                                      _CardQuickAction(
                                        key: ValueKey(
                                          'agent-delegated-retry-$id',
                                        ),
                                        label: '重试',
                                        color: isFailed ? kb.danger : kb.fg,
                                        onTap: widget.onRetry,
                                      ),
                                    ],
                                    const SizedBox(width: 2),
                                    Semantics(
                                      button: true,
                                      expanded: _inlineExpanded,
                                      label: _inlineExpanded ? '收起速览' : '展开速览',
                                      child: Tooltip(
                                        message: _inlineExpanded
                                            ? '收起速览'
                                            : '展开速览',
                                        child: GestureDetector(
                                          behavior: HitTestBehavior.opaque,
                                          onTap: () => setState(
                                            () => _inlineExpanded =
                                                !_inlineExpanded,
                                          ),
                                          child: Container(
                                            key: ValueKey(
                                              'agent-delegated-expand-$id',
                                            ),
                                            constraints: BoxConstraints(
                                              minWidth: compact ? 36 : 26,
                                              minHeight: compact ? 36 : 26,
                                            ),
                                            alignment: Alignment.center,
                                            child: AnimatedRotation(
                                              turns: _inlineExpanded
                                                  ? 0.5
                                                  : 0.0,
                                              duration: KbMotion.fastOf(
                                                context,
                                              ),
                                              curve: KbMotion.curve,
                                              child: Icon(
                                                LucideIcons.chevronDown,
                                                size: 14,
                                                color: kb.fgMuted,
                                              ),
                                            ),
                                          ),
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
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
                              if (isRunning && thirdLine.shimmer)
                                KbTextShimmer(
                                  text: thirdLine.text,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: thirdLine.mono
                                      ? kb.monoTextStyle(
                                          fontSize: 11.5,
                                          height: 1.35,
                                          color: kb.fgMuted,
                                        )
                                      : kb.uiTextStyle(
                                          fontSize: 12,
                                          height: 1.38,
                                          color: kb.fgMuted,
                                        ),
                                )
                              else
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
                    KbAnimatedDisclosure(
                      expanded: _inlineExpanded,
                      child: _inlineExpanded
                          ? _buildInlineRail(context, id: id, goal: goal)
                          : null,
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );

    if (_popController case final pop? when pop.isAnimating) {
      return AnimatedBuilder(
        animation: pop,
        builder: (context, _) {
          final flashColor = Color.lerp(
            kb.amber.withValues(alpha: 0.65),
            baseBorderColor,
            pop.value,
          )!;
          return buildCard(flashColor);
        },
      );
    }
    return buildCard(baseBorderColor);
  }

  Widget _buildInlineRail(
    BuildContext context, {
    required String id,
    required String goal,
  }) {
    final kb = context.kb;
    final task = widget.task;
    final status = task['status'];
    final isFailed = status == 'failed';
    final isCancelled = status == 'cancelled';
    final summary = _nonEmpty(task['summary']);
    final errorMessage = _nonEmpty(task['errorMessage']);
    final activity = _nonEmpty(task['currentActivity']);

    return Padding(
      key: ValueKey('agent-delegated-inline-rail-$id'),
      padding: const EdgeInsets.fromLTRB(18, 0, 16, 12),
      child: CustomPaint(
        painter: _DashedLeftRailPainter(color: kb.hairline),
        child: Padding(
          padding: const EdgeInsets.only(left: 12, top: 2, bottom: 2),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              if (goal.isNotEmpty)
                Text(
                  goal,
                  style: kb.uiTextStyle(
                    fontSize: 12.5,
                    height: 1.5,
                    color: kb.fg,
                  ),
                ),
              if (isFailed || isCancelled) ...<Widget>[
                const SizedBox(height: 4),
                Text(
                  errorMessage ?? agentDelegatedFailureHeadline(task),
                  style: kb.uiTextStyle(
                    fontSize: 12,
                    height: 1.5,
                    color: isFailed ? kb.danger : kb.fgMuted,
                  ),
                ),
              ] else if (summary != null) ...<Widget>[
                const SizedBox(height: 4),
                Text(
                  summary,
                  style: kb.uiTextStyle(
                    fontSize: 12,
                    height: 1.5,
                    color: kb.fgMuted,
                  ),
                ),
              ] else if (activity != null) ...<Widget>[
                const SizedBox(height: 4),
                Text(
                  activity,
                  style: kb.monoTextStyle(
                    fontSize: 11.5,
                    height: 1.45,
                    color: kb.fgMuted,
                  ),
                ),
              ],
              if (widget.onSelect != null) ...<Widget>[
                const SizedBox(height: 8),
                InkWell(
                  key: ValueKey('agent-delegated-inline-inspect-$id'),
                  borderRadius: kb.borderRadiusRibbon,
                  onTap: widget.onSelect,
                  child: Padding(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 2,
                      vertical: 3,
                    ),
                    child: Text(
                      '在右侧查看完整轨迹与产出 →',
                      style: kb.uiTextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w500,
                        color: kb.amber,
                      ),
                    ),
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }

  ({String text, bool mono, bool danger, bool shimmer})? _resolveThirdLine(
    Map<String, dynamic> task,
  ) {
    final status = task['status'];
    final activity = _nonEmpty(task['currentActivity']);
    final errorMessage = _nonEmpty(task['errorMessage']);
    final summary = _nonEmpty(task['summary']);

    if (status == 'running') {
      if (activity != null) {
        return (text: '↳ $activity', mono: true, danger: false, shimmer: true);
      }
      if (summary != null) {
        return (text: summary, mono: false, danger: false, shimmer: true);
      }
      return (text: '正在执行子任务…', mono: false, danger: false, shimmer: true);
    }
    if (status == 'failed' || status == 'cancelled') {
      final reason = errorMessage ?? summary;
      if (reason == null) return null;
      return (
        text: _singleLine(reason),
        mono: false,
        danger: status == 'failed' && !widget.selected,
        shimmer: false,
      );
    }
    if (summary != null) {
      return (
        text: _singleLine(summary),
        mono: false,
        danger: false,
        shimmer: false,
      );
    }
    return null;
  }
}

class _DashedLeftRailPainter extends CustomPainter {
  const _DashedLeftRailPainter({required this.color});

  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = color
      ..strokeWidth = 1.5
      ..strokeCap = StrokeCap.round;
    const dash = 4.0;
    const gap = 3.5;
    var y = 2.0;
    while (y < size.height - 2) {
      final end = math.min(y + dash, size.height - 2);
      canvas.drawLine(Offset(0.75, y), Offset(0.75, end), paint);
      y += dash + gap;
    }
  }

  @override
  bool shouldRepaint(covariant _DashedLeftRailPainter oldDelegate) =>
      oldDelegate.color != color;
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
