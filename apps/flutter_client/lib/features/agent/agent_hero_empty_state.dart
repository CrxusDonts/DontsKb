// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';

/// Centered Warm Editorial Hero empty state for the standalone Agent page.
class AgentHeroEmptyState extends StatelessWidget {
  const AgentHeroEmptyState({
    super.key,
    this.composer,
    this.onFillSuggestion,
    this.onOrganizeCapture,
    this.loadingCaptureSource = false,
  });

  final Widget? composer;
  final ValueChanged<String>? onFillSuggestion;
  final VoidCallback? onOrganizeCapture;
  final bool loadingCaptureSource;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final header = ConstrainedBox(
      constraints: const BoxConstraints(maxWidth: 740),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          Container(
            width: 40,
            height: 40,
            decoration: BoxDecoration(
              color: kb.accentSoft,
              borderRadius: kb.borderRadiusDialog,
            ),
            alignment: Alignment.center,
            child: Icon(LucideIcons.sparkles, size: 18, color: kb.accent),
          ),
          const SizedBox(height: 14),
          Text(
            '今天想完成什么？',
            textAlign: TextAlign.center,
            style: kb.serifTextStyle(
              fontSize: 30,
              fontWeight: FontWeight.w600,
              height: 1.24,
              letterSpacing: -0.35,
              color: kb.fg,
            ),
          ),
          const SizedBox(height: 6),
          Text(
            '直接输入问题或引用知识库页面，所有正式修改都将先交由你确认。',
            textAlign: TextAlign.center,
            style: kb.uiTextStyle(fontSize: 13, height: 1.5, color: kb.fgMuted),
          ),
        ],
      ),
    );
    if (composer == null) {
      return header;
    }
    return LayoutBuilder(
      builder: (context, constraints) {
        return SingleChildScrollView(
          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 24),
          child: ConstrainedBox(
            constraints: BoxConstraints(
              minHeight: (constraints.maxHeight - 48).clamp(
                0.0,
                double.infinity,
              ),
            ),
            child: Center(
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 740),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: <Widget>[
                    header,
                    const SizedBox(height: 22),
                    composer!,
                    if (onFillSuggestion != null) ...<Widget>[
                      const SizedBox(height: 14),
                      AgentHeroStarterPills(
                        onFillSuggestion: onFillSuggestion!,
                        onOrganizeCapture: onOrganizeCapture,
                        loadingCaptureSource: loadingCaptureSource,
                      ),
                    ],
                  ],
                ),
              ),
            ),
          ),
        );
      },
    );
  }
}

/// Starter suggestion pills and shortcut hint rendered below the Hero composer.
class AgentHeroStarterPills extends StatelessWidget {
  const AgentHeroStarterPills({
    super.key,
    required this.onFillSuggestion,
    this.onOrganizeCapture,
    this.loadingCaptureSource = false,
  });

  final ValueChanged<String> onFillSuggestion;
  final VoidCallback? onOrganizeCapture;
  final bool loadingCaptureSource;

  static const _suggestions = <({IconData icon, String title, String prompt})>[
    (
      icon: LucideIcons.filePenLine,
      title: '梳理一篇主题笔记',
      prompt: '请结合我的知识库相关页面，帮我梳理一篇结构清晰的主题笔记大纲：',
    ),
    (
      icon: LucideIcons.inbox,
      title: '整理最近收集',
      prompt: '请帮我查看最近的收集箱内容，归类提炼核心要点并给出整理建议。',
    ),
    (
      icon: LucideIcons.search,
      title: '调研并形成草稿',
      prompt: '请帮我围绕以下主题检索资料、对比关键结论，并起草一篇可供审阅的文章：',
    ),
    (
      icon: LucideIcons.sparkles,
      title: '润色与结构优化',
      prompt: '请帮我审阅下面这段内容，指出结构问题并给出精炼流畅的改写建议：',
    ),
  ];

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return ConstrainedBox(
      constraints: const BoxConstraints(maxWidth: 740),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          Wrap(
            alignment: WrapAlignment.center,
            spacing: 8,
            runSpacing: 8,
            children: <Widget>[
              for (final item in _suggestions)
                _StarterPill(
                  icon: item.icon,
                  label: item.title,
                  onTap: () => onFillSuggestion(item.prompt),
                ),
              if (onOrganizeCapture != null)
                _StarterPill(
                  icon: LucideIcons.fileText,
                  label: '按卡片生成文章',
                  accent: true,
                  onTap: loadingCaptureSource ? null : onOrganizeCapture,
                ),
            ],
          ),
          const SizedBox(height: 16),
          Text(
            '输入 @ 引用页面或收集 · 输入 / 调用技能 · 支持拖入文章与本地文件',
            textAlign: TextAlign.center,
            style: kb.uiTextStyle(fontSize: 11.5, color: kb.fgFaint),
          ),
        ],
      ),
    );
  }
}

class _StarterPill extends StatefulWidget {
  const _StarterPill({
    required this.icon,
    required this.label,
    required this.onTap,
    this.accent = false,
  });

  final IconData icon;
  final String label;
  final VoidCallback? onTap;
  final bool accent;

  @override
  State<_StarterPill> createState() => _StarterPillState();
}

class _StarterPillState extends State<_StarterPill> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final enabled = widget.onTap != null;
    final bg = widget.accent
        ? (_hovered ? kb.accentSoft : kb.accentSoft.withValues(alpha: 0.72))
        : (_hovered ? kb.surface : kb.subtle.withValues(alpha: 0.72));
    final iconColor = !enabled
        ? kb.fgFaint
        : widget.accent
        ? kb.accent
        : _hovered
        ? kb.fg
        : kb.fgMuted;
    final textColor = !enabled
        ? kb.fgFaint
        : widget.accent
        ? kb.accentFg
        : kb.fg;

    return MouseRegion(
      cursor: enabled ? SystemMouseCursors.click : SystemMouseCursors.basic,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: widget.onTap,
        child: AnimatedContainer(
          duration: KbMotion.fastOf(context),
          curve: KbMotion.curve,
          padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 7.5),
          decoration: BoxDecoration(
            color: bg,
            borderRadius: BorderRadius.circular(999),
            boxShadow: _hovered ? kb.shadowCard : null,
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Icon(widget.icon, size: 13.5, color: iconColor),
              const SizedBox(width: 6),
              Flexible(
                child: Text(
                  widget.label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: kb.uiTextStyle(
                    fontSize: 12.5,
                    fontWeight: FontWeight.w500,
                    color: textColor,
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
