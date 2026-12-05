import 'dart:async';
import 'dart:math' as math;

import 'package:dio/dio.dart';
// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import 'agent_controller.dart';
import 'agent_delegated_tasks.dart';
import 'agent_execution_detail_view.dart';
import 'agent_execution_history.dart';
import 'agent_protocol.dart';
import 'agent_trace_builder.dart';
import 'agent_ui_kit.dart';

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

String _formatTickLabel(double seconds) {
  if (seconds == 0) return '0s';
  if (seconds < 1) return '${seconds.toStringAsFixed(1)}s';
  if (seconds >= 60 && seconds % 60 == 0) {
    return '${(seconds / 60).round()}m';
  }
  return '${seconds.round()}s';
}

String _formatSpanDuration(double? seconds) {
  if (seconds == null || !seconds.isFinite) return '运行中';
  if (seconds < 0.1) return '${(seconds * 1000).round()}ms';
  if (seconds < 600) return '${seconds.toStringAsFixed(1)}s';
  final total = seconds.round();
  final mins = total ~/ 60;
  final rem = total % 60;
  return rem == 0 ? '${mins}m' : '${mins}m ${rem}s';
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
    this.active = true,
    this.loadingSubagentIds = const <String>{},
    this.selectedSpanId,
    this.onSelectSpan,
    this.onExpandSubagent,
  });

  final AgentTraceBuildResult result;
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
    final totalDurationLabel = _formatSpanDuration(
      result.hasRunning ? null : maxEnd,
    );

    final summaryParts = <String>[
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
          // Summary header + Native color legend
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
              _TraceLegendDot(color: kb.amber, label: '模型推理'),
              _TraceLegendDot(
                color: kb.ink.withValues(alpha: 0.65),
                label: '工具调用',
              ),
              _TraceLegendDot(
                color: kb.ink.withValues(alpha: 0.24),
                label: '任务 / 子智能体',
              ),
            ],
          ),
          const SizedBox(height: 10),
          // Aligned 2-column ruler + waterfall rows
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
                  // Time ruler row
                  SizedBox(
                    height: 20,
                    child: Row(
                      children: <Widget>[
                        SizedBox(width: labelWidth),
                        Expanded(
                          child: _TraceRulerHeader(
                            ticks: ruler.ticks,
                            domainMax: ruler.domainMax,
                          ),
                        ),
                      ],
                    ),
                  ),
                  Divider(height: 0.5, thickness: 0.5, color: kb.hairline),
                  // Waterfall rows with aligned vertical tick lines in col 2
                  Stack(
                    children: <Widget>[
                      Positioned(
                        left: labelWidth,
                        right: 0,
                        top: 0,
                        bottom: 0,
                        child: IgnorePointer(
                          child: CustomPaint(
                            painter: _TraceGridLinesPainter(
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
                            _TraceWaterfallRow(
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

class _TraceLegendDot extends StatelessWidget {
  const _TraceLegendDot({required this.color, required this.label});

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

class _TraceRulerHeader extends StatelessWidget {
  const _TraceRulerHeader({required this.ticks, required this.domainMax});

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
                    _formatTickLabel(ticks[i]),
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

class _TraceGridLinesPainter extends CustomPainter {
  const _TraceGridLinesPainter({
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
  bool shouldRepaint(covariant _TraceGridLinesPainter oldDelegate) =>
      oldDelegate.domainMax != domainMax ||
      oldDelegate.color != color ||
      oldDelegate.ticks.length != ticks.length;
}

class _TraceWaterfallRow extends StatefulWidget {
  const _TraceWaterfallRow({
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
  State<_TraceWaterfallRow> createState() => _TraceWaterfallRowState();
}

class _TraceWaterfallRowState extends State<_TraceWaterfallRow> {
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
          if (span.isTimeout) '超时' else _formatSpanDuration(duration),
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
                          : _formatSpanDuration(duration);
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

/// Lazy-loaded `trace` tab host mounted inside [AgentWorkspace]'s 5-slot
/// [KbAnimatedIndexedStack].
///
/// Preserves loaded execution items across tab switches (never wiping back to
/// skeletons during refreshes), pauses live tickers when `!active`, and loads
/// subagent steps strictly on demand when expanded.
class AgentWorkspaceTrace extends StatefulWidget {
  const AgentWorkspaceTrace({
    super.key,
    required this.api,
    required this.controller,
    required this.task,
    required this.active,
    required this.onOpenSubagent,
    required this.onOpenFile,
  });

  final ApiClient api;
  final AgentController controller;
  final Map<String, dynamic> task;
  final bool active;
  final ValueChanged<String> onOpenSubagent;
  final ValueChanged<String> onOpenFile;

  @override
  State<AgentWorkspaceTrace> createState() => _AgentWorkspaceTraceState();
}

class _AgentWorkspaceTraceState extends State<AgentWorkspaceTrace> {
  late final AgentExecutionHistory _history = AgentExecutionHistory(() {
    if (mounted) setState(() {});
  });

  final Map<String, Map<String, dynamic>> _delegatedDetails =
      <String, Map<String, dynamic>>{};
  final Set<String> _loadingSubagents = <String>{};
  final Map<String, CancelToken> _subagentTokens = <String, CancelToken>{};

  AgentTraceSpan? _selectedSpan;
  Future<Map<String, dynamic>?>? _selectedItemDetailFuture;
  CancelToken? _selectedItemDetailToken;
  int _lastHistoryVersion = -1;

  String get _taskId => '${widget.task['id'] ?? ''}';

  @override
  void initState() {
    super.initState();
    _lastHistoryVersion = widget.controller.executionHistoryVersion;
    if (widget.active && _taskId.isNotEmpty) {
      unawaited(_history.load(widget.api, _taskId));
    }
  }

  @override
  void didUpdateWidget(covariant AgentWorkspaceTrace oldWidget) {
    super.didUpdateWidget(oldWidget);
    final oldTaskId = '${oldWidget.task['id'] ?? ''}';
    final taskChanged =
        oldTaskId != _taskId ||
        oldWidget.task['goalRevision'] != widget.task['goalRevision'];
    final versionChanged =
        _lastHistoryVersion != widget.controller.executionHistoryVersion;

    if (taskChanged) {
      _cancelSubagentRequests();
      _selectedItemDetailToken?.cancel();
      _selectedSpan = null;
      _selectedItemDetailFuture = null;
      _delegatedDetails.clear();
      _loadingSubagents.clear();
      _history.invalidate();
      _lastHistoryVersion = widget.controller.executionHistoryVersion;
      if (widget.active && _taskId.isNotEmpty) {
        unawaited(_history.load(widget.api, _taskId));
      }
      return;
    }

    if ((!oldWidget.active && widget.active && !_history.loaded) ||
        (widget.active && versionChanged)) {
      _lastHistoryVersion = widget.controller.executionHistoryVersion;
      if (_taskId.isNotEmpty && !_history.loading) {
        unawaited(_history.load(widget.api, _taskId));
      }
    }
  }

  void _cancelSubagentRequests() {
    for (final token in _subagentTokens.values) {
      token.cancel();
    }
    _subagentTokens.clear();
  }

  @override
  void dispose() {
    _history.cancel();
    _cancelSubagentRequests();
    _selectedItemDetailToken?.cancel();
    super.dispose();
  }

  Future<void> _loadSubagentSteps(String childId) async {
    if (_delegatedDetails.containsKey(childId) ||
        _loadingSubagents.contains(childId) ||
        _taskId.isEmpty) {
      return;
    }
    final token = CancelToken();
    _subagentTokens[childId] = token;
    setState(() => _loadingSubagents.add(childId));
    try {
      final detail = await widget.controller.delegatedTaskDetail(
        _taskId,
        childId,
        cancelToken: token,
      );
      if (!mounted || token.isCancelled) return;
      setState(() {
        _delegatedDetails[childId] = detail;
        _loadingSubagents.remove(childId);
      });
    } catch (_) {
      if (!mounted || token.isCancelled) return;
      setState(() => _loadingSubagents.remove(childId));
    } finally {
      if (identical(_subagentTokens[childId], token)) {
        _subagentTokens.remove(childId);
      }
    }
  }

  Future<Map<String, dynamic>?> _loadExecutionItemDetail(
    Map<String, dynamic> item,
  ) async {
    _selectedItemDetailToken?.cancel();
    final token = CancelToken();
    _selectedItemDetailToken = token;
    final id = item['id'];
    if (id is! String || id.isEmpty || _taskId.isEmpty) return null;
    try {
      final detail = agentMap(
        await widget.api.get(
          '${agentExecutionItemsPath(_taskId)}/${Uri.encodeComponent(id)}',
          cancelToken: token,
        ),
      );
      if (!mounted || token.isCancelled) return null;
      return detail;
    } catch (_) {
      return null;
    }
  }

  void _handleSelectSpan(AgentTraceSpan span) {
    final meta = span.meta;
    if (meta is AgentTraceSubagentMeta) {
      widget.onOpenSubagent(meta.childId);
      return;
    }
    if (meta is AgentTraceSubagentStepMeta) {
      widget.onOpenSubagent(meta.childId);
      return;
    }
    setState(() {
      if (_selectedSpan?.id == span.id) {
        _selectedSpan = null;
        _selectedItemDetailFuture = null;
      } else {
        _selectedSpan = span;
        _selectedItemDetailFuture = null;
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final mergedItems = _history.withLiveItems(
      agentList(widget.task['liveExecutionItems']),
    );
    final result = buildAgentTraceSpans(
      task: widget.task,
      executionItems: mergedItems.values.toList(),
      delegatedTasks: agentList(widget.task['delegatedTasks']),
      delegatedDetails: _delegatedDetails,
    );

    if (_history.loading && !_history.loaded && result.spans.isEmpty) {
      return const Center(
        child: Padding(
          padding: EdgeInsets.all(24),
          child: AgentLoadingPlaceholder(lines: 4),
        ),
      );
    }

    return ListView(
      padding: const EdgeInsets.fromLTRB(14, 12, 14, 24),
      children: <Widget>[
        if (_history.loading && result.spans.isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: KbLoadingStatus(
              '正在同步最新步骤…',
              style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
            ),
          ),
        if (_history.failed)
          Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: KbBanner(
              message: '无法读取完整执行过程。',
              tone: KbStatusTone.warning,
              rounded: true,
              margin: EdgeInsets.zero,
              trailing: ShadButton.outline(
                size: ShadButtonSize.sm,
                onPressed: () => unawaited(_history.load(widget.api, _taskId)),
                child: const Text('重试'),
              ),
            ),
          ),
        AgentTraceWaterfall(
          result: result,
          active: widget.active,
          loadingSubagentIds: _loadingSubagents,
          selectedSpanId: _selectedSpan?.id,
          onSelectSpan: _handleSelectSpan,
          onExpandSubagent: (childId) => unawaited(_loadSubagentSteps(childId)),
        ),
        if (_history.nextCursor != null)
          Padding(
            padding: const EdgeInsets.only(top: 10),
            child: Align(
              alignment: Alignment.centerLeft,
              child: ShadButton.ghost(
                size: ShadButtonSize.sm,
                onPressed: _history.loading
                    ? null
                    : () => unawaited(
                        _history.load(
                          widget.api,
                          _taskId,
                          cursor: _history.nextCursor,
                        ),
                      ),
                leading: const Icon(LucideIcons.history, size: 13),
                child: const Text('加载更早执行步骤'),
              ),
            ),
          ),
        if (_selectedSpan case final selected?)
          _buildSelectedDetail(context, selected),
      ],
    );
  }

  Widget _buildSelectedDetail(BuildContext context, AgentTraceSpan span) {
    final kb = context.kb;
    final meta = span.meta;
    if (meta is! AgentTraceExecutionItemMeta) return const SizedBox.shrink();
    final item = meta.item;
    final preview = '${item['preview'] ?? ''}'.trim();
    final outputPreview = '${item['outputPreview'] ?? ''}'.trim();
    final workspacePath = meta.workspacePath;

    return Container(
      key: const ValueKey('agent-trace-selected-detail'),
      margin: const EdgeInsets.only(top: 12),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: kb.glassSolid,
        borderRadius: kb.borderRadiusTile,
        border: Border.all(color: kb.rimFlat, width: 0.5),
        boxShadow: kb.shadowGlass,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          Row(
            children: <Widget>[
              Expanded(
                child: Text(
                  span.name,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: kb.uiTextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w600,
                    color: kb.ink,
                  ),
                ),
              ),
              Text(
                _formatSpanDuration(span.durationSeconds),
                style: kb.tabularTextStyle(fontSize: 11.5, color: kb.ink2),
              ),
            ],
          ),
          if (preview.isNotEmpty) ...<Widget>[
            const SizedBox(height: 6),
            Text(
              preview,
              maxLines: 3,
              overflow: TextOverflow.ellipsis,
              style: kb.monoTextStyle(fontSize: 11.5, color: kb.ink2),
            ),
          ],
          if (outputPreview.isNotEmpty) ...<Widget>[
            const SizedBox(height: 6),
            Text(
              outputPreview,
              maxLines: 4,
              overflow: TextOverflow.ellipsis,
              style: kb.uiTextStyle(fontSize: 12, color: kb.ink),
            ),
          ],
          const SizedBox(height: 10),
          Wrap(
            spacing: 8,
            runSpacing: 6,
            children: <Widget>[
              if (workspacePath != null)
                ShadButton.outline(
                  size: ShadButtonSize.sm,
                  onPressed: () => widget.onOpenFile(workspacePath),
                  leading: const Icon(LucideIcons.folderOpen, size: 13),
                  child: const Text('在文件中查看'),
                ),
              if (_selectedItemDetailFuture == null)
                ShadButton.ghost(
                  size: ShadButtonSize.sm,
                  onPressed: () => setState(() {
                    _selectedItemDetailFuture = _loadExecutionItemDetail(item);
                  }),
                  child: const Text('查看完整详情'),
                ),
            ],
          ),
          if (_selectedItemDetailFuture case final future?) ...<Widget>[
            const SizedBox(height: 10),
            FutureBuilder<Map<String, dynamic>?>(
              future: future,
              builder: (context, snapshot) {
                if (snapshot.connectionState != ConnectionState.done) {
                  return const AgentLoadingPlaceholder(lines: 2);
                }
                final detail = snapshot.data;
                if (detail == null) {
                  return Text(
                    '无法读取该步骤的完整详情。',
                    style: kb.uiTextStyle(fontSize: 12, color: kb.danger),
                  );
                }
                final detailItem = agentMap(detail['item']);
                final exitCode = detailItem['exitCode'] ?? item['exitCode'];
                return AgentExecutionDetailView(
                  tool: '${item['name'] ?? ''}',
                  kind: '${item['kind'] ?? 'tool'}',
                  failed: span.error,
                  detail: detail,
                  workspacePath: workspacePath,
                  exitCode: exitCode is num ? exitCode.toInt() : null,
                  onOpenFile: widget.onOpenFile,
                );
              },
            ),
          ],
        ],
      ),
    );
  }
}
