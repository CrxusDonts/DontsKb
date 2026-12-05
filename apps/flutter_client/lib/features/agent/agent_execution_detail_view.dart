import 'dart:convert';

// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../ui/core/ui_core.dart';
import 'agent_protocol.dart';
import 'agent_ui_kit.dart';
import 'agent_workspace_data.dart';

const _searchTools = {
  'search',
  'web_search',
  'web_fetch',
};

const _inlineRawMaxLines = 12;
const _inlineRawMaxChars = 1200;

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
    final input = agentMap(_decodeTrace(inputRaw));
    final outputValue = _decodeTrace(outputRaw);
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
    final diagnostics = _diagnostics(output['diagnostics'] ?? output['issues']);
    final hasSemanticView = sections.isNotEmpty || diagnostics.isNotEmpty;
    final hasRaw = inputRaw.isNotEmpty || outputRaw.isNotEmpty;

    Widget buildRawFields() => Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (inputRaw.isNotEmpty)
          _RawTraceBlock(
            label: detail['inputTruncated'] == true ? '参数（已截断）' : '参数',
            value: _formatRaw(inputRaw),
          ),
        if (inputRaw.isNotEmpty && outputRaw.isNotEmpty)
          const SizedBox(height: 10),
        if (outputRaw.isNotEmpty)
          _RawTraceBlock(
            label:
                '${failed ? '错误' : '结果'}${detail['outputTruncated'] == true ? '（已截断）' : ''}',
            value: _formatRaw(outputRaw),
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
          if (diagnostics.isNotEmpty) _DetailSection('诊断', diagnostics),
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
    final isLong = trimmed.length > _inlineRawMaxChars;
    final preview = isLong
        ? '${trimmed.substring(0, _inlineRawMaxChars)}…'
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
                      onPressed: () => _openFullTextModal(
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
        (_field(input, const ['command', 'cmd']) ?? _plain(inputRaw) ?? '')
            .replaceFirst(RegExp(r'^\$\s*'), '');
    final text = _plain(outputRaw) ?? '';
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
    final path =
        workspacePath ??
        (rawPath == null ? null : normalizeAgentWorkspacePath(rawPath));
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

void _openFullTextModal(
  BuildContext context, {
  required String title,
  required String content,
  bool mono = false,
  bool markdown = false,
  bool error = false,
}) {
  showAgentAdaptiveSheet<void>(
    context: context,
    title: title,
    maxDialogWidth: 640,
    maxDialogHeight: 620,
    scrollable: true,
    headerTrailing: ShadButton.ghost(
      size: ShadButtonSize.sm,
      onPressed: () async {
        try {
          await Clipboard.setData(ClipboardData(text: content));
          if (context.mounted) showKbToast(context, '已复制内容');
        } on PlatformException {
          if (context.mounted) {
            showKbToast(context, '无法复制内容。', tone: KbStatusTone.warning);
          }
        }
      },
      leading: const Icon(LucideIcons.copy, size: 13),
      child: const Text('复制'),
    ),
    builder: (modalContext) {
      final kb = modalContext.kb;
      if (markdown) {
        return SelectionArea(
          child: AgentMarkdownView(data: content, compact: true),
        );
      }
      return SelectionArea(
        child: Text(
          content,
          style: mono
              ? kb.monoTextStyle(
                  fontSize: 12,
                  height: 1.55,
                  color: error ? kb.danger : kb.ink,
                )
              : kb.uiTextStyle(
                  fontSize: 13,
                  height: 1.6,
                  color: error ? kb.danger : kb.ink,
                ),
        ),
      );
    },
  );
}

bool _exceedsInlinePreview(String text, {int maxLines = _inlineRawMaxLines}) =>
    text.length > _inlineRawMaxChars ||
    '\n'.allMatches(text).length >= maxLines;

class _RawTraceBlock extends StatelessWidget {
  const _RawTraceBlock({
    required this.label,
    required this.value,
    this.error = false,
  });

  final String label;
  final String value;
  final bool error;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final truncated = _exceedsInlinePreview(value);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          label,
          style: kb.uiTextStyle(
            fontSize: 11.5,
            fontWeight: FontWeight.w600,
            color: error ? kb.danger : kb.fgMuted,
          ),
        ),
        const SizedBox(height: 6),
        Container(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            color: kb.well.withValues(alpha: 0.45),
            borderRadius: kb.borderRadiusRibbon,
            border: Border.all(
              color: error ? kb.danger.withValues(alpha: .3) : kb.hairline,
              width: 0.5,
            ),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                value,
                maxLines: truncated ? _inlineRawMaxLines : null,
                overflow: truncated ? TextOverflow.ellipsis : null,
                style: kb.monoTextStyle(
                  fontSize: 12,
                  height: 1.55,
                  color: error ? kb.danger : kb.ink,
                ),
              ),
              if (truncated) ...[
                const SizedBox(height: 6),
                Align(
                  alignment: Alignment.centerLeft,
                  child: ShadButton.ghost(
                    size: ShadButtonSize.sm,
                    onPressed: () => _openFullTextModal(
                      context,
                      title: label,
                      content: value,
                      mono: true,
                      error: error,
                    ),
                    child: const Text('查看完整内容'),
                  ),
                ),
              ],
            ],
          ),
        ),
      ],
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
    final truncated = _exceedsInlinePreview(value, maxLines: 16);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 5),
      child: Container(
        decoration: BoxDecoration(
          color: code ? kb.codeBg : kb.well.withValues(alpha: 0.4),
          borderRadius: kb.borderRadiusRibbon,
          border: Border.all(
            color: code ? kb.codeHead : kb.hairline,
            width: 0.5,
          ),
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
            Text(
              value,
              maxLines: truncated ? 16 : null,
              overflow: truncated ? TextOverflow.ellipsis : null,
              style: code
                  ? kb.monoTextStyle(
                      fontSize: 12,
                      height: 1.55,
                      color: kb.codeFg,
                    )
                  : kb.uiTextStyle(fontSize: 13, height: 1.55, color: kb.fg),
            ),
            if (truncated || actionLabel != null) ...<Widget>[
              const SizedBox(height: 6),
              Wrap(
                spacing: 8,
                runSpacing: 4,
                children: <Widget>[
                  if (actionLabel case final label?)
                    ShadButton.outline(
                      size: ShadButtonSize.sm,
                      onPressed: action,
                      child: Text(label),
                    ),
                  if (truncated)
                    ShadButton.ghost(
                      size: ShadButtonSize.sm,
                      onPressed: () => _openFullTextModal(
                        context,
                        title: title,
                        content: value,
                        mono: code,
                      ),
                      child: const Text('查看完整内容'),
                    ),
                ],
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
    showKbToast(context, '无法打开链接，请在结果中复制地址。', tone: KbStatusTone.warning);
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Container(
      margin: const EdgeInsets.symmetric(vertical: 4),
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: kb.glassSolid,
        borderRadius: kb.borderRadiusTile,
        border: Border.all(color: kb.hairline, width: 0.5),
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
            Text(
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
