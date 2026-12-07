// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'document_favorite.dart';
import 'document_tree_move.dart';

/// Native WebView-safe Bottom Sheet for touch document-tree row actions
/// (triggered by the always-visible `···` button or row long-press).
Future<void> showDocumentTreeMobileActionSheet({
  required BuildContext context,
  required DocumentTreeItem item,
  required bool creating,
  required bool moving,
  required VoidCallback onCreateChild,
  required VoidCallback onMove,
  required VoidCallback onCopyLink,
  required VoidCallback onShare,
  required VoidCallback onTrash,
}) async {
  final action = await showKbBottomSheet<_TreeMobileAction>(
    context: context,
    builder: (sheetContext) => _DocumentMobileSheetFrame(
      key: const ValueKey('document-tree-mobile-sheet'),
      title: item.title,
      leadingIcon: item.hasChildren ? LucideIcons.folder : LucideIcons.fileText,
      children: [
        _MobileSheetActionRow(
          icon: LucideIcons.filePlus2,
          label: '新建子页面',
          enabled: !creating,
          onTap: () => Navigator.pop(sheetContext, _TreeMobileAction.create),
        ),
        _MobileSheetActionRow(
          icon: LucideIcons.folderInput,
          label: '移动到…',
          enabled: !moving,
          onTap: () => Navigator.pop(sheetContext, _TreeMobileAction.move),
        ),
        _MobileSheetActionRow(
          icon: LucideIcons.link2,
          label: '复制页面链接',
          onTap: () => Navigator.pop(sheetContext, _TreeMobileAction.copyLink),
        ),
        _MobileSheetActionRow(
          icon: LucideIcons.share2,
          label: '分享链接',
          onTap: () => Navigator.pop(sheetContext, _TreeMobileAction.share),
        ),
        const _MobileSheetDivider(),
        _MobileSheetActionRow(
          icon: LucideIcons.trash2,
          label: '移到回收站',
          danger: true,
          onTap: () => Navigator.pop(sheetContext, _TreeMobileAction.trash),
        ),
      ],
    ),
  );
  switch (action) {
    case _TreeMobileAction.create:
      onCreateChild();
    case _TreeMobileAction.move:
      onMove();
    case _TreeMobileAction.copyLink:
      onCopyLink();
    case _TreeMobileAction.share:
      onShare();
    case _TreeMobileAction.trash:
      onTrash();
    case null:
      break;
  }
}

/// Native Bottom Sheet for the Documents Hub trailing `···` overflow menu
/// (Import Markdown, Import HTML, Trash).
Future<void> showDocumentsHubOverflowSheet({
  required BuildContext context,
  required VoidCallback onImportMarkdown,
  required VoidCallback onImportHtml,
  required VoidCallback onTrash,
}) async {
  final action = await showKbBottomSheet<_HubOverflowAction>(
    context: context,
    builder: (sheetContext) => _DocumentMobileSheetFrame(
      key: const ValueKey('mobile-docs-hub-overflow-sheet'),
      title: '文档工具',
      children: [
        _MobileSheetActionRow(
          icon: LucideIcons.fileUp,
          label: '导入 Markdown',
          onTap: () =>
              Navigator.pop(sheetContext, _HubOverflowAction.importMarkdown),
        ),
        _MobileSheetActionRow(
          icon: LucideIcons.fileCode,
          label: '导入 HTML',
          onTap: () =>
              Navigator.pop(sheetContext, _HubOverflowAction.importHtml),
        ),
        const _MobileSheetDivider(),
        _MobileSheetActionRow(
          icon: LucideIcons.trash2,
          label: '回收站',
          onTap: () => Navigator.pop(sheetContext, _HubOverflowAction.trash),
        ),
      ],
    ),
  );
  switch (action) {
    case _HubOverflowAction.importMarkdown:
      onImportMarkdown();
    case _HubOverflowAction.importHtml:
      onImportHtml();
    case _HubOverflowAction.trash:
      onTrash();
    case null:
      break;
  }
}

