import 'package:dio/dio.dart';
// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import 'agent_execution_detail_view.dart';
import 'agent_protocol.dart';
import 'agent_ui_kit.dart';
import 'agent_workspace_data.dart';

typedef _DetailSelection = ({
  String id,
  String name,
  int revision,
  int historyVersion,
});

/// Minimal Antigravity/Claude-inspired Thought & Action timeline:
/// - Running: gentle terracotta breathing dot + single-line natural-language
///   active action + optional bottom-faded streaming thinking preview.
/// - Steps: whisper-thin 1px `kb.line` vertical hairline timeline with
///   monochrome 13px icons, natural-language action labels, inline `kb.codeBg`
///   command pill + `exit 0` badge, and clickable `"查看文件"` file links.
/// - Completed: automatically collapses into a single quiet line
///   (`已思考 · N 步 · Xs ⌄`), expandable on tap.
class AgentTaskExecution extends StatefulWidget {
  const AgentTaskExecution({
    super.key,
    required this.api,
    required this.task,
    required this.historyVersion,
    required this.onOpenFile,
  });

  final ApiClient api;
  final Map<String, dynamic> task;
  final int historyVersion;
  final ValueChanged<String> onOpenFile;

  @override
  State<AgentTaskExecution> createState() => _AgentTaskExecutionState();
}

class _AgentTaskExecutionState extends State<AgentTaskExecution> {
  final _items = <String, Map<String, dynamic>>{};
  ValueNotifier<_DetailSelection?>? _openDetail;
  CancelToken? _request;
  bool? _manualExpansion;
  bool? _manualThinkingExpansion;
  bool _thinkingFullExpanded = false;
  bool _headerHovered = false;
  bool _showEarlier = false;
  bool _loaded = false, _failed = false;
  String? _nextCursor, _failedCursor;

  String get _taskId => widget.task['id'] as String;
  String get _path =>
      '/api/v1/agent/tasks/${Uri.encodeComponent(_taskId)}/execution-items';
  bool get _active => _isActive(widget.task);
  bool get _moving {
    final action = widget.task['currentAction'];
    return _active &&
        widget.task['status'] != 'stopping' &&
        (!_hasAnswer(widget.task) ||
            (action is String && action.isNotEmpty && action != 'model'));
  }

  bool get _shouldReadHistory =>
      _openDetail != null || (_manualExpansion ?? _active);

  @override
  void initState() {
    super.initState();
    if (_shouldReadHistory) _load();
  }

  @override
  void didUpdateWidget(covariant AgentTaskExecution oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (_isThinking(widget.task) && !_isThinking(oldWidget.task)) {
      _manualThinkingExpansion = null;
      _thinkingFullExpanded = false;
    }
    final activeChanged = _isActive(oldWidget.task) != _active;
    if (activeChanged && !_active) {
      _showEarlier = false;
      if (_manualExpansion == true) _manualExpansion = null;
    }
    if (activeChanged ||
        oldWidget.historyVersion != widget.historyVersion ||
        _approvals(oldWidget.task) != _approvals(widget.task)) {
      _loaded = false;
      if (_shouldReadHistory) {
        _load();
      } else {
        _request?.cancel();
        _request = null;
      }
    }
  }

