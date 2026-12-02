import 'dart:convert';

// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../ui/core/ui_core.dart';
import 'agent_protocol.dart';
import 'agent_ui_kit.dart';
import 'agent_workspace_data.dart';

const _searchTools = {
  'search_knowledge',
  'tavily_search',
  'tavily_extract',
  'tavily_crawl',
  'tavily_research',
  'tavily_research_result',
};

// Cuelark Tool colors are scoped to execution cards, matching the Web registry theme.
({
  Color card,
  Color fg,
  Color muted,
  Color mutedText,
  Color border,
  Color signal,
  Color error,
  Color background,
})
agentToolColors(BuildContext context) =>
    Theme.of(context).brightness == Brightness.dark
    ? (
        card: const Color(0xff0f1011),
        fg: const Color(0xfff7f8f8),
        muted: const Color(0xff1c1c1f),
        mutedText: const Color(0xff8a8f98),
        border: const Color(0xff23252a),
        signal: const Color(0xff7170ff),
        error: const Color(0xfffc676b),
        background: const Color(0xff08090a),
      )
    : (
        card: Colors.white,
        fg: const Color(0xff202124),
        muted: const Color(0xfff1f0f2),
        mutedText: const Color(0xff60646c),
        border: const Color(0xffe9e8ea),
        signal: const Color(0xff5e6ad2),
        error: const Color(0xffdc2626),
        background: const Color(0xfff9f8f9),
      );

class AgentExecutionDetailView extends StatelessWidget {
  const AgentExecutionDetailView({
    super.key,
    required this.tool,
    this.failed = false,
    required this.detail,
    required this.workspacePath,
    required this.onOpenFile,
  });

  final bool failed;
  final String tool;
  final Map<String, dynamic> detail;
  final String? workspacePath;
  final ValueChanged<String> onOpenFile;

  @override
  Widget build(BuildContext context) {
    return ensureAgentShadTheme(context, child: Builder(builder: _buildBody));
  }