/// Native WebView-safe Bottom Sheet for open-document actions inside the slim
/// mobile & wide-foldable `DocumentTopBar`.
///
/// Uses [showKbBottomSheet] (`readingSurfaceSolid`, zero `BackdropFilter`) so
/// it never triggers platform-view flicker over `EditorView`.
Future<void> showDocumentMobileActionsSheet({
  required BuildContext context,
  required String documentTitle,
  required bool outlineOpen,
  required DocumentFavorite favorite,
  required bool canFindReplace,
  required VoidCallback onToggleOutline,
  required VoidCallback onToggleFocusMode,
  required VoidCallback onHistory,
  required VoidCallback onOpenFindReplace,
  required VoidCallback onMove,
  required VoidCallback onCopyPageLink,
  required VoidCallback onExportPage,
  required VoidCallback onExportMarkdown,
  required VoidCallback onAttachments,
  required VoidCallback onBacklinks,
  required VoidCallback? onShareDocument,
  required VoidCallback? onOpenBlog,
  required VoidCallback onTrashCurrent,
}) async {
  final title = documentTitle.isEmpty ? '无标题' : documentTitle;
  final action = await showKbBottomSheet<_DocSheetAction>(
    context: context,
    builder: (sheetContext) => _DocumentMobileSheetFrame(
      key: const ValueKey('document-mobile-actions-sheet'),
      title: title,
      leadingIcon: LucideIcons.fileText,
      scrollable: true,
      children: [
        _MobileSheetActionRow(
          icon: LucideIcons.listTree,
          label: '页面目录',
          trailingText: outlineOpen ? '已打开' : null,
          active: outlineOpen,
          onTap: () => Navigator.pop(sheetContext, _DocSheetAction.outline),
        ),
        ListenableBuilder(
          listenable: favorite,
          builder: (_, _) {
            final isFav = favorite.value == true;
            return _MobileSheetActionRow(
              icon: LucideIcons.star,
              label: isFav ? '取消收藏' : '收藏',
              active: isFav,
              enabled: !favorite.busy,
              onTap: () =>
                  Navigator.pop(sheetContext, _DocSheetAction.favorite),
            );
          },
        ),
        if (onShareDocument != null)
          _MobileSheetActionRow(
            icon: LucideIcons.share2,
            label: '分享链接',
            onTap: () => Navigator.pop(sheetContext, _DocSheetAction.share),
          ),
        _MobileSheetActionRow(
          icon: LucideIcons.history,
          label: '历史版本',
          onTap: () => Navigator.pop(sheetContext, _DocSheetAction.history),
        ),
        _MobileSheetActionRow(
          icon: LucideIcons.search,
          label: '查找与替换',
          enabled: canFindReplace,
          onTap: () => Navigator.pop(sheetContext, _DocSheetAction.find),
        ),
        _MobileSheetActionRow(
          icon: LucideIcons.maximize2,
          label: '专注模式',
          onTap: () => Navigator.pop(sheetContext, _DocSheetAction.focus),
        ),
        const _MobileSheetDivider(),
        _MobileSheetActionRow(
          icon: LucideIcons.folderInput,
          label: '移动页面',
          onTap: () => Navigator.pop(sheetContext, _DocSheetAction.move),
        ),
        _MobileSheetActionRow(
          icon: LucideIcons.link2,
          label: '复制页面链接',
          onTap: () => Navigator.pop(sheetContext, _DocSheetAction.copyLink),
        ),
        _MobileSheetActionRow(
          icon: LucideIcons.download,
          label: '导出此页',
          onTap: () => Navigator.pop(sheetContext, _DocSheetAction.exportPage),
        ),
        _MobileSheetActionRow(
          icon: LucideIcons.fileCode,
          label: '导出 Markdown',
          onTap: () =>
              Navigator.pop(sheetContext, _DocSheetAction.exportMarkdown),
        ),
        _MobileSheetActionRow(
          icon: LucideIcons.paperclip,
          label: '文档附件',
          onTap: () => Navigator.pop(sheetContext, _DocSheetAction.attachments),
        ),
        _MobileSheetActionRow(
          icon: LucideIcons.arrowLeftRight,
          label: '反向链接',
          onTap: () => Navigator.pop(sheetContext, _DocSheetAction.backlinks),
        ),
        if (onOpenBlog != null)
          _MobileSheetActionRow(
            icon: LucideIcons.globe,
            label: '发布到博客',
            onTap: () => Navigator.pop(sheetContext, _DocSheetAction.blog),
          ),
        const _MobileSheetDivider(),
        _MobileSheetActionRow(
          icon: LucideIcons.trash2,
          label: '移到回收站',
          danger: true,
          onTap: () => Navigator.pop(sheetContext, _DocSheetAction.trash),
        ),
      ],
    ),
  );
  switch (action) {
    case _DocSheetAction.outline:
      onToggleOutline();
    case _DocSheetAction.favorite:
      favorite.activate();
    case _DocSheetAction.share:
      onShareDocument?.call();
    case _DocSheetAction.history:
      onHistory();
    case _DocSheetAction.find:
      onOpenFindReplace();
    case _DocSheetAction.focus:
      onToggleFocusMode();
    case _DocSheetAction.move:
      onMove();
    case _DocSheetAction.copyLink:
      onCopyPageLink();
    case _DocSheetAction.exportPage:
      onExportPage();
    case _DocSheetAction.exportMarkdown:
      onExportMarkdown();
    case _DocSheetAction.attachments:
      onAttachments();
    case _DocSheetAction.backlinks:
      onBacklinks();
    case _DocSheetAction.blog:
      onOpenBlog?.call();
    case _DocSheetAction.trash:
      onTrashCurrent();
    case null:
      break;
  }
}

