// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:gpt_markdown/gpt_markdown.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../app/workspace_theme.dart';
import '../../ui/core/ui_core.dart';
import 'rich_blocks/rich_blocks.dart';

/// Ensures [ShadTheme] is present in the widget tree even when a feature screen
/// or dialog is pumped in isolation inside a bare [MaterialApp] in tests.
Widget ensureAgentShadTheme(BuildContext context, {required Widget child}) {
  if (ShadTheme.maybeOf(context) != null) {
    return child;
  }
  return ShadTheme(
    data: workspaceShadTheme(Theme.of(context).brightness),
    child: child,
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

/// Warm Editorial Markdown renderer powered by [GptMarkdown] with LaTeX,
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
  });

  final String data;
  final bool isStreaming;
  final bool compact;
  final bool muted;
  final bool allowMailto;
  final VoidCallback? onLinkLaunchFailed;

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

    final markdown = GptMarkdownTheme(
      gptThemeData: kbGptMarkdownTheme(kb),
      child: GptMarkdown(
        data,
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
          color: kb.fg,
          backgroundColor: kb.subtle,
          borderColor: Colors.transparent,
          borderRadius: Radius.circular(kb.radiusMenuItem),
        ),
        onLinkTap: (url, _) async {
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
      ),
    );
    if (!isStreaming) return markdown;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        markdown,
        const SizedBox(height: 6),
        KbSpinner(color: kb.accent, label: '正在生成回答'),
      ],
    );
  }
}

/// Editorial semantic banner replacing heavy Material [MaterialBanner]s.
class AgentStatusBanner extends StatelessWidget {
  const AgentStatusBanner({
    super.key,
    required this.message,
    this.tone = KbStatusTone.danger,
    this.action,
    this.margin = const EdgeInsets.fromLTRB(16, 8, 16, 4),
  });

  final String message;
  final KbStatusTone tone;
  final Widget? action;
  final EdgeInsetsGeometry margin;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final (bg, fg, icon) = switch (tone) {
      KbStatusTone.danger => (
        kb.dangerTint,
        kb.danger,
        LucideIcons.circleAlert,
      ),
      KbStatusTone.warning => (
        kb.warningTint,
        kb.warning,
        LucideIcons.triangleAlert,
      ),
      KbStatusTone.success => (
        kb.successTint,
        kb.success,
        LucideIcons.circleCheck,
      ),
      KbStatusTone.primary => (kb.accentSoft, kb.accentFg, LucideIcons.info),
      KbStatusTone.neutral => (kb.subtle, kb.fgMuted, LucideIcons.info),
    };

    return Container(
      margin: margin,
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
      decoration: BoxDecoration(color: bg, borderRadius: kb.borderRadiusCard),
      child: Row(
        children: <Widget>[
          Icon(icon, size: 15, color: fg),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              message,
              style: kb.uiTextStyle(fontSize: 12.5, height: 1.45, color: fg),
            ),
          ),
          if (action case final trailing?) ...<Widget>[
            const SizedBox(width: 8),
            trailing,
          ],
        ],
      ),
    );
  }
}

/// Maps backend Agent task status strings to Warm Editorial copy and tones.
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
      tone: KbStatusTone.success,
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

/// Maps backend Agent proposal status strings to Warm Editorial copy and tones.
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

/// Maps backend Agent delivery status codes to Warm Editorial copy and tones.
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

/// Maps backend Agent blocker or delivery reason codes to readable Chinese copy.
String agentBlockerLabel(Object? code) =>
    agentKnownBlockerLabel(code) ?? '任务已暂停';

String? agentKnownBlockerLabel(Object? code) {
  return switch (code) {
    'execution_interrupted' => '执行已中断，当前结果已保留',
    'session_revoked' => '登录会话已撤销，请重新登录后继续',
    'execution_stopped' => '执行已停止',
    'approval_required' => '需要你的确认后才能继续',
    'edit_check_failed' => '文章修改校验未通过',
    'answer_citations_unverified' => '回答中的引用缺少阅读记录。',
    'research_check_failed' => '研究结果尚未核实。',
    'document_candidate_pending' => '文章草稿候选待审阅',
    'model_output_incomplete' => '模型输出不完整，处理已暂停',
    'model_stream_interrupted' => '模型连接在回复完成前中断。已完成的工作已保留。',
    'model_output_limit' => '模型已达到单次输出上限。你可以继续任务，也可以直接发送新问题。',
    'model_request_timeout' => '等待模型响应超时，任务已暂停。',
    'model_execution_failed' => '模型未能完成回答',
    'agent_vision_required' => '此产物需要支持图片输入的模型，请切换模型后重新发送',
    'completion_check_failed' => '仍有必选交付项未完成',
    'no_progress_stopped' => '连续尝试未取得进展，已暂停等待调整',
    'proposal_expired' => '待确认提案已过期',
    'external_outcome_unknown' => '外部操作结果尚未核实，请先在提案卡片中核对后再决定是否继续',
    'output_unpublished' => '文件尚未正式发布',
    'output_missing' => '尚未生成所需文件',
    'partial_delivery' => '已完成部分交付，仍有待补齐项',
    'proposal_rejected' => '提案已取消或被拒绝',
    'capture_source_unavailable' => '无法自动读取该收集来源的正文',
    'tavily_not_configured' => '尚未配置网页提取服务',
    'scope_required' => '需要补充来源范围或正文内容',
    'revision_conflict' => '目标文档已更新，存在版本冲突',
    'budget_exhausted' ||
    'model_budget_exhausted' ||
    'tool_budget_exhausted' ||
    'active_time_budget_exhausted' => '当前轮次执行预算已用尽，可继续下一轮',
    'sandbox_unavailable' ||
    'sandbox_failed' ||
    'sandbox_lost' => '运行环境不可用或已失效，已保存成果仍可打开',
    _ => null,
  };
}

/// Quiet Warm Editorial skeleton block replacing jarring linear progress bars.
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
                  color: kb.line,
                  borderRadius: kb.borderRadiusMenuItem,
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
          constraints: const BoxConstraints(minHeight: 30),
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 5),
          decoration: BoxDecoration(
            color: bg,
            borderRadius: kb.borderRadiusMenuItem,
          ),
          child: Row(
            children: <Widget>[
              SizedBox(
                width: 18,
                child: widget.selected
                    ? Icon(LucideIcons.check, size: 14, color: kb.primary)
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
