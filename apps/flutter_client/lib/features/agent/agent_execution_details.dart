import 'package:dio/dio.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import 'agent_execution_detail_view.dart';
import 'agent_execution_history.dart';
import 'agent_protocol.dart';
import 'agent_ui_kit.dart';
import 'agent_workspace_data.dart';
import 'agent_timeline_read.dart';

bool _failedCall(Map<String, dynamic> item) =>
    item['kind'] == 'tool' &&
    const {'failed', 'needs_correction', 'rejected'}.contains(item['status']);

class AgentExecutionStep extends StatefulWidget {
  const AgentExecutionStep({
    super.key,
    required this.api,
    required this.item,
    required this.taskId,
    required this.historyVersion,
    required this.onOpenFile,
  });
  final ApiClient api;
  final Map<String, dynamic> item;
  final String taskId;
  final int historyVersion;
  final ValueChanged<String> onOpenFile;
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
    final item = widget.item;
    final tool = item['kind'] == 'tool';
    final name = '${item['name'] ?? ''}';
    final status = item['status'];
    final path = tool ? agentExecutionFilePath(item) : null;
    final preview = item['preview'] as String? ?? '';
    final result = item['outputPreview'] as String? ?? '';
    final error = item['errorCode'] as String?;
    final colors = agentToolColors(context);
    void toggle() {
      const AgentTimelineRead().dispatch(context);
      setState(() => _open = !_open);
    }

    final detail = _ExecutionDetail(
      key: ValueKey((item['id'], item['revision'], widget.historyVersion)),
      api: widget.api,
      taskId: widget.taskId,
      item: item,
      onOpenFile: widget.onOpenFile,
    );
    if (!tool) {
      return DecoratedBox(
        decoration: BoxDecoration(
          border: Border(left: BorderSide(color: colors.border)),
        ),
        child: Padding(
          padding: const EdgeInsets.only(left: 12),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if (_open)
                detail
              else
                Text(
                  preview,
                  style: kb.uiTextStyle(fontSize: 13, color: kb.fgMuted),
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
    return Material(
      color: colors.card,
      clipBehavior: Clip.antiAlias,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(12),
        side: BorderSide(
          color: failed ? colors.error.withValues(alpha: .4) : colors.border,
        ),
      ),
      child: Padding(
        padding: const EdgeInsets.all(1),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Semantics(
              button: true,
              expanded: _open,
              label: [
                agentExecutionToolLabel(name),
                agentExecutionStatusLabel(status),
                ?path,
              ].join(' · '),
              child: InkWell(
                key: ValueKey('agent-tool-trigger-${item['id']}'),
                onTap: toggle,
                child: Padding(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 12,
                    vertical: 10,
                  ),
                  child: Row(
                    children: [
                      Container(
                        width: 24,
                        height: 24,
                        decoration: BoxDecoration(
                          color: colors.muted,
                          borderRadius: BorderRadius.circular(6),
                        ),
                        child: Icon(
                          _categoryIcon(name),
                          size: 14,
                          color: colors.mutedText,
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Text(
                          name,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: kb
                              .monoTextStyle(fontSize: 13, color: colors.fg)
                              .copyWith(fontFamily: 'CuelarkGeistMono'),
                        ),
                      ),
                      if (item['durationMillis'] case final int ms
                          when ms >= 0 && status != 'running') ...[
                        const SizedBox(width: 8),
                        Text(
                          agentStepDuration(ms),
                          style: kb
                              .monoTextStyle(
                                fontSize: 12,
                                color: colors.mutedText,
                              )
                              .copyWith(fontFamily: 'CuelarkGeistMono'),
                        ),
                      ],
                      const SizedBox(width: 8),
                      Tooltip(
                        message: agentExecutionStatusLabel(status),
                        child: SizedBox.square(
                          dimension: 16,
                          child: failed
                              ? Icon(
                                  LucideIcons.triangleAlert,
                                  size: 16,
                                  color: colors.error,
                                )
                              : status == 'completed'
                              ? DecoratedBox(
                                  decoration: BoxDecoration(
                                    shape: BoxShape.circle,
                                    color: colors.signal,
                                  ),
                                  child: const Icon(
                                    LucideIcons.check,
                                    size: 11,
                                    color: Colors.white,
                                  ),
                                )
                              : status == 'running'
                              ? _runningMark(context, colors.fg)
                              : Icon(
                                  LucideIcons.circleDashed,
                                  size: 16,
                                  color: colors.mutedText,
                                ),
                        ),
                      ),
                      const SizedBox(width: 10),
                      AnimatedRotation(
                        turns: _open ? .5 : 0,
                        duration: KbMotion.fastOf(context),
                        child: Icon(
                          LucideIcons.chevronDown,
                          size: 16,
                          color: colors.mutedText,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
            if (_open)
              Container(
                decoration: BoxDecoration(
                  color: Color.alphaBlend(
                    colors.muted.withValues(alpha: .3),
                    colors.card,
                  ),
                  border: Border(top: BorderSide(color: colors.border)),
                ),
                padding: const EdgeInsets.all(12),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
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
                      key: detail.key,
                      api: widget.api,
                      taskId: widget.taskId,
                      item: item,
                      onOpenFile: widget.onOpenFile,
                      fallbackError: failed
                          ? [if (result.isNotEmpty) result, ?error].join(' · ')
                          : null,
                    ),
                  ],
                ),
              ),
          ],
        ),
      ),
    );
  }
}

Widget _runningMark(BuildContext context, Color foreground) {
  final mark = Icon(LucideIcons.scan, size: 16, color: foreground);
  if (!KbMotion.shouldAnimateAmbient(context)) return mark;
  return mark
      .animate(onPlay: (controller) => controller.repeat())
      .scaleXY(
        begin: 1,
        end: .8,
        duration: const Duration(milliseconds: 300),
        curve: Curves.easeInOut,
      )
      .rotate(
        begin: 0,
        end: .25,
        delay: const Duration(milliseconds: 100),
        duration: const Duration(milliseconds: 450),
        curve: Curves.easeInOut,
      )
      .scaleXY(
        begin: 1,
        end: 1.25,
        delay: const Duration(milliseconds: 300),
        duration: const Duration(milliseconds: 350),
        curve: Curves.easeInOut,
      );
}

IconData _categoryIcon(String name) => switch (name) {
  'execute' => LucideIcons.terminal,
  'read_file' ||
  'write_file' ||
  'edit_file' ||
  'publish_workspace_output' => LucideIcons.fileCode,
  'query_connection' || 'sql.query' => LucideIcons.database,
  'web_search' || 'tavily_search' => LucideIcons.globe,
  'search_knowledge' ||
  'search_references' ||
  'grep_files' ||
  'glob_files' => LucideIcons.search,
  _ => LucideIcons.wrench,
};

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
                style: TextStyle(color: agentToolColors(context).error),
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
                style: TextStyle(color: agentToolColors(context).error),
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
        return SelectableText(detail['output'] as String? ?? '');
      }
      return AgentExecutionDetailView(
        tool: '${widget.item['name']}',
        failed: _failedCall(widget.item),
        detail: detail,
        workspacePath: agentExecutionFilePath(agentMap(detail['item'])),
        onOpenFile: widget.onOpenFile,
      );
    },
  );
}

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
    'execute' => '执行命令',
    'search_knowledge' => '检索知识库',
    'delegate_tasks' => '分派子任务',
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

String? agentExecutionFilePath(Map<String, dynamic> item) {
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
