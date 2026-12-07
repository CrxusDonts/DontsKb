// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'document_favorite.dart';
import 'document_save_status_indicator.dart';
import 'document_session.dart';
import 'document_tree_mobile_sheet.dart';

/// Slim 48dp touch-first document top bar for both single-pane mobile
/// (`< 720dp`: `[←]` · title + save status · `[✨]` · `[···]`) and wide-foldable
/// split-pane (`>= 720dp` touch: `[panelLeft]` · title + save status ·
/// `[✨ 问 Agent]` · `[···]`).
///
/// The `[···]` button opens a WebView-safe Bottom Sheet (`readingSurfaceSolid`,
/// zero `BackdropFilter`) so it never flickers above `EditorView`.
class DocumentMobileTopBar extends StatelessWidget {
  const DocumentMobileTopBar({
    super.key,
    required this.session,
    required this.outlineOpen,
    required this.favorite,
    required this.canFindReplace,
    required this.foldableWide,
    required this.treePaneOpen,
    required this.onToggleFocusMode,
    required this.onToggleOutline,
    required this.onResolveConflict,
    required this.onOpenAgent,
    required this.onHistory,
    required this.onExportPage,
    required this.onExportMarkdown,
    required this.onMove,
    required this.onCopyPageLink,
    required this.onOpenFindReplace,
    required this.onAttachments,
    required this.onBacklinks,
    required this.onTrashCurrent,
    this.onBack,
    this.onToggleTreePane,
    this.onShareDocument,
    this.onOpenBlog,
  });

  final DocumentSession session;
  final bool outlineOpen;
  final DocumentFavorite favorite;
  final bool canFindReplace;
  final bool foldableWide;
  final bool treePaneOpen;
  final ValueChanged<bool> onToggleFocusMode;
  final VoidCallback onToggleOutline;
  final VoidCallback onResolveConflict;
  final VoidCallback onOpenAgent;
  final VoidCallback onHistory;
  final VoidCallback onExportPage;
  final VoidCallback onExportMarkdown;
  final VoidCallback onMove;
  final VoidCallback onCopyPageLink;
  final VoidCallback onOpenFindReplace;
  final VoidCallback onAttachments;
  final VoidCallback onBacklinks;
  final VoidCallback onTrashCurrent;
  final VoidCallback? onBack;
  final VoidCallback? onToggleTreePane;
  final VoidCallback? onShareDocument;
  final VoidCallback? onOpenBlog;

  void _openActionsSheet(BuildContext context) {
    showDocumentMobileActionsSheet(
      context: context,
      documentTitle: session.current.title,
      outlineOpen: outlineOpen,
      favorite: favorite,
      canFindReplace: canFindReplace,
      onToggleOutline: onToggleOutline,
      onToggleFocusMode: () => onToggleFocusMode(true),
      onHistory: onHistory,
      onOpenFindReplace: onOpenFindReplace,
      onMove: onMove,
      onCopyPageLink: onCopyPageLink,
      onExportPage: onExportPage,
      onExportMarkdown: onExportMarkdown,
      onAttachments: onAttachments,
      onBacklinks: onBacklinks,
      onShareDocument: onShareDocument,
      onOpenBlog: onOpenBlog,
      onTrashCurrent: onTrashCurrent,
    );
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final title = session.current.title.isEmpty
        ? '无标题'
        : session.current.title;

    return Container(
      key: ValueKey(
        foldableWide ? 'foldable-document-top-bar' : 'mobile-document-top-bar',
      ),
      height: 48,
      padding: EdgeInsets.symmetric(horizontal: foldableWide ? 8 : 6),
      color: Colors.transparent,
      child: Row(
        children: [
          if (foldableWide && onToggleTreePane != null)
            _TouchTopBarIcon(
              key: const ValueKey('foldable-toggle-tree-pane'),
              tooltip: treePaneOpen ? '收起文档目录' : '展开文档目录',
              icon: LucideIcons.panelLeft,
              selected: treePaneOpen,
              onTap: onToggleTreePane!,
            )
          else if (!foldableWide)
            _TouchTopBarIcon(
              key: const ValueKey('mobile-document-back-button'),
              tooltip: '返回文档列表',
              icon: LucideIcons.arrowLeft,
              onTap: onBack ?? () => Navigator.maybePop(context),
            ),
          const SizedBox(width: 4),
          Expanded(
            child: Row(
              children: [
                Flexible(
                  child: Text(
                    title,
                    key: const ValueKey('document-breadcrumb-title'),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: kb.uiTextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w600,
                      color: kb.ink,
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                DocumentSaveStatusIndicator(
                  session: session,
                  compact: !foldableWide,
                  onResolveConflict: onResolveConflict,
                ),
              ],
            ),
          ),
          const SizedBox(width: 4),
          if (foldableWide)
            _FoldableAgentPill(
              key: const ValueKey('foldable-document-ask-agent'),
              onTap: onOpenAgent,
            )
          else
            _TouchTopBarIcon(
              key: const ValueKey('mobile-document-ask-agent'),
              tooltip: '问 Agent',
              icon: LucideIcons.sparkles,
              iconColor: kb.amber,
              onTap: onOpenAgent,
            ),
          _TouchTopBarIcon(
            key: ValueKey(
              foldableWide
                  ? 'foldable-document-more-button'
                  : 'mobile-document-more-button',
            ),
            tooltip: '更多操作',
            icon: LucideIcons.ellipsis,
            onTap: () => _openActionsSheet(context),
          ),
        ],
      ),
    );
  }
}

class _TouchTopBarIcon extends StatelessWidget {
  const _TouchTopBarIcon({
    super.key,
    required this.tooltip,
    required this.icon,
    required this.onTap,
    this.selected = false,
    this.iconColor,
  });

  final String tooltip;
  final IconData icon;
  final VoidCallback onTap;
  final bool selected;
  final Color? iconColor;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return SizedBox(
      width: 44,
      height: 44,
      child: Tooltip(
        message: tooltip,
        child: Semantics(
          button: true,
          selected: selected,
          label: tooltip,
          child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTap: onTap,
            child: Center(
              child: Icon(
                icon,
                size: 19,
                color: iconColor ?? (selected ? kb.amber : kb.ink),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _FoldableAgentPill extends StatelessWidget {
  const _FoldableAgentPill({super.key, required this.onTap});

  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Tooltip(
      message: '问 Agent',
      child: Semantics(
        button: true,
        label: '问 Agent',
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 4),
            child: Container(
              height: 36,
              padding: const EdgeInsets.symmetric(horizontal: 12),
              decoration: BoxDecoration(
                color: kb.well,
                borderRadius: kb.borderRadiusFull,
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(LucideIcons.sparkles, size: 15, color: kb.amber),
                  const SizedBox(width: 6),
                  Text(
                    '问 Agent',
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
      ),
    );
  }
}
