import 'dart:async';
import 'dart:math' as math;

// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_delegated_tasks.dart';
import 'agent_trace_builder.dart';
import 'agent_trace_waterfall_rows.dart';

export 'agent_trace_workspace_tab.dart' show AgentWorkspaceTrace;

/// Extended tick step ladder supporting short tool calls up to 10+ minute
/// multi-agent runs (Spec §6.3.1 #5).
const _traceTickSteps = <double>[0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];

/// Computes aligned ruler tick values and domain ceiling for [maxSeconds].
/// Strictly guards against `0`, negative, or non-finite values.
({double domainMax, double step, List<double> ticks}) computeAgentTraceTicks(
  double maxSeconds,
) {
  final safeMax = (!maxSeconds.isFinite || maxSeconds <= 0) ? 1.0 : maxSeconds;
  var chosen = _traceTickSteps.last;
  for (final step in _traceTickSteps) {
    if ((safeMax / step).ceil() <= 5) {
      chosen = step;
      break;
    }
  }
  if ((safeMax / chosen).ceil() > 5) {
    chosen = (safeMax / 4.0).ceilToDouble();
  }
  final tickCount = math.max(1, (safeMax / chosen).ceil());
  final domainMax = tickCount * chosen;
  final ticks = <double>[for (var i = 0; i <= tickCount; i++) i * chosen];
  return (domainMax: domainMax, step: chosen, ticks: ticks);
}

/// Native adaptation of Cuelark `TraceWaterfall` with:
/// - Exact column-aligned `0.5px kb.hairline` gridlines at any width;
/// - `collapsedIds` default-open tree so SSE streaming nodes appear immediately;
/// - Empty-data guard (`暂无执行轨迹`, zero `NaN` / `-Infinity`);
/// - Ambient-motion-guarded live running bar clock (pauses when `!active` or
///   `!KbMotion.shouldAnimateAmbient`, never hanging `pumpAndSettle()`);
/// - Strictly honest metrics (ZERO fake `$cost`).
class AgentTraceWaterfall extends StatefulWidget {
  const AgentTraceWaterfall({
    super.key,
    required this.result,
    this.modelName,
    this.active = true,
    this.loadingSubagentIds = const <String>{},
    this.selectedSpanId,
    this.onSelectSpan,
    this.onExpandSubagent,
  });

  final AgentTraceBuildResult result;
  final String? modelName;
  final bool active;
  final Set<String> loadingSubagentIds;
  final String? selectedSpanId;
  final ValueChanged<AgentTraceSpan>? onSelectSpan;
  final ValueChanged<String>? onExpandSubagent;

  @override
  State<AgentTraceWaterfall> createState() => _AgentTraceWaterfallState();
}

