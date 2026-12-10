// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:gpt_markdown/gpt_markdown.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../app/responsive_layout.dart';
import '../../app/workspace_theme.dart';
import '../../ui/core/ui_core.dart';
import 'agent_citations.dart';
import 'agent_inline_ref.dart';
import 'agent_protocol.dart';
import 'rich_blocks/rich_blocks.dart';

export 'agent_inline_ref.dart' show AgentInlineRef, AgentInlineRefKind;

/// Validates and launches an external HTTP(S) (or optional `mailto:`) link.
Future<bool> launchSafeExternalLink(
  String? href, {
  bool allowMailto = false,
}) async {
  final uri = href == null ? null : Uri.tryParse(href.trim());
  if (uri == null) return false;
  final allowed =
      (allowMailto && uri.scheme == 'mailto') ||
      (const {'http', 'https'}.contains(uri.scheme) &&
          uri.host.isNotEmpty &&
          uri.userInfo.isEmpty);
  if (!allowed) return false;
  try {
    return await launchUrl(uri, mode: LaunchMode.externalApplication);
  } on Exception {
    return false;
  }
}

/// Native Markdown renderer powered by [GptMarkdown] with LaTeX,
/// custom rich/code blocks (charts, metrics, timelines, tabs, prose soft-wrap,
/// and copy button), GitHub-style alert callouts, and safe external links.
class AgentMarkdownView extends StatelessWidget {
  const AgentMarkdownView({
    super.key,
    required this.data,
    this.isStreaming = false,
    this.compact = false,
    this.muted = false,
    this.allowMailto = false,
    this.onLinkLaunchFailed,
    this.usedSources = const [],
    this.onShowMaterial,
    this.onOpenInlineRef,
    this.resolveInlineRefOutput,
  });

  final String data;
  final bool isStreaming;
  final bool compact;
  final bool muted;
  final bool allowMailto;
  final VoidCallback? onLinkLaunchFailed;
  final List<Map<String, dynamic>> usedSources;
  final ValueChanged<Map<String, dynamic>>? onShowMaterial;
  final ValueChanged<AgentInlineRef>? onOpenInlineRef;
  final Map<String, dynamic>? Function(String taskId, String outputId)?
  resolveInlineRefOutput;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final textColor = muted ? kb.fgMuted : kb.fg;
    final bodyStyle = muted
        ? kb.uiTextStyle(fontSize: 13, height: 1.58, color: textColor)
        : compact
        ? kb.uiTextStyle(fontSize: 13.5, height: 1.65, color: textColor)
        : kb.uiTextStyle(fontSize: 14.5, height: 1.72, color: textColor);
    final animateBlocks = isStreaming && KbMotion.shouldAnimateAmbient(context);
    final hasMaterialLinks =
        usedSources.isNotEmpty || data.contains(agentMaterialLinkPrefix);
    final hasInlineRefLinks = data.toLowerCase().contains(agentInlineRefPrefix);
    final hasCustomInlineLinks = hasMaterialLinks || hasInlineRefLinks;
    final sourceById = hasMaterialLinks
        ? <String, Map<String, dynamic>>{
            for (final source in usedSources)
              if (agentMap(source['material'])['id'] case final String id
                  when id.isNotEmpty)
                id: source,
          }
        : const <String, Map<String, dynamic>>{};
    final citationNumbers = hasMaterialLinks
        ? buildAgentCitationNumbers(data, usedSources)
        : const <String, int>{};
    final displayData = hasMaterialLinks && usedSources.isNotEmpty
        ? normalizeAgentCitationMarkdown(
            data,
            usedSources,
            stripTrailingReferenceSection: !isStreaming,
          )
        : data;

