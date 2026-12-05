// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_execution_detail_sections.dart';
import 'agent_protocol.dart';
import 'agent_ui_kit.dart';
import 'agent_workspace_data.dart';

const _searchTools = {'search', 'web_search', 'web_fetch'};

class AgentExecutionDetailView extends StatelessWidget {
  const AgentExecutionDetailView({
    super.key,
    required this.tool,
    this.kind = 'tool',
    this.failed = false,
    required this.detail,
    required this.workspacePath,
    required this.onOpenFile,
    this.exitCode,
  });

  final bool failed;
  final String tool;
  final String kind;
  final Map<String, dynamic> detail;
  final String? workspacePath;
  final int? exitCode;
  final ValueChanged<String> onOpenFile;

  @override
  Widget build(BuildContext context) {
    return ensureKbShadTheme(context, child: Builder(builder: _buildBody));
  }

  Widget _buildBody(BuildContext context) {
    final kb = context.kb;
    final inputRaw = detail['input'] as String? ?? '';
    final outputRaw = detail['output'] as String? ?? '';
    if (kind == 'compaction' || tool == 'context_compaction') {
      return _buildCompactionBody(context, outputRaw);
    }
    final detailItem = agentMap(detail['item']);
    final serverCategory = detailItem['category'] as String?;
    final serverExitCode =
        exitCode ??
        (detailItem['exitCode'] is num
            ? (detailItem['exitCode'] as num).toInt()
            : null);
    final input = agentMap(decodeAgentDetailTrace(inputRaw));
    final outputValue = decodeAgentDetailTrace(outputRaw);
    final output = agentMap(outputValue);
    final sections = switch (tool) {
      'execute' => _terminal(
        input,
        output,
        inputRaw,
        outputRaw,
        serverExitCode: serverExitCode,
      ),
      'read_file' ||
      'write_file' ||
      'edit_file' => _file(input, output, outputRaw),
      _ when serverCategory == 'terminal' => _terminal(
        input,
        output,
        inputRaw,
        outputRaw,
        serverExitCode: serverExitCode,
      ),
      _ when _searchTools.contains(tool) || serverCategory == 'search' =>
        _search(input, output, outputValue, outputRaw),
      _ => <Widget>[],
    };
    final diagnostics = formatAgentDetailDiagnostics(
      output['diagnostics'] ?? output['issues'],
    );
    final hasSemanticView = sections.isNotEmpty || diagnostics.isNotEmpty;
    final hasRaw = inputRaw.isNotEmpty || outputRaw.isNotEmpty;

    Widget buildRawFields() => Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (inputRaw.isNotEmpty)
          AgentDetailRawTraceBlock(
            label: detail['inputTruncated'] == true ? '参数（已截断）' : '参数',
            value: formatAgentDetailRaw(inputRaw),
          ),
        if (inputRaw.isNotEmpty && outputRaw.isNotEmpty)
          const SizedBox(height: 10),
        if (outputRaw.isNotEmpty)
          AgentDetailRawTraceBlock(
            label:
                '${failed ? '错误' : '结果'}${detail['outputTruncated'] == true ? '（已截断）' : ''}',
            value: formatAgentDetailRaw(outputRaw),
            error: failed,
          ),
      ],
    );

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (tool.trim().isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Align(
              alignment: Alignment.centerLeft,
              child: Container(
                key: ValueKey('agent-tool-raw-name-$tool'),
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                  color: kb.well,
                  borderRadius: kb.borderRadiusFull,
                ),
                child: Text(
                  tool,
                  style: kb.monoTextStyle(fontSize: 11, color: kb.ink2),
                ),
              ),
            ),
          ),
        if (hasSemanticView) ...[
          ...sections,
          if (diagnostics.isNotEmpty) AgentDetailSection('诊断', diagnostics),
          if (hasRaw)
            ShadAccordion<String>(
              children: [
                ShadAccordionItem<String>(
                  value: 'raw',
                  title: Text(
                    '原始参数与返回',
                    style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
                  ),
                  child: buildRawFields(),
                ),
              ],
            ),
        ] else if (hasRaw)
          buildRawFields()
        else
          Text(
            '此步骤暂无参数或返回。',
            style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
          ),
      ],
    );
  }

  Widget _buildCompactionBody(BuildContext context, String outputRaw) {
    final kb = context.kb;
    final trimmed = outputRaw.trim();
    final title = detail['outputTruncated'] == true ? '交接摘要（已截断）' : '交接摘要';
    final isLong = trimmed.length > agentDetailInlineRawMaxChars;
    final preview = isLong
        ? '${trimmed.substring(0, agentDetailInlineRawMaxChars)}…'
        : trimmed;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(
          title,
          style: kb.uiTextStyle(
            fontSize: 11.5,
            fontWeight: FontWeight.w600,
            color: kb.fgMuted,
          ),
        ),
        const SizedBox(height: 6),
        if (trimmed.isEmpty)
          Text(
            '暂无交接摘要内容。',
            style: kb.uiTextStyle(fontSize: 12.5, color: kb.fgMuted),
          )
        else
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: kb.well.withValues(alpha: 0.45),
              borderRadius: kb.borderRadiusRibbon,
              border: Border.all(color: kb.hairline, width: 0.5),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              mainAxisSize: MainAxisSize.min,
              children: [
                AgentMarkdownView(data: preview, compact: true),
                if (isLong) ...[
                  const SizedBox(height: 8),
                  Align(
                    alignment: Alignment.centerLeft,
                    child: ShadButton.ghost(
                      size: ShadButtonSize.sm,
                      onPressed: () => openAgentDetailFullTextModal(
                        context,
                        title: title,
                        content: trimmed,
                        markdown: true,
                      ),
                      child: const Text('查看完整交接摘要'),
                    ),
                  ),
                ],
              ],
            ),
          ),
      ],
    );
  }

  List<Widget> _terminal(
    Map<String, dynamic> input,
    Map<String, dynamic> output,
    String inputRaw,
    String outputRaw, {
    int? serverExitCode,
  }) {
    final command =
        (agentDetailField(input, const ['command', 'cmd']) ??
                agentDetailPlainText(inputRaw) ??
                '')
            .replaceFirst(RegExp(r'^\$\s*'), '');
    final text = agentDetailPlainText(outputRaw) ?? '';
    final exitLine = RegExp(
      r'^(?:exit[ _]?code|status)\s*[:=]\s*(-?\d+)[ \t]*(?:\r?\n|$)',
      caseSensitive: false,
    ).firstMatch(text);
    final exitCode =
        serverExitCode ??
        output['exitCode'] ??
        output['exit_code'] ??
        output['code'] ??
        int.tryParse(exitLine?.group(1) ?? '');
    final stdout =
        agentDetailField(output, const [
          'stdout',
          'output',
          'result',
          'text',
        ], preserveWhitespace: true) ??
        (exitLine == null ? text : text.substring(exitLine.end));
    final stderr =
        agentDetailField(output, const [
          'stderr',
          'error',
        ], preserveWhitespace: true) ??
        agentDetailField(agentMap(output['error']), const ['message', 'error']);
    final summary = agentDetailField(output, const ['message', 'summary']);
    return [
      if (command.isNotEmpty) AgentDetailSection('命令', command, code: true),
      if (exitCode is num)
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 4),
          child: Align(
            alignment: Alignment.centerLeft,
            child: KbStatusPill(
              label: '退出码 $exitCode',
              tone: exitCode == 0 ? KbStatusTone.success : KbStatusTone.danger,
            ),
          ),
        ),
      if (stdout.isNotEmpty) AgentDetailSection('标准输出', stdout, code: true),
      if (stderr != null && stderr.isNotEmpty)
        AgentDetailSection('错误输出', stderr, code: true),
      if (stdout.isEmpty && (stderr?.isEmpty ?? true) && summary != null)
        AgentDetailSection('结果', summary),
    ];
  }

  List<Widget> _file(
    Map<String, dynamic> input,
    Map<String, dynamic> output,
    String outputRaw,
  ) {
    final rawPath = agentDetailField(input, const [
      'path',
      'file_path',
      'filePath',
      'workspacePath',
      'sandboxPath',
    ]);
    final path =
        workspacePath ??
        (rawPath == null ? null : normalizeAgentWorkspacePath(rawPath));
    if (input.isEmpty && output.isEmpty) return [];
    final read = tool == 'read_file';
    final code = switch (tool) {
      'read_file' =>
        agentDetailField(output, const [
              'content',
              'text',
              'output',
            ], preserveWhitespace: true) ??
            agentDetailPlainText(outputRaw),
      'write_file' => agentDetailField(input, const [
        'content',
        'text',
        'body',
      ], preserveWhitespace: true),
      _ => null,
    };
    final before = tool == 'edit_file'
        ? agentDetailField(input, const [
            'old_str',
            'old_string',
            'oldText',
            'search',
          ], preserveWhitespace: true)
        : null;
    final after = tool == 'edit_file'
        ? agentDetailField(input, const [
            'new_str',
            'new_string',
            'newText',
            'replace',
            'content',
          ], preserveWhitespace: true)
        : null;
    final start = input['offset'] ?? input['start_line'] ?? input['startLine'];
    final count = input['limit'];
    final end = input['end_line'] ?? input['endLine'];
    final range = [
      if (start is num) '起始 $start',
      if (count is num) '行数 $count',
      if (end is num) '结束 $end',
    ].join(' · ');
    final note =
        agentDetailField(output, const ['message', 'summary', 'error']) ??
        (read ? null : agentDetailPlainText(outputRaw));
    return [
      if (path != null)
        AgentDetailSection(
          '文件',
          path,
          code: true,
          action: () => onOpenFile(path),
          actionLabel: '查看文件',
        ),
      if (read && range.isNotEmpty)
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 4),
          child: Text(range),
        ),
      if (code != null)
        AgentDetailSection(
          read ? '文件内容' : '写入内容',
          code.isEmpty ? '（空文件）' : code,
          code: true,
        ),
      if (before != null)
        AgentDetailSection('替换前', before.isEmpty ? '（空）' : before, code: true),
      if (after != null)
        AgentDetailSection('替换后', after.isEmpty ? '（空）' : after, code: true),
      if (note != null) AgentDetailSection('结果', note),
    ];
  }

  List<Widget> _search(
    Map<String, dynamic> input,
    Map<String, dynamic> output,
    Object? outputValue,
    String outputRaw,
  ) {
    final query = agentDetailField(input, const ['query', 'q', 'input']);
    final urls = <String>{
      if (agentDetailField(input, const ['url']) case final url?) url.trim(),
      if (input['urls'] case final List urls)
        ...urls
            .whereType<String>()
            .map((url) => url.trim())
            .where((url) => url.isNotEmpty),
    };
    final results =
        output['sources'] ??
        output['results'] ??
        output['items'] ??
        output['hits'] ??
        output['documents'] ??
        outputValue;
    final excerpt =
        agentDetailField(output, const [
          'report',
          'answer',
          'summary',
          'content',
          'text',
          'message',
        ]) ??
        agentDetailPlainText(outputRaw);
    return [
      if (query != null) AgentDetailSection('查询', query),
      for (final url in urls)
        AgentDetailSearchEntry(title: url, url: parseAgentDetailHttpUri(url)),
      if (results is List)
        for (final result in results.take(6)) ?_searchEntry(agentMap(result)),
      if (excerpt != null) AgentDetailSection('摘要', excerpt),
    ];
  }

  Widget? _searchEntry(Map<String, dynamic> item) {
    final url = parseAgentDetailHttpUri(
      item['url'] ?? item['href'] ?? item['link'],
    );
    final title = agentDetailField(item, const [
      'title',
      'name',
      'documentTitle',
    ]);
    final snippet = agentDetailField(item, const [
      'snippet',
      'summary',
      'content',
      'excerpt',
      'text',
    ]);
    if (title == null && snippet == null && url == null) return null;
    return AgentDetailSearchEntry(
      title: title ?? url?.host ?? '结果条目',
      url: url,
      snippet: snippet?.replaceAll(RegExp(r'\s+'), ' '),
    );
  }
}
