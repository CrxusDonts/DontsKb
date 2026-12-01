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

typedef _DetailSelection = ({
  String id,
  String name,
  int revision,
  int historyVersion,
});

/// Keeps the open detail aligned with the task's latest observed item revision.
class AgentExecutionDetails {
  ValueNotifier<_DetailSelection?>? _openDetail;
  bool _disposed = false;

  bool get isOpen => _openDetail != null;

  Future<void> show(
    BuildContext context, {
    required ApiClient api,
    required String taskId,
    required Map<String, dynamic> item,
    required int historyVersion,
    required ValueChanged<String> onOpenFile,
  }) async {
    if (_openDetail != null) return;
    final selection = ValueNotifier<_DetailSelection?>(
      _describeDetail(item, historyVersion),
    );
    _openDetail = selection;
    final path = agentExecutionItemsPath(taskId);
    try {
      await showKbDialog<void>(
        context: context,
        builder: (context) => ensureAgentShadTheme(
          context,
          child: ValueListenableBuilder(
            valueListenable: selection,
            builder: (context, current, _) => AlertDialog(
              title: Text(
                current == null
                    ? '执行详情'
                    : agentExecutionToolLabel(current.name),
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
                          onOpenFile(file);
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

  _DetailSelection _describeDetail(
    Map<String, dynamic> item,
    int historyVersion,
  ) => (
    id: item['id'] as String,
    name: '${item['name']}',
    revision: item['revision'] is int ? item['revision'] as int : 0,
    historyVersion: historyVersion,
  );

  void update(Map<String, Map<String, dynamic>> items, int historyVersion) {
    final selection = _openDetail;
    final current = selection?.value;
    if (selection == null || current == null) return;
    final item = items[current.id];
    if (item == null) return;
    final next = _describeDetail(item, historyVersion);
    if (next == current || next.revision < current.revision) return;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!_disposed && identical(_openDetail, selection)) {
        selection.value = next;
      }
    });
  }

  void dispose() {
    _disposed = true;
    final detail = _openDetail;
    if (detail != null) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (identical(_openDetail, detail)) detail.value = null;
      });
    }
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
