import 'package:dio/dio.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import 'agent_execution_detail_view.dart';
import 'agent_execution_history.dart';
import 'agent_protocol.dart';
import 'agent_timeline_read.dart';
import 'agent_ui_kit.dart';
import 'agent_workspace_data.dart';

/// Read-only tools whose consecutive completed invocations collapse into a
/// single vertical-rail batch row.
const agentBatchableReadTools = <String>{
  'read_document_blocks',
  'read_block_source',
  'read_document',
  'search_knowledge',
  'read_capture',
  'search_references',
  'open_reference',
  'read_execution_result',
  'read_file',
  'list_files',
  'glob_files',
  'grep_files',
  'tavily_search',
  'tavily_extract',
  'tavily_crawl',
  'list_connection_tools',
  'list_connection_actions',
  'query_connection',
  'get_document_capabilities',
  'inspect_document_artifact',
  'inspect_document_candidate',
};

/// One visual entry on the execution timeline rail: either a single item or a
/// collapsed batch of 2+ consecutive completed invocations of the same
/// batchable read-only tool.
sealed class AgentExecutionTimelineEntry {
  const AgentExecutionTimelineEntry();

  String get keyId;
  List<Map<String, dynamic>> get items;
}

final class AgentExecutionSingleEntry extends AgentExecutionTimelineEntry {
  const AgentExecutionSingleEntry(this.item);

  final Map<String, dynamic> item;

  @override
  String get keyId => '${item['id'] ?? ''}';

  @override
  List<Map<String, dynamic>> get items => <Map<String, dynamic>>[item];
}

final class AgentExecutionBatchEntry extends AgentExecutionTimelineEntry {
  const AgentExecutionBatchEntry({required this.toolName, required this.items});

  final String toolName;

  @override
  final List<Map<String, dynamic>> items;

  @override
  String get keyId => 'batch:$toolName:${items.first['id'] ?? ''}';

  int? get totalDurationMillis {
    var total = 0;
    var hasAny = false;
    for (final item in items) {
      if (item['durationMillis'] case final int ms when ms >= 0) {
        total += ms;
        hasAny = true;
      }
    }
    return hasAny ? total : null;
  }
}

bool _isBatchableCompletedReadTool(Map<String, dynamic> item) {
  if (item['kind'] != 'tool' || item['status'] != 'completed') return false;
  if (item['name'] is! String) return false;
  if (item['batchable'] case final bool serverBatchable) {
    return serverBatchable;
  }
  return agentBatchableReadTools.contains(item['name']);
}

/// Groups 2+ consecutive completed read-only tool calls with the exact same
/// tool name into an [AgentExecutionBatchEntry]. Never merges non-completed,
/// non-batchable, write/terminal/delegation, message, or compaction items.
List<AgentExecutionTimelineEntry> groupAgentExecutionItems(
  List<Map<String, dynamic>> items,
) {
  final result = <AgentExecutionTimelineEntry>[];
  var i = 0;
  while (i < items.length) {
    final current = items[i];
    if (!_isBatchableCompletedReadTool(current)) {
      result.add(AgentExecutionSingleEntry(current));
      i++;
      continue;
    }
    final name = current['name'] as String;
    var end = i + 1;
    while (end < items.length &&
        _isBatchableCompletedReadTool(items[end]) &&
        items[end]['name'] == name) {
      end++;
    }
    if (end - i >= 2) {
      result.add(
        AgentExecutionBatchEntry(
          toolName: name,
          items: List<Map<String, dynamic>>.unmodifiable(items.sublist(i, end)),
        ),
      );
    } else {
      result.add(AgentExecutionSingleEntry(current));
    }
    i = end;
  }
  return result;
}

bool _failedCall(Map<String, dynamic> item) =>
    item['kind'] == 'tool' &&
    const {'failed', 'needs_correction', 'rejected'}.contains(item['status']);

String _cleanPreview(String? raw) {
  final trimmed = raw?.trim() ?? '';
  if (trimmed.isEmpty || trimmed.startsWith('{') || trimmed.startsWith('[')) {
    return '';
  }
  return trimmed.replaceAll(RegExp(r'\s+'), ' ');
}

