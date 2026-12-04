// Shares Flutter Material primitives with document dialogs.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import 'document_ui_helpers.dart';

/// Shows the backlinks dialog for [documentId] and navigates to a linking
/// page when tapped.
Future<void> showDocumentBacklinksDialog({
  required BuildContext context,
  required ApiClient api,
  required String documentId,
  required bool Function() isScopeCurrent,
  required ValueChanged<String> onOpenDocument,
}) {
  return showDocumentListDialog<void>(
    context: context,
    title: '反向链接',
    listLabel: '反向链接',
    load: () async {
      if (!isScopeCurrent()) {
        throw StateError('当前页面已变化。');
      }
      final links =
          await api.get('/api/v1/documents/$documentId/backlinks') as List;
      if (!isScopeCurrent()) {
        throw StateError('当前页面已变化。');
      }
      return links;
    },
    builder: (context, links) {
      final kb = context.kb;
      return DocumentDialogFrame(
        title: '反向链接',
        subtitle: links.isEmpty ? null : '共 ${links.length} 篇页面引用了此页',
        width: 480,
        height: 380,
        body: links.isEmpty
            ? const KbEmptyState(
                icon: LucideIcons.arrowLeftRight,
                title: '暂无反向链接',
                description: '其他页面引用此文档后，会显示在这里。',
              )
            : ListView.separated(
                padding: const EdgeInsets.all(12),
                itemCount: links.length,
                separatorBuilder: (_, _) => const SizedBox(height: 6),
                itemBuilder: (context, index) {
                  final item = links[index] as Map;
                  return Material(
                    color: kb.surface,
                    borderRadius: kb.borderRadiusCard,
                    child: Container(
                      decoration: BoxDecoration(
                        borderRadius: kb.borderRadiusCard,
                        boxShadow: kb.shadowCard,
                      ),
                      child: InkWell(
                        borderRadius: kb.borderRadiusCard,
                        hoverColor: kb.hover,
                        splashFactory: NoSplash.splashFactory,
                        onTap: () {
                          Navigator.pop(context);
                          onOpenDocument(item['sourceDocumentId'] as String);
                        },
                        child: Padding(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 12,
                            vertical: 10,
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                children: [
                                  Icon(
                                    LucideIcons.fileText,
                                    size: 14,
                                    color: kb.fgMuted,
                                  ),
                                  const SizedBox(width: 7),
                                  Expanded(
                                    child: Text(
                                      '${item['sourceTitle'] ?? '无标题'}',
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: kb.uiTextStyle(
                                        fontSize: 13,
                                        fontWeight: FontWeight.w500,
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                              if ('${item['sourceExcerpt'] ?? ''}'
                                  .isNotEmpty) ...[
                                const SizedBox(height: 4),
                                Text(
                                  '${item['sourceExcerpt']}',
                                  maxLines: 2,
                                  overflow: TextOverflow.ellipsis,
                                  style: kb.uiTextStyle(
                                    fontSize: 12,
                                    color: kb.fgMuted,
                                  ),
                                ),
                              ],
                            ],
                          ),
                        ),
                      ),
                    ),
                  );
                },
              ),
        actions: [
          ShadButton.outline(
            onPressed: () => Navigator.pop(context),
            child: const Text('关闭'),
          ),
        ],
      );
    },
  );
}