    final markdown = GptMarkdownTheme(
      gptThemeData: kbGptMarkdownTheme(kb),
      child: GptMarkdown(
        displayData,
        isStreaming: isStreaming,
        blockAnimation: animateBlocks
            ? GptMarkdownBlockAnimation.fadeIn
            : GptMarkdownBlockAnimation.none,
        blockAnimationDuration: const Duration(milliseconds: 140),
        useDollarSignsForLatex: true,
        style: bodyStyle,
        inlineCodeStyle: InlineCodeStyle(
          fontFamily: kb.fontMono,
          fontFamilyFallback: kb.fontMonoFallback,
          color: kb.ink,
          backgroundColor: kb.well,
          borderColor: Colors.transparent,
          borderRadius: Radius.circular(kb.radiusRibbon),
        ),
        inlineLinkBuilder: hasCustomInlineLinks
            ? (details) {
                if (details.url.startsWith(agentMaterialLinkPrefix)) {
                  final id = details.url
                      .substring(agentMaterialLinkPrefix.length)
                      .trim();
                  final source = sourceById[id];
                  final number = citationNumbers[id];
                  if (source != null && number != null) {
                    return WidgetSpan(
                      alignment: PlaceholderAlignment.middle,
                      child: AgentInlineCitationChip(
                        key: ValueKey('agent-inline-citation-$id'),
                        number: number,
                        source: source,
                        onTap: onShowMaterial == null
                            ? null
                            : () => onShowMaterial!(source),
                      ),
                    );
                  }
                  return WidgetSpan(
                    alignment: PlaceholderAlignment.baseline,
                    baseline: TextBaseline.alphabetic,
                    child: Text(
                      '${details.label}（来源未核实）',
                      style: details.style.copyWith(
                        color: kb.fgMuted,
                        decoration: TextDecoration.none,
                      ),
                    ),
                  );
                }
                if (isAgentInlineRefUrl(details.url)) {
                  final ref = parseAgentInlineRef(details.url);
                  if (ref != null) {
                    final outputMeta = ref.kind == AgentInlineRefKind.output
                        ? resolveInlineRefOutput?.call(
                            ref.taskId!,
                            ref.outputId!,
                          )
                        : null;
                    return WidgetSpan(
                      alignment: PlaceholderAlignment.middle,
                      child: AgentInlineRefChip(
                        ref: ref,
                        label: details.label,
                        outputMeta: outputMeta,
                        textStyle: details.style,
                        onTap: onOpenInlineRef == null
                            ? null
                            : () => onOpenInlineRef!(ref),
                      ),
                    );
                  }
                  return WidgetSpan(
                    alignment: PlaceholderAlignment.baseline,
                    baseline: TextBaseline.alphabetic,
                    child: Text(
                      details.label,
                      style: details.style.copyWith(
                        color: textColor,
                        decoration: TextDecoration.none,
                      ),
                    ),
                  );
                }
                return details.defaultSpan();
              }
            : null,
        onLinkTap: (url, _) async {
          if (url.startsWith(agentMaterialLinkPrefix)) {
            final id = url.substring(agentMaterialLinkPrefix.length).trim();
            final source = sourceById[id];
            if (source != null) onShowMaterial?.call(source);
            return;
          }
          if (isAgentInlineRefUrl(url)) {
            final ref = parseAgentInlineRef(url);
            if (ref != null) onOpenInlineRef?.call(ref);
            return;
          }
          final opened = await launchSafeExternalLink(
            url,
            allowMailto: allowMailto,
          );
          if (!opened) onLinkLaunchFailed?.call();
        },
        imageBuilder: (context, imageUrl, width, height) => Text(
          '[图片]',
          style: kb.uiTextStyle(fontSize: 12.5, color: kb.fgMuted),
        ),
        alertBuilder: (context, details) => AgentCalloutCard(
          kind: switch (details.type) {
            MarkdownAlertType.tip ||
            MarkdownAlertType.important => AgentCalloutKind.tip,
            MarkdownAlertType.warning ||
            MarkdownAlertType.caution => AgentCalloutKind.warning,
            MarkdownAlertType.note => AgentCalloutKind.note,
          },
          child: details.content,
        ),
        codeBuilder: (context, name, code, closed) => AgentRichCodeBlock(
          language: name,
          code: code,
          closed: closed,
          streaming: isStreaming,
        ),
        tableBuilder: (context, tableRows, textStyle, config) =>
            _AgentMarkdownTable(
              rows: tableRows,
              textStyle: textStyle,
              config: config,
            ),
      ),
    );
    if (!isStreaming) return markdown;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        markdown,
        const SizedBox(height: 6),
        KbSpinner(color: kb.amber, label: '正在生成回答'),
      ],
    );
  }
}

class _AgentMarkdownTable extends StatelessWidget {
  const _AgentMarkdownTable({
    required this.rows,
    required this.textStyle,
    required this.config,
  });

  final List<CustomTableRow> rows;
  final TextStyle textStyle;
  final GptMarkdownConfig config;

