// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'document_session.dart';
import 'document_ui_helpers.dart';

/// Overflow popover menu for document actions inside `DocumentTopBar`.
///
/// Uses WebView-safe `kb.readingSurface` (zero `BackdropFilter`) because this
/// popover floats directly above the embedded `EditorView`.
class DocumentMoreMenu extends StatelessWidget {
  const DocumentMoreMenu({
    super.key,
    required this.session,
    required this.controller,
    required this.buttonSize,
    required this.iconSize,
    required this.canFindReplace,
    this.hideDesktopShortcuts = false,
    this.onToggleOutline,
    required this.onHistory,
    required this.onExportPage,
    required this.onExportMarkdown,
    required this.onMove,
    required this.onCopyPageLink,
    required this.onOpenFindReplace,
    required this.onShowShortcuts,
    required this.onAttachments,
    required this.onBacklinks,
    this.onShareDocument,
    required this.onOpenBlog,
    required this.onTrashCurrent,
  });

  final DocumentSession session;
  final ShadPopoverController controller;
  final double buttonSize;
  final double iconSize;
  final bool canFindReplace;
  final bool hideDesktopShortcuts;
  final VoidCallback? onToggleOutline;
  final VoidCallback onHistory;
  final VoidCallback onExportPage;
  final VoidCallback onExportMarkdown;
  final VoidCallback onMove;
  final VoidCallback onCopyPageLink;
  final VoidCallback onOpenFindReplace;
  final VoidCallback onShowShortcuts;
  final VoidCallback onAttachments;
  final VoidCallback onBacklinks;
  final VoidCallback? onShareDocument;
  final VoidCallback? onOpenBlog;
  final VoidCallback onTrashCurrent;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    void runAction(VoidCallback action) {
      controller.hide();
      action();
    }

    return ShadPopover(
      controller: controller,
      effects: KbMotion.overlayInEffects(context),
      reverseDuration: KbMotion.overlayOf(context),
      padding: const EdgeInsets.all(8),
      popover: (_) => SizedBox(
        width: 224,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (onToggleOutline != null)
              DocumentMenuItem(
                icon: LucideIcons.listTree,
                label: '页面目录',
                onPressed: () => runAction(onToggleOutline!),
              ),
            DocumentMenuItem(
              icon: LucideIcons.history,
              label: '历史版本',
              onPressed: () => runAction(onHistory),
            ),
            DocumentMenuItem(
              icon: LucideIcons.download,
              label: '导出此页',
              onPressed: () => runAction(onExportPage),
            ),
            DocumentMenuItem(
              icon: LucideIcons.fileCode,
              label: '导出 Markdown',
              onPressed: () => runAction(onExportMarkdown),
            ),
            DocumentMenuItem(
              icon: LucideIcons.folderInput,
              label: '移动页面',
              onPressed: () => runAction(onMove),
            ),
            DocumentMenuItem(
              icon: LucideIcons.link2,
              label: '复制页面链接',
              onPressed: () => runAction(onCopyPageLink),
            ),
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 5),
              child: Divider(height: 0.5, thickness: 0.5, color: kb.hairline),
            ),
            DocumentMenuItem(
              icon: LucideIcons.search,
              label: '查找与替换',
              shortcut: hideDesktopShortcuts ? null : '⌘F',
              enabled: canFindReplace,
              onPressed: () => runAction(onOpenFindReplace),
            ),
            if (!hideDesktopShortcuts)
              DocumentMenuItem(
                icon: LucideIcons.keyboard,
                label: '键盘快捷键',
                enabled: !session.composing,
                onPressed: () => runAction(onShowShortcuts),
              ),
            DocumentMenuItem(
              icon: LucideIcons.paperclip,
              label: '文档附件',
              onPressed: () => runAction(onAttachments),
            ),
            DocumentMenuItem(
              icon: LucideIcons.arrowLeftRight,
              label: '反向链接',
              onPressed: () => runAction(onBacklinks),
            ),
            if (onShareDocument != null)
              DocumentMenuItem(
                icon: LucideIcons.share2,
                label: '分享链接',
                onPressed: () => runAction(onShareDocument!),
              ),
            if (onOpenBlog != null)
              DocumentMenuItem(
                icon: LucideIcons.globe,
                label: '发布到博客',
                onPressed: () => runAction(onOpenBlog!),
              ),
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 5),
              child: Divider(height: 0.5, thickness: 0.5, color: kb.hairline),
            ),
            DocumentMenuItem(
              icon: LucideIcons.trash2,
              label: '移到回收站',
              danger: true,
              onPressed: () => runAction(onTrashCurrent),
            ),
          ],
        ),
      ),
      child: KbGlassCircleButton(
        tooltip: '更多操作',
        icon: LucideIcons.ellipsis,
        size: buttonSize,
        iconSize: iconSize,
        onPressed: controller.toggle,
      ),
    );
  }
}
