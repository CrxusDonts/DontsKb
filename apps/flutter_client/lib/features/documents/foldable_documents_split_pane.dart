import 'dart:async';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../ui/core/ui_core.dart';
import 'document_mobile_layout.dart';
import 'document_reference.dart';
import 'document_touch_tree_list.dart';
import 'document_tree_controller.dart';
import 'document_tree_move.dart';

enum _FoldablePaneTab { tree, recent }

/// Wide-foldable (`>= 720dp` touch, ~840x590dp) split-pane Documents workspace:
/// left `268dp` collapsible touch-native document pane + right full-height
/// document reader/editor (or calm empty state).
class FoldableDocumentsSplitPane extends StatefulWidget {
  const FoldableDocumentsSplitPane({
    super.key,
    required this.tree,
    required this.navigation,
    required this.selectedDocumentId,
    required this.creating,
    required this.collapsed,
    required this.focusMode,
    required this.onOpenDocument,
    required this.onCreate,
    required this.onMove,
    required this.onCopyLink,
    required this.onShare,
    required this.onTrashDocument,
    required this.rightPane,
  });

  final DocumentTreeController tree;
  final DocumentNavigationController navigation;
  final String? selectedDocumentId;
  final bool creating;
  final bool collapsed;
  final bool focusMode;
  final Future<void> Function(String id) onOpenDocument;
  final Future<void> Function(String? parentId) onCreate;
  final Future<void> Function(String id) onMove;
  final Future<void> Function(String id) onCopyLink;
  final Future<void> Function(DocumentTreeItem item) onShare;
  final Future<void> Function(DocumentTreeItem item) onTrashDocument;
  final Widget rightPane;

  @override
  State<FoldableDocumentsSplitPane> createState() =>
      _FoldableDocumentsSplitPaneState();
}

