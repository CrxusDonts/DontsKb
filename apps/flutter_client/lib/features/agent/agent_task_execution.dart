// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import 'agent_execution_details.dart';
import 'agent_execution_history.dart';
import 'agent_protocol.dart';
import 'agent_ui_kit.dart';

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
  late final _history = AgentExecutionHistory(() {
    if (mounted) setState(() {});
  });
  final _details = AgentExecutionDetails();
  bool? _manualExpansion;
  bool? _manualThinkingExpansion;
  bool _thinkingFullExpanded = false;
  bool _headerHovered = false;
  bool _showEarlier = false;

  String get _taskId => widget.task['id'] as String;
  bool get _active => _isActive(widget.task);
  bool get _moving {
    final action = widget.task['currentAction'];
    return _active &&
        widget.task['status'] != 'stopping' &&
        (!_hasAnswer(widget.task) ||
            (action is String && action.isNotEmpty && action != 'model'));
  }

  bool get _shouldReadHistory =>
      _details.isOpen || (_manualExpansion ?? _active);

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
      _history.invalidate();
      if (_shouldReadHistory) {
        _load();
      } else {
        _history.cancel();
      }
    }
  }

  @override
  void dispose() {
    _history.cancel();
    _details.dispose();
    super.dispose();
  }

  Future<void> _load({String? cursor}) =>
      _history.load(widget.api, _taskId, cursor: cursor);

  @override
  Widget build(BuildContext context) {
    return ensureAgentShadTheme(context, child: Builder(builder: _buildBody));
  }

  Widget _buildBody(BuildContext context) {
    final kb = context.kb;
    final merged = _history.withLiveItems(
      agentList(widget.task['liveExecutionItems']),
    );
    _details.update(merged, widget.historyVersion);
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
                  _history.cancel();
                } else if (!_history.loaded && !_history.loading) {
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
                      if (_history.loading && ordered.isEmpty)
                        const AgentLoadingPlaceholder(
                          lines: 2,
                          padding: EdgeInsets.symmetric(vertical: 4),
                        ),
                      if (_history.loaded &&
                          ordered.isEmpty &&
                          thinking.isEmpty)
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
                      if (_history.failed)
                        Align(
                          alignment: Alignment.centerLeft,
                          child: ShadButton.ghost(
                            size: ShadButtonSize.sm,
                            onPressed: () =>
                                _load(cursor: _history.failedCursor),
                            child: const Text('重试读取执行记录'),
                          ),
                        )
                      else if (_history.nextCursor case final cursor?)
                        Align(
                          alignment: Alignment.centerLeft,
                          child: ShadButton.ghost(
                            size: ShadButtonSize.sm,
                            onPressed: !_history.loading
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
    final path = agentExecutionFilePath(item);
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
                      agentExecutionToolLabel(toolName),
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
            onPressed: () => _details.show(
              context,
              api: widget.api,
              taskId: _taskId,
              item: item,
              historyVersion: widget.historyVersion,
              onOpenFile: (file) {
                if (mounted) widget.onOpenFile(file);
              },
            ),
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

String _toolActivePhrase(String raw) {
  final label = agentExecutionToolLabel(raw);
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
