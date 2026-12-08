import 'package:flutter/widgets.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_workspace_data.dart';

/// Resolves the authoritative display label for an execution item: prefers
/// server-provided `item['displayLabel']`, falling back to the synced tool map.
String agentExecutionItemLabel(Map<String, dynamic> item) =>
    kbNonEmptyString(item['displayLabel']) ??
    agentExecutionToolLabel('${item['name'] ?? ''}');

/// Resolves the semantic tool category (`read`, `write`, `search`, `terminal`,
/// `delegation`, `memory`, `schedule`, `compaction`, `mcp`, `other`),
/// preferring server-provided `item['category']`.
String agentExecutionCategory(Map<String, dynamic> item) {
  final serverCategory = kbNonEmptyString(item['category']);
  if (serverCategory != null) return serverCategory;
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
    'memory' => 'memory',
    'search' || 'web_search' => 'search',
    'mcp_discover' || 'mcp_call' => 'mcp',
    'capture' => 'capture',
    'manage_doc' => 'document',
    'manage_blog' => 'blog',
    'workspace' => 'workspace',
    'write_doc' ||
    'edit_doc' ||
    'write_file' ||
    'edit_file' ||
    'publish_output' ||
    'create_capture' => 'write',
    'read_doc' ||
    'read_file' ||
    'read_ref' ||
    'web_fetch' ||
    'render_diagram' => 'read',
    'ask_user' || 'load_skill' || _ => 'other',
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
  'capture' => LucideIcons.inbox,
  'document' => LucideIcons.folderTree,
  'blog' => LucideIcons.globe,
  'workspace' => LucideIcons.slidersHorizontal,
  _ => LucideIcons.wrench,
};

IconData agentExecutionToolIcon(Map<String, dynamic> item) {
  final rawName = '${item['name'] ?? ''}';
  final name = rawName.startsWith('preparing:')
      ? rawName.substring('preparing:'.length)
      : rawName;
  return switch (name) {
    'capture' || 'create_capture' => LucideIcons.inbox,
    'manage_doc' => LucideIcons.folderTree,
    'manage_blog' => LucideIcons.globe,
    'workspace' => LucideIcons.slidersHorizontal,
    _ => agentExecutionCategoryIcon(agentExecutionCategory(item)),
  };
}

String agentExecutionToolLabel(String toolName) {
  final name = toolName.startsWith('preparing:')
      ? toolName.substring('preparing:'.length)
      : toolName;
  return switch (name) {
    'read_doc' => '读取文章',
    'write_doc' => '写入文章',
    'edit_doc' => '修改文章',
    'render_diagram' => '渲染图表',
    'read_file' => '读取文件',
    'write_file' => '写入文件',
    'edit_file' => '修改文件',
    'execute' => '运行代码',
    'publish_output' => '发布产物',
    'search' => '搜索知识库',
    'read_ref' => '读取引用材料',
    'capture' => '收集箱操作',
    'create_capture' => '整理收集条目',
    'manage_doc' => '管理文档',
    'manage_blog' => '管理博客',
    'workspace' => '工作区操作',
    'web_search' => '网页搜索',
    'web_fetch' => '提取网页',
    'ask_user' => '向你确认',
    'delegate_tasks' => '分派子任务',
    'manage_schedule' => '管理定时计划',
    'load_skill' => '加载技能',
    'memory' => '个人记忆',
    'mcp_discover' => '查看外部服务',
    'mcp_call' => '调用外部服务',
    'context_compaction' => '自动压缩上下文',
    _ => name.isEmpty ? '执行步骤' : name,
  };
}

String? agentExecutionFilePath(Map<String, dynamic> item) {
  final serverPath = kbNonEmptyString(item['workspacePath']);
  if (serverPath != null) {
    return normalizeAgentWorkspacePath(serverPath);
  }
  const tools = {'read_file', 'write_file', 'edit_file', 'publish_output'};
  if (!tools.contains(item['name'])) return null;
  final preview = kbNonEmptyString(item['preview']);
  if (preview == null || preview.startsWith('{') || preview.startsWith('[')) {
    return null;
  }
  final separator = preview.indexOf(' · ');
  return normalizeAgentWorkspacePath(
    separator < 0 ? preview : preview.substring(separator + 3),
  );
}

String agentStepDuration(int millis) => kbFormatStepDuration(millis);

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
