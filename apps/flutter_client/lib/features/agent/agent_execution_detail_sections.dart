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

const agentDetailInlineRawMaxLines = 12;
const agentDetailInlineRawMaxChars = 1200;

void openAgentDetailFullTextModal(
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

bool _exceedsInlinePreview(
  String text, {
  int maxLines = agentDetailInlineRawMaxLines,
}) =>
    text.length > agentDetailInlineRawMaxChars ||
    '\n'.allMatches(text).length >= maxLines;

class AgentDetailRawTraceBlock extends StatelessWidget {
  const AgentDetailRawTraceBlock({
    super.key,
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
                maxLines: truncated ? agentDetailInlineRawMaxLines : null,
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
                    onPressed: () => openAgentDetailFullTextModal(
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

class AgentDetailSection extends StatelessWidget {
  const AgentDetailSection(
    this.title,
    this.value, {
    super.key,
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
                      onPressed: () => openAgentDetailFullTextModal(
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

class AgentDetailSearchEntry extends StatelessWidget {
  const AgentDetailSearchEntry({
    super.key,
    required this.title,
    this.url,
    this.snippet,
  });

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
              _shortText(text, 220),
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

String? agentDetailField(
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

String? agentDetailPlainText(String raw) {
  final trimmed = raw.trim();
  return trimmed.isEmpty || trimmed.startsWith('{') || trimmed.startsWith('[')
      ? null
      : raw;
}

Object? decodeAgentDetailTrace(String raw) {
  final marker = RegExp(r'\n\[(?:非文本结果\]|non-text)').firstMatch(raw);
  final text = marker == null ? raw : raw.substring(0, marker.start);
  try {
    return jsonDecode(text);
  } on FormatException {
    return null;
  }
}

String formatAgentDetailRaw(String raw) =>
    raw.isEmpty ? '暂无内容' : kbFormatRawJson(raw);

String formatAgentDetailDiagnostics(Object? value) {
  if (value is! List) return '';
  return [
    for (final entry in value)
      if (kbNonEmptyString(entry) case final text?)
        text
      else
        ?_diagnosticEntry(agentMap(entry)),
  ].join('\n');
}

String? _diagnosticEntry(Map<String, dynamic> entry) {
  final message = agentDetailField(entry, const [
    'message',
    'error',
    'expected',
    'code',
  ]);
  if (message == null) return null;
  final path = agentDetailField(entry, const ['path', 'field']);
  final expected = agentDetailField(entry, const ['expected']);
  return [
    ?path,
    message,
    if (expected != null && expected != message) '期望 $expected',
  ].join(' · ');
}

Uri? parseAgentDetailHttpUri(Object? raw) {
  if (raw is! String) return null;
  final uri = Uri.tryParse(raw.trim());
  return uri != null &&
          const {'https', 'http'}.contains(uri.scheme) &&
          uri.host.isNotEmpty &&
          uri.userInfo.isEmpty
      ? uri
      : null;
}

String _shortText(String text, int limit) {
  final characters = text.characters;
  return characters.length <= limit ? text : '${characters.take(limit)}…';
}
