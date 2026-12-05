import 'package:dio/dio.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import 'agent_execution_detail_view.dart';
import 'agent_execution_history.dart';
import 'agent_execution_tool_meta.dart';
import 'agent_protocol.dart';
import 'agent_ui_kit.dart';

/// Read-only tools whose consecutive completed invocations collapse into a
/// single vertical-rail batch row.
const agentBatchableReadTools = <String>{
  'read_doc',
  'read_file',
  'search',
  'read_ref',
  'web_search',
  'web_fetch',
  'mcp_discover',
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

bool agentExecutionItemFailed(Map<String, dynamic> item) =>
    item['kind'] == 'tool' &&
    const {'failed', 'needs_correction', 'rejected'}.contains(item['status']);

String cleanAgentExecutionPreview(String? raw) {
  final trimmed = raw?.trim() ?? '';
  if (trimmed.isEmpty || trimmed.startsWith('{') || trimmed.startsWith('[')) {
    return '';
  }
  return trimmed.replaceAll(RegExp(r'\s+'), ' ');
}

/// Shared vertical-rail framing for one timeline row (1.5px left rail line +
/// compact status marker centered on the rail + borderless content column).
class AgentExecutionRailFrame extends StatelessWidget {
  const AgentExecutionRailFrame({
    super.key,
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

Widget buildAgentToolStatusMarker(
  KbTokens kb,
  Object? status, {
  required bool failed,
}) {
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

class AgentExecutionDetailLoader extends StatefulWidget {
  const AgentExecutionDetailLoader({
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
  State<AgentExecutionDetailLoader> createState() =>
      _AgentExecutionDetailLoaderState();
}

class _AgentExecutionDetailLoaderState
    extends State<AgentExecutionDetailLoader> {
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
        failed: agentExecutionItemFailed(widget.item),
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