enum _TreeMobileAction { create, move, copyLink, share, trash }

enum _HubOverflowAction { importMarkdown, importHtml, trash }

enum _DocSheetAction {
  outline,
  favorite,
  share,
  history,
  find,
  focus,
  move,
  copyLink,
  exportPage,
  exportMarkdown,
  attachments,
  backlinks,
  blog,
  trash,
}

class _DocumentMobileSheetFrame extends StatelessWidget {
  const _DocumentMobileSheetFrame({
    super.key,
    required this.title,
    required this.children,
    this.leadingIcon,
    this.scrollable = false,
  });

  final String title;
  final IconData? leadingIcon;
  final List<Widget> children;
  final bool scrollable;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final maxHeight = MediaQuery.sizeOf(context).height * 0.82;
    final list = Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: children,
    );
    return SafeArea(
      top: false,
      child: ConstrainedBox(
        constraints: BoxConstraints(maxHeight: maxHeight),
        child: Padding(
          padding: const EdgeInsets.only(bottom: 10),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const KbSheetGrabber(),
              Padding(
                padding: const EdgeInsets.fromLTRB(20, 2, 20, 12),
                child: Row(
                  children: [
                    if (leadingIcon != null) ...[
                      Icon(leadingIcon, size: 18, color: kb.ink2),
                      const SizedBox(width: 10),
                    ],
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
                    ),
                  ],
                ),
              ),
              Divider(height: 0.5, thickness: 0.5, color: kb.hairline),
              if (scrollable)
                Flexible(
                  child: SingleChildScrollView(
                    padding: const EdgeInsets.symmetric(vertical: 4),
                    child: list,
                  ),
                )
              else
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 4),
                  child: list,
                ),
            ],
          ),
        ),
      ),
    );
  }
}

class _MobileSheetActionRow extends StatelessWidget {
  const _MobileSheetActionRow({
    required this.icon,
    required this.label,
    required this.onTap,
    this.trailingText,
    this.active = false,
    this.danger = false,
    this.enabled = true,
  });

  final IconData icon;
  final String label;
  final String? trailingText;
  final bool active;
  final bool danger;
  final bool enabled;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final fg = !enabled
        ? kb.ink3
        : danger
        ? kb.danger
        : kb.ink;
    final iconColor = !enabled
        ? kb.ink3
        : danger
        ? kb.danger
        : active
        ? kb.amber
        : kb.ink2;
    return Material(
      color: Colors.transparent,
      child: InkWell(
        onTap: enabled ? onTap : null,
        splashFactory: NoSplash.splashFactory,
        highlightColor: danger ? kb.dangerTint : kb.hover,
        child: ConstrainedBox(
          constraints: const BoxConstraints(minHeight: 50),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
            child: Row(
              children: [
                Icon(icon, size: 19, color: iconColor),
                const SizedBox(width: 14),
                Expanded(
                  child: Text(
                    label,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: kb.uiTextStyle(
                      fontSize: 15.5,
                      fontWeight: active ? FontWeight.w600 : FontWeight.w400,
                      color: fg,
                    ),
                  ),
                ),
                if (trailingText != null)
                  Text(
                    trailingText!,
                    style: kb.uiTextStyle(fontSize: 13, color: kb.ink2),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _MobileSheetDivider extends StatelessWidget {
  const _MobileSheetDivider();

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 4),
    child: Divider(height: 0.5, thickness: 0.5, color: context.kb.hairline),
  );
}
