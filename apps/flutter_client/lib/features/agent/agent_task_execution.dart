// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/foundation.dart' show ValueListenable;
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart' show RenderAbstractViewport;
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import 'agent_controller.dart';
import 'agent_execution_details.dart';
import 'agent_execution_history.dart';
import 'agent_protocol.dart';
import 'agent_task_execution_status.dart';
import 'agent_task_thinking_summary.dart';
import 'agent_timeline_read.dart';
import 'agent_ui_kit.dart';

/// One disclosure for the chronological execution rail inside a conversation.
class AgentTaskExecution extends StatefulWidget {
  const AgentTaskExecution({
    super.key,
    required this.api,
    required this.task,
    required this.historyVersion,
    required this.onOpenFile,
    this.onOpenTrace,
    this.createdSchedule = false,
    this.taskStream,
  });

  final ApiClient api;
  final Map<String, dynamic> task;
  final int historyVersion;
  final bool createdSchedule;
  final ValueChanged<String> onOpenFile;
  final VoidCallback? onOpenTrace;
  final ValueListenable<AgentTaskStreamState>? taskStream;

  @override
  State<AgentTaskExecution> createState() => _AgentTaskExecutionState();
}

class _AgentTaskExecutionState extends State<AgentTaskExecution> {
  late final _history = AgentExecutionHistory(() {
    if (mounted) setState(() {});
  });
  final _pageAnchor = GlobalKey();
  bool? _manualExpansion;
  bool _expandedFor(Map<String, dynamic> task) =>
      _manualExpansion ??
      (agentTaskIsActive(task) ||
          (task['status'] == 'blocked' &&
              !const {
                'model_output_limit',
                'model_request_timeout',
                'answer_citations_unverified',
              }.contains(agentTaskBlockerCode(task))));
  bool get _expanded => _expandedFor(widget.task);
  String? _anchorId;
  bool _paging = false;
  bool _refreshAfterPaging = false;

  String get _taskId => widget.task['id'] as String;
  bool get _active => agentTaskIsActive(widget.task);

  @override
  void initState() {
    super.initState();
    if (_expanded) _load();
  }

  @override
  void didUpdateWidget(covariant AgentTaskExecution oldWidget) {
    super.didUpdateWidget(oldWidget);
    final activeChanged = agentTaskIsActive(oldWidget.task) != _active;
    if (activeChanged ||
        _expandedFor(oldWidget.task) != _expanded ||
        oldWidget.historyVersion != widget.historyVersion ||
        agentTaskApprovalsKey(oldWidget.task) !=
            agentTaskApprovalsKey(widget.task)) {
      _history.invalidate();
      if (_expanded) {
        if (_paging) {
          _refreshAfterPaging = true;
        } else {
          _load();
        }
      } else {
        _history.cancel();
      }
    }
  }

  @override
  void dispose() {
    _history.cancel();
    super.dispose();
  }

  Future<void> _load({String? cursor}) async {
    if (cursor != null && _paging) return;
    _paging = cursor != null;
    await _history.load(widget.api, _taskId, cursor: cursor);
    if (!mounted) return;
    _paging = false;
    if (_refreshAfterPaging) {
      _refreshAfterPaging = false;
      if (_expanded && !_history.failed) _load();
    }
  }

  double? _anchorOffset() {
    final row = _pageAnchor.currentContext?.findRenderObject();
    if (row == null || !row.attached) return null;
    return RenderAbstractViewport.maybeOf(row)
        ?.getOffsetToReveal(row, 0)
        .offset;
  }

  Future<void> _readEarlier() async {
    const AgentTimelineRead().dispatch(context);
    final before = _anchorOffset();
    final scroll = Scrollable.maybeOf(context)?.position;
    await _load(
      cursor: _history.failed ? _history.failedCursor : _history.nextCursor,
    );
    if (!mounted || before == null || scroll == null) return;
    await WidgetsBinding.instance.endOfFrame;
    if (!mounted || !_expanded || !scroll.hasPixels) return;
    final after = _anchorOffset();
    if (after != null && after != before) {
      scroll.jumpTo(
        (scroll.pixels + after - before).clamp(
          scroll.minScrollExtent,
          scroll.maxScrollExtent,
        ),
      );
    }
    setState(() => _anchorId = null);
  }

