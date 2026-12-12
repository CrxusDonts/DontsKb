import 'dart:async';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../data/api_client.dart';
import '../../ui/core/ui_core.dart';
import 'all_documents_view.dart';
import 'document_touch_tree_list.dart';
import 'document_tree_controller.dart';
import 'document_tree_mobile_sheet.dart';
import 'document_tree_move.dart';

enum MobileDocumentsTab { tree, recent, all }

/// Full-screen Mobile Documents Hub rendered on `< 720dp` viewports when no
/// document is open (`documentId == null`), replacing desktop `WorkspaceHome`.
class MobileDocumentsHub extends StatefulWidget {
  const MobileDocumentsHub({
    super.key,
    required this.api,
    required this.tree,
    required this.navigation,
    required this.creating,
    required this.onOpenDocument,
    required this.onCreate,
    required this.onMove,
    required this.onCopyLink,
    required this.onShare,
    required this.onTrashDocument,
    required this.onImportMarkdown,
    required this.onImportHtml,
    required this.onOpenTrash,
    this.onPeekDocument,
    this.onSearchWorkspace,
    this.mobileTopBar,
    this.onTabChanged,
    this.initialTab = MobileDocumentsTab.tree,
  });

  final ApiClient api;
  final DocumentTreeController tree;
  final DocumentNavigationController navigation;
  final bool creating;
  final Future<void> Function(String id) onOpenDocument;
  final Future<void> Function(String? parentId) onCreate;
  final Future<void> Function(String id) onMove;
  final Future<void> Function(String id) onCopyLink;
  final Future<void> Function(DocumentTreeItem item) onShare;
  final Future<void> Function(DocumentTreeItem item) onTrashDocument;
  final VoidCallback onImportMarkdown;
  final VoidCallback onImportHtml;
  final VoidCallback onOpenTrash;
  final ValueChanged<String>? onPeekDocument;
  final VoidCallback? onSearchWorkspace;
  final Widget? mobileTopBar;
  final MobileDocumentsTab initialTab;
  final ValueChanged<MobileDocumentsTab>? onTabChanged;

  @override
  State<MobileDocumentsHub> createState() => _MobileDocumentsHubState();
}

class _MobileDocumentsHubState extends State<MobileDocumentsHub> {
  late MobileDocumentsTab _tab = widget.initialTab;