  static String _toMarkdown(List<CustomTableRow> rows) {
    if (rows.isEmpty) return '';
    String escapeCell(String raw) =>
        raw.trim().replaceAll('|', r'\|').replaceAll(RegExp(r'\r?\n'), ' ');
    final colCount = rows.fold<int>(
      0,
      (max, row) => row.fields.length > max ? row.fields.length : max,
    );
    if (colCount == 0) return '';
    final buffer = StringBuffer();
    String formatRow(CustomTableRow row) {
      final cells = List<String>.generate(
        colCount,
        (i) => i < row.fields.length ? escapeCell(row.fields[i].data) : '',
      );
      return '| ${cells.join(' | ')} |';
    }

    final first = rows.first;
    buffer.writeln(formatRow(first));
    final alignments = List<String>.generate(colCount, (i) {
      final align = i < first.fields.length
          ? first.fields[i].alignment
          : TextAlign.left;
      return switch (align) {
        TextAlign.center => ':---:',
        TextAlign.right => '---:',
        _ => '---',
      };
    });
    buffer.writeln('| ${alignments.join(' | ')} |');
    for (var i = 1; i < rows.length; i++) {
      buffer.writeln(formatRow(rows[i]));
    }
    return buffer.toString().trimRight();
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    if (rows.isEmpty) return const SizedBox.shrink();
    final colCount = rows.fold<int>(
      0,
      (max, row) => row.fields.length > max ? row.fields.length : max,
    );
    if (colCount == 0) return const SizedBox.shrink();
    final compact = isCompactViewport(context);
    final cellStyle = textStyle.copyWith(
      fontSize: (textStyle.fontSize ?? 14) - 0.5,
      fontFeatures: const <FontFeature>[FontFeature.tabularFigures()],
    );
    final headerStyle = cellStyle.copyWith(
      fontWeight: FontWeight.w600,
      color: kb.ink,
    );
    final inlineCodeStyle = InlineCodeStyle(
      fontFamily: kb.fontMono,
      fontFamilyFallback: kb.fontMonoFallback,
      color: kb.ink,
      backgroundColor: kb.well,
      borderColor: Colors.transparent,
      borderRadius: Radius.circular(kb.radiusRibbon),
    );

    return Container(
      margin: const EdgeInsets.symmetric(vertical: 8),
      decoration: BoxDecoration(
        color: kb.readingSurfaceSolid,
        borderRadius: kb.borderRadiusTile,
        border: Border.all(color: kb.hairline, width: 0.5),
        boxShadow: kb.shadowGlass,
      ),
      clipBehavior: Clip.antiAlias,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
            decoration: BoxDecoration(
              color: kb.well.withValues(alpha: 0.65),
              border: Border(
                bottom: BorderSide(color: kb.hairline, width: 0.5),
              ),
            ),
            child: Row(
              children: <Widget>[
                Icon(LucideIcons.table2, size: 13, color: kb.ink2),
                const SizedBox(width: 6),
                Text(
                  '表格',
                  style: kb.uiTextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                    color: kb.ink2,
                  ),
                ),
                const Spacer(),
                Tooltip(
                  message: '复制表格 Markdown',
                  child: InkWell(
                    key: const ValueKey('agent-markdown-table-copy'),
                    borderRadius: kb.borderRadiusFull,
                    onTap: () async {
                      final md = _toMarkdown(rows);
                      try {
                        await Clipboard.setData(ClipboardData(text: md));
                        if (context.mounted) {
                          showKbToast(context, '已复制表格 Markdown');
                        }
                      } on PlatformException {
                        if (context.mounted) {
                          showKbToast(
                            context,
                            '无法复制表格。',
                            tone: KbStatusTone.warning,
                          );
                        }
                      }
                    },
                    child: Container(
                      constraints: BoxConstraints(
                        minHeight: compact ? 36 : 24,
                        minWidth: compact ? 44 : 24,
                      ),
                      padding: const EdgeInsets.symmetric(
                        horizontal: 8,
                        vertical: 3,
                      ),
                      child: Center(
                        widthFactor: 1,
                        heightFactor: 1,
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: <Widget>[
                            Icon(LucideIcons.copy, size: 12, color: kb.ink2),
                            const SizedBox(width: 4),
                            Text(
                              '复制',
                              style: kb.uiTextStyle(
                                fontSize: 11.5,
                                color: kb.ink2,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Table(
              textDirection: config.textDirection,
              defaultColumnWidth: const IntrinsicColumnWidth(),
              defaultVerticalAlignment: TableCellVerticalAlignment.middle,
              border: TableBorder(
                horizontalInside: BorderSide(color: kb.hairline, width: 0.5),
                verticalInside: BorderSide(
                  color: kb.hairline.withValues(alpha: 0.65),
                  width: 0.5,
                ),
              ),
              children: <TableRow>[
                for (var r = 0; r < rows.length; r++)
                  TableRow(
                    decoration: rows[r].isHeader
                        ? BoxDecoration(color: kb.well.withValues(alpha: 0.45))
                        : r.isEven
                        ? BoxDecoration(color: kb.well.withValues(alpha: 0.22))
                        : null,
                    children: List<Widget>.generate(colCount, (c) {
                      final field = c < rows[r].fields.length
                          ? rows[r].fields[c]
                          : null;
                      final raw = field?.data.trim() ?? '';
                      Widget cell = Padding(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 12,
                          vertical: 8,
                        ),
                        child: raw.isEmpty
                            ? const SizedBox.shrink()
                            : GptMarkdown(
                                raw,
                                style: rows[r].isHeader
                                    ? headerStyle
                                    : cellStyle,
                                useDollarSignsForLatex: true,
                                inlineCodeStyle: inlineCodeStyle,
                                inlineLinkBuilder: config.inlineLinkBuilder,
                                onLinkTap: config.onLinkTap,
                              ),
                      );
                      final align = field?.alignment ?? TextAlign.left;
                      return switch (align) {
                        TextAlign.center => Center(child: cell),
                        TextAlign.right => Align(
                          alignment: Alignment.centerRight,
                          child: cell,
                        ),
                        _ => cell,
                      };
                    }),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
