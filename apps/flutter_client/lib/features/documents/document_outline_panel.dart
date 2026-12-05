// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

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
      child: Material(
        color: Colors.transparent,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            WindowDragArea(
              child: Container(
                height: kMacTitlebarHeight,
                padding: const EdgeInsets.fromLTRB(16, 0, 10, 0),
                decoration: BoxDecoration(
                  border: Border(
                    bottom: BorderSide(color: kb.hairline, width: 0.5),
                  ),
                ),
                child: Row(
                  children: [
                    Icon(LucideIcons.listTree, size: 15, color: kb.ink2),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        '页面详情',
                        style: kb.uiTextStyle(
                          fontWeight: FontWeight.w600,
                          fontSize: 13.5,
                          color: kb.ink,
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
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 14, 16, 8),
              child: Row(
                children: [
                  Text(
                    '目录',
                    style: kb.uiTextStyle(
                      fontSize: 12.5,
                      fontWeight: FontWeight.w600,
                      color: kb.ink2,
                    ),
                  ),
                  const SizedBox(width: 8),
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 7,
                      vertical: 2,
                    ),
                    decoration: BoxDecoration(
                      color: kb.well,
                      borderRadius: kb.borderRadiusFull,
                    ),
                    child: Text(
                      '${entries.length}',
                      style: kb.tabularTextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w600,
                        color: kb.ink2,
                      ),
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
                      padding: const EdgeInsets.fromLTRB(8, 2, 8, 16),
                      itemCount: entries.length,
                      itemBuilder: (context, index) {
                        final entry = entries[index];
                        return Material(
                          color: Colors.transparent,
                          child: InkWell(
                            borderRadius: kb.borderRadiusRibbon,
                            hoverColor: kb.hover,
                            splashFactory: NoSplash.splashFactory,
                            onTap: () => onOpen(entry.blockId),
                            child: Padding(
                              padding: EdgeInsets.fromLTRB(
                                10 + (entry.level - 1).clamp(0, 3) * 14.0,
                                8,
                                10,
                                8,
                              ),
                              child: Text(
                                entry.title,
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                                style: kb.uiTextStyle(
                                  fontSize: 13.5,
                                  fontWeight: entry.level == 1
                                      ? FontWeight.w500
                                      : FontWeight.w400,
                                  color: entry.level == 1 ? kb.ink : kb.ink2,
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
    );
  }
}