  @override
  void dispose() {
    _request?.cancel();
    final detail = _openDetail;
    if (detail != null) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (identical(_openDetail, detail)) detail.value = null;
      });
    }
    super.dispose();
  }

  Future<void> _load({String? cursor}) async {
    _request?.cancel();
    final request = CancelToken();
    setState(() {
      _request = request;
      _failed = false;
    });
    try {
      final page = agentMap(
        await widget.api.get(
          _path,
          query: cursor == null ? null : {'cursor': cursor},
          cancelToken: request,
        ),
      );
      if (!mounted || request.isCancelled) return;
      final items = agentList(page['items']);
      setState(() {
        for (final item in items) {
          if (item['taskId'] == _taskId) {
            mergeExecutionItem(_items, item);
          }
        }
        _nextCursor = page['nextCursor'] is String
            ? page['nextCursor'] as String
            : null;
        _loaded = true;
      });
    } on Exception {
      if (mounted && !request.isCancelled) {
        setState(() {
          _failed = true;
          _failedCursor = cursor;
        });
      }
    } finally {
      if (mounted && !request.isCancelled) setState(() => _request = null);
    }
  }

  Future<void> _showDetails(Map<String, dynamic> item) async {
    if (_openDetail != null) return;
    final selection = ValueNotifier<_DetailSelection?>(_describeDetail(item));
    _openDetail = selection;
    final api = widget.api;
    final taskId = _taskId;
    final path = _path;
    try {
      await showKbDialog<void>(
        context: context,
        builder: (context) => ensureAgentShadTheme(
          context,
          child: ValueListenableBuilder(
            valueListenable: selection,
            builder: (context, current, _) => AlertDialog(
              title: Text(
                current == null ? '执行详情' : _toolNaturalLabel(current.name),
              ),
              content: SizedBox(
                width: 600,
                child: current == null
                    ? const Text('当前任务已关闭。')
                    : _ExecutionDetail(
                        key: ValueKey(current),
                        api: api,
                        path: path,
                        taskId: taskId,
                        selection: current,
                        onOpenFile: (file) {
                          Navigator.pop(context);
                          if (mounted) widget.onOpenFile(file);
                        },
                      ),
              ),
              actions: <Widget>[
                ShadButton.ghost(
                  size: ShadButtonSize.sm,
                  onPressed: () => Navigator.pop(context),
                  child: const Text('关闭'),
                ),
              ],
            ),
          ),
        ),
      );
    } finally {
      _openDetail = null;
      selection.dispose();
    }
  }

  _DetailSelection _describeDetail(Map<String, dynamic> item) => (
    id: item['id'] as String,
    name: '${item['name']}',
    revision: item['revision'] is int ? item['revision'] as int : 0,
    historyVersion: widget.historyVersion,
  );

  void _updateOpenDetail(Map<String, Map<String, dynamic>> items) {
    final selection = _openDetail;
    final current = selection?.value;
    if (selection == null || current == null) return;
    final item = items[current.id];
    if (item == null) return;
    final next = _describeDetail(item);
    if (next == current || next.revision < current.revision) return;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && identical(_openDetail, selection)) selection.value = next;
    });
  }

  @override
  Widget build(BuildContext context) {
    return ensureAgentShadTheme(context, child: Builder(builder: _buildBody));
  }

  Widget _buildBody(BuildContext context) {
    final kb = context.kb;
    final merged = Map.of(_items);
    for (final item in agentList(widget.task['liveExecutionItems'])) {
      mergeExecutionItem(merged, item);
    }
    _updateOpenDetail(merged);
    final hasAnswer = _hasAnswer(widget.task);
    final rows = merged.values
        .where((item) => !hasAnswer || item['status'] != 'final_candidate')
        .toList();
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
    final thinking = widget.task['thinkingSummary'] as String? ?? '';
    const activeStepWindow = 4;
    final earlierCount = _active && ordered.length > activeStepWindow
        ? ordered.length - activeStepWindow
        : 0;
    final visible = _showEarlier ? ordered : ordered.skip(earlierCount);
    final expanded =
        _manualExpansion ??
        (_moving && (ordered.isNotEmpty || thinking.isNotEmpty));
    final stepCount = widget.task['toolCalls'] is int
        ? widget.task['toolCalls'] as int
        : ordered.length;
    final commandsByCallId = <String, Map<String, dynamic>>{
      for (final cmd in agentList(widget.task['sandboxCommands']))
        if (cmd['callId'] is String) cmd['callId'] as String: cmd,
    };
    final headerText = _buildHeaderLabel(
      ordered: ordered.map((row) => row.item).toList(),
      thinking: thinking,
    );

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        Semantics(
          expanded: expanded,
          button: true,
          child: MouseRegion(
            cursor: SystemMouseCursors.click,
            onEnter: (_) => setState(() => _headerHovered = true),
            onExit: (_) => setState(() => _headerHovered = false),
            child: InkWell(
              key: const ValueKey('agent-execution-toggle'),
              borderRadius: kb.borderRadiusControl,
              onTap: () {
                setState(() => _manualExpansion = !expanded);
                if (expanded) {
                  _request?.cancel();
                  _request = null;
                } else if (!_loaded && _request == null) {
                  _load();
                }
              },
              child: AnimatedContainer(
                duration: KbMotion.fastOf(context),
                padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 5),
                decoration: BoxDecoration(
                  color: _headerHovered ? kb.hover : Colors.transparent,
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
                        LucideIcons.sparkles,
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
                    if (stepCount > 0) ...<Widget>[
                      const SizedBox(width: 6),
                      Container(
                        constraints: const BoxConstraints(
                          minWidth: 18,
                          minHeight: 18,
                        ),
                        padding: const EdgeInsets.symmetric(horizontal: 5),
                        decoration: BoxDecoration(
                          color: kb.subtle,
                          borderRadius: BorderRadius.circular(999),
                        ),
                        alignment: Alignment.center,
                        child: Text(
                          '$stepCount',
                          style: kb.monoTextStyle(
                            fontSize: 10.5,
                            fontWeight: FontWeight.w500,
                            height: 1.1,
                            color: kb.fgMuted,
                          ),
                        ),
                      ),
                    ],
                    const SizedBox(width: 5),
                    AnimatedRotation(
                      turns: expanded ? 0.5 : 0,
                      duration: KbMotion.fastOf(context),
                      curve: KbMotion.curve,
                      child: Icon(
                        LucideIcons.chevronDown,
                        size: 13,
                        color: _headerHovered ? kb.fgMuted : kb.fgFaint,
                      ),
                    ),
                    if (_request != null && !_active) ...<Widget>[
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
          child: expanded
              ? Container(
                  margin: const EdgeInsets.only(left: 9, top: 4, bottom: 2),
                  padding: const EdgeInsets.only(left: 14, top: 2, bottom: 2),
                  decoration: BoxDecoration(
                    border: Border(left: BorderSide(color: kb.line, width: 1)),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: <Widget>[
                      if (thinking.isNotEmpty) _thinkingSummary(thinking),
                      if (_request != null && ordered.isEmpty)
                        const AgentLoadingPlaceholder(
                          lines: 2,
                          padding: EdgeInsets.symmetric(vertical: 4),
                        ),
                      if (_loaded && ordered.isEmpty && thinking.isEmpty)
                        Padding(
                          padding: const EdgeInsets.symmetric(vertical: 4),
                          child: Text(
                            '暂无工具调用记录',
                            style: kb.uiTextStyle(
                              fontSize: 12,
                              color: kb.fgFaint,
                            ),
                          ),
                        ),
                      for (final row in visible)
                        _executionItem(row.item, commandsByCallId),
                      if (earlierCount > 0)
                        Align(
                          alignment: Alignment.centerLeft,
                          child: Semantics(
                            expanded: _showEarlier,
                            child: ShadButton.ghost(
                              size: ShadButtonSize.sm,
                              onPressed: () =>
                                  setState(() => _showEarlier = !_showEarlier),
                              child: Text(
                                _showEarlier
                                    ? '收起更早的步骤'
                                    : '展开更早的 $earlierCount 步',
                              ),
                            ),
                          ),
                        ),
                      if (_failed)
                        Align(
                          alignment: Alignment.centerLeft,
                          child: ShadButton.ghost(
                            size: ShadButtonSize.sm,
                            onPressed: () => _load(cursor: _failedCursor),
                            child: const Text('重试读取执行记录'),
                          ),
                        )
                      else if (_nextCursor case final cursor?)
                        Align(
                          alignment: Alignment.centerLeft,
                          child: ShadButton.ghost(
                            size: ShadButtonSize.sm,
                            onPressed: _request == null
                                ? () => _load(cursor: cursor)
                                : null,
                            child: const Text('加载更早记录'),
                          ),
                        ),
                    ],
                  ),
                )
              : const SizedBox.shrink(),
        ),
      ],
    );
  }

  String _buildHeaderLabel({
    required List<Map<String, dynamic>> ordered,
    required String thinking,
  }) {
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
      return '正在处理';
    }

    final duration = _formatDuration(widget.task['activeMillis']);
    return duration == null ? '已思考' : '已思考 · $duration';
  }

  Widget _thinkingSummary(String summary) {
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
              onTap: () => setState(() => _manualThinkingExpansion = !open),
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
                      onTap: () => setState(() => _thinkingFullExpanded = true),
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

  Widget _executionItem(
    Map<String, dynamic> item,
    Map<String, Map<String, dynamic>> commandsByCallId,
  ) {
    final kb = context.kb;
    final toolName = '${item['name'] ?? ''}';
    final path = _executionFilePath(item);
    final rawStatus = item['status'];
    final isTerminal = toolName == 'execute';
    final commandInfo = isTerminal
        ? _resolveTerminalInline(item, commandsByCallId)
        : null;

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
                      _toolNaturalLabel(toolName),
                      style: kb.uiTextStyle(
                        fontSize: 12.5,
                        fontWeight: FontWeight.w500,
                        color: kb.fg,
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
                    if (commandInfo?.exitCode case final int code)
                      _ExitCodeBadge(code: code),
                  ],
                ),
                if (commandInfo != null &&
                    commandInfo.command.isNotEmpty) ...<Widget>[
                  const SizedBox(height: 4),
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 8,
                      vertical: 3.5,
                    ),
                    decoration: BoxDecoration(
                      color: kb.codeBg,
                      borderRadius: kb.borderRadiusMenuItem,
                    ),
                    child: Text(
                      '\$ ${commandInfo.command}',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: kb.monoTextStyle(fontSize: 11.5, color: kb.codeFg),
                    ),
                  ),
                ] else if (path != null)
                  Padding(
                    padding: const EdgeInsets.only(top: 2),
                    child: Wrap(
                      spacing: 6,
                      runSpacing: 2,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: <Widget>[
                        InkWell(
                          borderRadius: kb.borderRadiusMenuItem,
                          onTap: () => widget.onOpenFile(path),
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
                else if ('${item['preview'] ?? ''}'.trim().isNotEmpty)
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
            onPressed: () => _showDetails(item),
          ),
        ],
      ),
    );
  }
}