  Widget _buildBody(BuildContext context) {
    final kb = context.kb;
    final inputRaw = detail['input'] as String? ?? '';
    final outputRaw = detail['output'] as String? ?? '';
    final input = agentMap(_decodeTrace(inputRaw));
    final outputValue = _decodeTrace(outputRaw);
    final output = agentMap(outputValue);
    final sections = switch (tool) {
      'execute' => _terminal(input, output, inputRaw, outputRaw),
      'read_file' ||
      'write_file' ||
      'edit_file' => _file(input, output, outputRaw),
      _ when _searchTools.contains(tool) => _search(
        input,
        output,
        outputValue,
        outputRaw,
      ),
      _ => <Widget>[],
    };
    final diagnostics = _diagnostics(output['diagnostics'] ?? output['issues']);
    final colors = agentToolColors(context);
    Widget field(String label, String value, {bool error = false}) => Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          label,
          style: kb.uiTextStyle(
            fontSize: 11.5,
            fontWeight: FontWeight.w600,
            color: error ? colors.error : colors.mutedText,
          ),
        ),
        const SizedBox(height: 6),
        Container(
          padding: const EdgeInsets.all(12),
          constraints: const BoxConstraints(maxHeight: 192),
          decoration: BoxDecoration(
            color: colors.background,
            borderRadius: BorderRadius.circular(8),
            border: Border.all(
              color: error ? colors.error.withValues(alpha: .3) : colors.border,
            ),
          ),
          child: SingleChildScrollView(
            primary: false,
            child: SelectableText(
              _formatRaw(value),
              style: kb
                  .monoTextStyle(
                    fontSize: 12,
                    height: 1.55,
                    color: error ? colors.error : colors.fg,
                  )
                  .copyWith(fontFamily: 'CuelarkGeistMono'),
            ),
          ),
        ),
      ],
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (inputRaw.isNotEmpty)
          field(detail['inputTruncated'] == true ? '参数（已截断）' : '参数', inputRaw),
        if (inputRaw.isNotEmpty && outputRaw.isNotEmpty)
          const SizedBox(height: 12),
        if (outputRaw.isNotEmpty)
          field(
            '${failed ? '错误' : '结果'}${detail['outputTruncated'] == true ? '（已截断）' : ''}',
            outputRaw,
            error: failed,
          ),
        if (inputRaw.isEmpty && outputRaw.isEmpty)
          Text(
            '此步骤暂无参数或返回。',
            style: kb.uiTextStyle(fontSize: 12, color: colors.mutedText),
          ),
        if (sections.isNotEmpty || diagnostics.isNotEmpty)
          ShadAccordion<String>(
            children: [
              ShadAccordionItem<String>(
                value: 'details',
                title: Text(
                  '结构化详情',
                  style: kb.uiTextStyle(fontSize: 12, color: colors.mutedText),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    ...sections,
                    if (diagnostics.isNotEmpty)
                      _DetailSection('诊断', diagnostics),
                  ],
                ),
              ),
            ],
          ),
      ],
    );
  }

  List<Widget> _terminal(
    Map<String, dynamic> input,
    Map<String, dynamic> output,
    String inputRaw,
    String outputRaw,
  ) {
    final command =
        (_field(input, const ['command', 'cmd']) ?? _plain(inputRaw) ?? '')
            .replaceFirst(RegExp(r'^\$\s*'), '');
    final text = _plain(outputRaw) ?? '';
    final exitLine = RegExp(
      r'^(?:exit[ _]?code|status)\s*[:=]\s*(-?\d+)[ \t]*(?:\r?\n|$)',
      caseSensitive: false,
    ).firstMatch(text);
    final exitCode =
        output['exitCode'] ??
        output['exit_code'] ??
        output['code'] ??
        int.tryParse(exitLine?.group(1) ?? '');
    final stdout =
        _field(output, const [
          'stdout',
          'output',
          'result',
          'text',
        ], preserveWhitespace: true) ??
        (exitLine == null ? text : text.substring(exitLine.end));
    final stderr =
        _field(output, const ['stderr', 'error'], preserveWhitespace: true) ??
        _field(agentMap(output['error']), const ['message', 'error']);
    final summary = _field(output, const ['message', 'summary']);
    return [
      if (command.isNotEmpty) _DetailSection('命令', command, code: true),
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
      if (stdout.isNotEmpty) _DetailSection('标准输出', stdout, code: true),
      if (stderr != null && stderr.isNotEmpty)
        _DetailSection('错误输出', stderr, code: true),
      if (stdout.isEmpty && (stderr?.isEmpty ?? true) && summary != null)
        _DetailSection('结果', summary),
    ];
  }

  List<Widget> _file(
    Map<String, dynamic> input,
    Map<String, dynamic> output,
    String outputRaw,
  ) {
    final rawPath = _field(input, const [
      'path',
      'file_path',
      'filePath',
      'workspacePath',
      'sandboxPath',
    ]);
    final path = rawPath == null
        ? workspacePath
        : normalizeAgentWorkspacePath(rawPath);
    if (input.isEmpty && output.isEmpty) return [];
    final read = tool == 'read_file';
    final code = switch (tool) {
      'read_file' =>
        _field(output, const [
              'content',
              'text',
              'output',
            ], preserveWhitespace: true) ??
            _plain(outputRaw),
      'write_file' => _field(input, const [
        'content',
        'text',
        'body',
      ], preserveWhitespace: true),
      _ => null,
    };
    final before = tool == 'edit_file'
        ? _field(input, const [
            'old_str',
            'old_string',
            'oldText',
            'search',
          ], preserveWhitespace: true)
        : null;
    final after = tool == 'edit_file'
        ? _field(input, const [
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
        _field(output, const ['message', 'summary', 'error']) ??
        (read ? null : _plain(outputRaw));
    return [
      if (path != null)
        _DetailSection(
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
        _DetailSection(
          read ? '文件内容' : '写入内容',
          code.isEmpty ? '（空文件）' : code,
          code: true,
        ),
      if (before != null)
        _DetailSection('替换前', before.isEmpty ? '（空）' : before, code: true),
      if (after != null)
        _DetailSection('替换后', after.isEmpty ? '（空）' : after, code: true),
      if (note != null) _DetailSection('结果', note),
    ];
  }

  List<Widget> _search(
    Map<String, dynamic> input,
    Map<String, dynamic> output,
    Object? outputValue,
    String outputRaw,
  ) {
    final query = _field(input, const ['query', 'q', 'input']);
    final urls = <String>{
      if (_field(input, const ['url']) case final url?) url.trim(),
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
        _field(output, const [
          'report',
          'answer',
          'summary',
          'content',
          'text',
          'message',
        ]) ??
        _plain(outputRaw);
    return [
      if (query != null) _DetailSection('查询', query),
      for (final url in urls) _SearchEntry(title: url, url: _httpUri(url)),
      if (results is List)
        for (final result in results.take(6)) ?_searchEntry(agentMap(result)),
      if (excerpt != null) _DetailSection('摘要', excerpt),
    ];
  }

  Widget? _searchEntry(Map<String, dynamic> item) {
    final url = _httpUri(item['url'] ?? item['href'] ?? item['link']);
    final title = _field(item, const ['title', 'name', 'documentTitle']);
    final snippet = _field(item, const [
      'snippet',
      'summary',
      'content',
      'excerpt',
      'text',
    ]);
    if (title == null && snippet == null && url == null) return null;
    return _SearchEntry(
      title: title ?? url?.host ?? '结果条目',
      url: url,
      snippet: snippet?.replaceAll(RegExp(r'\s+'), ' '),
    );
  }
}

class _DetailSection extends StatelessWidget {
  const _DetailSection(
    this.title,
    this.value, {
    this.code = false,
    this.action,
    this.actionLabel,
  });

  final String title;
  final String value;
  final bool code;
  final VoidCallback? action;
  final String? actionLabel;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 5),
      child: Container(
        decoration: BoxDecoration(
          color: code ? kb.codeBg : kb.panel,
          borderRadius: kb.borderRadiusCard,
          border: Border.all(color: code ? kb.codeHead : kb.line),
        ),
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Text(
              title,
              style: kb.uiTextStyle(
                fontSize: 11.5,
                fontWeight: FontWeight.w600,
                color: code ? kb.codeMuted : kb.fgMuted,
              ),
            ),
            const SizedBox(height: 5),
            SelectableText(
              value,
              style: code
                  ? kb.monoTextStyle(
                      fontSize: 12,
                      height: 1.55,
                      color: kb.codeFg,
                    )
                  : kb.uiTextStyle(fontSize: 13, height: 1.55, color: kb.fg),
            ),
            if (actionLabel case final label?) ...<Widget>[
              const SizedBox(height: 6),
              ShadButton.outline(
                size: ShadButtonSize.sm,
                onPressed: action,
                child: Text(label),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

class _SearchEntry extends StatelessWidget {
  const _SearchEntry({required this.title, this.url, this.snippet});

  final String title;
  final Uri? url;
  final String? snippet;

  Future<void> _open(BuildContext context, Uri address) async {
    try {
      if (await launchUrl(address, mode: LaunchMode.externalApplication)) {
        return;
      }
    } on Exception {
      // The address stays available in the raw detail.
    }
    if (!context.mounted) return;
    ScaffoldMessenger.of(context)
        .showSnackBar(const SnackBar(content: Text('无法打开链接，请在结果中复制地址。')));
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Container(
      margin: const EdgeInsets.symmetric(vertical: 4),
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: kb.surface,
        borderRadius: kb.borderRadiusCard,
        border: Border.all(color: kb.line),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          if (url case final address?)
            ShadButton.ghost(
              size: ShadButtonSize.sm,
              padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 2),
              onPressed: () => _open(context, address),
              leading: Icon(
                LucideIcons.externalLink,
                size: 13,
                color: kb.primary,
              ),
              child: Text(
                title,
                style: kb.uiTextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w500,
                  color: kb.primary,
                ),
              ),
            )
          else
            Text(
              title,
              style: kb.uiTextStyle(
                fontSize: 13,
                fontWeight: FontWeight.w600,
                color: kb.fg,
              ),
            ),
          if (snippet case final text?) ...<Widget>[
            const SizedBox(height: 4),
            SelectableText(
              _short(text, 220),
              style: kb.uiTextStyle(
                fontSize: 12,
                height: 1.5,
                color: kb.fgMuted,
              ),
            ),
          ],
        ],
      ),
    );
  }
}

String? _field(
  Map<String, dynamic> data,
  List<String> keys, {
  bool preserveWhitespace = false,
}) {
  for (final key in keys) {
    final value = data[key];
    if (value is String && (preserveWhitespace || value.trim().isNotEmpty)) {
      return value;
    }
  }
  return null;
}

String? _plain(String raw) {
  final trimmed = raw.trim();
  return trimmed.isEmpty || trimmed.startsWith('{') || trimmed.startsWith('[')
      ? null
      : raw;
}

Object? _decodeTrace(String raw) {
  final marker = RegExp(r'\n\[(?:非文本结果\]|non-text)').firstMatch(raw);
  final text = marker == null ? raw : raw.substring(0, marker.start);
  try {
    return jsonDecode(text);
  } on FormatException {
    return null;
  }
}

String _formatRaw(String raw) {
  if (raw.isEmpty) return '暂无内容';
  try {
    return const JsonEncoder.withIndent('  ').convert(jsonDecode(raw));
  } on FormatException {
    return raw;
  }
}

String _diagnostics(Object? value) {
  if (value is! List) return '';
  return [
    for (final entry in value)
      if (entry is String && entry.trim().isNotEmpty)
        entry.trim()
      else
        ?_diagnostic(agentMap(entry)),
  ].join('\n');
}

String? _diagnostic(Map<String, dynamic> entry) {
  final message = _field(entry, const ['message', 'error', 'expected', 'code']);
  if (message == null) return null;
  final path = _field(entry, const ['path', 'field']);
  final expected = _field(entry, const ['expected']);
  return [
    ?path,
    message,
    if (expected != null && expected != message) '期望 $expected',
  ].join(' · ');
}

Uri? _httpUri(Object? raw) {
  if (raw is! String) return null;
  final uri = Uri.tryParse(raw.trim());
  return uri != null &&
          const {'https', 'http'}.contains(uri.scheme) &&
          uri.host.isNotEmpty &&
          uri.userInfo.isEmpty
      ? uri
      : null;
}

String _short(String text, int limit) {
  final characters = text.characters;
  return characters.length <= limit ? text : '${characters.take(limit)}…';
}
