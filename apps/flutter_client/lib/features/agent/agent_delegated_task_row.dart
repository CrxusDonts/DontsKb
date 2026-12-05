import 'dart:async';

// Shares Flutter Material primitives with the task timeline.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_delegated_task_controls.dart';
import 'agent_delegated_tasks_helpers.dart';
import 'agent_ui_kit.dart';

class AgentDelegatedTaskRow extends StatefulWidget {
  const AgentDelegatedTaskRow({
    required super.key,
    required this.task,
    required this.selected,
    required this.cancelling,
    required this.cancelError,
    required this.compact,
    required this.narrow,
    this.onSelect,
    this.onCancel,
    this.onRetry,
  });

  final Map<String, dynamic> task;
  final bool selected;
  final bool cancelling;
  final bool cancelError;
  final bool compact;
  final bool narrow;
  final VoidCallback? onSelect;
  final VoidCallback? onCancel;
  final VoidCallback? onRetry;

  @override
  State<AgentDelegatedTaskRow> createState() => _AgentDelegatedTaskRowState();
}

class _AgentDelegatedTaskRowState extends State<AgentDelegatedTaskRow>
    with TickerProviderStateMixin {
  bool _hovered = false;
  bool _pressed = false;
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
  void didUpdateWidget(covariant AgentDelegatedTaskRow oldWidget) {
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
      duration: const Duration(milliseconds: 360),
    );
    _popScale ??= TweenSequence<double>(<TweenSequenceItem<double>>[
      TweenSequenceItem<double>(
        tween: Tween<double>(
          begin: 0.55,
          end: 1.15,
        ).chain(CurveTween(curve: Curves.easeOutCubic)),
        weight: 60,
      ),
      TweenSequenceItem<double>(
        tween: Tween<double>(
          begin: 1.15,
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

  Widget _buildLeadingIcon(KbTokens kb, Object? status, Object? errorCode) {
    Widget icon;
    switch (status) {
      case 'succeeded':
        icon = Icon(LucideIcons.check, size: 15, color: kb.success);
        if (_popScale case final scale?) {
          icon = ScaleTransition(scale: scale, child: icon);
        }
      case 'running':
        icon = AgentDelegatedRunningAmberDot(color: kb.amber);
      case 'failed':
        icon = Icon(
          errorCode == 'timeout' ? LucideIcons.clock : LucideIcons.circleAlert,
          size: 15,
          color: kb.danger,
        );
      case 'cancelled':
        icon = Icon(LucideIcons.ban, size: 15, color: kb.ink3);
      default:
        icon = Icon(LucideIcons.circleAlert, size: 15, color: kb.ink3);
    }
    return SizedBox(width: 20, child: Center(child: icon));
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final task = widget.task;
    final id = '${task['id'] ?? ''}';
    final status = task['status'];
    final errorCode = task['errorCode'];
    final isRunning = status == 'running';
    final isFailed = status == 'failed';
    final isCancelled = status == 'cancelled';
    final isInteractive = widget.onSelect != null;

    final title = agentDelegatedDisplayTitle(task);
    final metrics = agentDelegatedCardMetrics(
      task,
      liveElapsedMs: _liveElapsedMs,
      includeIterations: !widget.narrow,
    );

    final Widget? subline;
    if (isRunning) {
      subline = KbTextShimmer(
        text: agentDelegatedLiveActivity(task),
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: kb.uiTextStyle(fontSize: 12, height: 1.35, color: kb.ink2),
      );
    } else if (isFailed) {
      subline = Text(
        agentDelegatedFailureReason(task),
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: kb.uiTextStyle(fontSize: 12, height: 1.35, color: kb.danger),
      );
    } else if (isCancelled) {
      subline = Text(
        agentDelegatedCancelReason(task),
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: kb.uiTextStyle(fontSize: 12, height: 1.35, color: kb.ink2),
      );
    } else {
      subline = null;
    }

    final hasSubline = subline != null;
    final minHeight = widget.compact
        ? (hasSubline ? 64.0 : 54.0)
        : (hasSubline ? 54.0 : 44.0);

    final showStop = isRunning && widget.onCancel != null;
    final showRetry = (isFailed || isCancelled) && widget.onRetry != null;

    final rowBg = widget.selected
        ? (isFailed
              ? kb.dangerTint.withValues(alpha: 0.45)
              : kb.well.withValues(alpha: 0.72))
        : (isInteractive && _hovered)
        ? kb.hover
        : Colors.transparent;

    final titleWeight = isRunning
        ? FontWeight.w600
        : isCancelled
        ? FontWeight.w400
        : FontWeight.w500;
    final titleColor = isCancelled ? kb.ink2 : kb.ink;

    final chevronColor = widget.selected
        ? (isFailed ? kb.danger : kb.amber)
        : (_hovered && isInteractive ? kb.ink2 : kb.ink3);

    final reduced = KbMotion.isReduced(context);

    final Widget rowContent = Stack(
      children: <Widget>[
        AnimatedContainer(
          duration: KbMotion.fastOf(context),
          curve: KbMotion.curve,
          constraints: BoxConstraints(minHeight: minHeight),
          color: rowBg,
          padding: EdgeInsets.symmetric(
            horizontal: 14,
            vertical: widget.compact ? 8 : 9,
          ),
          alignment: Alignment.centerLeft,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            mainAxisSize: MainAxisSize.min,
            mainAxisAlignment: MainAxisAlignment.center,
            children: <Widget>[
              Row(
                crossAxisAlignment: CrossAxisAlignment.center,
                children: <Widget>[
                  _buildLeadingIcon(kb, status, errorCode),
                  const SizedBox(width: 6),
                  Expanded(
                    child: Tooltip(
                      message: title,
                      waitDuration: const Duration(milliseconds: 500),
                      child: Text(
                        title,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: kb.uiTextStyle(
                          fontSize: 13.5,
                          fontWeight: titleWeight,
                          height: 1.35,
                          color: titleColor,
                        ),
                      ),
                    ),
                  ),
                  if (metrics.isNotEmpty ||
                      showStop ||
                      showRetry ||
                      isInteractive) ...<Widget>[
                    const SizedBox(width: 8),
                    Row(
                      mainAxisSize: MainAxisSize.min,
                      children: <Widget>[
                        if (metrics.isNotEmpty)
                          Text(
                            metrics,
                            style: kb.tabularTextStyle(
                              fontSize: 12,
                              color: kb.ink2,
                            ),
                          ),
                        if (showStop) ...<Widget>[
                          if (metrics.isNotEmpty) const SizedBox(width: 8),
                          AgentDelegatedQuickAction(
                            key: ValueKey('agent-delegated-stop-$id'),
                            label: widget.cancelling ? '停止中' : '单停',
                            foreground: kb.ink2,
                            hoverForeground: kb.ink,
                            background: kb.well.withValues(alpha: 0.8),
                            hoverBackground: kb.well,
                            compact: widget.compact,
                            busy: widget.cancelling,
                            onTap: widget.cancelling ? null : widget.onCancel,
                          ),
                        ] else if (showRetry) ...<Widget>[
                          if (metrics.isNotEmpty) const SizedBox(width: 8),
                          AgentDelegatedQuickAction(
                            key: ValueKey('agent-delegated-retry-$id'),
                            label: '重试',
                            foreground: isFailed ? kb.danger : kb.ink2,
                            hoverForeground: isFailed ? kb.danger : kb.ink,
                            background: isFailed
                                ? kb.dangerTint.withValues(alpha: 0.75)
                                : kb.well.withValues(alpha: 0.8),
                            hoverBackground: isFailed ? kb.dangerTint : kb.well,
                            compact: widget.compact,
                            onTap: widget.onRetry,
                          ),
                        ],
                        if (isInteractive) ...<Widget>[
                          const SizedBox(width: 6),
                          AnimatedSlide(
                            offset: !reduced && _hovered
                                ? const Offset(0.14, 0)
                                : Offset.zero,
                            duration: KbMotion.fastOf(context),
                            curve: KbMotion.curve,
                            child: Icon(
                              LucideIcons.chevronRight,
                              size: 14,
                              color: chevronColor,
                            ),
                          ),
                        ],
                      ],
                    ),
                  ],
                ],
              ),
              if (subline != null)
                Padding(
                  padding: const EdgeInsets.only(left: 26, top: 2),
                  child: subline,
                ),
              if (widget.cancelError)
                Padding(
                  padding: const EdgeInsets.only(left: 26, top: 4),
                  child: Semantics(
                    liveRegion: true,
                    child: Text(
                      '停止请求尚未确认，请稍后重试。',
                      style: kb.uiTextStyle(
                        fontSize: 11.5,
                        height: 1.35,
                        color: kb.danger,
                      ),
                    ),
                  ),
                ),
            ],
          ),
        ),
        if (widget.selected)
          Positioned(
            left: 4,
            top: 8,
            bottom: 8,
            width: 2.5,
            child: DecoratedBox(
              decoration: BoxDecoration(
                color: isFailed ? kb.danger : kb.amber,
                borderRadius: kb.borderRadiusFull,
              ),
            ),
          ),
      ],
    );

    if (!isInteractive) {
      return Semantics(
        container: true,
        selected: widget.selected,
        child: rowContent,
      );
    }

    return Semantics(
      button: true,
      selected: widget.selected,
      child: Focus(
        onKeyEvent: (_, event) {
          if (event is KeyDownEvent &&
              (event.logicalKey == LogicalKeyboardKey.enter ||
                  event.logicalKey == LogicalKeyboardKey.space)) {
            widget.onSelect?.call();
            return KeyEventResult.handled;
          }
          return KeyEventResult.ignored;
        },
        child: MouseRegion(
          cursor: SystemMouseCursors.click,
          onEnter: (_) => setState(() => _hovered = true),
          onExit: (_) => setState(() {
            _hovered = false;
            _pressed = false;
          }),
          child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTapDown: (_) => setState(() => _pressed = true),
            onTapUp: (_) => setState(() => _pressed = false),
            onTapCancel: () => setState(() => _pressed = false),
            onTap: widget.onSelect,
            child: reduced
                ? rowContent
                : AnimatedScale(
                    scale: _pressed ? 0.985 : 1.0,
                    duration: KbMotion.pressOf(context),
                    curve: KbMotion.curve,
                    child: rowContent,
                  ),
          ),
        ),
      ),
    );
  }
}
