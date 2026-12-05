import 'dart:math' as math;

// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_trace_builder.dart';

String formatAgentTraceTickLabel(double seconds) {
  if (seconds == 0) return '0s';
  if (seconds < 1) return '${seconds.toStringAsFixed(1)}s';
  if (seconds >= 60 && seconds % 60 == 0) {
    return '${(seconds / 60).round()}m';
  }
  return '${seconds.round()}s';
}

String formatAgentTraceSpanDuration(double? seconds) {
  if (seconds == null || !seconds.isFinite) return '运行中';
  if (seconds < 0.1) return '${(seconds * 1000).round()}ms';
  if (seconds < 600) return '${seconds.toStringAsFixed(1)}s';
  final total = seconds.round();
  final mins = total ~/ 60;
  final rem = total % 60;
  return rem == 0 ? '${mins}m' : '${mins}m ${rem}s';
}

class AgentTraceLegendDot extends StatelessWidget {
  const AgentTraceLegendDot({
    super.key,
    required this.color,
    required this.label,
  });

  final Color color;
  final String label;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        Container(
          width: 7,
          height: 7,
          decoration: BoxDecoration(color: color, shape: BoxShape.circle),
        ),
        const SizedBox(width: 5),
        Text(label, style: kb.uiTextStyle(fontSize: 11, color: kb.ink2)),
      ],
    );
  }
}

class AgentTraceRulerHeader extends StatelessWidget {
  const AgentTraceRulerHeader({
    super.key,
    required this.ticks,
    required this.domainMax,
  });

  final List<double> ticks;
  final double domainMax;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return LayoutBuilder(
      builder: (context, constraints) {
        final w = constraints.maxWidth;
        return Stack(
          clipBehavior: Clip.none,
          children: <Widget>[
            for (var i = 0; i < ticks.length; i++)
              Positioned(
                left: i == ticks.length - 1
                    ? null
                    : (domainMax > 0 ? (ticks[i] / domainMax) * w : 0.0),
                right: i == ticks.length - 1 ? 0 : null,
                top: 0,
                bottom: 0,
                child: Align(
                  alignment: i == ticks.length - 1
                      ? Alignment.centerRight
                      : Alignment.centerLeft,
                  child: Text(
                    formatAgentTraceTickLabel(ticks[i]),
                    style: kb.tabularTextStyle(fontSize: 10.5, color: kb.ink3),
                  ),
                ),
              ),
          ],
        );
      },
    );
  }
}

class AgentTraceGridLinesPainter extends CustomPainter {
  const AgentTraceGridLinesPainter({
    required this.ticks,
    required this.domainMax,
    required this.color,
  });

  final List<double> ticks;
  final double domainMax;
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    if (domainMax <= 0 || size.width <= 0) return;
    final paint = Paint()
      ..color = color
      ..strokeWidth = 0.5;
    for (final tick in ticks) {
      final x = (tick / domainMax).clamp(0.0, 1.0) * size.width;
      canvas.drawLine(Offset(x, 0), Offset(x, size.height), paint);
    }
  }

  @override
  bool shouldRepaint(covariant AgentTraceGridLinesPainter oldDelegate) =>
      oldDelegate.domainMax != domainMax ||
      oldDelegate.color != color ||
      oldDelegate.ticks.length != ticks.length;
}

class AgentTraceWaterfallRow extends StatefulWidget {
  const AgentTraceWaterfallRow({
    super.key,
    required this.span,
    required this.depth,
    required this.labelWidth,
    required this.domainMax,
    required this.liveNowSeconds,
    required this.selected,
    required this.expanded,
    required this.loadingChildren,
    required this.onTap,
    this.onToggleExpand,
  });

  final AgentTraceSpan span;
  final int depth;
  final double labelWidth;
  final double domainMax;
  final double? liveNowSeconds;
  final bool selected;
  final bool expanded;
  final bool loadingChildren;
  final VoidCallback onTap;
  final VoidCallback? onToggleExpand;

  @override
  State<AgentTraceWaterfallRow> createState() => _AgentTraceWaterfallRowState();
}

class _AgentTraceWaterfallRowState extends State<AgentTraceWaterfallRow> {
  bool _hovered = false;

