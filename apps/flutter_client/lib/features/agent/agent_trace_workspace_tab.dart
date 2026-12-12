import 'dart:async';

import 'package:dio/dio.dart';
// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import 'agent_controller.dart';
import 'agent_execution_detail_view.dart';
import 'agent_execution_history.dart';
import 'agent_protocol.dart';
import 'agent_trace_builder.dart';
import 'agent_trace_waterfall.dart';
import 'agent_trace_waterfall_rows.dart';
import 'agent_ui_kit.dart';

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
          modelName: widget.task['modelName'] as String?,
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
                formatAgentTraceSpanDuration(span.durationSeconds),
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