const _capabilityTopicLabels = <String, String>{
  'media': '媒体与附件',
  'rich_blocks': '图表与思维导图',
  'rich-blocks': '图表与思维导图',
  'structure': '正文结构',
  'markdown': 'Markdown 语法',
  'links': '双向引用',
  'tables': '表格格式',
  'code': '代码块',
  'all': '全部格式能力',
  'overview': '全部格式能力',
};

String _humanizePreview(Object? toolName, String? raw) {
  final cleaned = _cleanPreview(raw);
  if (cleaned.isEmpty) return '';
  final normalized = toolName is String && toolName.startsWith('preparing:')
      ? toolName.substring('preparing:'.length)
      : '$toolName';
  if (normalized == 'get_document_capabilities') {
    final tokens = cleaned
        .split(RegExp(r'[,，、/\s]+'))
        .map((part) => part.trim())
        .where((part) => part.isNotEmpty)
        .toList();
    if (tokens.isNotEmpty &&
        tokens.every((t) => _capabilityTopicLabels.containsKey(t.toLowerCase()))) {
      return tokens
          .map((t) => _capabilityTopicLabels[t.toLowerCase()]!)
          .toSet()
          .join('、');
    }
  }
  return cleaned;
}

/// Shared vertical-rail framing for one timeline row (1.5px left rail line +
/// compact status marker centered on the rail + borderless content column).
class _ExecutionRailFrame extends StatelessWidget {
  const _ExecutionRailFrame({
    required this.marker,
    required this.isFirst,
    required this.isLast,
    required this.child,
  });

  final Widget marker;
  final bool isFirst;
  final bool isLast;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final railColor = kb.hairline;
    return Stack(
      children: <Widget>[
        if (!isFirst)
          Positioned(
            left: 7.75,
            top: 0,
            height: 14,
            width: 0.5,
            child: ColoredBox(color: railColor),
          ),
        if (!isLast)
          Positioned(
            left: 7.75,
            top: 14,
            bottom: 0,
            width: 0.5,
            child: ColoredBox(color: railColor),
          ),
        Positioned(
          left: 0,
          top: 6,
          width: 16,
          height: 16,
          child: Center(child: marker),
        ),
        Padding(padding: const EdgeInsets.only(left: 22), child: child),
      ],
    );
  }
}

Widget _toolStatusMarker(KbTokens kb, Object? status, {required bool failed}) {
  final label = agentExecutionStatusLabel(status);
  if (status == 'running') {
    return Tooltip(
      message: label,
      child: SizedBox.square(dimension: 12, child: KbSpinner(color: kb.amber)),
    );
  }
  if (failed) {
    return Tooltip(
      message: label,
      child: Container(
        width: 13,
        height: 13,
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          color: kb.danger.withValues(alpha: 0.16),
        ),
        child: Center(
          child: Container(
            width: 6.5,
            height: 6.5,
            decoration: BoxDecoration(shape: BoxShape.circle, color: kb.danger),
          ),
        ),
      ),
    );
  }
  if (status == 'completed') {
    return Tooltip(
      message: label,
      child: Container(
        width: 13,
        height: 13,
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          color: kb.subtle,
          border: Border.all(color: kb.line),
        ),
        child: Icon(LucideIcons.check, size: 8.5, color: kb.fgMuted),
      ),
    );
  }
  return Tooltip(
    message: label,
    child: Container(
      width: 12,
      height: 12,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        color: kb.warning.withValues(alpha: 0.18),
      ),
      child: Center(
        child: Container(
          width: 6,
          height: 6,
          decoration: BoxDecoration(shape: BoxShape.circle, color: kb.warning),
        ),
      ),
    ),
  );
}

/// Collapsed batch row on the vertical rail for 2+ consecutive completed
/// read-only calls of the same tool (e.g. `读取图表源码 · 9 次`).
class AgentExecutionBatchStep extends StatefulWidget {
  const AgentExecutionBatchStep({
    super.key,
    required this.api,
    required this.batch,
    required this.taskId,
    required this.historyVersion,
    required this.onOpenFile,
    this.isFirst = true,
    this.isLast = true,
  });

