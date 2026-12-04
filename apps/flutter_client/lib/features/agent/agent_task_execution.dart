// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import 'agent_execution_details.dart';
import 'agent_execution_history.dart';

import 'package:flutter/rendering.dart' show RenderAbstractViewport;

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
    this.createdSchedule = false,
  });

  final ApiClient api;
  final Map<String, dynamic> task;
  final int historyVersion;
  final bool createdSchedule;
  final ValueChanged<String> onOpenFile;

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
          task['status'] == 'waiting_confirmation' ||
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
    return ensureAgentShadTheme(context, child: Builder(builder: _buildBody));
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
    final rows = _orderedItems();
    final thinking = widget.task['thinkingSummary'] as String? ?? '';
    _anchorId ??= rows.firstOrNull?['id'] as String?;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (thinking.trim().isNotEmpty) _thinkingSummary(context, thinking),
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
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 8, horizontal: 4),
              child: Row(
                children: [
                  if (!_active) ...[
                    Icon(LucideIcons.listTree, size: 15, color: kb.fgMuted),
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
                  if (_active) ...[
                    KbSpinner(color: kb.fgMuted),
                    const SizedBox(width: 4),
                  ],
                  Flexible(
                    flex: 2,
                    child: Text(
                      _buildHeaderLabel(rows),
                      overflow: TextOverflow.ellipsis,
                      style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
                    ),
                  ),
                  const SizedBox(width: 4),
                  Icon(
                    _expanded ? LucideIcons.chevronUp : LucideIcons.chevronDown,
                    size: 14,
                    color: kb.fgMuted,
                  ),
                ],
              ),
            ),
          ),
        ),
        if (_expanded) ...[
          if (widget.task['plan'] case final String plan
              when plan.trim().isNotEmpty)
            _RunPlan(plan: plan),
          if (_history.loading)
            KbLoadingStatus(
              '正在读取…',
              style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
            )
          else if (_history.failed || _history.nextCursor != null)
            Align(
              alignment: Alignment.centerLeft,
              child: ShadButton.ghost(
                size: ShadButtonSize.sm,
                onPressed: _readEarlier,
                leading: Icon(
                  _history.failed ? LucideIcons.rotateCw : LucideIcons.arrowUp,
                  size: 13,
                ),
                child: Text(_history.failed ? '重试读取步骤' : '查看更早步骤'),
              ),
            ),
          if (rows.isEmpty && _history.loaded)
            Text(
              '暂无执行步骤',
              style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
            ),
          for (final item in rows)
            Column(
              key: ValueKey('agent-execution-item-${item['id']}'),
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                SizedBox(
                  height: 0,
                  key: item['id'] == _anchorId ? _pageAnchor : null,
                ),
                AgentExecutionStep(
                  api: widget.api,
                  item: item,
                  taskId: _taskId,
                  historyVersion: widget.historyVersion,
                  onOpenFile: widget.onOpenFile,
                ),
                const SizedBox(height: 8),
              ],
            ),
        ],
      ],
    );
  }

  String _buildHeaderLabel(Iterable<Map<String, dynamic>> ordered) {
    if (_active) {
      if (widget.task['status'] == 'stopping') return '正在停止…';
      if (_isThinking(widget.task)) {
        return '正在思考';
      }
      final running = ordered.where((e) => e['status'] == 'running').lastOrNull;
      if (running != null) {
        return _toolActivePhrase('${running['name'] ?? ''}');
      }
      final currentAction = widget.task['currentAction'];
      if (currentAction is String &&
          currentAction.isNotEmpty &&
          currentAction != 'model') {
        return _toolActivePhrase(currentAction);
      }
      return _hasAnswer(widget.task) ? '正在回复' : '正在处理';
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
          : '${agentExecutionStatusLabel(failed['status'])} · ${agentExecutionToolLabel('${failed['name']}')}';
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

  Widget _thinkingSummary(BuildContext context, String summary) {
    final kb = context.kb;
    final streaming = _isThinking(widget.task);
    final open = _manualThinkingExpansion ?? streaming;
    final showFadedPreview = streaming && !_thinkingFullExpanded;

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
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 4),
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
                      duration: KbMotion.fastOf(context),
                      curve: KbMotion.curve,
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
          if (open)
            Padding(
              padding: const EdgeInsets.only(top: 2, left: 4),
              child: showFadedPreview
                  ? GestureDetector(
                      onTap: () {
                        _thinkingFullExpanded = true;
                        setState(() {});
                      },
                      child: MouseRegion(
                        cursor: SystemMouseCursors.click,
                        child: ConstrainedBox(
                          constraints: const BoxConstraints(maxHeight: 62),
                          child: ShaderMask(
                            shaderCallback: (bounds) => const LinearGradient(
                              begin: Alignment.topCenter,
                              end: Alignment.bottomCenter,
                              stops: <double>[0.0, 0.62, 1.0],
                              colors: <Color>[
                                Color(0xFFFFFFFF),
                                Color(0xFFFFFFFF),
                                Color(0x28FFFFFF),
                              ],
                            ).createShader(bounds),
                            blendMode: BlendMode.dstIn,
                            child: SingleChildScrollView(
                              physics: const NeverScrollableScrollPhysics(),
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
                        ),
                      ),
                    )
                  : ConstrainedBox(
                      constraints: BoxConstraints(
                        maxHeight: streaming ? 160 : 240,
                      ),
                      child: SingleChildScrollView(
                        padding: const EdgeInsets.only(bottom: 4),
                        child: SelectableText(
                          summary,
                          style: kb.uiTextStyle(
                            fontSize: 12,
                            height: 1.55,
                            color: kb.fgMuted,
                          ),
                        ),
                      ),
                    ),
            ),
        ],
      ),
    );
  }
}

bool _isActive(Map<String, dynamic> task) =>
    task['status'] == 'running' || task['status'] == 'stopping';

bool _hasAnswer(Map<String, dynamic> task) =>
    (task['currentText'] as String?)?.trim().isNotEmpty == true ||
    (task['answer'] as String?)?.trim().isNotEmpty == true ||
    agentList(task['closedMessages']).isNotEmpty ||
    agentList(agentMap(task['messageHistory'])['items']).isNotEmpty;

bool _isThinking(Map<String, dynamic> task) {
  final action = task['currentAction'];
  return _isActive(task) &&
      !_hasAnswer(task) &&
      (action == null || action == '' || action == 'model') &&
      task['lastLiveActivityKind'] == 'thinking_delta';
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

String _toolActivePhrase(String raw) {
  final label = agentExecutionToolLabel(raw);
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
      borderRadius: kb.borderRadiusCard,
      side: BorderSide(color: kb.line),
    );
    return Material(
      color: kb.surface,
      shape: shape,
      clipBehavior: Clip.antiAlias,
      child: ExpansionTile(
        dense: true,
        shape: const Border(),
        collapsedShape: const Border(),
        leading: Icon(LucideIcons.listChecks, size: 16, color: kb.fgMuted),
        title: Text(
          '执行计划',
          style: kb.uiTextStyle(fontSize: 14, fontWeight: FontWeight.w600),
        ),
        childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
        expandedCrossAxisAlignment: CrossAxisAlignment.start,
        children: [AgentMarkdownView(data: plan, compact: true)],
      ),
    );
  }
}
