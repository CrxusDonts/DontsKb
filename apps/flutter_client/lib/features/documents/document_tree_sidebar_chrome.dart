// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'document_tree_move.dart';
import 'document_ui_helpers.dart';

class DocumentTreeSidebarHeader extends StatelessWidget {
  const DocumentTreeSidebarHeader({
    super.key,
    required this.useUnifiedHeader,
    required this.searchController,
    required this.creating,
    required this.onSearchSubmitted,
    required this.onCreateRoot,
    required this.onImportMarkdown,
    required this.onImportHtml,
    required this.onTrash,
    this.onShowAllDocuments,
  });

  final bool useUnifiedHeader;
  final TextEditingController searchController;
  final bool creating;
  final VoidCallback onSearchSubmitted;
  final VoidCallback onCreateRoot;
  final VoidCallback onImportMarkdown;
  final VoidCallback onImportHtml;
  final VoidCallback onTrash;
  final VoidCallback? onShowAllDocuments;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(10, 6, 8, 6),
          child: Row(
            children: [
              Expanded(
                child: useUnifiedHeader
                    ? Padding(
                        padding: const EdgeInsets.only(left: 6),
                        child: Text(
                          '页面',
                          style: kb.uiTextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w600,
                            color: kb.ink2,
                          ),
                        ),
                      )
                    : Container(
                        height: 32,
                        decoration: BoxDecoration(
                          color: kb.well,
                          borderRadius: kb.borderRadiusFull,
                        ),
                        padding: const EdgeInsets.symmetric(horizontal: 10),
                        child: Row(
                          children: [
                            Icon(
                              LucideIcons.search,
                              size: 13.5,
                              color: kb.ink2,
                            ),
                            const SizedBox(width: 6),
                            Expanded(
                              child: TextField(
                                controller: searchController,
                                decoration: InputDecoration(
                                  hintText: '搜索文档',
                                  hintStyle: kb.uiTextStyle(
                                    fontSize: 12.5,
                                    color: kb.ink3,
                                  ),
                                  isDense: true,
                                  filled: false,
                                  border: InputBorder.none,
                                  enabledBorder: InputBorder.none,
                                  focusedBorder: InputBorder.none,
                                  contentPadding: EdgeInsets.zero,
                                ),
                                style: kb.uiTextStyle(
                                  fontSize: 12.5,
                                  color: kb.ink,
                                ),
                                onSubmitted: (_) => onSearchSubmitted(),
                              ),
                            ),
                          ],
                        ),
                      ),
              ),
              if (onShowAllDocuments != null)
                ShadButton.ghost(
                  size: ShadButtonSize.sm,
                  padding: const EdgeInsets.symmetric(horizontal: 8),
                  onPressed: onShowAllDocuments,
                  child: Text(
                    '全部',
                    style: kb.uiTextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w500,
                      color: kb.ink2,
                    ),
                  ),
                ),
              PopupMenuButton<String>(
                tooltip: '文档操作',
                padding: EdgeInsets.zero,
                constraints: const BoxConstraints.tightFor(
                  width: 28,
                  height: 28,
                ),
                icon: Icon(LucideIcons.ellipsis, size: 15, color: kb.ink2),
                onSelected: (value) {
                  if (value == 'import') onImportMarkdown();
                  if (value == 'importHtml') onImportHtml();
                  if (value == 'trash') onTrash();
                },
                itemBuilder: (menuContext) => [
                  kbPopupMenuItem<String>(
                    menuContext,
                    value: 'import',
                    icon: LucideIcons.fileUp,
                    label: '导入 Markdown',
                    height: 34,
                  ),
                  kbPopupMenuItem<String>(
                    menuContext,
                    value: 'importHtml',
                    icon: LucideIcons.code,
                    label: '导入 HTML',
                    height: 34,
                  ),
                  kbPopupMenuItem<String>(
                    menuContext,
                    value: 'trash',
                    icon: LucideIcons.trash2,
                    label: '回收站',
                    height: 34,
                  ),
                ],
              ),
              DocumentIconButton(
                onPressed: creating ? null : onCreateRoot,
                busy: creating,
                icon: LucideIcons.plus,
                size: 28,
                iconSize: 15,
                tooltip: creating ? '正在新建页面' : '新建文档',
              ),
            ],
          ),
        ),
        if (!useUnifiedHeader)
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 4, 12, 5),
            child: Align(
              alignment: Alignment.centerLeft,
              child: Text(
                '页面',
                style: kb.uiTextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.w500,
                  color: kb.fgMuted,
                ),
              ),
            ),
          ),
      ],
    );
  }
}

class DocumentTreeRootDropZone extends StatelessWidget {
  const DocumentTreeRootDropZone({
    super.key,
    required this.canDrop,
    required this.onDrop,
  });

  final bool Function(TreeDropIntent intent) canDrop;
  final ValueChanged<TreeDropIntent> onDrop;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return DragTarget<String>(
      onWillAcceptWithDetails: (details) => canDrop(
        TreeDropIntent(documentId: details.data, kind: TreeDropKind.root),
      ),
      onAcceptWithDetails: (details) => onDrop(
        TreeDropIntent(documentId: details.data, kind: TreeDropKind.root),
      ),
      builder: (context, candidates, rejected) {
        final active = candidates.isNotEmpty;
        return Container(
          margin: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
          decoration: BoxDecoration(
            borderRadius: kb.borderRadiusFull,
            color: active ? kb.well : kb.readingSurface,
            border: Border.all(
              color: active ? kb.amber : kb.rimFlat,
              width: active ? 1.5 : 0.5,
            ),
            boxShadow: kb.shadowGlass,
          ),
          child: Row(
            children: [
              Icon(
                LucideIcons.folderUp,
                size: 14,
                color: active ? kb.amber : kb.ink2,
              ),
              const SizedBox(width: 8),
              Text(
                '移到根目录',
                style: kb.uiTextStyle(
                  fontSize: 12.5,
                  fontWeight: active ? FontWeight.w600 : FontWeight.w400,
                  color: active ? kb.ink : kb.ink2,
                ),
              ),
            ],
          ),
        );
      },
    );
  }
}