class _AgentTraceWaterfallState extends State<AgentTraceWaterfall> {
  final Set<String> _collapsedIds = <String>{};
  final Set<String> _requestedLazySubagents = <String>{};
  Timer? _clockTimer;
  double? _liveNowSeconds;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _syncClock();
  }

  @override
  void didUpdateWidget(covariant AgentTraceWaterfall oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.active != widget.active ||
        oldWidget.result.hasRunning != widget.result.hasRunning ||
        oldWidget.result.originMs != widget.result.originMs) {
      _syncClock();
    }
  }

  void _syncClock() {
    final shouldTick =
        widget.active &&
        widget.result.hasRunning &&
        KbMotion.shouldAnimateAmbient(context);
    if (!shouldTick) {
      _clockTimer?.cancel();
      _clockTimer = null;
      return;
    }
    void tick() {
      if (!mounted) return;
      final nowMs = DateTime.now().millisecondsSinceEpoch;
      final rel = math.max(0.1, (nowMs - widget.result.originMs) / 1000.0);
      setState(() => _liveNowSeconds = rel);
    }

    _clockTimer ??= Timer.periodic(
      const Duration(milliseconds: 250),
      (_) => tick(),
    );
  }

  @override
  void dispose() {
    _clockTimer?.cancel();
    super.dispose();
  }

  double _computeMaxEnd(List<AgentTraceSpan> spans) {
    var maxEnd = 0.0;
    void walk(AgentTraceSpan span) {
      final candidate = span.end ?? _liveNowSeconds ?? (span.start + 1.0);
      if (candidate.isFinite && candidate > maxEnd) {
        maxEnd = candidate;
      }
      for (final child in span.children) {
        walk(child);
      }
    }

    for (final span in spans) {
      walk(span);
    }
    return math.max(maxEnd, widget.result.activeSeconds ?? 0.0);
  }

  List<({AgentTraceSpan span, int depth})> _flattenVisible(
    List<AgentTraceSpan> roots,
  ) {
    final rows = <({AgentTraceSpan span, int depth})>[];
    void walk(AgentTraceSpan span, int depth) {
      rows.add((span: span, depth: depth));
      if (span.children.isEmpty) return;
      if (_collapsedIds.contains(span.id)) return;
      for (final child in span.children) {
        walk(child, depth + 1);
      }
    }

    for (final root in roots) {
      walk(root, 0);
    }
    return rows;
  }

  void _toggleExpand(AgentTraceSpan span) {
    final meta = span.meta;
    if (meta is AgentTraceSubagentMeta &&
        !meta.hasLoadedSteps &&
        meta.traceVersion > 0) {
      setState(() {
        _requestedLazySubagents.add(meta.childId);
        _collapsedIds.remove(span.id);
      });
      widget.onExpandSubagent?.call(meta.childId);
      return;
    }
    setState(() {
      if (_collapsedIds.contains(span.id)) {
        _collapsedIds.remove(span.id);
      } else {
        _collapsedIds.add(span.id);
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final result = widget.result;
    if (result.spans.isEmpty) {
      return const KbEmptyState(icon: LucideIcons.activity, title: '暂无执行轨迹');
    }

    final maxEnd = _computeMaxEnd(result.spans);
    final ruler = computeAgentTraceTicks(maxEnd);
    final rows = _flattenVisible(result.spans);
    final totalDurationLabel = formatAgentTraceSpanDuration(
      result.hasRunning ? null : maxEnd,
    );

    final summaryParts = <String>[
      if (widget.modelName?.trim() case final String name when name.isNotEmpty)
        name,
      if (result.subagentCount > 0) '${result.subagentCount} 子智能体',
      if (result.modelRequests > 0) '模型 ${result.modelRequests} 次',
      '工具 ${result.toolCalls} 次',
      if (result.totalTokens case final tok? when tok > 0)
        '${agentDelegatedFormatCount(tok)} tok',
    ];

    return KbGlassPanel.reading(
      radius: kb.radiusPanel,
      showShadow: true,
      padding: const EdgeInsets.all(14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          Wrap(
            spacing: 10,
            runSpacing: 6,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: <Widget>[
              Text(
                '总耗时 $totalDurationLabel',
                style: kb.tabularTextStyle(
                  fontSize: 12.5,
                  fontWeight: FontWeight.w600,
                  color: kb.ink,
                ),
              ),
              Text(
                summaryParts.join(' · '),
                style: kb.tabularTextStyle(fontSize: 12, color: kb.ink2),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Wrap(
            spacing: 12,
            runSpacing: 4,
            children: <Widget>[
              AgentTraceLegendDot(color: kb.amber, label: '模型推理'),
              AgentTraceLegendDot(
                color: kb.ink.withValues(alpha: 0.65),
                label: '工具调用',
              ),
              AgentTraceLegendDot(
                color: kb.ink.withValues(alpha: 0.24),
                label: '任务 / 子智能体',
              ),
            ],
          ),
          const SizedBox(height: 10),
          LayoutBuilder(
            builder: (context, constraints) {
              final width = constraints.maxWidth.isFinite
                  ? constraints.maxWidth
                  : 420.0;
              final labelWidth = (width * 0.40).clamp(124.0, 210.0);
              return Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  SizedBox(
                    height: 20,
                    child: Row(
                      children: <Widget>[
                        SizedBox(width: labelWidth),
                        Expanded(
                          child: AgentTraceRulerHeader(
                            ticks: ruler.ticks,
                            domainMax: ruler.domainMax,
                          ),
                        ),
                      ],
                    ),
                  ),
                  Divider(height: 0.5, thickness: 0.5, color: kb.hairline),
                  Stack(
                    children: <Widget>[
                      Positioned(
                        left: labelWidth,
                        right: 0,
                        top: 0,
                        bottom: 0,
                        child: IgnorePointer(
                          child: CustomPaint(
                            painter: AgentTraceGridLinesPainter(
                              ticks: ruler.ticks,
                              domainMax: ruler.domainMax,
                              color: kb.hairline.withValues(alpha: 0.7),
                            ),
                          ),
                        ),
                      ),
                      Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        mainAxisSize: MainAxisSize.min,
                        children: <Widget>[
                          for (final row in rows)
                            AgentTraceWaterfallRow(
                              key: ValueKey('agent-trace-row-${row.span.id}'),
                              span: row.span,
                              depth: row.depth,
                              labelWidth: labelWidth,
                              domainMax: ruler.domainMax,
                              liveNowSeconds: _liveNowSeconds,
                              selected: widget.selectedSpanId == row.span.id,
                              expanded: _isSpanExpanded(row.span),
                              loadingChildren: _isSpanLoading(row.span),
                              onToggleExpand: row.span.expandable
                                  ? () => _toggleExpand(row.span)
                                  : null,
                              onTap: () => widget.onSelectSpan?.call(row.span),
                            ),
                        ],
                      ),
                    ],
                  ),
                ],
              );
            },
          ),
        ],
      ),
    );
  }

  bool _isSpanExpanded(AgentTraceSpan span) {
    final meta = span.meta;
    if (meta is AgentTraceSubagentMeta && !meta.hasLoadedSteps) {
      return _requestedLazySubagents.contains(meta.childId) &&
          !_collapsedIds.contains(span.id);
    }
    return !_collapsedIds.contains(span.id);
  }

  bool _isSpanLoading(AgentTraceSpan span) {
    final meta = span.meta;
    return meta is AgentTraceSubagentMeta &&
        widget.loadingSubagentIds.contains(meta.childId);
  }
}