  final ApiClient api;
  final AgentExecutionBatchEntry batch;
  final String taskId;
  final int historyVersion;
  final ValueChanged<String> onOpenFile;
  final bool isFirst;
  final bool isLast;

  @override
  State<AgentExecutionBatchStep> createState() =>
      _AgentExecutionBatchStepState();
}

class _AgentExecutionBatchStepState extends State<AgentExecutionBatchStep> {
  bool _open = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final compact = isCompactViewport(context);
    final batch = widget.batch;
    final firstItem = batch.items.first;
    final label =
        '${agentExecutionItemLabel(firstItem)} · ${batch.items.length} 次';
    final totalMs = batch.totalDurationMillis;

    return _ExecutionRailFrame(
      marker: _toolStatusMarker(kb, 'completed', failed: false),
      isFirst: widget.isFirst,
      isLast: widget.isLast,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Semantics(
            button: true,
            expanded: _open,
            label: '$label · 已完成',
            child: InkWell(
              key: ValueKey('agent-tool-batch-trigger-${batch.keyId}'),
              borderRadius: BorderRadius.circular(6),
              onTap: () {
                const AgentTimelineRead().dispatch(context);
                setState(() => _open = !_open);
              },
              child: Container(
                constraints: BoxConstraints(minHeight: compact ? 44 : 0),
                padding: EdgeInsets.symmetric(
                  horizontal: 6,
                  vertical: compact ? 8 : 5,
                ),
                alignment: Alignment.centerLeft,
                child: Row(
                  children: <Widget>[
                    Flexible(
                      child: Text(
                        label,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: kb.uiTextStyle(
                          fontSize: 12.5,
                          fontWeight: FontWeight.w500,
                          color: kb.fg,
                        ),
                      ),
                    ),
                    if (!_open) ...<Widget>[
                      const SizedBox(width: 6),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 6,
                          vertical: 1.5,
                        ),
                        decoration: BoxDecoration(
                          color: kb.well,
                          borderRadius: BorderRadius.circular(999),
                        ),
                        child: Text(
                          '已折叠',
                          style: kb.uiTextStyle(
                            fontSize: 10.5,
                            color: kb.fgMuted,
                          ),
                        ),
                      ),
                    ],
                    const Spacer(),
                    if (totalMs != null) ...<Widget>[
                      const SizedBox(width: 8),
                      Text(
                        agentStepDuration(totalMs),
                        style: kb
                            .monoTextStyle(fontSize: 11, color: kb.fgFaint)
                            .copyWith(
                              fontFeatures: const <FontFeature>[
                                FontFeature.tabularFigures(),
                              ],
                            ),
                      ),
                    ],
                    const SizedBox(width: 6),
                    AnimatedRotation(
                      turns: _open ? .5 : 0,
                      duration: KbMotion.viewOf(context),
                      curve: KbMotion.easeOut,
                      child: Icon(
                        LucideIcons.chevronDown,
                        size: 13.5,
                        color: kb.fgFaint,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
          KbAnimatedDisclosure(
            expanded: _open,
            child: _open
                ? Container(
                    margin: const EdgeInsets.only(left: 6, top: 2, bottom: 6),
                    padding: const EdgeInsets.only(left: 10),
                    decoration: BoxDecoration(
                      border: Border(
                        left: BorderSide(color: kb.hairline, width: 0.5),
                      ),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: <Widget>[
                        for (final (index, item) in batch.items.indexed)
                          AgentExecutionStep(
                            key: ValueKey(
                              'agent-execution-subitem-${item['id']}',
                            ),
                            api: widget.api,
                            item: item,
                            taskId: widget.taskId,
                            historyVersion: widget.historyVersion,
                            onOpenFile: widget.onOpenFile,
                            nested: true,
                            nestedIndex: index,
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
}

class AgentExecutionStep extends StatefulWidget {
  const AgentExecutionStep({
    super.key,
    required this.api,
    required this.item,
    required this.taskId,
    required this.historyVersion,
    required this.onOpenFile,
    this.isFirst = true,
    this.isLast = true,
    this.nested = false,
    this.nestedIndex,
  });

  final ApiClient api;
  final Map<String, dynamic> item;
  final String taskId;
  final int historyVersion;
  final ValueChanged<String> onOpenFile;
  final bool isFirst;
  final bool isLast;
  final bool nested;
  final int? nestedIndex;

  @override
  State<AgentExecutionStep> createState() => _AgentExecutionStepState();
}

class _AgentExecutionStepState extends State<AgentExecutionStep> {
  late bool _open = _failedCall(widget.item);

  @override
  void didUpdateWidget(AgentExecutionStep oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (!_failedCall(oldWidget.item) && _failedCall(widget.item)) _open = true;
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final compact = isCompactViewport(context);
    final item = widget.item;
    final tool = item['kind'] == 'tool';
    final compaction = item['kind'] == 'compaction';
    final status = item['status'];
    final path = tool ? agentExecutionFilePath(item) : null;
    final preview = item['preview'] as String? ?? '';
    final cleanPreview = _humanizePreview(item['name'], preview);
    final result = item['outputPreview'] as String? ?? '';
    final error = item['errorCode'] as String?;

    void toggle() {
      const AgentTimelineRead().dispatch(context);
      setState(() => _open = !_open);
    }

    final detailKey = ValueKey((
      item['id'],
      item['revision'],
      widget.historyVersion,
    ));

    if (compaction) {
      final metric = preview.trim();
      final body = Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Semantics(
            button: true,
            expanded: _open,
            label: metric.isEmpty ? '已自动压缩较早上下文' : '已自动压缩较早上下文 · $metric',
            child: InkWell(
              key: ValueKey('agent-compaction-trigger-${item['id']}'),
              borderRadius: BorderRadius.circular(6),
              onTap: toggle,
              child: Container(
                constraints: BoxConstraints(minHeight: compact ? 44 : 0),
                padding: EdgeInsets.symmetric(
                  horizontal: 6,
                  vertical: compact ? 8 : 5,
                ),
                alignment: Alignment.centerLeft,
                child: Row(
                  children: <Widget>[
                    Expanded(
                      child: Wrap(
                        crossAxisAlignment: WrapCrossAlignment.center,
                        spacing: 6,
                        runSpacing: 2,
                        children: <Widget>[
                          Text(
                            '已自动压缩较早上下文',
                            style: kb.uiTextStyle(
                              fontSize: 12.5,
                              fontWeight: FontWeight.w500,
                              color: kb.fgMuted,
                            ),
                          ),
                          if (metric.isNotEmpty)
                            Text(
                              metric,
                              style: kb.uiTextStyle(
                                fontSize: 12,
                                color: kb.fgFaint,
                              ),
                            ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 6),
                    AnimatedRotation(
                      turns: _open ? .5 : 0,
                      duration: KbMotion.viewOf(context),
                      curve: KbMotion.easeOut,
                      child: Icon(
                        LucideIcons.chevronDown,
                        size: 13.5,
                        color: kb.fgFaint,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
          KbAnimatedDisclosure(
            expanded: _open,
            child: _open
                ? Container(
                    margin: const EdgeInsets.only(top: 4, bottom: 6),
                    padding: const EdgeInsets.all(14),
                    decoration: BoxDecoration(
                      color: kb.readingSurfaceSolid,
                      borderRadius: kb.borderRadiusTile,
                      border: Border.all(color: kb.rimFlat, width: 0.5),
                      boxShadow: kb.shadowGlass,
                    ),
                    child: _ExecutionDetail(
                      key: detailKey,
                      api: widget.api,
                      taskId: widget.taskId,
                      item: item,
                      onOpenFile: widget.onOpenFile,
                    ),
                  )
                : null,
          ),
        ],
      );
      return _ExecutionRailFrame(
        marker: Container(
          width: 14,
          height: 14,
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            color: kb.subtle,
            border: Border.all(color: kb.line),
          ),
          child: Icon(LucideIcons.minimize2, size: 8.5, color: kb.fgMuted),
        ),
        isFirst: widget.isFirst,
        isLast: widget.isLast,
        child: body,
      );
    }

    if (!tool) {
      return _ExecutionRailFrame(
        marker: Container(
          width: 6,
          height: 6,
          decoration: BoxDecoration(shape: BoxShape.circle, color: kb.fgFaint),
        ),
        isFirst: widget.isFirst,
        isLast: widget.isLast,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 4),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              if (_open)
                _ExecutionDetail(
                  key: detailKey,
                  api: widget.api,
                  taskId: widget.taskId,
                  item: item,
                  onOpenFile: widget.onOpenFile,
                )
              else
                Text(
                  preview,
                  style: kb.uiTextStyle(
                    fontSize: 12.5,
                    height: 1.5,
                    color: kb.fgMuted,
                  ),
                ),
              if (preview.length >= 500)
                TextButton(
                  onPressed: toggle,
                  child: Text(_open ? '收起说明' : '展开说明'),
                ),
            ],
          ),
        ),
      );
    }

    final failed = _failedCall(item);
    final humanLabel = agentExecutionItemLabel(item);
    final nestedPrimary = cleanPreview.isNotEmpty
        ? cleanPreview
        : widget.nestedIndex != null
        ? '$humanLabel #${widget.nestedIndex! + 1}'
        : humanLabel;

    final rowContent = Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Semantics(
          button: true,
          expanded: _open,
          label: [
            humanLabel,
            agentExecutionStatusLabel(status),
            ?path,
          ].join(' · '),
          child: InkWell(
            key: ValueKey('agent-tool-trigger-${item['id']}'),
            borderRadius: BorderRadius.circular(6),
            onTap: toggle,
            child: Container(
              constraints: BoxConstraints(minHeight: compact ? 44 : 0),
              padding: EdgeInsets.symmetric(
                horizontal: 6,
                vertical: compact ? 8 : (widget.nested ? 4 : 5),
              ),
              alignment: Alignment.centerLeft,
              child: Row(
                children: <Widget>[
                  if (widget.nested)
                    Expanded(
                      child: Text(
                        nestedPrimary,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
                      ),
                    )
                  else ...<Widget>[
                    ConstrainedBox(
                      constraints: const BoxConstraints(maxWidth: 164),
                      child: Text(
                        humanLabel,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: kb.uiTextStyle(
                          fontSize: 12.5,
                          fontWeight: FontWeight.w500,
                          color: failed ? kb.danger : kb.fg,
                        ),
                      ),
                    ),
                    if (cleanPreview.isNotEmpty) ...<Widget>[
                      const SizedBox(width: 6),
                      Expanded(
                        child: Text(
                          cleanPreview,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: kb.uiTextStyle(
                            fontSize: 12,
                            color: kb.fgFaint,
                          ),
                        ),
                      ),
                    ] else
                      const Spacer(),
                  ],
                  if (item['durationMillis'] case final int ms
                      when ms >= 0 && status != 'running') ...<Widget>[
                    const SizedBox(width: 8),
                    Text(
                      agentStepDuration(ms),
                      style: kb
                          .monoTextStyle(fontSize: 11, color: kb.fgFaint)
                          .copyWith(
                            fontFeatures: const <FontFeature>[
                              FontFeature.tabularFigures(),
                            ],
                          ),
                    ),
                  ],
                  const SizedBox(width: 6),
                  AnimatedRotation(
                    turns: _open ? .5 : 0,
                    duration: KbMotion.viewOf(context),
                    curve: KbMotion.easeOut,
                    child: Icon(
                      LucideIcons.chevronDown,
                      size: 13.5,
                      color: kb.fgFaint,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
        KbAnimatedDisclosure(
          expanded: _open,
          child: _open
              ? Container(
                  margin: const EdgeInsets.only(top: 4, bottom: 6),
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(
                    color: kb.readingSurfaceSolid,
                    borderRadius: kb.borderRadiusTile,
                    border: Border.all(
                      color: failed
                          ? kb.danger.withValues(alpha: .35)
                          : kb.rimFlat,
                      width: 0.5,
                    ),
                    boxShadow: kb.shadowGlass,
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: <Widget>[
                      if (path != null)
                        Align(
                          alignment: Alignment.centerLeft,
                          child: TextButton(
                            onPressed: () => widget.onOpenFile(path),
                            child: Text(
                              path,
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                            ),
                          ),
                        ),
                      _ExecutionDetail(
                        key: detailKey,
                        api: widget.api,
                        taskId: widget.taskId,
                        item: item,
                        onOpenFile: widget.onOpenFile,
                        fallbackError: failed
                            ? [
                                if (result.isNotEmpty) result,
                                ?error,
                              ].join(' · ')
                            : null,
                      ),
                    ],
                  ),
                )
              : null,
        ),
      ],
    );

    if (widget.nested) return rowContent;

    return _ExecutionRailFrame(
      marker: _toolStatusMarker(kb, status, failed: failed),
      isFirst: widget.isFirst,
      isLast: widget.isLast,
      child: rowContent,
    );
  }
}

class _ExecutionDetail extends StatefulWidget {
  const _ExecutionDetail({
    super.key,
    required this.api,
    required this.taskId,
    required this.item,
    required this.onOpenFile,
    this.fallbackError,
  });
  final String? fallbackError;
  final ApiClient api;
  final String taskId;
  final Map<String, dynamic> item;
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
    final id = widget.item['id'] as String;
    final expectedRevision = widget.item['revision'] as int? ?? 0;
    try {
      final detail = agentMap(
        await widget.api.get(
          '${agentExecutionItemsPath(widget.taskId)}/${Uri.encodeComponent(id)}',
          cancelToken: request,
        ),
      );
      if (!mounted || request.isCancelled) return null;
      final owner = agentMap(detail['item']);
      final revision = owner['revision'];
      if (owner['id'] == id &&
          owner['taskId'] == widget.taskId &&
          revision is int &&
          revision >= expectedRevision) {
        return detail;
      }
    } on Exception {
      // Unavailable details can be requested again within the same step.
    }
    return null;
  }

  @override
  Widget build(BuildContext context) => FutureBuilder(
    key: ObjectKey(_detail),
    future: _detail,
    builder: (context, snapshot) {
      if (snapshot.connectionState != ConnectionState.done) {
        return widget.fallbackError?.isNotEmpty == true
            ? Text(
                widget.fallbackError!,
                style: TextStyle(color: context.kb.danger),
              )
            : const AgentLoadingPlaceholder(lines: 1);
      }
      final detail = snapshot.data;
      if (detail == null) {
        return Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (widget.fallbackError?.isNotEmpty == true)
              Text(
                widget.fallbackError!,
                style: TextStyle(color: context.kb.danger),
              ),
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
      if (widget.item['kind'] == 'message') {
        return Text(detail['output'] as String? ?? '');
      }
      final detailItem = agentMap(detail['item']);
      final serverExitCode = detailItem['exitCode'] ?? widget.item['exitCode'];
      return AgentExecutionDetailView(
        tool: '${widget.item['name']}',
        kind: '${widget.item['kind'] ?? 'tool'}',
        failed: _failedCall(widget.item),
        detail: detail,
        workspacePath:
            agentExecutionFilePath(detailItem) ??
            agentExecutionFilePath(widget.item),
        exitCode: serverExitCode is num ? serverExitCode.toInt() : null,
        onOpenFile: widget.onOpenFile,
      );
    },
  );
}

/// Resolves the authoritative display label for an execution item: prefers
/// server-provided `item['displayLabel']`, falling back to the synced tool map.
String agentExecutionItemLabel(Map<String, dynamic> item) {
  final raw = item['displayLabel'];
  if (raw is String && raw.trim().isNotEmpty) return raw.trim();
  return agentExecutionToolLabel('${item['name'] ?? ''}');
}

/// Resolves the semantic tool category (`read`, `write`, `search`, `terminal`,
/// `delegation`, `memory`, `schedule`, `compaction`, `mcp`, `other`),
/// preferring server-provided `item['category']`.
String agentExecutionCategory(Map<String, dynamic> item) {
  final raw = item['category'];
  if (raw is String && raw.trim().isNotEmpty) return raw.trim();
  if (item['kind'] == 'compaction') return 'compaction';
  final name = '${item['name'] ?? ''}';
  final normalized = name.startsWith('preparing:')
      ? name.substring('preparing:'.length)
      : name;
  return switch (normalized) {
    'execute' => 'terminal',
    'delegate_tasks' => 'delegation',
    'manage_schedule' => 'schedule',
    'context_compaction' => 'compaction',
    'memory_save' ||
    'memory_correct' ||
    'memory_forget' ||
    'recall_episodes' => 'memory',
    'search_knowledge' ||
    'search_references' ||
    'glob_files' ||
    'grep_files' ||
    'web_search' ||
    'tavily_search' ||
    'tavily_crawl' ||
    'tavily_research' => 'search',
    'list_connection_tools' ||
    'list_connection_actions' ||
    'query_connection' ||
    'prepare_connection_action' ||
    'request_mcp_access' => 'mcp',
    _ when normalized.startsWith('mcp_') => 'mcp',
    'write_file' ||
    'edit_file' ||
    'publish_workspace_output' ||
    'sync_materials_to_sandbox' ||
    'prepare_document_artifact' ||
    'revise_document_artifact' ||
    'discard_document_artifact' ||
    'prepare_document_create' ||
    'prepare_document_edit' ||
    'revise_document_candidate' ||
    'discard_document_candidate' ||
    'apply_document_candidate' ||
    'create_capture_note' => 'write',
    'read_document_blocks' ||
    'read_block_source' ||
    'read_document' ||
    'read_capture' ||
    'open_reference' ||
    'read_execution_result' ||
    'read_file' ||
    'list_files' ||
    'tavily_extract' ||
    'tavily_research_result' ||
    'get_document_capabilities' ||
    'inspect_document_artifact' ||
    'inspect_document_candidate' ||
    'inspect_sandbox_image' => 'read',
    _ => 'other',
  };
}

IconData agentExecutionCategoryIcon(String category) => switch (category) {
  'read' => LucideIcons.bookOpen,
  'write' => LucideIcons.filePenLine,
  'search' => LucideIcons.search,
  'terminal' => LucideIcons.terminal,
  'delegation' => LucideIcons.gitFork,
  'memory' => LucideIcons.brain,
  'schedule' => LucideIcons.calendarClock,
  'compaction' => LucideIcons.minimize2,
  'mcp' => LucideIcons.plug,
  _ => LucideIcons.wrench,
};

String agentExecutionToolLabel(String toolName) {
  final name = toolName.startsWith('preparing:')
      ? toolName.substring('preparing:'.length)
      : toolName;
  return switch (name) {
    'search_references' => '检索会话引用',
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
    'execute' => '运行代码',
    'search_knowledge' => '搜索知识库',
    'delegate_tasks' => '分派子任务',
    'manage_schedule' => '管理定时计划',
    'memory_save' => '记住个人偏好',
    'memory_correct' => '修正个人偏好',
    'memory_forget' => '忘记个人偏好',
    'recall_episodes' => '回查以往任务',
    'read_document' => '阅读文章',
    'read_document_blocks' => '读取文章结构',
    'get_document_capabilities' => '检查文章结构',
    'read_capture' => '读取收集卡片',
    'read_block_source' => '读取图表源码',
    'create_capture_note' => '准备收集笔记',
    'web_search' || 'tavily_search' => '网页搜索',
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
    'request_mcp_access' => '申请服务授权',
    'plan_enter' || 'plan_write' => '规划步骤',
    'ask_user' => '向你确认',
    'context_compaction' => '自动压缩上下文',
    _ => name.isEmpty ? '执行步骤' : name,
  };
}

String? agentExecutionFilePath(Map<String, dynamic> item) {
  final serverPath = item['workspacePath'];
  if (serverPath is String && serverPath.trim().isNotEmpty) {
    return normalizeAgentWorkspacePath(serverPath);
  }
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

String agentStepDuration(int millis) =>
    millis < 100 ? '${millis}ms' : '${(millis / 1000).toStringAsFixed(1)}s';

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
