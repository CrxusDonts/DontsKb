// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../platform/window_chrome.dart';
import '../../ui/core/ui_core.dart';
import 'document_outline.dart';
import 'document_ui_helpers.dart';

class DocumentOutlinePanel extends StatelessWidget {
  const DocumentOutlinePanel({
    super.key,
    required this.content,
    required this.onOpen,
    required this.onClose,
  });
  final Map<String, dynamic> content;
  final ValueChanged<String> onOpen;
  final VoidCallback onClose;

  @override
  Widget build(BuildContext context) {
    final entries = deriveDocumentOutline(content);
    final kb = context.kb;
    return ensureKbShadTheme(
      context,
      child: ColoredBox(
        color: kb.paper,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            WindowDragArea(
              child: Container(
                height: kMacTitlebarHeight,
                padding: const EdgeInsets.fromLTRB(12, 0, 12, 0),
                decoration: BoxDecoration(
                  color: kb.paper,
                  border: Border(
                    bottom: BorderSide(color: kb.line.withValues(alpha: 0.55)),
                  ),
                ),
                child: Row(
                  children: [
                    Icon(LucideIcons.listTree, size: 15, color: kb.fgMuted),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        '页面详情',
                        style: kb.uiTextStyle(
                          fontWeight: FontWeight.w600,
                          fontSize: 13.5,
                        ),
                      ),
                    ),
                    DocumentIconButton(
                      onPressed: onClose,
                      icon: LucideIcons.x,
                      tooltip: '收起页面详情',
                    ),
                  ],
                ),
              ),
            ),
            Expanded(
              child: Padding(
                padding: EdgeInsets.fromLTRB(
                  isCompactViewport(context) ? 16 : 4,
                  14,
                  16,
                  16,
                ),
                child: Container(
                  clipBehavior: Clip.antiAlias,
                  decoration: BoxDecoration(
                    color: kb.surface,
                    borderRadius: kb.borderRadiusCard,
                    boxShadow: kb.shadowCard,
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Padding(
                        padding: const EdgeInsets.fromLTRB(16, 14, 16, 10),
                        child: Row(
                          children: [
                            Text(
                              '目录',
                              style: kb.uiTextStyle(
                                fontSize: 12.5,
                                fontWeight: FontWeight.w600,
                                color: kb.fg,
                              ),
                            ),
                            const SizedBox(width: 8),
                            KbStatusPill(
                              label: '${entries.length}',
                              tone: KbStatusTone.neutral,
                              padding: const EdgeInsets.symmetric(
                                horizontal: 6,
                                vertical: 1.5,
                              ),
                            ),
                          ],
                        ),
                      ),
                      Expanded(
                        child: entries.isEmpty
                            ? const KbEmptyState(
                                icon: LucideIcons.heading,
                                title: '暂无目录',
                                description: '添加标题后将在这里显示目录。',
                                padding: EdgeInsets.all(20),
                              )
                            : ListView.builder(
                                padding: const EdgeInsets.fromLTRB(8, 0, 8, 14),
                                itemCount: entries.length,
                                itemBuilder: (context, index) {
                                  final entry = entries[index];
                                  return Material(
                                    color: Colors.transparent,
                                    child: InkWell(
                                      borderRadius: kb.borderRadiusMenuItem,
                                      hoverColor: kb.hover,
                                      splashFactory: NoSplash.splashFactory,
                                      onTap: () => onOpen(entry.blockId),
                                      child: Padding(
                                        padding: EdgeInsets.fromLTRB(
                                          10 +
                                              (entry.level - 1).clamp(0, 3) *
                                                  14.0,
                                          7,
                                          10,
                                          7,
                                        ),
                                        child: Text(
                                          entry.title,
                                          maxLines: 2,
                                          overflow: TextOverflow.ellipsis,
                                          style: kb.uiTextStyle(
                                            fontSize: 13,
                                            fontWeight: entry.level == 1
                                                ? FontWeight.w500
                                                : FontWeight.w400,
                                            color: entry.level == 1
                                                ? kb.fg
                                                : kb.fgMuted,
                                          ),
                                        ),
                                      ),
                                    ),
                                  );
                                },
                              ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
