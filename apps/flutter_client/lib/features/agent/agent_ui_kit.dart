import 'dart:math' as math;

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
import 'agent_protocol.dart';
import 'rich_blocks/rich_blocks.dart';

export '../../app/workspace_theme.dart' show ensureKbShadTheme;
export 'agent_citations.dart';

/// Shows an adaptive Native modal surface: a 28px top-rounded reading sheet
/// with SafeArea & keyboard inset padding on compact/mobile viewports, or a
/// 28px WebView-safe dialog on desktop viewports.
Future<T?> showAgentAdaptiveSheet<T>({
  required BuildContext context,
  required WidgetBuilder builder,
  String? title,
  Widget? headerTrailing,
  double maxDialogWidth = 480,
  double maxDialogHeight = 580,
  double maxSheetHeightFactor = 0.88,
  EdgeInsetsGeometry contentPadding = const EdgeInsets.fromLTRB(16, 8, 16, 16),
  bool barrierDismissible = true,
  bool scrollable = false,
}) {
  final compact = isCompactViewport(context);
  if (compact) {
    return showKbBottomSheet<T>(
      context: context,
      isDismissible: barrierDismissible,
      enableDrag: barrierDismissible,
      builder: (sheetContext) {
        final kb = sheetContext.kb;
        final size = MediaQuery.sizeOf(sheetContext);
        final viewInsets = MediaQuery.viewInsetsOf(sheetContext);
        final body = Padding(
          padding: contentPadding,
          child: builder(sheetContext),
        );
        return ensureKbShadTheme(
          sheetContext,
          child: SafeArea(
            top: false,
            child: Padding(
              padding: EdgeInsets.only(bottom: viewInsets.bottom),
              child: ConstrainedBox(
                constraints: BoxConstraints(
                  maxHeight:
                      (size.height - viewInsets.bottom) * maxSheetHeightFactor,
                ),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: <Widget>[
                    const KbSheetGrabber(),
                    if (title != null || headerTrailing != null) ...<Widget>[
                      Padding(
                        padding: const EdgeInsets.fromLTRB(18, 2, 12, 10),
                        child: Row(
                          children: <Widget>[
                            if (title != null)
                              Expanded(
                                child: Text(
                                  title,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: kb.uiTextStyle(
                                    fontSize: 16,
                                    fontWeight: FontWeight.w600,
                                    color: kb.ink,
                                  ),
                                ),
                              )
                            else
                              const Spacer(),
                            ?headerTrailing,
                          ],
                        ),
                      ),
                      Divider(height: 0.5, thickness: 0.5, color: kb.hairline),
                    ],
                    Flexible(
                      fit: FlexFit.loose,
                      child: scrollable
                          ? SingleChildScrollView(child: body)
                          : body,
                    ),
                  ],
                ),
              ),
            ),
          ),
        );
      },
    );
  }
  return showKbDialog<T>(
    context: context,
    barrierDismissible: barrierDismissible,
    builder: (dialogContext) {
      final kb = dialogContext.kb;
      final viewport = MediaQuery.sizeOf(dialogContext);
      final body = Padding(
        padding: contentPadding,
        child: builder(dialogContext),
      );
      return ensureKbShadTheme(
        dialogContext,
        child: Dialog(
          backgroundColor: kb.readingSurfaceSolid,
          surfaceTintColor: Colors.transparent,
          elevation: 0,
          insetPadding: const EdgeInsets.symmetric(
            horizontal: 24,
            vertical: 24,
          ),
          shape: RoundedRectangleBorder(
            borderRadius: kb.borderRadiusHeroPanel,
            side: BorderSide(color: kb.rimFlat, width: 0.5),
          ),
          child: ConstrainedBox(
            constraints: BoxConstraints(
              maxWidth: math.min(viewport.width - 24, maxDialogWidth),
              maxHeight: math.min(viewport.height * 0.86, maxDialogHeight),
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                if (title != null || headerTrailing != null) ...<Widget>[
                  Padding(
                    padding: const EdgeInsets.fromLTRB(20, 16, 14, 12),
                    child: Row(
                      children: <Widget>[
                        if (title != null)
                          Expanded(
                            child: Text(
                              title,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: kb.uiTextStyle(
                                fontSize: 16,
                                fontWeight: FontWeight.w600,
                                color: kb.ink,
                              ),
                            ),
                          )
                        else
                          const Spacer(),
                        ?headerTrailing,
                      ],
                    ),
                  ),
                  Divider(height: 0.5, thickness: 0.5, color: kb.hairline),
                ],
                Flexible(
                  fit: FlexFit.loose,
                  child: scrollable ? SingleChildScrollView(child: body) : body,
                ),
              ],
            ),
          ),
        ),
      );
    },
  );
}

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
  });

  final String data;
  final bool isStreaming;
  final bool compact;
  final bool muted;
  final bool allowMailto;
  final VoidCallback? onLinkLaunchFailed;
  final List<Map<String, dynamic>> usedSources;
  final ValueChanged<Map<String, dynamic>>? onShowMaterial;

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
        inlineLinkBuilder: hasMaterialLinks
            ? (details) {
                if (!details.url.startsWith(agentMaterialLinkPrefix)) {
                  return details.defaultSpan();
                }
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
            : null,
        onLinkTap: (url, _) async {
          if (url.startsWith(agentMaterialLinkPrefix)) {
            final id = url.substring(agentMaterialLinkPrefix.length).trim();
            final source = sourceById[id];
            if (source != null) onShowMaterial?.call(source);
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

/// Maps backend Agent task status strings to Native copy and tones.
({String label, KbStatusTone tone, bool showDot, bool breathing})
agentTaskStatusMeta(Object? status) {
  return switch (status) {
    'queued' => (
      label: '排队中',
      tone: KbStatusTone.neutral,
      showDot: true,
      breathing: false,
    ),
    'running' => (
      label: '执行中',
      tone: KbStatusTone.primary,
      showDot: true,
      breathing: true,
    ),
    'stopping' => (
      label: '正在停止',
      tone: KbStatusTone.warning,
      showDot: true,
      breathing: true,
    ),
    'waiting_confirmation' => (
      label: '等待确认',
      tone: KbStatusTone.warning,
      showDot: true,
      breathing: false,
    ),
    'completed' => (
      label: '已完成',
      tone: KbStatusTone.success,
      showDot: false,
      breathing: false,
    ),
    'blocked' => (
      label: '已暂停',
      tone: KbStatusTone.warning,
      showDot: true,
      breathing: false,
    ),
    'cancelled' => (
      label: '已停止',
      tone: KbStatusTone.neutral,
      showDot: false,
      breathing: false,
    ),
    _ => (
      label: '$status',
      tone: KbStatusTone.neutral,
      showDot: false,
      breathing: false,
    ),
  };
}

/// Maps backend Agent proposal status strings to Native copy and tones.
({String label, KbStatusTone tone}) agentProposalStatusMeta(Object? status) {
  return switch (status) {
    'pending' => (label: '待确认', tone: KbStatusTone.warning),
    'applied' => (label: '已应用', tone: KbStatusTone.success),
    'rejected' => (label: '已拒绝', tone: KbStatusTone.neutral),
    'expired' => (label: '已过期', tone: KbStatusTone.neutral),
    'cancelled' => (label: '已取消', tone: KbStatusTone.neutral),
    'conflicted' => (label: '存在冲突', tone: KbStatusTone.danger),
    'executing' => (label: '处理中', tone: KbStatusTone.primary),
    'unknown' => (label: '结果未知', tone: KbStatusTone.warning),
    _ => (label: '${status ?? ''}', tone: KbStatusTone.neutral),
  };
}

/// Maps backend Agent delivery status codes to Native copy and tones.
({String label, KbStatusTone tone}) agentDeliveryStatusMeta(Object? status) {
  return switch (status) {
    'delivered' => (label: '已交付', tone: KbStatusTone.success),
    'draft' => (label: '草稿', tone: KbStatusTone.warning),
    'pending_approval' => (label: '待审批', tone: KbStatusTone.warning),
    'pending' => (label: '待交付', tone: KbStatusTone.neutral),
    'incomplete' => (label: '未完成', tone: KbStatusTone.warning),
    'failed' => (label: '失败', tone: KbStatusTone.danger),
    'unknown' => (label: '结果待核实', tone: KbStatusTone.warning),
    _ => (label: '${status ?? ''}', tone: KbStatusTone.neutral),
  };
}

/// Resolves the authoritative task blocker message: prefers server-provided
/// `task['blockerMessage']` first, falling back to the synced blocker catalog.
String? agentTaskBlockerMessage(Map<String, dynamic> task) {
  final raw = task['blockerMessage'];
  if (raw is String && raw.trim().isNotEmpty) return raw.trim();
  final code = agentTaskBlockerCode(task);
  return code == null ? null : agentBlockerLabel(code);
}

/// Maps backend Agent blocker or delivery reason codes to readable Chinese copy.
String agentBlockerLabel(Object? code, {String? serverMessage}) {
  if (serverMessage != null && serverMessage.trim().isNotEmpty) {
    return serverMessage.trim();
  }
  return agentKnownBlockerLabel(code) ?? '任务已暂停';
}

String? agentKnownBlockerLabel(Object? code) {
  return switch (code) {
    // 1. 沙箱、工作区与检查点相关阻塞原因
    'agent_sandbox_unavailable' => '执行环境暂不可用，请检查执行服务配置。',
    'sandbox_unavailable' => '执行环境暂不可用，请稍后重试。',
    'sandbox_lost' => '执行环境已失效，已保存成果仍可打开。',
    'sandbox_failed' => '运行环境不可用或已失效，已保存成果仍可打开',
    'sandbox_owner_busy' => '另一个任务正在使用执行环境，请等待或停止该任务。',
    'sandbox_command_unknown' => '上次代码执行结果未获确认，不能自动重发。请先核对已经保存的输出。',
    'sandbox_creation_unknown' => '沙箱创建结果未获确认，正在核实并回收原实例。',
    'sandbox_start_unconfirmed' => '沙箱启动未获确认，正在核实原实例。',
    'sandbox_deadline' => '执行环境已超过运行期限，当前成果已保留。',
    'sandbox_not_running' => '执行环境当前未在运行，请重试或重新发起任务。',
    'sandbox_cleanup_pending' => '执行环境释放尚未确认，请稍后再试。',
    'workspace_checkpoint_expired' => '临时工作区检查点已过期，请重新发起任务。',
    'workspace_checkpoint_unavailable' => '临时工作区文件已不可用，请重新发起任务。',
    'workspace_checkpoint_failed' => '工作区变更未能保存检查点，执行已暂停。',
    'workspace_restore_failed' => '未能恢复工作区，请稍后重试。',

    // 2. 预算、模型与联网服务阻塞原因
    'budget_exhausted_before_dispatch' => '本次处理已达到执行上限，这项操作尚未执行。',
    'agent_budget_exhausted' => '本次处理已达到执行上限，当前结果已保留。',
    'payload_too_large' => '生成内容已达到本次长度上限，当前结果已保留。',
    'tavily_research_pending' => 'Tavily 研究仍在运行，可稍后继续原任务获取报告。',
    'tavily_research_unknown' => 'Tavily 研究提交结果未知，不能自动重发；请先核实远端状态。',
    'tavily_research_failed' => 'Tavily 研究失败，已有材料已保留。',
    'tavily_not_configured' => '连接网页读取服务后，可以重新抓取并读取该网页。',
    'agent_model_unavailable' => '模型配置已变化或暂不可用。',
    'agent_vision_required' => '本任务包含图片。请选择支持图片输入的模型，再继续任务。',
    'scope_required' => '材料可能超过当前模型的处理范围，请减少材料或更换模型后继续。',
    'budget_exhausted' ||
    'model_budget_exhausted' ||
    'tool_budget_exhausted' ||
    'active_time_budget_exhausted' => '当前轮次执行预算已用尽，可继续下一轮',

    // 3. 会话、执行生命周期与模型输出阻塞原因
    'session_revoked' => '登录已失效，请重新登录后继续。',
    'execution_interrupted' => '上次处理意外中断。',
    'execution_stopped' => '本次执行已停止。',
    'model_output_incomplete' => '模型输出不完整，处理已暂停',
    'model_stream_interrupted' => '模型连接在回复完成前中断。已完成的工作已保留。',
    'model_output_limit' => '模型已达到单次输出上限。你可以继续任务，也可以直接发送新问题。',
    'model_request_timeout' => '等待模型响应超时，任务已暂停。',
    'document_candidate_pending' => '文章或作品尚未完成，当前结果已保留。',
    'model_execution_failed' => '模型未能完成回答。',
    'edit_check_failed' => '尚未完整覆盖修改目标，正式回执已保留。',
    'answer_citations_unverified' => '回答中的引用缺少阅读记录。',
    'research_check_failed' => '研究结果尚未核实。',
    'completion_check_failed' => '回答未通过完整性检查。',
    'no_progress_stopped' => '多次尝试未取得新进展，已自动停止，当前结果已保留。',
    'external_outcome_unknown' => '外部操作结果尚未核实，请先核对原操作后再继续。',
    'partial_delivery' => '已完成部分交付成果，其余项目仍待继续处理。',
    'approval_required' => '需要你确认后继续执行。',
    'proposal_expired' => '提案已过期。',

    // 4. 提案冲突、收集、图表渲染与产物交付缺口编码
    'revision_conflict' => '文章已更新，原提案未应用。',
    'proposal_rejected' => '提案已拒绝。',
    'capture_source_unavailable' => '这次未能取得网页正文。',
    'diagram_preview_unavailable' => '图表预览暂不可用。',
    'diagram_visual_review_failed' => '这张图还需要调整。',
    'output_unpublished' => '文件尚未正式发布。',
    'output_missing' => '尚未生成所需文件。',
    _ => null,
  };
}

/// Quiet Native skeleton block replacing jarring linear progress bars.
class AgentLoadingPlaceholder extends StatelessWidget {
  const AgentLoadingPlaceholder({
    super.key,
    this.lines = 2,
    this.padding = const EdgeInsets.symmetric(vertical: 8),
  });

  final int lines;
  final EdgeInsetsGeometry padding;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Padding(
      padding: padding,
      child: KbSkeleton(
        enabled: true,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            for (var i = 0; i < lines; i++) ...<Widget>[
              Container(
                height: 12,
                width: i == lines - 1 ? 140 : double.infinity,
                decoration: BoxDecoration(
                  color: kb.well,
                  borderRadius: kb.borderRadiusRibbon,
                ),
              ),
              if (i < lines - 1) const SizedBox(height: 8),
            ],
          ],
        ),
      ),
    );
  }
}