class _ExitCodeBadge extends StatelessWidget {
  const _ExitCodeBadge({required this.code});

  final int code;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final ok = code == 0;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 5.5, vertical: 1.5),
      decoration: BoxDecoration(
        color: ok ? kb.successTint : kb.dangerTint,
        borderRadius: BorderRadius.circular(5),
      ),
      child: Text(
        'exit $code',
        style: kb.monoTextStyle(
          fontSize: 10.5,
          fontWeight: FontWeight.w600,
          height: 1.2,
          color: ok ? kb.success : kb.danger,
        ),
      ),
    );
  }
}

class _ExecutionDetail extends StatefulWidget {
  const _ExecutionDetail({
    super.key,
    required this.api,
    required this.path,
    required this.taskId,
    required this.selection,
    required this.onOpenFile,
  });
  final ApiClient api;
  final String path, taskId;
  final _DetailSelection selection;
  final ValueChanged<String> onOpenFile;

  @override
  State<_ExecutionDetail> createState() => _ExecutionDetailState();
}

class _ExecutionDetailState extends State<_ExecutionDetail> {
  CancelToken? _request;
  late Future<Map<String, dynamic>?> _detail;

  @override
  void initState() {
    super.initState();
    _detail = _read();
  }

  @override
  void dispose() {
    _request?.cancel();
    super.dispose();
  }

