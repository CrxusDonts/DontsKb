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
              title: Text(current?.name ?? '执行详情'),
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

    return Container(
      decoration: BoxDecoration(
        color: kb.paper,
        borderRadius: kb.borderRadiusSurface,
        border: Border.all(color: kb.line),
      ),
      clipBehavior: Clip.antiAlias,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Semantics(
            expanded: expanded,
            child: InkWell(
              onTap: () {
                setState(() => _manualExpansion = !expanded);
                if (expanded) {
                  _request?.cancel();
                  _request = null;
                } else if (!_loaded && _request == null) {
                  _load();
                }
              },
              child: Padding(
                padding: const EdgeInsets.symmetric(
                  horizontal: 10,
                  vertical: 8,
                ),
                child: Row(
                  children: <Widget>[
                    AnimatedRotation(
                      turns: expanded ? 0.25 : 0,
                      duration: KbMotion.fastOf(context),
                      curve: KbMotion.curve,
                      child: Icon(
                        LucideIcons.chevronRight,
                        size: 14,
                        color: kb.fgMuted,
                      ),
                    ),
                    const SizedBox(width: 6),
                    Text(
                      '执行记录',
                      style: kb.uiTextStyle(
                        fontSize: 12.5,
                        fontWeight: FontWeight.w500,
                        color: kb.fg,
                      ),
                    ),
                    if (stepCount > 0) ...<Widget>[
                      const SizedBox(width: 6),
                      ShadBadge.secondary(
                        child: Text(
                          '$stepCount 步',
                          style: kb.uiTextStyle(
                            fontSize: 11,
                            color: kb.fgMuted,
                          ),
                        ),
                      ),
                    ],
                    const Spacer(),
                    if (_request != null)
                      KbBreathingDot(
                        color: kb.primary,
                        size: 6,
                        breathing: true,
                      ),
                  ],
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
                    decoration: BoxDecoration(
                      border: Border(top: BorderSide(color: kb.line)),
                    ),
                    padding: const EdgeInsets.fromLTRB(10, 8, 10, 8),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: <Widget>[
                        if (thinking.isNotEmpty) _thinkingSummary(thinking),
                        if (_request != null && ordered.isEmpty)
                          const AgentLoadingPlaceholder(lines: 2),
                        if (_loaded && ordered.isEmpty)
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
                        for (final row in visible) _executionItem(row.item),
                        if (earlierCount > 0)
                          Align(
                            alignment: Alignment.centerLeft,
                            child: Semantics(
                              expanded: _showEarlier,
                              child: ShadButton.ghost(
                                size: ShadButtonSize.sm,
                                onPressed: () => setState(
                                  () => _showEarlier = !_showEarlier,
                                ),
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
      ),
    );
  }

  Widget _thinkingSummary(String summary) {
    final kb = context.kb;
    final streaming = _isThinking(widget.task);
    final open = _manualThinkingExpansion ?? streaming;
    return Container(
      margin: const EdgeInsets.only(bottom: 8),
      decoration: BoxDecoration(
        color: kb.surface,
        borderRadius: kb.borderRadiusCard,
        border: Border.all(color: kb.line),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Semantics(
            expanded: open,
            child: InkWell(
              borderRadius: kb.borderRadiusCard,
              onTap: () => setState(() => _manualThinkingExpansion = !open),
              child: Padding(
                padding: const EdgeInsets.symmetric(
                  horizontal: 10,
                  vertical: 7,
                ),
                child: Row(
                  children: <Widget>[
                    Icon(
                      LucideIcons.brainCircuit,
                      size: 14,
                      color: streaming ? kb.primary : kb.fgMuted,
                    ),
                    const SizedBox(width: 6),
                    Expanded(
                      child: Text(
                        streaming ? '正在思考…' : '思考过程',
                        style: kb.uiTextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w500,
                          color: kb.fgMuted,
                        ),
                      ),
                    ),
                    AnimatedRotation(
                      turns: open ? 0.25 : 0,
                      duration: KbMotion.fastOf(context),
                      curve: KbMotion.curve,
                      child: Icon(
                        LucideIcons.chevronRight,
                        size: 13,
                        color: kb.fgFaint,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
          if (open)
            Container(
              decoration: BoxDecoration(
                border: Border(top: BorderSide(color: kb.line)),
              ),
              constraints: BoxConstraints(maxHeight: streaming ? 144 : 240),
              child: SingleChildScrollView(
                padding: const EdgeInsets.fromLTRB(10, 8, 10, 10),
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
        ],
      ),
    );
  }

  Widget _executionItem(Map<String, dynamic> item) {
    final kb = context.kb;
    final path = _executionFilePath(item);
    final rawStatus = item['status'];
    final statusInfo = switch (rawStatus) {
      'running' => (label: '执行中', tone: KbStatusTone.success, breathing: true),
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
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Padding(
            padding: const EdgeInsets.only(top: 3),
            child: Icon(
              path != null ? LucideIcons.fileCode : LucideIcons.terminal,
              size: 13,
              color: kb.fgFaint,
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
                      '${item['name']}',
                      style: kb.monoTextStyle(
                        fontSize: 12,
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
                  ],
                ),
                if (path != null)
                  Align(
                    alignment: Alignment.centerLeft,
                    child: Padding(
                      padding: const EdgeInsets.only(top: 2),
                      child: InkWell(
                        borderRadius: kb.borderRadiusMenuItem,
                        onTap: () => widget.onOpenFile(path),
                        child: Padding(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 4,
                            vertical: 2,
                          ),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: <Widget>[
                              Icon(
                                LucideIcons.fileText,
                                size: 12,
                                color: kb.primary,
                              ),
                              const SizedBox(width: 4),
                              Flexible(
                                child: Text(
                                  path,
                                  maxLines: 2,
                                  overflow: TextOverflow.ellipsis,
                                  style: kb.monoTextStyle(
                                    fontSize: 11.5,
                                    color: kb.primary,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                  )
                else if ('${item['preview'] ?? ''}'.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.only(top: 2),
                    child: Text(
                      '${item['preview'] ?? ''}',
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
            constraints: const BoxConstraints(minWidth: 28, minHeight: 28),
            padding: EdgeInsets.zero,
            icon: Icon(LucideIcons.chevronRight, size: 15, color: kb.fgFaint),
            onPressed: () => _showDetails(item),
          ),
        ],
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
