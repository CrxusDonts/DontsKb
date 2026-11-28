// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:gpt_markdown/gpt_markdown.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../app/workspace_theme.dart';
import '../../ui/core/ui_core.dart';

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
/// custom dark-header code blocks (language label + copy button), and safe
/// external link launching.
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
        codeBuilder: (context, name, code, closed) =>
            _AgentCodeBlock(language: name, code: code, closed: closed),
      ),
    );
    if (!isStreaming) return markdown;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        markdown,
        const SizedBox(height: 6),
        _StreamingPulseDot(color: kb.accent, animate: animateBlocks),
      ],
    );
  }
}

class _StreamingPulseDot extends StatefulWidget {
  const _StreamingPulseDot({required this.color, required this.animate});

  final Color color;
  final bool animate;

  @override
  State<_StreamingPulseDot> createState() => _StreamingPulseDotState();
}

class _StreamingPulseDotState extends State<_StreamingPulseDot>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 900),
  );

  @override
  void initState() {
    super.initState();
    if (widget.animate) _controller.repeat(reverse: true);
  }

  @override
  void didUpdateWidget(_StreamingPulseDot oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.animate && !_controller.isAnimating) {
      _controller.repeat(reverse: true);
    } else if (!widget.animate && _controller.isAnimating) {
      _controller.stop();
    }
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return FadeTransition(
      opacity: widget.animate
          ? Tween<double>(begin: 0.35, end: 1).animate(_controller)
          : const AlwaysStoppedAnimation<double>(0.75),
      child: Container(
        width: 7,
        height: 7,
        decoration: BoxDecoration(color: widget.color, shape: BoxShape.circle),
      ),
    );
  }
}

class _AgentCodeBlock extends StatefulWidget {
  const _AgentCodeBlock({
    required this.language,
    required this.code,
    required this.closed,
  });

  final String language;
  final String code;
  final bool closed;

  @override
  State<_AgentCodeBlock> createState() => _AgentCodeBlockState();
}

class _AgentCodeBlockState extends State<_AgentCodeBlock> {
  bool _copied = false;

