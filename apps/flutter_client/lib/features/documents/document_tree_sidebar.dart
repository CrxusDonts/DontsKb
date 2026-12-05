import 'dart:async';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../../ui/core/ui_core.dart';
import 'document_tree_controller.dart';
import 'document_tree_drop_row.dart';
import 'document_tree_move.dart';
import 'document_tree_row.dart';
import 'document_tree_sidebar_chrome.dart';
import 'document_tree_sidebar_interactions.dart';

class DocumentTreeSidebar extends StatefulWidget {
  const DocumentTreeSidebar({
    super.key,
    required this.tree,
    required this.selectedDocumentId,
    required this.creating,
    required this.onOpen,
    required this.onCreate,
    required this.onMove,
    required this.onCopyLink,
    required this.onImportMarkdown,
    required this.onImportHtml,
    required this.onTrash,
    this.header,
    this.footer,
    this.unifiedShell = false,
    this.onShowAllDocuments,
  });

  final DocumentTreeController tree;
  final String? selectedDocumentId;
  final bool creating;
  final Future<void> Function(String id) onOpen;
  final Future<void> Function(String? parentId) onCreate;
  final Future<void> Function(String id) onMove;
  final Future<void> Function(String id) onCopyLink;
  final VoidCallback onImportMarkdown;
  final VoidCallback onImportHtml;
  final VoidCallback onTrash;
  final Widget? header;
  final Widget? footer;
  final bool unifiedShell;
  final VoidCallback? onShowAllDocuments;

  @override
  State<DocumentTreeSidebar> createState() => _DocumentTreeSidebarState();
}

class _DocumentTreeSidebarState extends State<DocumentTreeSidebar> {
  static const _treeRowHeight = 32.0;
  final _treeScroll = ScrollController();
  final _treeFocus = <String, FocusNode>{};
  String? _keyboardDragId;
  TreeDropIntent? _keyboardDrop;
  bool _draggingTree = false;

  DocumentTreeController get _tree => widget.tree;

  @override
  void dispose() {
    _treeScroll.dispose();
    for (final focus in _treeFocus.values) {
      focus.dispose();
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final treeItems = _tree.visibleItems;
    final useUnifiedHeader = widget.header != null || widget.unifiedShell;
    return Material(
      color: Colors.transparent,
      child: Column(
        children: [
          if (widget.header != null) widget.header!,
          DocumentTreeSidebarHeader(
            useUnifiedHeader: useUnifiedHeader,
            searchController: _tree.search,
            creating: widget.creating,
            onSearchSubmitted: _tree.refresh,
            onShowAllDocuments: widget.onShowAllDocuments,
            onCreateRoot: () => widget.onCreate(null),
            onImportMarkdown: widget.onImportMarkdown,
            onImportHtml: widget.onImportHtml,
            onTrash: widget.onTrash,
          ),
          Expanded(
            child: Semantics(
              container: true,
              label: '页面树滚动区域',
              child: _tree.loadingRows
                  ? const SingleChildScrollView(
                      child: KbDetailLoading(label: '正在加载页面列表…'),
                    )
                  : ListView(
                      controller: _treeScroll,
                      padding: const EdgeInsets.symmetric(horizontal: 8),
                      children: _treeWidgets(treeItems),
                    ),
            ),
          ),
          if (_keyboardDragId != null)
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
              child: Semantics(
                liveRegion: true,
                child: Text(
                  formatDocumentTreeKeyboardMoveHint(treeItems, _keyboardDrop),
                  style: kb.uiTextStyle(fontSize: 11.5, color: kb.fgMuted),
                ),
              ),
            ),
          if (_draggingTree && !_tree.filtered && !_tree.moving)
            DocumentTreeRootDropZone(canDrop: _tree.canDrop, onDrop: _drop),
          if (widget.footer != null) widget.footer!,
        ],
      ),
    );
  }

  Future<void> _showTreeMenu(DocumentTreeItem item, Offset anchor) =>
      showDocumentTreeContextMenu(
        context: context,
        item: item,
        anchor: anchor,
        creating: widget.creating,
        moving: _tree.moving,
        isMounted: () => mounted,
        onOpen: widget.onOpen,
        onCreate: widget.onCreate,
        onMove: widget.onMove,
        onCopyLink: widget.onCopyLink,
      );

  void _clearKeyboardDrop() {
    if (_keyboardDragId == null) return;
    setState(() {
      _keyboardDragId = null;
      _keyboardDrop = null;
    });
  }