  @override
  Widget build(BuildContext context) {
    return ensureKbShadTheme(context, child: Builder(builder: _buildBody));
  }

  Widget _buildBody(BuildContext context) {
    final kb = context.kb;
    final compact = isCompactViewport(context);
    final rows = orderAgentTaskExecutionItems(_history, widget.task);
    final stream = widget.taskStream;
    _anchorId ??= rows.firstOrNull?['id'] as String?;

    Widget buildThinkingSlot() {
      if (stream == null) {
        final thinking = widget.task['thinkingSummary'] as String? ?? '';
        return thinking.trim().isEmpty
            ? const SizedBox.shrink()
            : AgentTaskThinkingSummary(
                summary: thinking,
                streaming: agentTaskIsThinking(widget.task),
              );
      }
      return ValueListenableBuilder<AgentTaskStreamState>(
        valueListenable: stream,
        builder: (context, live, _) {
          final thinking = live.thinkingSummary.isNotEmpty
              ? live.thinkingSummary
              : (widget.task['thinkingSummary'] as String? ?? '');
          return thinking.trim().isEmpty
              ? const SizedBox.shrink()
              : AgentTaskThinkingSummary(
                  summary: thinking,
                  streaming: agentTaskIsThinking(
                    widget.task,
                    liveAction: live.currentAction,
                    liveActivityKind: live.lastLiveActivityKind,
                    liveText: live.currentText,
                  ),
                );
        },
      );
    }

    Widget buildHeaderStatusText() {
      if (stream == null || !_active) {
        return Text(
          buildAgentTaskExecutionHeaderLabel(
            widget.task,
            rows,
            createdSchedule: widget.createdSchedule,
          ),
          overflow: TextOverflow.ellipsis,
          style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
        );
      }
      return ValueListenableBuilder<AgentTaskStreamState>(
        valueListenable: stream,
        builder: (context, live, _) => Text(
          buildAgentTaskExecutionHeaderLabel(
            widget.task,
            rows,
            createdSchedule: widget.createdSchedule,
            liveAction: live.currentAction,
            liveActivityKind: live.lastLiveActivityKind,
            liveText: live.currentText,
          ),
          overflow: TextOverflow.ellipsis,
          style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
        ),
      );
    }

    final entries = groupAgentExecutionItems(rows);
    final stepTotal = entries.length;
    final stepDone = entries.where((entry) {
      if (entry is AgentExecutionBatchEntry) return true;
      final item = entry.items.first;
      final s = item['status'];
      return item['kind'] == 'message' ||
          s == 'completed' ||
          s == 'final_candidate';
    }).length;
    final hasPlan = kbNonEmptyString(widget.task['plan']) != null;
    final hasExpandableBody =
        rows.isNotEmpty ||
        hasPlan ||
        _history.failed ||
        _history.nextCursor != null;
    final activeIdle = _active && !hasExpandableBody && !_history.loading;
    final hasFailedStep = entries.any((entry) {
      if (entry is AgentExecutionBatchEntry) return false;
      final item = entry.items.first;
      return item['kind'] == 'tool' &&
          const {
            'failed',
            'needs_correction',
            'rejected',
          }.contains(item['status']);
    });
    final showProgressRail = (_expanded || _active) && stepTotal > 0;
    final progressRatio = _active
        ? (stepDone / stepTotal).clamp(0.12, 0.95)
        : hasFailedStep
        ? (stepDone > 0 ? stepDone / stepTotal : 1.0)
        : (stepDone / stepTotal).clamp(0.0, 1.0);
    final progressColor = hasFailedStep
        ? kb.danger.withValues(alpha: 0.72)
        : (!_active && stepDone < stepTotal)
        ? kb.ink3
        : kb.amber;
    final activeMillis = widget.task['activeMillis'];
    final durationLabel = activeMillis is int
        ? formatAgentTaskExecutionDuration(activeMillis)
        : null;
    final executionUsage = agentMap(widget.task['executionUsage']);
    final outputTokensUsed = executionUsage['outputTokensUsed'];
    final footerSummary = <String>[
      if (outputTokensUsed is int && outputTokensUsed > 0)
        '$outputTokensUsed tokens'
      else if (stepTotal > 0)
        '$stepTotal 步',
      ?durationLabel,
    ].join(' · ');
    final canOpenProcess =
        !_active &&
        widget.onOpenTrace != null &&
        (rows.isNotEmpty ||
            (widget.task['toolCalls'] is int &&
                (widget.task['toolCalls'] as int) > 0) ||
            (widget.task['modelRequests'] is int &&
                (widget.task['modelRequests'] as int) > 0) ||
            agentList(widget.task['delegatedTasks']).isNotEmpty ||
            agentList(widget.task['materials']).isNotEmpty);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        buildThinkingSlot(),
        if (activeIdle)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 6, horizontal: 4),
            child: Row(
              children: [
                Container(
                  width: 6,
                  height: 6,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    color: kb.amber,
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(child: buildHeaderStatusText()),
              ],
            ),
          )
        else ...[
          Semantics(
            button: true,
            expanded: _expanded,
            child: InkWell(
              key: const ValueKey('agent-execution-toggle'),
              borderRadius: kb.borderRadiusControl,
              onTap: () {
                const AgentTimelineRead().dispatch(context);
                setState(() => _manualExpansion = !_expanded);
                if (!_expanded) {
                  _history.cancel();
                } else if (!_history.loaded && !_history.loading) {
                  _load();
                }
              },
              child: Container(
                constraints: BoxConstraints(minHeight: compact ? 44 : 0),
                padding: const EdgeInsets.symmetric(vertical: 8, horizontal: 4),
                alignment: Alignment.centerLeft,
                child: Row(
                  children: [
                    if (_active) ...[
                      Container(
                        width: 6,
                        height: 6,
                        decoration: BoxDecoration(
                          shape: BoxShape.circle,
                          color: kb.amber,
                        ),
                      ),
                      const SizedBox(width: 8),
                    ],
                    Flexible(
                      child: Text(
                        '执行过程',
                        style: kb.uiTextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Flexible(flex: 2, child: buildHeaderStatusText()),
                    if (stepTotal > 0 && (_expanded || _active)) ...[
                      const SizedBox(width: 8),
                      Text(
                        '$stepDone/$stepTotal',
                        style: kb
                            .monoTextStyle(fontSize: 11.5, color: kb.fgMuted)
                            .copyWith(
                              fontFeatures: const <FontFeature>[
                                FontFeature.tabularFigures(),
                              ],
                            ),
                      ),
                    ],
                    const SizedBox(width: 4),
                    AnimatedRotation(
                      turns: _expanded ? 0.5 : 0,
                      duration: KbMotion.viewOf(context),
                      curve: KbMotion.easeOut,
                      child: Icon(
                        LucideIcons.chevronDown,
                        size: 14,
                        color: kb.fgMuted,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
          if (showProgressRail)
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: SizedBox(
                height: 1,
                child: Stack(
                  fit: StackFit.expand,
                  children: [
                    ColoredBox(color: kb.hairline),
                    FractionallySizedBox(
                      alignment: Alignment.centerLeft,
                      widthFactor: progressRatio,
                      child: ColoredBox(color: progressColor),
                    ),
                  ],
                ),
              ),
            ),
          KbAnimatedDisclosure(
            expanded: _expanded,
            child: _expanded
                ? Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      if (widget.task['plan'] case final String plan
                          when plan.trim().isNotEmpty)
                        AgentTaskRunPlan(plan: plan),
                      if (_history.loading)
                        KbLoadingStatus(
                          '正在读取…',
                          style: kb.uiTextStyle(
                            fontSize: 12,
                            color: kb.fgMuted,
                          ),
                        )
                      else if (_history.failed || _history.nextCursor != null)
                        Padding(
                          padding: const EdgeInsets.only(left: 22),
                          child: Align(
                            alignment: Alignment.centerLeft,
                            child: ShadButton.ghost(
                              size: ShadButtonSize.sm,
                              onPressed: _readEarlier,
                              leading: Icon(
                                _history.failed
                                    ? LucideIcons.rotateCw
                                    : LucideIcons.chevronsUpDown,
                                size: 13,
                              ),
                              child: Text(
                                _history.failed ? '重试读取步骤' : '展开更早步骤',
                              ),
                            ),
                          ),
                        ),
                      if (rows.isEmpty &&
                          _history.loaded &&
                          widget.task['toolCalls'] is int &&
                          (widget.task['toolCalls'] as int) > 0)
                        Text(
                          '详细调用记录暂未同步。',
                          style: kb.uiTextStyle(
                            fontSize: 12,
                            color: kb.fgMuted,
                          ),
                        ),
                      if (rows.isNotEmpty)
                        Padding(
                          padding: const EdgeInsets.only(top: 2, bottom: 4),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: <Widget>[
                              for (final (index, entry) in entries.indexed)
                                Column(
                                  key: ValueKey(
                                    'agent-execution-item-${entry.keyId}',
                                  ),
                                  crossAxisAlignment:
                                      CrossAxisAlignment.stretch,
                                  children: <Widget>[
                                    SizedBox(
                                      height: 0,
                                      key:
                                          entry.items.any(
                                            (e) => e['id'] == _anchorId,
                                          )
                                          ? _pageAnchor
                                          : null,
                                    ),
                                    switch (entry) {
                                      AgentExecutionSingleEntry(:final item) =>
                                        AgentExecutionStep(
                                          api: widget.api,
                                          item: item,
                                          taskId: _taskId,
                                          historyVersion: widget.historyVersion,
                                          onOpenFile: widget.onOpenFile,
                                          isFirst: index == 0,
                                          isLast: index == entries.length - 1,
                                        ),
                                      AgentExecutionBatchEntry() =>
                                        AgentExecutionBatchStep(
                                          api: widget.api,
                                          batch: entry,
                                          taskId: _taskId,
                                          historyVersion: widget.historyVersion,
                                          onOpenFile: widget.onOpenFile,
                                          isFirst: index == 0,
                                          isLast: index == entries.length - 1,
                                        ),
                                    },
                                  ],
                                ),
                            ],
                          ),
                        ),
                      if (canOpenProcess)
                        Container(
                          margin: EdgeInsets.only(
                            left: rows.isNotEmpty ? 22 : 0,
                            top: 4,
                          ),
                          padding: const EdgeInsets.only(top: 6),
                          decoration: BoxDecoration(
                            border: Border(
                              top: BorderSide(color: kb.hairline, width: 0.5),
                            ),
                          ),
                          child: Row(
                            children: [
                              if (footerSummary.isNotEmpty)
                                Expanded(
                                  child: Text(
                                    footerSummary,
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: kb
                                        .monoTextStyle(
                                          fontSize: 11.5,
                                          color: kb.fgMuted,
                                        )
                                        .copyWith(
                                          fontFeatures: const <FontFeature>[
                                            FontFeature.tabularFigures(),
                                          ],
                                        ),
                                  ),
                                )
                              else
                                const Spacer(),
                              ShadButton.ghost(
                                key: const ValueKey(
                                  'agent-execution-open-trace',
                                ),
                                size: ShadButtonSize.sm,
                                onPressed: widget.onOpenTrace,
                                trailing: Icon(
                                  LucideIcons.arrowUpRight,
                                  size: 13,
                                  color: kb.fgMuted,
                                ),
                                child: Text(
                                  '过程与耗时',
                                  style: kb.uiTextStyle(
                                    fontSize: 12,
                                    color: kb.fgMuted,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                    ],
                  )
                : null,
          ),
        ],
      ],
    );
  }
}