  Color _barColor(KbTokens kb) {
    final span = widget.span;
    if (span.error) return kb.danger;
    if (span.cancelled) return kb.ink3.withValues(alpha: 0.55);
    return switch (span.kind) {
      AgentTraceSpanKind.llm => kb.amber,
      AgentTraceSpanKind.tool => kb.ink.withValues(alpha: 0.65),
      AgentTraceSpanKind.agent => kb.ink.withValues(alpha: 0.16),
    };
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final span = widget.span;
    final indent = math.min(widget.depth * 12.0, 36.0);
    final effectiveEnd =
        span.end ?? widget.liveNowSeconds ?? (span.start + 1.0);
    final duration = span.isRunning
        ? (widget.liveNowSeconds == null
              ? null
              : math.max(0.0, widget.liveNowSeconds! - span.start))
        : span.durationSeconds;

    final barColor = _barColor(kb);
    final isAgentBar =
        span.kind == AgentTraceSpanKind.agent && !span.error && !span.cancelled;

    final tooltipMessage =
        span.tooltip ??
        [
          span.name,
          if (span.subtitle != null && span.subtitle!.isNotEmpty) span.subtitle,
          if (span.isTimeout) '超时' else formatAgentTraceSpanDuration(duration),
        ].join(' · ');

    return Tooltip(
      message: tooltipMessage,
      waitDuration: const Duration(milliseconds: 350),
      child: MouseRegion(
        cursor: SystemMouseCursors.click,
        onEnter: (_) => setState(() => _hovered = true),
        onExit: (_) => setState(() => _hovered = false),
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: widget.onTap,
          child: Container(
            height: 32,
            decoration: BoxDecoration(
              color: widget.selected
                  ? kb.well
                  : _hovered
                  ? kb.hover
                  : Colors.transparent,
              borderRadius: kb.borderRadiusRibbon,
            ),
            child: Row(
              children: <Widget>[
                SizedBox(
                  width: widget.labelWidth,
                  child: Padding(
                    padding: EdgeInsets.only(left: indent + 4, right: 6),
                    child: Row(
                      children: <Widget>[
                        if (span.expandable)
                          GestureDetector(
                            behavior: HitTestBehavior.opaque,
                            onTap: widget.onToggleExpand,
                            child: SizedBox(
                              key: ValueKey('agent-trace-expand-${span.id}'),
                              width: 18,
                              height: 24,
                              child: Center(
                                child: widget.loadingChildren
                                    ? KbSpinner(size: 10, color: kb.ink2)
                                    : AnimatedRotation(
                                        turns: widget.expanded ? 0.0 : -0.25,
                                        duration: KbMotion.fastOf(context),
                                        curve: KbMotion.curve,
                                        child: Icon(
                                          LucideIcons.chevronDown,
                                          size: 12,
                                          color: kb.ink2,
                                        ),
                                      ),
                              ),
                            ),
                          )
                        else
                          const SizedBox(width: 18),
                        if (span.meta is AgentTraceSubagentMeta) ...<Widget>[
                          Icon(
                            span.isTimeout
                                ? LucideIcons.clock
                                : LucideIcons.bot,
                            size: 12,
                            color: span.error
                                ? kb.danger
                                : span.isRunning
                                ? kb.amber
                                : kb.ink2,
                          ),
                          const SizedBox(width: 4),
                        ],
                        Expanded(
                          child: Text(
                            span.name,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: kb.uiTextStyle(
                              fontSize: widget.depth == 0 ? 12.5 : 12,
                              fontWeight: widget.depth == 0 || widget.selected
                                  ? FontWeight.w600
                                  : FontWeight.w400,
                              color: span.error
                                  ? kb.danger
                                  : span.cancelled
                                  ? kb.ink3
                                  : kb.ink,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
                Expanded(
                  child: LayoutBuilder(
                    builder: (context, constraints) {
                      final trackWidth = constraints.maxWidth;
                      final leftFrac = widget.domainMax > 0
                          ? (span.start / widget.domainMax).clamp(0.0, 1.0)
                          : 0.0;
                      final rightFrac = widget.domainMax > 0
                          ? (effectiveEnd / widget.domainMax).clamp(
                              leftFrac,
                              1.0,
                            )
                          : leftFrac;
                      final barLeft = leftFrac * trackWidth;
                      final barWidth = math.max(
                        4.0,
                        (rightFrac - leftFrac) * trackWidth,
                      );
                      final durationText = span.isTimeout
                          ? '超时'
                          : formatAgentTraceSpanDuration(duration);
                      final labelOnRight = barLeft + barWidth + 48 < trackWidth;

                      return Stack(
                        alignment: Alignment.centerLeft,
                        children: <Widget>[
                          Positioned(
                            left: barLeft,
                            width: math.min(
                              barWidth,
                              math.max(4.0, trackWidth - barLeft),
                            ),
                            child: Container(
                              height: widget.depth == 0 ? 10 : 8,
                              decoration: BoxDecoration(
                                color: barColor,
                                borderRadius: BorderRadius.circular(4),
                                border: isAgentBar
                                    ? Border.all(
                                        color: kb.ink.withValues(alpha: 0.25),
                                        width: 0.75,
                                      )
                                    : null,
                              ),
                            ),
                          ),
                          Positioned(
                            left: labelOnRight
                                ? barLeft + barWidth + 6
                                : math.max(0.0, barLeft - 46),
                            child: IgnorePointer(
                              child: Text(
                                durationText,
                                style: kb.tabularTextStyle(
                                  fontSize: 10.5,
                                  color: span.error ? kb.danger : kb.ink2,
                                ),
                              ),
                            ),
                          ),
                        ],
                      );
                    },
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
