// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/foundation.dart' show ValueListenable;
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart' show RenderAbstractViewport;
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import 'agent_controller.dart';
import 'agent_execution_details.dart';
import 'agent_execution_history.dart';
import 'agent_protocol.dart';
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
      (_isActive(task) ||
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
  bool? _manualThinkingExpansion;
  bool _thinkingFullExpanded = false;

  String get _taskId => widget.task['id'] as String;
  bool get _active => _isActive(widget.task);
  @override
  void initState() {
    super.initState();
    if (_expanded) _load();
  }

  @override
  void didUpdateWidget(covariant AgentTaskExecution oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (_isThinking(widget.task) != _isThinking(oldWidget.task)) {
      _manualThinkingExpansion = null;
      _thinkingFullExpanded = false;
    }
    final activeChanged = _isActive(oldWidget.task) != _active;
    if (activeChanged ||
        _expandedFor(oldWidget.task) != _expanded ||
        oldWidget.historyVersion != widget.historyVersion ||
        _approvals(oldWidget.task) != _approvals(widget.task)) {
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

  List<Map<String, dynamic>> _orderedItems() {
    final merged = _history.withLiveItems(
      agentList(widget.task['liveExecutionItems']),
    );
    final hasAnswer = _hasAnswer(widget.task);
    final rows = merged.values
        .where((item) => !hasAnswer || item['status'] != 'final_candidate')
        .toList();
    // Keep ordinal order for events recorded at the same instant.
    final ordered =
        [
          for (final (index, item) in rows.indexed)
            (
              index: index,
              item: item,
              start:
                  DateTime.tryParse('${item['startedAt'] ?? ''}')
                      ?.microsecondsSinceEpoch ??
                  0,
            ),
        ]..sort(
          (a, b) => a.start == b.start
              ? a.index.compareTo(b.index)
              : a.start.compareTo(b.start),
        );
    return ordered.map((row) => row.item).toList();
  }

  Widget _buildBody(BuildContext context) {
    final kb = context.kb;
    final compact = isCompactViewport(context);
    final rows = _orderedItems();
    final stream = widget.taskStream;
    _anchorId ??= rows.firstOrNull?['id'] as String?;

    Widget buildThinkingSlot() {
      if (stream == null) {
        final thinking = widget.task['thinkingSummary'] as String? ?? '';
        return thinking.trim().isEmpty
            ? const SizedBox.shrink()
            : _thinkingSummary(context, thinking);
      }
      return ValueListenableBuilder<AgentTaskStreamState>(
        valueListenable: stream,
        builder: (context, live, _) {
          final thinking = live.thinkingSummary.isNotEmpty
              ? live.thinkingSummary
              : (widget.task['thinkingSummary'] as String? ?? '');
          return thinking.trim().isEmpty
              ? const SizedBox.shrink()
              : _thinkingSummary(
                  context,
                  thinking,
                  liveAction: live.currentAction,
                  liveActivityKind: live.lastLiveActivityKind,
                  liveText: live.currentText,
                );
        },
      );
    }

    Widget buildHeaderStatusText() {
      if (stream == null || !_active) {
        return Text(
          _buildHeaderLabel(rows),
          overflow: TextOverflow.ellipsis,
          style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
        );
      }
      return ValueListenableBuilder<AgentTaskStreamState>(
        valueListenable: stream,
        builder: (context, live, _) => Text(
          _buildHeaderLabel(
            rows,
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
    final hasPlan =
        widget.task['plan'] is String &&
        (widget.task['plan'] as String).trim().isNotEmpty;
    final hasExpandableBody =
        rows.isNotEmpty || hasPlan || _history.failed || _history.nextCursor != null;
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
    final activeSeconds = activeMillis is int && activeMillis >= 1000
        ? (activeMillis / 1000).floor()
        : 0;
    final durationLabel = activeSeconds >= 60
        ? '${activeSeconds ~/ 60} 分 ${activeSeconds % 60} 秒'
        : activeSeconds > 0
        ? '$activeSeconds 秒'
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
                        _RunPlan(plan: plan),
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
                                          historyVersion:
                                              widget.historyVersion,
                                          onOpenFile: widget.onOpenFile,
                                          isFirst: index == 0,
                                          isLast: index == entries.length - 1,
                                        ),
                                      AgentExecutionBatchEntry() =>
                                        AgentExecutionBatchStep(
                                          api: widget.api,
                                          batch: entry,
                                          taskId: _taskId,
                                          historyVersion:
                                              widget.historyVersion,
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

  String _buildHeaderLabel(
    Iterable<Map<String, dynamic>> ordered, {
    String? liveAction,
    String? liveActivityKind,
    String? liveText,
  }) {
    if (_active) {
      if (widget.task['status'] == 'stopping') return '正在停止…';
      if (_isThinking(
        widget.task,
        liveAction: liveAction,
        liveActivityKind: liveActivityKind,
        liveText: liveText,
      )) {
        return '正在思考';
      }
      final running = ordered.where((e) => e['status'] == 'running').lastOrNull;
      if (running != null) {
        return _toolActivePhrase(agentExecutionItemLabel(running));
      }
      final currentAction = liveAction ?? widget.task['currentAction'];
      if (currentAction is String &&
          currentAction.isNotEmpty &&
          currentAction != 'model') {
        return _toolActivePhrase(agentExecutionToolLabel(currentAction));
      }
      return _hasAnswer(widget.task, liveText: liveText) ? '正在回复' : '正在处理';
    }

    final pending = agentList(widget.task['proposals'])
        .where((p) => p['status'] == 'pending')
        .firstOrNull;
    if (pending != null) {
      return '${pending['kind'] == 'user_input' ? '等待回答' : '等待确认'} · ${pending['summary'] ?? '待处理提案'}';
    }
    final failed = ordered.where(_needsAttention).lastOrNull;
    if (widget.task['status'] != 'completed') {
      return failed == null
          ? '执行记录'
          : '${agentExecutionStatusLabel(failed['status'])} · ${agentExecutionItemLabel(failed)}';
    }
    final deliveries = agentList(widget.task['deliveries']);
    final gap = deliveries
        .where(
          (item) => item['required'] == true && item['status'] != 'delivered',
        )
        .firstOrNull;
    final delivered = deliveries
        .where(
          (item) =>
              item['status'] == 'delivered' &&
              item['kind'] != 'answer' &&
              item['label'] is String,
        )
        .firstOrNull;
    final label = gap != null
        ? '${gap['label'] ?? '交付项'} · ${agentDeliveryStatusMeta(gap['status']).label}'
        : widget.createdSchedule
        ? '已创建定时计划'
        : delivered != null
        ? '已交付 · ${delivered['label']}'
        : widget.task['answer'] is String &&
              (widget.task['answer'] as String).trim().isNotEmpty
        ? '已生成回答'
        : '处理完成';
    final duration = _formatDuration(widget.task['activeMillis']);
    return duration == null ? label : '$label · $duration';
  }

  bool _needsAttention(Map<String, dynamic> item) => const {
    'failed',
    'needs_correction',
    'unknown',
    'interrupted',
    'waiting_confirmation',
    'rejected',
  }.contains(item['status']);

  Widget _thinkingSummary(
    BuildContext context,
    String summary, {
    String? liveAction,
    String? liveActivityKind,
    String? liveText,
  }) {
    final kb = context.kb;
    final compact = isCompactViewport(context);
    final streaming = _isThinking(
      widget.task,
      liveAction: liveAction,
      liveActivityKind: liveActivityKind,
      liveText: liveText,
    );
    final open = _manualThinkingExpansion ?? streaming;
    final showFadedPreview = streaming && !_thinkingFullExpanded;
    final isLongSummary =
        summary.length > 600 || '\n'.allMatches(summary).length >= 10;

    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Semantics(
            expanded: open,
            child: InkWell(
              borderRadius: kb.borderRadiusMenuItem,
              onTap: () {
                _manualThinkingExpansion = !open;
                setState(() {});
              },
              child: Container(
                constraints: BoxConstraints(minHeight: compact ? 44 : 0),
                padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 4),
                alignment: Alignment.centerLeft,
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: <Widget>[
                    Icon(
                      LucideIcons.brainCircuit,
                      size: 13,
                      color: streaming ? kb.accent : kb.fgFaint,
                    ),
                    const SizedBox(width: 6),
                    Flexible(
                      child: Text(
                        streaming ? '正在思考…' : '模型思考摘要',
                        style: kb.uiTextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w500,
                          color: kb.fgMuted,
                        ),
                      ),
                    ),
                    const SizedBox(width: 4),
                    AnimatedRotation(
                      turns: open ? 0.25 : 0,
                      duration: KbMotion.viewOf(context),
                      curve: KbMotion.easeOut,
                      child: Icon(
                        LucideIcons.chevronRight,
                        size: 12,
                        color: kb.fgFaint,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
          KbAnimatedDisclosure(
            expanded: open,
            child: open
                ? Padding(
                    padding: const EdgeInsets.only(top: 2, left: 4),
                    child: showFadedPreview
                        ? GestureDetector(
                            onTap: () {
                              _thinkingFullExpanded = true;
                              setState(() {});
                            },
                            child: MouseRegion(
                              cursor: SystemMouseCursors.click,
                              child: ShaderMask(
                                shaderCallback: (bounds) =>
                                    const LinearGradient(
                                      begin: Alignment.topCenter,
                                      end: Alignment.bottomCenter,
                                      stops: <double>[0.0, 0.62, 1.0],
                                      // Pure alpha mask for BlendMode.dstIn fade preview.
                                      colors: <Color>[
                                        Color.fromRGBO(255, 255, 255, 1.0),
                                        Color.fromRGBO(255, 255, 255, 1.0),
                                        Color.fromRGBO(255, 255, 255, 0.16),
                                      ],
                                    ).createShader(bounds),
                                blendMode: BlendMode.dstIn,
                                child: Text(
                                  summary,
                                  maxLines: 3,
                                  overflow: TextOverflow.fade,
                                  style: kb.uiTextStyle(
                                    fontSize: 12,
                                    height: 1.55,
                                    color: kb.fgMuted,
                                  ),
                                ),
                              ),
                            ),
                          )
                        : Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            mainAxisSize: MainAxisSize.min,
                            children: <Widget>[
                              Padding(
                                padding: const EdgeInsets.only(bottom: 4),
                                child: Text(
                                  summary,
                                  maxLines: isLongSummary ? 10 : null,
                                  overflow: isLongSummary
                                      ? TextOverflow.ellipsis
                                      : null,
                                  style: kb.uiTextStyle(
                                    fontSize: 12,
                                    height: 1.55,
                                    color: kb.fgMuted,
                                  ),
                                ),
                              ),
                              if (isLongSummary)
                                Align(
                                  alignment: Alignment.centerLeft,
                                  child: ShadButton.ghost(
                                    size: ShadButtonSize.sm,
                                    onPressed: () => _openFullThinkingSheet(
                                      context,
                                      summary,
                                    ),
                                    child: const Text('查看完整思考摘要'),
                                  ),
                                ),
                            ],
                          ),
                  )
                : null,
          ),
        ],
      ),
    );
  }

  void _openFullThinkingSheet(BuildContext context, String summary) {
    showAgentAdaptiveSheet<void>(
      context: context,
      title: '模型思考摘要',
      maxDialogWidth: 600,
      maxDialogHeight: 580,
      scrollable: true,
      headerTrailing: ShadButton.ghost(
        size: ShadButtonSize.sm,
        onPressed: () async {
          try {
            await Clipboard.setData(ClipboardData(text: summary));
            if (context.mounted) showKbToast(context, '已复制思考摘要');
          } on PlatformException {
            if (context.mounted) {
              showKbToast(context, '无法复制内容。', tone: KbStatusTone.warning);
            }
          }
        },
        leading: const Icon(LucideIcons.copy, size: 13),
        child: const Text('复制'),
      ),
      builder: (modalContext) {
        final kb = modalContext.kb;
        return SelectionArea(
          child: Text(
            summary,
            style: kb.uiTextStyle(fontSize: 13, height: 1.65, color: kb.fg),
          ),
        );
      },
    );
  }
}

bool _isActive(Map<String, dynamic> task) =>
    task['status'] == 'running' || task['status'] == 'stopping';

bool _hasAnswer(Map<String, dynamic> task, {String? liveText}) =>
    (liveText?.trim().isNotEmpty == true) ||
    (task['currentText'] as String?)?.trim().isNotEmpty == true ||
    (task['answer'] as String?)?.trim().isNotEmpty == true ||
    agentList(task['closedMessages']).isNotEmpty ||
    agentList(agentMap(task['messageHistory'])['items']).isNotEmpty;

bool _isThinking(
  Map<String, dynamic> task, {
  String? liveAction,
  String? liveActivityKind,
  String? liveText,
}) {
  final action = liveAction ?? task['currentAction'];
  final kind = liveActivityKind ?? task['lastLiveActivityKind'];
  return _isActive(task) &&
      !_hasAnswer(task, liveText: liveText) &&
      (action == null || action == '' || action == 'model') &&
      kind == 'thinking_delta';
}

String _approvals(Map<String, dynamic> task) =>
    agentList(task['proposals'])
        .map((item) => '${item['id']}:${item['status']}')
        .join('|');

String? _formatDuration(Object? rawMillis) {
  if (rawMillis is! num || rawMillis < 1000) return null;
  final seconds = rawMillis ~/ 1000;
  if (seconds < 60) return '$seconds 秒';
  return '${seconds ~/ 60} 分 ${seconds % 60} 秒';
}

String _toolActivePhrase(String label) {
  if (label.startsWith('正在')) return label;
  return '正在$label';
}

class _RunPlan extends StatelessWidget {
  const _RunPlan({required this.plan});
  final String plan;
  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final shape = RoundedRectangleBorder(
      borderRadius: kb.borderRadiusTile,
      side: BorderSide(color: kb.rimFlat, width: 0.5),
    );
    return Container(
      margin: const EdgeInsets.symmetric(vertical: 4),
      decoration: BoxDecoration(
        borderRadius: kb.borderRadiusTile,
        boxShadow: kb.shadowGlass,
      ),
      child: Material(
        color: kb.glassSolid,
        shape: shape,
        clipBehavior: Clip.antiAlias,
        child: ExpansionTile(
          dense: true,
          shape: const Border(),
          collapsedShape: const Border(),
          leading: Icon(LucideIcons.listChecks, size: 16, color: kb.ink2),
          title: Text(
            '执行计划',
            style: kb.uiTextStyle(
              fontSize: 14,
              fontWeight: FontWeight.w600,
              color: kb.ink,
            ),
          ),
          childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
          expandedCrossAxisAlignment: CrossAxisAlignment.start,
          children: [AgentMarkdownView(data: plan, compact: true)],
        ),
      ),
    );
  }
}
