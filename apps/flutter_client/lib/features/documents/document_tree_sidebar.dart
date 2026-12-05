import 'dart:async';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'document_tree_controller.dart';
import 'document_tree_drop_row.dart';
import 'document_tree_move.dart';
import 'document_tree_row.dart';
import 'document_ui_helpers.dart';

enum _PageTreeAction { open, createChild, move, copyLink }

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
                                  controller: _tree.search,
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
                                  onSubmitted: (_) => _tree.refresh(),
                                ),
                              ),
                            ],
                          ),
                        ),
                ),
                if (widget.onShowAllDocuments != null)
                  ShadButton.ghost(
                    size: ShadButtonSize.sm,
                    padding: const EdgeInsets.symmetric(horizontal: 8),
                    onPressed: widget.onShowAllDocuments,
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
                    if (value == 'import') widget.onImportMarkdown();
                    if (value == 'importHtml') widget.onImportHtml();
                    if (value == 'trash') widget.onTrash();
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
                  onPressed: widget.creating
                      ? null
                      : () => widget.onCreate(null),
                  busy: widget.creating,
                  icon: LucideIcons.plus,
                  size: 28,
                  iconSize: 15,
                  tooltip: widget.creating ? '正在新建页面' : '新建文档',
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
                  _keyboardMoveHint(treeItems),
                  style: kb.uiTextStyle(fontSize: 11.5, color: kb.fgMuted),
                ),
              ),
            ),
          if (_draggingTree && !_tree.filtered && !_tree.moving)
            DragTarget<String>(
              onWillAcceptWithDetails: (details) => _tree.canDrop(
                TreeDropIntent(
                  documentId: details.data,
                  kind: TreeDropKind.root,
                ),
              ),
              onAcceptWithDetails: (details) => _drop(
                TreeDropIntent(
                  documentId: details.data,
                  kind: TreeDropKind.root,
                ),
              ),
              builder: (context, candidates, rejected) {
                final active = candidates.isNotEmpty;
                return Container(
                  margin: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 6,
                  ),
                  padding: const EdgeInsets.symmetric(
                    horizontal: 12,
                    vertical: 8,
                  ),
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
                          fontWeight: active
                              ? FontWeight.w600
                              : FontWeight.w400,
                          color: active ? kb.ink : kb.ink2,
                        ),
                      ),
                    ],
                  ),
                );
              },
            ),
          if (widget.footer != null) widget.footer!,
        ],
      ),
    );
  }

  Future<void> _showTreeMenu(DocumentTreeItem item, Offset anchor) async {
    final overlay =
        Overlay.of(context).context.findRenderObject()! as RenderBox;
    final position = overlay.globalToLocal(anchor);
    PopupMenuItem<_PageTreeAction> menuItem({
      required _PageTreeAction value,
      required IconData icon,
      required String label,
      bool enabled = true,
    }) => kbPopupMenuItem<_PageTreeAction>(
      context,
      value: value,
      icon: icon,
      label: label,
      enabled: enabled,
      height: 34,
    );
    final action = await showMenu<_PageTreeAction>(
      context: context,
      semanticLabel: '页面操作：${item.title}',
      position: RelativeRect.fromSize(position & Size.zero, overlay.size),
      items: [
        kbPopupMenuHeader<_PageTreeAction>(context, item.title),
        menuItem(
          value: _PageTreeAction.open,
          icon: LucideIcons.fileText,
          label: '打开页面',
        ),
        menuItem(
          value: _PageTreeAction.createChild,
          icon: LucideIcons.filePlus2,
          label: '新建子页面',
          enabled: !widget.creating,
        ),
        menuItem(
          value: _PageTreeAction.move,
          icon: LucideIcons.folderInput,
          label: '移动页面',
          enabled: !_tree.moving,
        ),
        menuItem(
          value: _PageTreeAction.copyLink,
          icon: LucideIcons.link2,
          label: '复制页面链接',
        ),
      ],
    );
    if (!mounted) return;
    switch (action) {
      case _PageTreeAction.open:
        await widget.onOpen(item.id);
      case _PageTreeAction.createChild:
        await widget.onCreate(item.id);
      case _PageTreeAction.move:
        await widget.onMove(item.id);
      case _PageTreeAction.copyLink:
        await widget.onCopyLink(item.id);
      case null:
        break;
    }
  }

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

  KeyEventResult _stepKeyboardDrop(
    List<DocumentTreeItem> items,
    int index,
    LogicalKeyboardKey key,
  ) {
    final source = items[index];
    final destination = items.indexWhere(
      (item) => item.id == _keyboardDrop?.targetId,
    );
    final cursor = destination == -1 ? index : destination;
    if (key == LogicalKeyboardKey.arrowUp ||
        key == LogicalKeyboardKey.arrowDown) {
      final step = key == LogicalKeyboardKey.arrowUp ? -1 : 1;
      for (
        var next = cursor + step;
        next >= 0 && next < items.length;
        next += step
      ) {
        final intent = TreeDropIntent(
          documentId: source.id,
          targetId: items[next].id,
          kind: step < 0 ? TreeDropKind.before : TreeDropKind.after,
        );
        if (!_tree.canDrop(intent)) continue;
        setState(() => _keyboardDrop = intent);
        _showTreeItem(items, next, focus: false);
        break;
      }
    } else {
      final inside = key == LogicalKeyboardKey.arrowRight;
      final target = inside
          ? (destination >= 0
                ? items[destination].id
                : (index > 0 ? items[index - 1].id : null))
          : (destination >= 0 && _keyboardDrop?.kind == TreeDropKind.inside
                ? items[destination].id
                : items[cursor].parentId);
      if (target != null) {
        final intent = TreeDropIntent(
          documentId: source.id,
          targetId: target,
          kind: inside ? TreeDropKind.inside : TreeDropKind.after,
        );
        if (_tree.canDrop(intent)) setState(() => _keyboardDrop = intent);
      }
    }
    return KeyEventResult.handled;
  }

  KeyEventResult _treeKey(
    List<DocumentTreeItem> items,
    int index,
    KeyEvent event,
  ) {
    if (event is! KeyDownEvent && event is! KeyRepeatEvent) {
      return KeyEventResult.ignored;
    }
    final item = items[index];
    final key = event.logicalKey;
    final keyboard = HardwareKeyboard.instance;
    if (key == LogicalKeyboardKey.contextMenu ||
        (keyboard.isShiftPressed && key == LogicalKeyboardKey.f10)) {
      final box = _treeFocus[item.id]?.context?.findRenderObject();
      if (box is RenderBox && box.hasSize && event is KeyDownEvent) {
        _clearKeyboardDrop();
        unawaited(
          _showTreeMenu(
            item,
            box.localToGlobal(box.size.bottomLeft(const Offset(24, 0))),
          ),
        );
      }
      return KeyEventResult.handled;
    }
    if (keyboard.isAltPressed ||
        keyboard.isControlPressed ||
        keyboard.isMetaPressed ||
        keyboard.isShiftPressed) {
      return KeyEventResult.ignored;
    }
    if (_keyboardDragId == item.id) {
      if (key == LogicalKeyboardKey.space || key == LogicalKeyboardKey.escape) {
        if (event is KeyDownEvent) {
          final drop = _keyboardDrop;
          _clearKeyboardDrop();
          if (key == LogicalKeyboardKey.space && drop != null) {
            unawaited(_drop(drop));
          }
        }
        return KeyEventResult.handled;
      }
      if (key == LogicalKeyboardKey.arrowUp ||
          key == LogicalKeyboardKey.arrowDown ||
          key == LogicalKeyboardKey.arrowRight ||
          key == LogicalKeyboardKey.arrowLeft) {
        return _stepKeyboardDrop(items, index, key);
      }
      return KeyEventResult.handled;
    }
    if (key == LogicalKeyboardKey.space &&
        !_tree.filtered &&
        !_tree.moving &&
        !widget.creating) {
      if (event is KeyDownEvent) setState(() => _keyboardDragId = item.id);
      return KeyEventResult.handled;
    }
    final target = switch (key) {
      LogicalKeyboardKey.arrowUp => index - 1,
      LogicalKeyboardKey.arrowDown => index + 1,
      LogicalKeyboardKey.home => 0,
      LogicalKeyboardKey.end => items.length - 1,
      _ => null,
    };
    if (target != null) {
      if (target >= 0 && target < items.length) {
        _showTreeItem(items, target, focus: true);
      }
      return KeyEventResult.handled;
    }
    if (key == LogicalKeyboardKey.arrowRight) {
      if (item.hasChildren) {
        if (!_tree.isExpanded(item.id)) {
          _tree.toggle(item.id);
        } else if (index + 1 < items.length) {
          _showTreeItem(items, index + 1, focus: true);
        }
      }
      return KeyEventResult.handled;
    }
    if (key == LogicalKeyboardKey.arrowLeft) {
      if (item.hasChildren && _tree.isExpanded(item.id)) {
        _tree.toggle(item.id);
      } else if (item.parentId != null) {
        final parent = items.indexWhere((row) => row.id == item.parentId);
        if (parent >= 0) _showTreeItem(items, parent, focus: true);
      }
      return KeyEventResult.handled;
    }
    return KeyEventResult.ignored;
  }

  String _keyboardMoveHint(List<DocumentTreeItem> items) {
    final drop = _keyboardDrop;
    if (drop == null) return '用方向键选择位置，空格确认，Esc 取消。';
    final index = items.indexWhere((item) => item.id == drop.targetId);
    if (index < 0) return '用方向键选择位置，空格确认，Esc 取消。';
    final direction = switch (drop.kind) {
      TreeDropKind.before => '之前',
      TreeDropKind.after => '之后',
      TreeDropKind.inside => '下',
      TreeDropKind.root => '',
    };
    return '移到「${items[index].title}」$direction，空格确认。';
  }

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