class _FoldableDocumentsSplitPaneState
    extends State<FoldableDocumentsSplitPane> {
  _FoldablePaneTab _tab = _FoldablePaneTab.tree;

  Future<void> _refreshAll() =>
      Future.wait([widget.tree.refresh(), widget.navigation.refresh()]);

  double _resolvePaneWidth(BuildContext context) {
    final hinge = verticalHingeBounds(context);
    if (hinge == null) return 268.0;
    // Keep the pane clear of the physical vertical crease if it would straddle.
    if (hinge.left >= 220 && hinge.left <= 310) {
      return (hinge.left - 12).clamp(220.0, 296.0);
    }
    return 268.0;
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final showLeftPane = !widget.collapsed && !widget.focusMode;
    final paneWidth = _resolvePaneWidth(context);

    return Row(
      key: const ValueKey('foldable-documents-split-pane'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (showLeftPane)
          SizedBox(
            key: const ValueKey('foldable-docs-left-pane'),
            width: paneWidth,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(4, 8, 6, 8),
              child: KbGlassPanel.reading(
                radius: kb.radiusPanel,
                child: Column(
                  children: [
                    SizedBox(
                      height: 46,
                      child: Padding(
                        padding: const EdgeInsets.fromLTRB(10, 6, 6, 6),
                        child: Row(
                          children: [
                            Expanded(
                              child: KbSegmentedControl<_FoldablePaneTab>(
                                value: _tab,
                                compact: true,
                                expand: true,
                                semanticLabel: '文档栏切换',
                                options: const [
                                  KbSegmentedOption(
                                    key: ValueKey('foldable-docs-tab-tree'),
                                    value: _FoldablePaneTab.tree,
                                    label: '目录',
                                  ),
                                  KbSegmentedOption(
                                    key: ValueKey('foldable-docs-tab-recent'),
                                    value: _FoldablePaneTab.recent,
                                    label: '最近',
                                  ),
                                ],
                                onChanged: (next) {
                                  setState(() => _tab = next);
                                  if (next == _FoldablePaneTab.recent &&
                                      !widget.navigation.loaded) {
                                    unawaited(widget.navigation.refresh());
                                  }
                                },
                              ),
                            ),
                            const SizedBox(width: 4),
                            SizedBox(
                              width: 40,
                              height: 40,
                              child: Tooltip(
                                message: '新建文档',
                                child: Semantics(
                                  button: true,
                                  label: '新建文档',
                                  child: GestureDetector(
                                    key: const ValueKey(
                                      'foldable-docs-create-button',
                                    ),
                                    behavior: HitTestBehavior.opaque,
                                    onTap: widget.creating
                                        ? null
                                        : () => unawaited(widget.onCreate(null)),
                                    child: Center(
                                      child: Icon(
                                        LucideIcons.plus,
                                        size: 18,
                                        color: widget.creating
                                            ? kb.ink3
                                            : kb.ink,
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
                    Divider(height: 0.5, thickness: 0.5, color: kb.hairline),
                    Expanded(
                      child: ListenableBuilder(
                        listenable: widget.navigation,
                        builder: (context, _) => switch (_tab) {
                          _FoldablePaneTab.tree => DocumentTouchTreeList(
                            tree: widget.tree,
                            selectedDocumentId: widget.selectedDocumentId,
                            creating: widget.creating,
                            favorites: widget.navigation.favorites,
                            wrapInPanel: false,
                            horizontalPadding: 6,
                            bottomPadding: 16,
                            onRefresh: _refreshAll,
                            onOpen: widget.onOpenDocument,
                            onCreate: widget.onCreate,
                            onMove: widget.onMove,
                            onCopyLink: widget.onCopyLink,
                            onShare: widget.onShare,
                            onTrash: widget.onTrashDocument,
                          ),
                          _FoldablePaneTab.recent => DocumentRecentList(
                            navigation: widget.navigation,
                            treeNodes: widget.tree.nodes,
                            selectedDocumentId: widget.selectedDocumentId,
                            wrapInPanel: false,
                            horizontalPadding: 6,
                            bottomPadding: 16,
                            onRefresh: widget.navigation.refresh,
                            onOpenDocument: (id) =>
                                unawaited(widget.onOpenDocument(id)),
                          ),
                        },
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        Expanded(child: widget.rightPane),
      ],
    );
  }
}

/// Clean empty state rendered in the right pane of [FoldableDocumentsSplitPane]
/// when `documentId == null`.
class FoldableDocumentsEmptyPane extends StatelessWidget {
  const FoldableDocumentsEmptyPane({
    super.key,
    required this.navigation,
    required this.treeNodes,
    required this.treePaneOpen,
    required this.creating,
    required this.onToggleTreePane,
    required this.onOpenDocument,
    required this.onCreate,
  });

  final DocumentNavigationController navigation;
  final List<dynamic> treeNodes;
  final bool treePaneOpen;
  final bool creating;
  final VoidCallback onToggleTreePane;
  final ValueChanged<String> onOpenDocument;
  final VoidCallback onCreate;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final now = DateTime.now();

    return Column(
      key: const ValueKey('foldable-documents-empty-pane'),
      children: [
        SizedBox(
          height: 48,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 10),
            child: Row(
              children: [
                KbGlassCircleButton(
                  key: const ValueKey('foldable-toggle-tree-pane'),
                  tooltip: treePaneOpen ? '收起文档目录' : '展开文档目录',
                  icon: LucideIcons.panelLeft,
                  size: 40,
                  iconSize: 18,
                  selected: treePaneOpen,
                  onPressed: onToggleTreePane,
                ),
                const SizedBox(width: 10),
                Text(
                  '文档',
                  style: kb.uiTextStyle(
                    fontSize: 15,
                    fontWeight: FontWeight.w600,
                    color: kb.ink,
                  ),
                ),
              ],
            ),
          ),
        ),
        Expanded(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(4, 2, 10, 10),
            child: KbReadingSheet(
              solid: true,
              radius: kb.radiusHeroPanel,
              child: ListenableBuilder(
                listenable: navigation,
                builder: (context, _) {
                  final recent = navigation.recent.take(5).toList();
                  return Center(
                    child: SingleChildScrollView(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 28,
                        vertical: 24,
                      ),
                      child: ConstrainedBox(
                        constraints: const BoxConstraints(maxWidth: 420),
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            Center(
                              child: Icon(
                                LucideIcons.bookOpen,
                                size: 32,
                                color: kb.ink3,
                              ),
                            ),
                            const SizedBox(height: 12),
                            Text(
                              '选择一篇文档开始阅读或写作',
                              textAlign: TextAlign.center,
                              style: kb.uiTextStyle(
                                fontSize: 17,
                                fontWeight: FontWeight.w600,
                                color: kb.ink,
                              ),
                            ),
                            const SizedBox(height: 6),
                            Text(
                              '从左侧目录打开页面，或直接新建一篇文档。',
                              textAlign: TextAlign.center,
                              style: kb.uiTextStyle(
                                fontSize: 13.5,
                                color: kb.ink2,
                              ),
                            ),
                            const SizedBox(height: 18),
                            Center(
                              child: Material(
                                color: creating ? kb.well : kb.glow,
                                borderRadius: kb.borderRadiusFull,
                                child: InkWell(
                                  key: const ValueKey(
                                    'foldable-empty-create-button',
                                  ),
                                  borderRadius: kb.borderRadiusFull,
                                  onTap: creating ? null : onCreate,
                                  child: Padding(
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 22,
                                      vertical: 11,
                                    ),
                                    child: Row(
                                      mainAxisSize: MainAxisSize.min,
                                      children: [
                                        Icon(
                                          LucideIcons.plus,
                                          size: 16,
                                          color: creating
                                              ? kb.ink3
                                              : kb.onGlow,
                                        ),
                                        const SizedBox(width: 6),
                                        Text(
                                          '新建文档',
                                          style: kb.uiTextStyle(
                                            fontSize: 14.5,
                                            fontWeight: FontWeight.w600,
                                            color: creating
                                                ? kb.ink3
                                                : kb.onGlow,
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                ),
                              ),
                            ),
                            if (recent.isNotEmpty) ...[
                              const SizedBox(height: 24),
                              Text(
                                '最近文档',
                                style: kb.uiTextStyle(
                                  fontSize: 13,
                                  fontWeight: FontWeight.w600,
                                  color: kb.ink2,
                                ),
                              ),
                              const SizedBox(height: 8),
                              Container(
                                decoration: BoxDecoration(
                                  color: kb.well.withValues(alpha: 0.55),
                                  borderRadius: kb.borderRadiusTile,
                                ),
                                child: Column(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    for (var i = 0; i < recent.length; i++) ...[
                                      InkWell(
                                        borderRadius: kb.borderRadiusTile,
                                        onTap: () => onOpenDocument(
                                          recent[i]['id'] as String,
                                        ),
                                        child: ConstrainedBox(
                                          constraints: const BoxConstraints(
                                            minHeight: 48,
                                          ),
                                          child: Padding(
                                            padding: const EdgeInsets.symmetric(
                                              horizontal: 14,
                                              vertical: 8,
                                            ),
                                            child: Row(
                                              children: [
                                                Icon(
                                                  LucideIcons.fileText,
                                                  size: 16,
                                                  color: kb.ink2,
                                                ),
                                                const SizedBox(width: 10),
                                                Expanded(
                                                  child: Column(
                                                    crossAxisAlignment:
                                                        CrossAxisAlignment
                                                            .start,
                                                    mainAxisSize:
                                                        MainAxisSize.min,
                                                    children: [
                                                      Text(
                                                        kbNonEmptyString(
                                                              recent[i]['title'],
                                                            ) ??
                                                            '无标题',
                                                        maxLines: 1,
                                                        overflow: TextOverflow
                                                            .ellipsis,
                                                        style: kb.uiTextStyle(
                                                          fontSize: 14,
                                                          color: kb.ink,
                                                        ),
                                                      ),
                                                      Text(
                                                        documentLocationLabel(
                                                          treeNodes,
                                                          recent[i]['id']
                                                              as String,
                                                        ),
                                                        maxLines: 1,
                                                        overflow: TextOverflow
                                                            .ellipsis,
                                                        style: kb.uiTextStyle(
                                                          fontSize: 12,
                                                          color: kb.ink2,
                                                        ),
                                                      ),
                                                    ],
                                                  ),
                                                ),
                                                const SizedBox(width: 8),
                                                Text(
                                                  formatDocumentRelativeTime(
                                                    recent[i]['visitedAt'] ??
                                                        recent[i]['updatedAt'],
                                                    now,
                                                  ),
                                                  style: kb.tabularTextStyle(
                                                    fontSize: 12,
                                                    color: kb.ink3,
                                                  ),
                                                ),
                                              ],
                                            ),
                                          ),
                                        ),
                                      ),
                                      if (i < recent.length - 1)
                                        Padding(
                                          padding: const EdgeInsets.only(
                                            left: 40,
                                            right: 12,
                                          ),
                                          child: Divider(
                                            height: 0.5,
                                            thickness: 0.5,
                                            color: kb.hairline,
                                          ),
                                        ),
                                    ],
                                  ],
                                ),
                              ),
                            ],
                          ],
                        ),
                      ),
                    ),
                  );
                },
              ),
            ),
          ),
        ),
      ],
    );
  }
}