  @override
  void didUpdateWidget(covariant MobileDocumentsHub oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.initialTab != widget.initialTab &&
        widget.initialTab == MobileDocumentsTab.all) {
      _tab = MobileDocumentsTab.all;
    }
  }

  Future<void> _refreshAll() =>
      Future.wait([widget.tree.refresh(), widget.navigation.refresh()]);

  void _openOverflowMenu() => unawaited(
    showDocumentsHubOverflowSheet(
      context: context,
      onImportMarkdown: widget.onImportMarkdown,
      onImportHtml: widget.onImportHtml,
      onTrash: widget.onOpenTrash,
    ),
  );

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final bottomSafe = MediaQuery.paddingOf(context).bottom;
    final listBottomPadding = 88.0 + bottomSafe;

    return Stack(
      key: const ValueKey('mobile-documents-hub'),
      children: [
        Column(
          children: [
            widget.mobileTopBar ?? _buildFallbackTopBar(kb),
            SizedBox(
              height: 40,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 2, 10, 4),
                child: Row(
                  children: [
                    Expanded(
                      child: KbSegmentedControl<MobileDocumentsTab>(
                        value: _tab,
                        expand: true,
                        semanticLabel: '文档视图切换',
                        options: const [
                          KbSegmentedOption(
                            key: ValueKey('mobile-docs-tab-tree'),
                            value: MobileDocumentsTab.tree,
                            label: '目录',
                          ),
                          KbSegmentedOption(
                            key: ValueKey('mobile-docs-tab-recent'),
                            value: MobileDocumentsTab.recent,
                            label: '最近',
                          ),
                          KbSegmentedOption(
                            key: ValueKey('mobile-docs-tab-all'),
                            value: MobileDocumentsTab.all,
                            label: '全部',
                          ),
                        ],
                        onChanged: (next) {
                          setState(() => _tab = next);
                          widget.onTabChanged?.call(next);
                          if (next == MobileDocumentsTab.recent &&
                              !widget.navigation.loaded) {
                            unawaited(widget.navigation.refresh());
                          }
                        },
                      ),
                    ),
                    const SizedBox(width: 4),
                    SizedBox(
                      width: 40,
                      height: 36,
                      child: Tooltip(
                        message: '文档工具',
                        child: Semantics(
                          button: true,
                          label: '文档工具',
                          child: GestureDetector(
                            key: const ValueKey('mobile-docs-hub-more'),
                            behavior: HitTestBehavior.opaque,
                            onTap: _openOverflowMenu,
                            child: Center(
                              child: Icon(
                                LucideIcons.ellipsis,
                                size: 18,
                                color: kb.ink2,
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
            Expanded(
              child: ListenableBuilder(
                listenable: widget.navigation,
                builder: (context, _) => switch (_tab) {
                  MobileDocumentsTab.tree => DocumentTouchTreeList(
                    tree: widget.tree,
                    selectedDocumentId: null,
                    creating: widget.creating,
                    favorites: widget.navigation.favorites,
                    onRefresh: _refreshAll,
                    onOpen: widget.onOpenDocument,
                    onCreate: widget.onCreate,
                    onMove: widget.onMove,
                    onCopyLink: widget.onCopyLink,
                    onShare: widget.onShare,
                    onTrash: widget.onTrashDocument,
                    bottomPadding: listBottomPadding,
                  ),
                  MobileDocumentsTab.recent => DocumentRecentList(
                    navigation: widget.navigation,
                    treeNodes: widget.tree.nodes,
                    onRefresh: widget.navigation.refresh,
                    onOpenDocument: (id) =>
                        unawaited(widget.onOpenDocument(id)),
                    bottomPadding: listBottomPadding,
                  ),
                  MobileDocumentsTab.all => AllDocumentsView(
                    api: widget.api,
                    tree: widget.tree.nodes,
                    embedded: true,
                    extraBottomPadding: listBottomPadding,
                    onOpenDocument: (id) =>
                        unawaited(widget.onOpenDocument(id)),
                    onPeekDocument: widget.onPeekDocument,
                    onCreate: () => unawaited(widget.onCreate(null)),
                  ),
                },
              ),
            ),
          ],
        ),
        Positioned(
          right: 18,
          bottom: 18 + bottomSafe,
          child: KbGlassCircleButton(
            key: const ValueKey('mobile-docs-create-fab'),
            tooltip: '新建文档',
            semanticLabel: '新建文档',
            icon: LucideIcons.plus,
            size: 52,
            iconSize: 22,
            glow: true,
            onPressed: widget.creating
                ? null
                : () => unawaited(widget.onCreate(null)),
          ),
        ),
      ],
    );
  }

  Widget _buildFallbackTopBar(KbTokens kb) {
    return SizedBox(
      height: 48,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 14),
        child: Row(
          children: [
            Text(
              '文档',
              style: kb.uiTextStyle(
                fontSize: 18,
                fontWeight: FontWeight.w600,
                color: kb.ink,
              ),
            ),
            const Spacer(),
            if (widget.onSearchWorkspace != null) ...[
              KbGlassCircleButton(
                key: const ValueKey('mobile-docs-fallback-search'),
                tooltip: '搜索工作区',
                icon: LucideIcons.search,
                size: 38,
                iconSize: 17,
                onPressed: widget.onSearchWorkspace,
              ),
              const SizedBox(width: 8),
            ],
            KbGlassCircleButton(
              key: const ValueKey('mobile-docs-fallback-more'),
              tooltip: '文档工具',
              icon: LucideIcons.ellipsis,
              size: 38,
              iconSize: 17,
              onPressed: _openOverflowMenu,
            ),
          ],
        ),
      ),
    );
  }
}