  Future<void> _copy() async {
    try {
      await Clipboard.setData(ClipboardData(text: widget.code));
      if (!mounted) return;
      setState(() => _copied = true);
      Future<void>.delayed(const Duration(seconds: 2), () {
        if (mounted) setState(() => _copied = false);
      });
    } on PlatformException {
      // Clipboard errors stay silent inside passive code blocks.
    }
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final label = widget.language.trim().isEmpty
        ? 'text'
        : widget.language.trim();

    return Container(
      margin: const EdgeInsets.symmetric(vertical: 10),
      decoration: BoxDecoration(
        color: kb.codeBg,
        borderRadius: kb.borderRadiusSurface,
      ),
      clipBehavior: Clip.antiAlias,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          Container(
            color: kb.codeHead,
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
            child: Row(
              children: <Widget>[
                Text(
                  label,
                  style: kb.monoTextStyle(
                    fontSize: 11.5,
                    fontWeight: FontWeight.w500,
                    color: kb.codeMuted,
                  ),
                ),
                const Spacer(),
                Tooltip(
                  message: _copied ? '已复制代码' : '复制代码',
                  child: MouseRegion(
                    cursor: SystemMouseCursors.click,
                    child: GestureDetector(
                      behavior: HitTestBehavior.opaque,
                      onTap: _copy,
                      child: Padding(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 6,
                          vertical: 2,
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: <Widget>[
                            Icon(
                              _copied ? LucideIcons.check : LucideIcons.copy,
                              size: 13,
                              color: _copied ? kb.success : kb.codeMuted,
                            ),
                            const SizedBox(width: 4),
                            Text(
                              _copied ? '已复制' : '复制',
                              style: kb.uiTextStyle(
                                fontSize: 11.5,
                                color: _copied ? kb.success : kb.codeMuted,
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
            padding: const EdgeInsets.all(14),
            child: Text(
              widget.code,
              style: kb.monoTextStyle(
                fontSize: 13,
                height: 1.6,
                color: kb.codeFg,
              ),
            ),
          ),
        ],
      ),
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
String agentBlockerLabel(Object? code) {
  return switch (code) {
    'execution_interrupted' => '执行已中断，可点击继续恢复',
    'session_revoked' => '登录会话已撤销，请重新登录后继续',
    'execution_stopped' => '执行已停止',
    'approval_required' => '需要你的确认后才能继续',
    'edit_check_failed' => '文章修改校验未通过',
    'research_check_failed' => '调研引用校验未通过',
    'document_candidate_pending' => '文章草稿候选待审阅',
    'model_output_incomplete' => '模型输出不完整，可点击继续补全',
    'model_execution_failed' => '模型调用执行失败',
    'agent_vision_required' => '此产物需要支持图片输入的模型，请切换模型后重新发送',
    'completion_check_failed' => '仍有必选交付项未完成',
    'no_progress_stopped' => '连续尝试未取得进展，已暂停等待调整',
    'proposal_expired' => '待确认提案已过期',
    'external_outcome_unknown' => '外部操作结果尚未核实，请先在提案卡片中核对后再决定是否继续',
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
    final String raw when raw.trim().isNotEmpty => raw.trim(),
    _ => '任务已暂停',
  };
}

/// Maps backend `delivery.nextAction` codes to readable Chinese guidance.
String agentNextActionLabel(Object? action) {
  return switch (action) {
    'resume' => '点击「继续」补齐剩余步骤',
    'review_proposal' || 'confirm_proposal' => '审阅并确认提案',
    'reconcile_proposal' || 'verify_external_action' => '在提案卡片中核实原操作结果',
    'publish_workspace_output' => '将草稿发布为正式产物',
    'apply_document_candidate' => '提交文章修改提案供确认',
    'retry' => '调整说明后重试',
    final String raw when raw.trim().isNotEmpty => raw.trim(),
    _ => '',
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

/// Scheme 2 轻透暖纸风 · Agent 等待响应的 1% 赤陶橙呼吸星芒。
/// 静止左对齐于 Agent 即将作答的位置，无冗余文字噪声；保留 Semantics 供读屏与测试识别。
class AgentPresenceSpark extends StatefulWidget {
  const AgentPresenceSpark({
    super.key = const ValueKey<String>('agent-presence-spark'),
    this.label = 'Agent 正在响应',
  });

  final String label;

  @override
  State<AgentPresenceSpark> createState() => _AgentPresenceSparkState();
}

class _AgentPresenceSparkState extends State<AgentPresenceSpark>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 900),
  );

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final animate = KbMotion.shouldAnimateAmbient(context);
    if (animate && !_controller.isAnimating) {
      _controller.repeat(reverse: true);
    } else if (!animate && _controller.isAnimating) {
      _controller.stop();
    }
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final animate = KbMotion.shouldAnimateAmbient(context);
    return Semantics(
      label: widget.label,
      liveRegion: true,
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 6),
        child: AnimatedBuilder(
          animation: _controller,
          builder: (context, child) {
            final t = animate
                ? Curves.easeInOut.transform(_controller.value)
                : 0.7;
            final opacity = animate ? (0.42 + 0.58 * t) : 0.85;
            final scale = animate ? (0.9 + 0.16 * t) : 1.0;
            return Opacity(
              opacity: opacity,
              child: Transform.scale(scale: scale, child: child),
            );
          },
          child: CustomPaint(
            size: const Size.square(14),
            painter: _AgentPresenceSparkPainter(kb.accent),
          ),
        ),
      ),
    );
  }
}

class _AgentPresenceSparkPainter extends CustomPainter {
  const _AgentPresenceSparkPainter(this.color);

  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final cx = size.width / 2;
    final cy = size.height / 2;
    final r = size.shortestSide * 0.42;
    final path = Path()
      ..moveTo(cx, cy - r)
      ..quadraticBezierTo(cx, cy, cx + r, cy)
      ..quadraticBezierTo(cx, cy, cx, cy + r)
      ..quadraticBezierTo(cx, cy, cx - r, cy)
      ..quadraticBezierTo(cx, cy, cx, cy - r)
      ..close();
    canvas.drawPath(path, Paint()..color = color);
  }

  @override
  bool shouldRepaint(_AgentPresenceSparkPainter oldDelegate) =>
      oldDelegate.color != color;
}