  Future<Map<String, dynamic>?> _read() async {
    _request?.cancel();
    final request = CancelToken();
    _request = request;
    final selection = widget.selection;
    try {
      final detail = agentMap(
        await widget.api.get(
          '${widget.path}/${Uri.encodeComponent(selection.id)}',
          cancelToken: request,
        ),
      );
      if (!mounted || request.isCancelled) return null;
      final owner = agentMap(detail['item']);
      final revision = owner['revision'];
      if (owner['id'] == selection.id &&
          owner['taskId'] == widget.taskId &&
          revision is int &&
          revision >= selection.revision) {
        return detail;
      }
    } on Exception {
      // Unavailable details can be requested again without leaving the dialog.
    }
    return null;
  }

  @override
  Widget build(BuildContext context) => FutureBuilder(
    key: ObjectKey(_detail),
    future: _detail,
    builder: (context, snapshot) {
      if (snapshot.connectionState != ConnectionState.done) {
        return const AgentLoadingPlaceholder(lines: 4);
      }
      final detail = snapshot.data;
      if (detail == null) {
        return Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text('无法读取当前执行详情。'),
            const SizedBox(height: 8),
            ShadButton.outline(
              size: ShadButtonSize.sm,
              onPressed: () {
                final future = _read();
                setState(() {
                  _detail = future;
                });
              },
              child: const Text('重试读取详情'),
            ),
          ],
        );
      }
      return AgentExecutionDetailView(
        tool: widget.selection.name,
        detail: detail,
        workspacePath: _executionFilePath(agentMap(detail['item'])),
        onOpenFile: widget.onOpenFile,
      );
    },
  );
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
  if (rawMillis is! num || rawMillis <= 0) return null;
  final seconds = (rawMillis / 1000).round();
  if (seconds < 1) return '<1s';
  if (seconds < 60) return '${seconds}s';
  final minutes = seconds ~/ 60;
  final rem = seconds % 60;
  return rem == 0 ? '${minutes}m' : '${minutes}m ${rem}s';
}