  void _showTreeItem(
    List<DocumentTreeItem> items,
    int index, {
    required bool focus,
  }) {
    if (!_treeScroll.hasClients) return;
    final position = _treeScroll.position;
    final top = index * _treeRowHeight;
    final low = top + _treeRowHeight - position.viewportDimension;
    final offset = position.pixels
        .clamp(low, top)
        .clamp(0.0, position.maxScrollExtent);
    if (offset != position.pixels) _treeScroll.jumpTo(offset);
    if (!focus) return;
    final target = _treeFocus[items[index].id];
    if (target?.context != null) {
      target!.requestFocus();
    } else {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) _treeFocus[items[index].id]?.requestFocus();
      });
    }
  }

  KeyEventResult _treeKey(
    List<DocumentTreeItem> items,
    int index,
    KeyEvent event,
  ) => handleDocumentTreeKeyEvent(
    items: items,
    index: index,
    event: event,
    itemFocus: _treeFocus[items[index].id],
    keyboardDragId: _keyboardDragId,
    keyboardDrop: _keyboardDrop,
    filtered: _tree.filtered,
    moving: _tree.moving,
    creating: widget.creating,
    canDrop: _tree.canDrop,
    isExpanded: _tree.isExpanded,
    onToggle: _tree.toggle,
    onOpenContextMenu: (item, anchor) => unawaited(_showTreeMenu(item, anchor)),
    onClearKeyboardDrop: _clearKeyboardDrop,
    onStartKeyboardDrag: (id) => setState(() => _keyboardDragId = id),
    onUpdateKeyboardDrop: (intent) => setState(() => _keyboardDrop = intent),
    onCommitDrop: (drop) => unawaited(_drop(drop)),
    onRevealItem: (target, {required focus}) =>
        _showTreeItem(items, target, focus: focus),
  );

  Widget _buildTreeRow(
    List<DocumentTreeItem> items,
    int index,
    DocumentTreeItem item,
  ) {
    final account = _tree.account;
    return SizedBox(
      height: _treeRowHeight,
      child: DocumentTreeDropRow(
        key: ValueKey('tree-drop-${item.id}'),
        documentId: item.id,
        title: item.title,
        canDrop: _tree.canDrop,
        onDrop: _drop,
        dragEnabled: !_tree.filtered && !_tree.moving && !widget.creating,
        onDraggingChanged: (dragging) {
          if (!mounted) return;
          _clearKeyboardDrop();
          setState(() => _draggingTree = dragging);
        },
        child: DocumentTreeRow(
          item: item,
          agentReference: account == null
              ? null
              : (
                  id: item.id,
                  title: item.title,
                  origin: _tree.api.origin,
                  account: account,
                ),
          focus: _treeFocus.putIfAbsent(
            item.id,
            () => FocusNode(debugLabel: item.id),
          ),
          selected: item.id == widget.selectedDocumentId,
          expanded: _tree.isExpanded(item.id),
          keyboardDrop: _keyboardDrop?.targetId == item.id
              ? _keyboardDrop?.kind
              : null,
          onOpen: () => widget.onOpen(item.id),
          onToggle: () => _tree.toggle(item.id),
          onCreateChild: widget.creating
              ? null
              : () => widget.onCreate(item.id),
          onMenu: (anchor) => _showTreeMenu(item, anchor),
          onKey: (event) => _treeKey(items, index, event),
          onBlur: () {
            if (mounted && _keyboardDragId == item.id) _clearKeyboardDrop();
          },
        ),
      ),
    );
  }

  List<Widget> _treeWidgets(List<DocumentTreeItem> items) {
    if (_tree.filtered) {
      return [
        for (final (index, item) in items.indexed)
          _buildTreeRow(items, index, item),
      ];
    }

    final indexById = <String, int>{
      for (final (index, item) in items.indexed) item.id: index,
    };
    final childrenByParent = <String?, List<DocumentTreeItem>>{};
    for (final item in items) {
      final parentKey =
          item.parentId != null && indexById.containsKey(item.parentId)
          ? item.parentId
          : null;
      childrenByParent
          .putIfAbsent(parentKey, () => <DocumentTreeItem>[])
          .add(item);
    }

    Widget buildBranch(DocumentTreeItem item) {
      final children = childrenByParent[item.id];
      final expanded =
          _tree.isExpanded(item.id) && (children?.isNotEmpty ?? false);
      return Column(
        key: ValueKey('tree-branch-${item.id}'),
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          _buildTreeRow(items, indexById[item.id]!, item),
          if (item.hasChildren)
            KbAnimatedDisclosure(
              key: ValueKey('tree-children-${item.id}'),
              expanded: expanded,
              child: expanded
                  ? Column(
                      mainAxisSize: MainAxisSize.min,
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        for (final child in children!) buildBranch(child),
                      ],
                    )
                  : null,
            ),
        ],
      );
    }

    final roots = childrenByParent[null] ?? const <DocumentTreeItem>[];
    return [for (final root in roots) buildBranch(root)];
  }

  Future<void> _drop(TreeDropIntent intent) {
    if (_draggingTree) setState(() => _draggingTree = false);
    return _tree.move(intent);
  }
}
