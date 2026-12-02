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
    this.document = false,
    this.capture = false,
    this.organize,
    this.organizing = false,
  });
  final ValueChanged<String> fill;
  final bool document, capture, organizing, showHeading;
  final VoidCallback? organize;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final suggestions = [
      if (capture && organize != null)
        (
          label: '按卡片生成文章',
          icon: LucideIcons.inbox,
          select: organizing ? null : organize,
        )
      else if (document)
        (
          label: '概括这篇文章',
          icon: LucideIcons.fileText,
          select: () => fill('请概括这篇文章的主要观点。'),
        )
      else
        (
          label: '整理收集箱',
          icon: LucideIcons.inbox,
          select: () => fill('请整理最近的收集条目，并列出建议归档的主题。'),
        ),
      (
        label: '检索知识库',
        icon: LucideIcons.search,
        select: () => fill('请在知识库查找与以下问题相关的依据：'),
      ),
      (
        label: '起草笔记',
        icon: LucideIcons.filePenLine,
        select: () => fill('请结合我的知识库，起草一篇结构清晰的主题笔记：'),
      ),
    ];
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
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
            if (showHeading) const SizedBox(height: 16),
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 16),
              child: Row(
                spacing: 8,
                children: [
                  for (final item in suggestions)
                    ActionChip(
                      avatar: Icon(item.icon, size: 14, color: kb.fgMuted),
                      label: Text(
                        item.label,
                        style: kb.uiTextStyle(fontSize: 13),
                      ),
                      backgroundColor: kb.surface,
                      shape: const StadiumBorder(),
                      side: BorderSide(color: kb.line),
                      onPressed: item.select,
                    ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