class AgentMenuOption extends StatefulWidget {
  const AgentMenuOption({
    super.key,
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  State<AgentMenuOption> createState() => _AgentMenuOptionState();
}

class _AgentMenuOptionState extends State<AgentMenuOption> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final compact = isCompactViewport(context);
    final bg = widget.selected
        ? kb.tint
        : _hovered
        ? kb.hover
        : Colors.transparent;

    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: widget.onTap,
        child: Container(
          constraints: BoxConstraints(minHeight: compact ? 44 : 30),
          padding: EdgeInsets.symmetric(
            horizontal: compact ? 10 : 8,
            vertical: compact ? 10 : 5,
          ),
          decoration: BoxDecoration(
            color: bg,
            borderRadius: kb.borderRadiusRibbon,
          ),
          child: Row(
            children: <Widget>[
              SizedBox(
                width: 18,
                child: widget.selected
                    ? Icon(LucideIcons.check, size: 14, color: kb.amber)
                    : null,
              ),
              Expanded(
                child: Text(
                  widget.label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: kb.uiTextStyle(
                    fontSize: 13,
                    fontWeight: widget.selected
                        ? FontWeight.w600
                        : FontWeight.w400,
                    color: widget.selected ? kb.tintFg : kb.fg,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Subtle Native text shimmer sweep matching Cuelark `TextShimmer`.
///
/// Strictly guarded by [KbMotion.shouldAnimateAmbient]: degrades to plain
/// static [Text] with zero active tickers under reduced motion or
/// `KbMotion.disableContinuousAnimations = true` so `pumpAndSettle()` never
/// hangs.
class KbTextShimmer extends StatefulWidget {
  const KbTextShimmer({
    super.key,
    required this.text,
    this.style,
    this.maxLines = 1,
    this.overflow = TextOverflow.ellipsis,
    this.active = true,
    this.duration = const Duration(milliseconds: 1800),
  });

  final String text;
  final TextStyle? style;
  final int? maxLines;
  final TextOverflow overflow;
  final bool active;
  final Duration duration;

  @override
  State<KbTextShimmer> createState() => _KbTextShimmerState();
}

class _KbTextShimmerState extends State<KbTextShimmer>
    with SingleTickerProviderStateMixin {
  AnimationController? _controller;
  bool _animating = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _syncController();
  }

  @override
  void didUpdateWidget(covariant KbTextShimmer oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.active != widget.active ||
        oldWidget.duration != widget.duration) {
      if (_controller != null && oldWidget.duration != widget.duration) {
        _controller!.duration = widget.duration;
      }
      _syncController();
    }
  }

  void _syncController() {
    final animate = widget.active && KbMotion.shouldAnimateAmbient(context);
    _animating = animate;
    if (animate) {
      final controller = _controller ??= AnimationController(
        vsync: this,
        duration: widget.duration,
      );
      if (!controller.isAnimating) {
        controller.repeat();
      }
    } else {
      _controller?.stop(canceled: true);
      _controller?.reset();
    }
  }

  @override
  void dispose() {
    _controller?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final resolvedStyle =
        widget.style ?? kb.uiTextStyle(fontSize: 12, color: kb.fgMuted);
    final child = Text(
      widget.text,
      maxLines: widget.maxLines,
      overflow: widget.overflow,
      style: resolvedStyle,
    );
    final controller = _controller;
    if (!_animating || controller == null) {
      return child;
    }
    final baseColor = resolvedStyle.color ?? kb.fgMuted;
    final highlightColor = Color.lerp(baseColor, kb.ink, 0.78) ?? kb.ink;
    return AnimatedBuilder(
      animation: controller,
      child: child,
      builder: (context, inner) {
        final sweep = -0.6 + controller.value * 2.2;
        return ShaderMask(
          blendMode: BlendMode.srcATop,
          shaderCallback: (bounds) => LinearGradient(
            begin: Alignment.centerLeft,
            end: Alignment.centerRight,
            stops: <double>[
              (sweep - 0.25).clamp(0.0, 1.0),
              sweep.clamp(0.0, 1.0),
              (sweep + 0.25).clamp(0.0, 1.0),
            ],
            colors: <Color>[baseColor, highlightColor, baseColor],
          ).createShader(bounds),
          child: inner,
        );
      },
    );
  }
}
