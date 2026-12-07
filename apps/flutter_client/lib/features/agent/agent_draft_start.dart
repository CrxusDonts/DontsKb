// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';

/// The blank conversation and its optional context-specific suggestions.
class AgentDraftStart extends StatelessWidget {
  const AgentDraftStart({
    super.key,
    required this.fill,
    this.showHeading = true,
    this.centered = true,
    this.padding = const EdgeInsets.symmetric(horizontal: 16),
    this.document = false,
    this.capture = false,
    this.organize,
    this.organizing = false,
  });
  final ValueChanged<String> fill;
  final bool document, capture, organizing, showHeading, centered;
  final EdgeInsetsGeometry padding;
  final VoidCallback? organize;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final suggestions = <({
      String label,
      IconData icon,
      VoidCallback? select,
      bool highlighted,
    })>[
      if (capture && organize != null)
        (
          label: '按卡片生成文章',
          icon: LucideIcons.inbox,
          select: organizing ? null : organize,
          highlighted: true,
        )
      else if (document)
        (
          label: '概括这篇文章',
          icon: LucideIcons.fileText,
          select: () => fill('请概括这篇文章的主要观点。'),
          highlighted: true,
        )
      else ...<({
        String label,
        IconData icon,
        VoidCallback? select,
        bool highlighted,
      })>[
        (
          label: '记成收集卡片',
          icon: LucideIcons.sparkles,
          select: () => fill('请帮我把下面内容整理并保存为一条收集卡片：'),
          highlighted: true,
        ),
        (
          label: '整理收集箱',
          icon: LucideIcons.inbox,
          select: () => fill('请整理最近的收集条目，并列出建议归档的主题。'),
          highlighted: false,
        ),
      ],
      (
        label: '检索知识库',
        icon: LucideIcons.search,
        select: () => fill('请在知识库查找与以下问题相关的依据：'),
        highlighted: false,
      ),
      (
        label: '起草笔记',
        icon: LucideIcons.filePenLine,
        select: () => fill('请结合我的知识库，起草一篇结构清晰的主题笔记：'),
        highlighted: false,
      ),
    ];
    final chips = SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      padding: padding,
      child: Row(
        spacing: 8,
        children: [
          for (final item in suggestions)
            item.highlighted
                ? DecoratedBox(
                    decoration: BoxDecoration(
                      color: kb.glow.withValues(alpha: 0.22),
                      borderRadius: kb.borderRadiusFull,
                      border: Border.all(
                        color: kb.amber.withValues(alpha: 0.35),
                        width: 0.5,
                      ),
                    ),
                    child: Material(
                      color: Colors.transparent,
                      child: InkWell(
                        borderRadius: kb.borderRadiusFull,
                        onTap: item.select,
                        child: Padding(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 14,
                            vertical: 8,
                          ),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: <Widget>[
                              Icon(item.icon, size: 14, color: kb.amber),
                              const SizedBox(width: 7),
                              Text(
                                item.label,
                                style: kb.uiTextStyle(
                                  fontSize: 13,
                                  fontWeight: FontWeight.w600,
                                  color: kb.ink,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                  )
                : KbGlassCapsule(
                    material: KbGlassMaterial.glass,
                    enableBlur: false,
                    child: InkWell(
                      borderRadius: kb.borderRadiusFull,
                      onTap: item.select,
                      child: Padding(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 14,
                          vertical: 8,
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: <Widget>[
                            Icon(item.icon, size: 14, color: kb.ink2),
                            const SizedBox(width: 7),
                            Text(
                              item.label,
                              style: kb.uiTextStyle(
                                fontSize: 13,
                                fontWeight: FontWeight.w500,
                                color: kb.ink,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
        ],
      ),
    );
    if (!centered && !showHeading) return chips;
    return Center(
      child: SingleChildScrollView(
        padding: EdgeInsets.symmetric(vertical: showHeading ? 24 : 0),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (showHeading)
              Semantics(
                header: true,
                child: Text(
                  '新对话',
                  style: kb.uiTextStyle(
                    fontSize: 28,
                    fontWeight: FontWeight.w700,
                    height: 1.2,
                    color: kb.ink,
                  ),
                ),
              ),
            if (showHeading) const SizedBox(height: 16),
            chips,
          ],
        ),
      ),
    );
  }
}
