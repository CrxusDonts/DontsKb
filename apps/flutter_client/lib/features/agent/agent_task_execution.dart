// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import 'agent_execution_details.dart';
import 'agent_execution_history.dart';
import 'agent_execution_log.dart';
import 'agent_protocol.dart';
import 'agent_timeline_read.dart';
import 'agent_ui_kit.dart';

/// An inline summary with an independently scrollable execution log.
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
  final _details = AgentExecutionDetails();
  ValueNotifier<WidgetBuilder?>? _log;
  bool _expanded = false;
  bool _paging = false;
  bool _refreshAfterPaging = false;
  bool? _manualThinkingExpansion;
  bool _thinkingFullExpanded = false;
  bool _headerHovered = false;

  String get _taskId => widget.task['id'] as String;
  bool get _active => _isActive(widget.task);
  bool get _shouldReadHistory => _log != null || _expanded;

  @override
  void didUpdateWidget(covariant AgentTaskExecution oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (_isThinking(widget.task) && !_isThinking(oldWidget.task)) {
      _manualThinkingExpansion = null;
      _thinkingFullExpanded = false;
    }
    final activeChanged = _isActive(oldWidget.task) != _active;
    if (activeChanged ||
        oldWidget.historyVersion != widget.historyVersion ||
        _approvals(oldWidget.task) != _approvals(widget.task)) {
      _history.invalidate();
      if (_shouldReadHistory) {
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
    _details.dispose();
    final log = _log;
    if (log != null) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (identical(_log, log)) log.value = null;
      });
    }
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
      if (_shouldReadHistory && !_history.failed) _load();
    }
  }

  Future<void> _showLog(BuildContext context) async {
    if (_log != null) return;
    final log = ValueNotifier<WidgetBuilder?>(_logBody);
    _log = log;
    if (!_history.loaded && !_history.loading && !_history.failed) _load();
    try {
      await showKbDialog<void>(
        context: context,
        builder: (context) => ensureAgentShadTheme(
          context,
          child: Builder(
            builder: (context) {
              final kb = context.kb;
              final availableHeight = MediaQuery.sizeOf(context).height;
              return Dialog(
                backgroundColor: kb.surface,
                alignment: MediaQuery.sizeOf(context).width < 720
                    ? Alignment.bottomCenter
                    : Alignment.centerRight,
                insetPadding: const EdgeInsets.all(16),
                shape: RoundedRectangleBorder(
                  borderRadius: kb.borderRadiusDialog,
                ),
                clipBehavior: Clip.antiAlias,
                child: SizedBox(
                  width: MediaQuery.sizeOf(context).width < 720
                      ? double.infinity
                      : 392,
                  height: availableHeight * 0.88,
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Padding(
                        padding: const EdgeInsets.fromLTRB(20, 8, 8, 4),
                        child: Row(
                          children: [
                            Expanded(
                              child: Text(
                                '完整执行记录',
                                style: kb.uiTextStyle(
                                  fontSize: 16,
                                  fontWeight: FontWeight.w600,
                                  color: kb.fg,
                                ),
                              ),
                            ),
                            IconButton(
                              tooltip: '关闭执行记录',
                              icon: const Icon(LucideIcons.x, size: 18),
                              onPressed: () => Navigator.pop(context),
                            ),
                          ],
                        ),
                      ),
                      Expanded(
                        child: ValueListenableBuilder(
                          valueListenable: log,
                          builder: (context, builder, _) =>
                              builder?.call(context) ??
                              const Center(child: Text('此任务的执行记录已关闭。')),
                        ),
                      ),
                    ],
                  ),
                ),
              );
            },
          ),
        ),
      );
    } finally {
      _log = null;
      log.dispose();
    }
  }

  Widget _logBody(BuildContext context) {
    final rows = _orderedItems();
    final thinking = widget.task['thinkingSummary'] as String? ?? '';
    return AgentExecutionLog(
      items: rows,
      plan: switch (widget.task['plan']) {
        final String text when text.trim().isNotEmpty => _RunPlan(plan: text),
        _ => null,
      },
      loaded: _history.loaded,
      loading: _history.loading,
      failed: _history.failed,
      hasEarlier: _history.nextCursor != null,
      onRead: () => _load(
        cursor: _history.failed ? _history.failedCursor : _history.nextCursor,
      ),
      buildItem: (item) => _executionItem(context, item),
      thinking: thinking.isEmpty ? null : _thinkingSummary(context, thinking),
    );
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
                  DateTime.tryParse(
                    '${item['startedAt'] ?? ''}',
                  )?.microsecondsSinceEpoch ??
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
    _details.update({
      for (final row in rows) '${row['id']}': row,
    }, widget.historyVersion);
    if (_log case final log?) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted && identical(_log, log)) {
          log.value = (context) => _logBody(context);
        }
      });
    }
    final headerText = _buildHeaderLabel(rows);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        Semantics(
          expanded: _expanded,
          button: true,
          child: MouseRegion(
            cursor: SystemMouseCursors.click,
            onEnter: (_) => setState(() => _headerHovered = true),
            onExit: (_) => setState(() => _headerHovered = false),
            child: InkWell(
              key: const ValueKey('agent-execution-toggle'),
              borderRadius: kb.borderRadiusControl,
              onTap: () {
                if (!_expanded) const AgentTimelineRead().dispatch(context);
                setState(() => _expanded = !_expanded);
                if (!_expanded) {
                  if (!_shouldReadHistory) _history.cancel();
                } else if (!_history.loaded && !_history.loading) {
                  _load();
                }
              },
              child: AnimatedContainer(
                duration: KbMotion.fastOf(context),
                padding: const EdgeInsets.symmetric(
                  horizontal: 10,
                  vertical: 7,
                ),
                decoration: BoxDecoration(
                  color: _headerHovered ? kb.hover : kb.subtle,
                  borderRadius: kb.borderRadiusControl,
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: <Widget>[
                    if (_active) ...<Widget>[
                      KbBreathingDot(
                        color: kb.accent,
                        size: 6.5,
                        breathing: widget.task['status'] != 'stopping',
                      ),
                      const SizedBox(width: 8),
                    ] else ...<Widget>[
                      Icon(
                        widget.task['status'] == 'completed'
                            ? LucideIcons.circleCheck
                            : LucideIcons.activity,
                        size: 13,
                        color: _headerHovered ? kb.fgMuted : kb.fgFaint,
                      ),
                      const SizedBox(width: 6),
                    ],
                    Flexible(
                      child: Text(
                        headerText,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: kb.uiTextStyle(
                          fontSize: 12.5,
                          fontWeight: _active
                              ? FontWeight.w500
                              : FontWeight.w400,
                          color: _active
                              ? kb.fg
                              : (_headerHovered ? kb.fg : kb.fgMuted),
                        ),
                      ),
                    ),
                    const Spacer(),
                    const SizedBox(width: 5),
                    AnimatedRotation(
                      turns: _expanded ? 0.5 : 0,
                      duration: KbMotion.fastOf(context),
                      curve: KbMotion.curve,
                      child: Icon(
                        LucideIcons.chevronDown,
                        size: 13,
                        color: _headerHovered ? kb.fgMuted : kb.fgFaint,
                      ),
                    ),
                    if (_history.loading && !_active) ...<Widget>[
                      const SizedBox(width: 6),
                      KbBreathingDot(
                        color: kb.accent,
                        size: 5.5,
                        breathing: true,
                      ),
                    ],
                  ],
                ),
              ),
            ),
          ),
        ),
        AnimatedSize(
          duration: KbMotion.expandOf(context),
          curve: KbMotion.curve,
          alignment: Alignment.topCenter,
          child: _expanded
              ? Container(
                  margin: const EdgeInsets.only(top: 2, bottom: 2),
                  padding: const EdgeInsets.fromLTRB(10, 6, 10, 4),
                  decoration: BoxDecoration(
                    color: kb.subtle,
                    borderRadius: kb.borderRadiusControl,
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: <Widget>[
                      Align(
                        alignment: Alignment.centerRight,
                        child: ShadButton.ghost(
                          size: ShadButtonSize.sm,
                          onPressed: () => _showLog(context),
                          trailing: const Icon(
                            LucideIcons.chevronRight,
                            size: 13,
                          ),
                          child: const Text('查看完整记录'),
                        ),
                      ),
                      _summary(context, rows),
                    ],
                  ),
                )
              : const SizedBox.shrink(),
        ),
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

    final pending = agentList(
      widget.task['proposals'],
    ).where((p) => p['status'] == 'pending').firstOrNull;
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

  Widget _summary(BuildContext context, List<Map<String, dynamic>> rows) {
    final kb = context.kb;
    final groups = <({Map<String, dynamic> item, int count})>[];
    for (final item in rows) {
      final previous = groups.lastOrNull;
      if (item['status'] == 'completed' &&
          previous?.item['status'] == 'completed' &&
          previous?.item['name'] == item['name']) {
        groups.removeLast();
        groups.add((item: item, count: previous!.count + 1));
      } else {
        groups.add((item: item, count: 1));
      }
    }
    final recent = [
      ...groups.reversed.where((group) => _needsAttention(group.item)),
      ...groups.reversed.where((group) => !_needsAttention(group.item)),
    ].take(3);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (_history.loading && rows.isEmpty)
          const AgentLoadingPlaceholder(lines: 1),
        if (_history.failed)
          Text(
            '执行记录读取失败',
            style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
          ),
        if (rows.isNotEmpty)
          Text(
            '已载入 ${rows.length} 步',
            style: kb.uiTextStyle(fontSize: 11, color: kb.fgMuted),
          ),
        for (final (:item, :count) in recent)
          Material(
            type: MaterialType.transparency,
            child: ListTile(
              key: ValueKey('agent-recent-step-${item['id']}'),
              dense: true,
              contentPadding: const EdgeInsets.symmetric(horizontal: 4),
              leading: Icon(
                _toolIcon(
                  '${item['name']}',
                  hasPath: agentExecutionFilePath(item) != null,
                ),
                size: 16,
                color: kb.fgMuted,
              ),
              title: Text(
                '${agentExecutionToolLabel('${item['name']}')}${count > 1 ? ' × $count' : ''}',
                style: kb.uiTextStyle(
                  fontSize: 13,
                  fontWeight: _needsAttention(item)
                      ? FontWeight.w600
                      : FontWeight.w400,
                ),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
              subtitle: Text(
                agentExecutionStatusLabel(item['status']),
                style: kb.uiTextStyle(fontSize: 11, color: kb.fgMuted),
              ),
              trailing: switch (count == 1 ? item['durationMillis'] : null) {
                final int ms when ms >= 0 => Text(
                  agentStepDuration(ms),
                  style: kb.monoTextStyle(fontSize: 11, color: kb.fgMuted),
                ),
                _ => null,
              },
              onTap: () => _details.show(
                context,
                api: widget.api,
                taskId: _taskId,
                item: item,
                historyVersion: widget.historyVersion,
                onOpenFile: widget.onOpenFile,
              ),
            ),
          ),
      ],
    );
  }

  void _updateThinking() {
    if (mounted) setState(() {});
  }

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
                _updateThinking();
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
                    Text(
                      streaming ? '正在思考…' : '思考过程',
                      style: kb.uiTextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w500,
                        color: kb.fgMuted,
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
                        _updateThinking();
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

  Widget _executionItem(BuildContext context, Map<String, dynamic> item) {
    final kb = context.kb;
    final toolName = '${item['name'] ?? ''}';
    final path = agentExecutionFilePath(item);
    final rawStatus = item['status'];
    final isTerminal = toolName == 'execute';
    final time = DateTime.tryParse('${item['startedAt'] ?? ''}')?.toLocal();
    final timeLabel = time == null
        ? null
        : [
            time.hour,
            time.minute,
            time.second,
          ].map((value) => '$value'.padLeft(2, '0')).join(':');
    void openFile(String file) {
      final route = ModalRoute.of(context);
      if (route?.isCurrent ?? false) route?.navigator?.pop();
      if (mounted) widget.onOpenFile(file);
    }

    final statusInfo = switch (rawStatus) {
      'running' => (label: '执行中', tone: KbStatusTone.primary, breathing: true),
      'waiting_confirmation' => (
        label: '待确认',
        tone: KbStatusTone.warning,
        breathing: false,
      ),
      'failed' => (label: '失败', tone: KbStatusTone.danger, breathing: false),
      'needs_correction' => (
        label: '需修正',
        tone: KbStatusTone.warning,
        breathing: false,
      ),
      'rejected' => (
        label: '已拒绝',
        tone: KbStatusTone.neutral,
        breathing: false,
      ),
      'interrupted' => (
        label: '已中断',
        tone: KbStatusTone.warning,
        breathing: false,
      ),
      'unknown' => (
        label: '结果待核实',
        tone: KbStatusTone.warning,
        breathing: false,
      ),
      _ => null,
    };

    return Padding(
      key: ValueKey('agent-execution-item-${item['id']}'),
      padding: const EdgeInsets.symmetric(vertical: 3.5),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Padding(
            padding: const EdgeInsets.only(top: 3),
            child: Icon(
              _toolIcon(toolName, hasPath: path != null),
              size: 13,
              color: rawStatus == 'running' ? kb.accent : kb.fgMuted,
            ),
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Wrap(
                  spacing: 6,
                  runSpacing: 4,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: <Widget>[
                    Text(
                      agentExecutionToolLabel(toolName),
                      style: kb.uiTextStyle(
                        fontSize: 12.5,
                        fontWeight: FontWeight.w500,
                        color: kb.fg,
                      ),
                    ),
                    if (item['durationMillis'] case final int ms when ms >= 0)
                      Text(
                        agentStepDuration(ms),
                        style: kb.monoTextStyle(
                          fontSize: 11,
                          color: kb.fgMuted,
                        ),
                      ),
                    if (timeLabel != null)
                      Text(
                        timeLabel,
                        style: kb.monoTextStyle(
                          fontSize: 10.5,
                          color: kb.fgMuted,
                        ),
                      ),
                    if (statusInfo != null)
                      KbStatusPill(
                        label: statusInfo.label,
                        tone: statusInfo.tone,
                        showDot: statusInfo.breathing,
                        breathing: statusInfo.breathing,
                        padding: const EdgeInsets.symmetric(
                          horizontal: 6,
                          vertical: 1.5,
                        ),
                      ),
                  ],
                ),
                if (path != null)
                  Padding(
                    padding: const EdgeInsets.only(top: 2),
                    child: Wrap(
                      spacing: 6,
                      runSpacing: 2,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: <Widget>[
                        InkWell(
                          borderRadius: kb.borderRadiusMenuItem,
                          onTap: () => openFile(path),
                          child: Padding(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 3,
                              vertical: 1.5,
                            ),
                            child: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: <Widget>[
                                Flexible(
                                  child: Text(
                                    path,
                                    maxLines: 2,
                                    overflow: TextOverflow.ellipsis,
                                    style: kb.monoTextStyle(
                                      fontSize: 11.5,
                                      color: kb.fgMuted,
                                    ),
                                  ),
                                ),
                                const SizedBox(width: 6),
                                Text(
                                  '查看文件',
                                  style: kb.uiTextStyle(
                                    fontSize: 11.5,
                                    fontWeight: FontWeight.w500,
                                    color: kb.accent,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ],
                    ),
                  )
                else if (!isTerminal &&
                    '${item['preview'] ?? ''}'.trim().isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.only(top: 2),
                    child: Text(
                      '${item['preview'] ?? ''}'.trim(),
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: kb.uiTextStyle(
                        fontSize: 12,
                        height: 1.4,
                        color: kb.fgMuted,
                      ),
                    ),
                  ),
              ],
            ),
          ),
          IconButton(
            tooltip: '查看执行详情',
            constraints: const BoxConstraints(minWidth: 26, minHeight: 26),
            padding: EdgeInsets.zero,
            icon: Icon(LucideIcons.chevronRight, size: 14, color: kb.fgFaint),
            onPressed: () => _details.show(
              context,
              api: widget.api,
              taskId: _taskId,
              item: item,
              historyVersion: widget.historyVersion,
              onOpenFile: openFile,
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

String _approvals(Map<String, dynamic> task) => agentList(
  task['proposals'],
).map((item) => '${item['id']}:${item['status']}').join('|');

String? _formatDuration(Object? rawMillis) {
  if (rawMillis is! num || rawMillis < 1000) return null;
  final seconds = rawMillis ~/ 1000;
  if (seconds < 60) return '$seconds 秒';
  return '${seconds ~/ 60} 分 ${seconds % 60} 秒';
}

IconData _toolIcon(String toolName, {required bool hasPath}) {
  final name = toolName.startsWith('preparing:')
      ? toolName.substring('preparing:'.length)
      : toolName;
  if (name == 'tavily_search' ||
      name == 'search_knowledge' ||
      name == 'search_references' ||
      name == 'grep_files' ||
      name == 'glob_files') {
    return LucideIcons.search;
  }
  if (name == 'tavily_extract' ||
      name == 'tavily_crawl' ||
      name.startsWith('tavily_research')) {
    return LucideIcons.globe;
  }
  if (name == 'open_reference') return LucideIcons.bookOpen;
  if (name.startsWith('read_document') ||
      name == 'get_document_capabilities' ||
      name == 'read_capture' ||
      name == 'read_block_source' ||
      name == 'read_execution_result' ||
      name == 'create_capture_note') {
    return LucideIcons.fileText;
  }
  if (name == 'write_file' ||
      name == 'edit_file' ||
      name == 'read_file' ||
      name == 'publish_workspace_output' ||
      name == 'list_files' ||
      name == 'sync_materials_to_sandbox' ||
      hasPath) {
    return LucideIcons.fileCode;
  }
  if (name == 'execute') return LucideIcons.terminal;
  if (name == 'inspect_sandbox_image' ||
      name == 'inspect_document_artifact' ||
      name == 'inspect_document_candidate') {
    return LucideIcons.eye;
  }
  if (name == 'prepare_document_artifact' ||
      name == 'revise_document_artifact' ||
      name == 'discard_document_artifact') {
    return LucideIcons.image;
  }
  if (name == 'prepare_document_create' ||
      name == 'prepare_document_edit' ||
      name == 'revise_document_candidate' ||
      name == 'discard_document_candidate' ||
      name == 'apply_document_candidate' ||
      name == 'plan_enter' ||
      name == 'plan_write') {
    return LucideIcons.filePenLine;
  }
  if (name == 'list_connection_tools' ||
      name == 'query_connection' ||
      name == 'list_connection_actions' ||
      name == 'prepare_connection_action' ||
      name.startsWith('mcp_')) {
    return LucideIcons.plug;
  }
  if (name == 'ask_user') return LucideIcons.circleHelp;
  return LucideIcons.sparkles;
}

String _toolActivePhrase(String raw) {
  final label = agentExecutionToolLabel(raw);
  if (label.startsWith('正在')) return label;
  return '正在$label';
}

String agentStepDuration(int millis) =>
    millis < 1000 ? '$millis ms' : '${(millis / 1000).toStringAsFixed(1)} s';

String agentExecutionStatusLabel(Object? status) => switch (status) {
  'running' => '执行中',
  'completed' => '已完成',
  'final_candidate' => '候选回答',
  'waiting_confirmation' => '等待确认',
  'failed' => '失败',
  'interrupted' => '已中断',
  'rejected' => '已拒绝',
  'needs_correction' => '需修正',
  'unknown' => '结果待核实',
  _ => status is String ? status : '状态未提供',
};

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