IconData _toolIcon(String toolName, {required bool hasPath}) {
  final name = toolName.startsWith('preparing:')
      ? toolName.substring('preparing:'.length)
      : toolName;
  if (name == 'tavily_search' ||
      name == 'search_knowledge' ||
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

String _toolNaturalLabel(String toolName) {
  final name = toolName.startsWith('preparing:')
      ? toolName.substring('preparing:'.length)
      : toolName;
  return switch (name) {
    'open_reference' => '打开引用对象',
    'read_execution_result' => '读取历史结果',
    'load_skill_through_path' => '加载技能说明',
    'read_file' => '读取文件',
    'write_file' => '写入文件',
    'edit_file' => '修改文件',
    'publish_workspace_output' => '输出产物',
    'list_files' => '列出文件',
    'grep_files' => '搜索文件内容',
    'glob_files' => '查找文件',
    'sync_materials_to_sandbox' => '同步参考材料',
    'execute' => '执行命令',
    'search_knowledge' => '检索知识库',
    'read_document' || 'read_document_blocks' => '阅读文章',
    'get_document_capabilities' => '检查文章结构',
    'read_capture' => '读取收集卡片',
    'read_block_source' => '读取块源码',
    'create_capture_note' => '准备收集笔记',
    'tavily_search' => '网页搜索',
    'tavily_extract' => '提取网页内容',
    'tavily_crawl' => '抓取网页',
    'tavily_research' || 'tavily_research_result' => '深度调研',
    'inspect_sandbox_image' ||
    'inspect_document_artifact' ||
    'inspect_document_candidate' => '检查预览效果',
    'prepare_document_artifact' || 'revise_document_artifact' => '生成图表作品',
    'discard_document_artifact' => '放弃图表草稿',
    'prepare_document_create' => '起草新文章',
    'prepare_document_edit' => '准备文章修改',
    'revise_document_candidate' => '修订文章草稿',
    'discard_document_candidate' => '放弃文章草稿',
    'apply_document_candidate' => '应用文章修改',
    'list_connection_tools' => '查看外部工具',
    'query_connection' => '查询外部连接',
    'list_connection_actions' => '查看外部操作',
    'prepare_connection_action' => '准备外部操作',
    'plan_enter' || 'plan_write' => '规划步骤',
    'ask_user' => '向你确认',
    _ => name.isEmpty ? '执行步骤' : name,
  };
}

String _toolActivePhrase(String raw) {
  final label = _toolNaturalLabel(raw);
  if (label.startsWith('正在')) return label;
  return '正在$label';
}

({String command, int? exitCode}) _resolveTerminalInline(
  Map<String, dynamic> item,
  Map<String, Map<String, dynamic>> commandsByCallId,
) {
  final callId = item['callId'];
  final matched = callId is String ? commandsByCallId[callId] : null;
  var command = '';
  if (matched?['command'] is String &&
      (matched!['command'] as String).trim().isNotEmpty) {
    command = (matched['command'] as String).trim();
  } else if (item['preview'] is String) {
    final preview = (item['preview'] as String).trim();
    if (!preview.startsWith('{') && !preview.startsWith('[')) {
      command = preview;
    }
  }
  command = command.replaceFirst(RegExp(r'^\$\s*'), '').trim();

  int? exitCode;
  final matchedExit = matched?['exitCode'];
  if (matchedExit is int) {
    exitCode = matchedExit;
  } else if (matched?['state'] == 'succeeded' ||
      item['status'] == 'completed') {
    exitCode = 0;
  } else if (item['outputPreview'] is String) {
    final m = RegExp(
      r'exit[ _]?code\s*[:=]\s*(-?\d+)',
      caseSensitive: false,
    ).firstMatch(item['outputPreview'] as String);
    if (m != null) exitCode = int.tryParse(m.group(1)!);
  }
  return (command: command, exitCode: exitCode);
}

String? _executionFilePath(Map<String, dynamic> item) {
  const tools = {
    'read_file',
    'write_file',
    'edit_file',
    'publish_workspace_output',
    'inspect_sandbox_image',
  };
  if (!tools.contains(item['name']) || item['preview'] is! String) return null;
  final preview = (item['preview'] as String).trim();
  if (preview.startsWith('{') || preview.startsWith('[')) return null;
  final separator = preview.indexOf(' · ');
  return normalizeAgentWorkspacePath(
    separator < 0 ? preview : preview.substring(separator + 3),
  );
}
