// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'document_tree_move.dart';

enum _PageTreeAction { open, createChild, move, copyLink }

Future<void> showDocumentTreeContextMenu({
  required BuildContext context,
  required DocumentTreeItem item,
  required Offset anchor,
  required bool creating,
  required bool moving,
  required bool Function() isMounted,
  required Future<void> Function(String id) onOpen,
  required Future<void> Function(String? parentId) onCreate,
  required Future<void> Function(String id) onMove,
  required Future<void> Function(String id) onCopyLink,
}) async {
  final overlay = Overlay.of(context).context.findRenderObject()! as RenderBox;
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
        enabled: !creating,
      ),
      menuItem(
        value: _PageTreeAction.move,
        icon: LucideIcons.folderInput,
        label: '移动页面',
        enabled: !moving,
      ),
      menuItem(
        value: _PageTreeAction.copyLink,
        icon: LucideIcons.link2,
        label: '复制页面链接',
      ),
    ],
  );
  if (!isMounted()) return;
  switch (action) {
    case _PageTreeAction.open:
      await onOpen(item.id);
    case _PageTreeAction.createChild:
      await onCreate(item.id);
    case _PageTreeAction.move:
      await onMove(item.id);
    case _PageTreeAction.copyLink:
      await onCopyLink(item.id);
    case null:
      break;
  }
}

String formatDocumentTreeKeyboardMoveHint(
  List<DocumentTreeItem> items,
  TreeDropIntent? drop,
) {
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

KeyEventResult handleDocumentTreeKeyEvent({
  required List<DocumentTreeItem> items,
  required int index,
  required KeyEvent event,
  required FocusNode? itemFocus,
  required String? keyboardDragId,
  required TreeDropIntent? keyboardDrop,
  required bool filtered,
  required bool moving,
  required bool creating,
  required bool Function(TreeDropIntent intent) canDrop,
  required bool Function(String id) isExpanded,
  required ValueChanged<String> onToggle,
  required void Function(DocumentTreeItem item, Offset anchor)
  onOpenContextMenu,
  required VoidCallback onClearKeyboardDrop,
  required ValueChanged<String> onStartKeyboardDrag,
  required ValueChanged<TreeDropIntent> onUpdateKeyboardDrop,
  required ValueChanged<TreeDropIntent> onCommitDrop,
  required void Function(int targetIndex, {required bool focus}) onRevealItem,
}) {
  if (event is! KeyDownEvent && event is! KeyRepeatEvent) {
    return KeyEventResult.ignored;
  }
  final item = items[index];
  final key = event.logicalKey;
  final keyboard = HardwareKeyboard.instance;
  if (key == LogicalKeyboardKey.contextMenu ||
      (keyboard.isShiftPressed && key == LogicalKeyboardKey.f10)) {
    final box = itemFocus?.context?.findRenderObject();
    if (box is RenderBox && box.hasSize && event is KeyDownEvent) {
      onClearKeyboardDrop();
      onOpenContextMenu(
        item,
        box.localToGlobal(box.size.bottomLeft(const Offset(24, 0))),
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
  if (keyboardDragId == item.id) {
    if (key == LogicalKeyboardKey.space || key == LogicalKeyboardKey.escape) {
      if (event is KeyDownEvent) {
        final drop = keyboardDrop;
        onClearKeyboardDrop();
        if (key == LogicalKeyboardKey.space && drop != null) {
          onCommitDrop(drop);
        }
      }
      return KeyEventResult.handled;
    }
    if (key == LogicalKeyboardKey.arrowUp ||
        key == LogicalKeyboardKey.arrowDown ||
        key == LogicalKeyboardKey.arrowRight ||
        key == LogicalKeyboardKey.arrowLeft) {
      return _stepKeyboardDrop(
        items: items,
        index: index,
        key: key,
        keyboardDrop: keyboardDrop,
        canDrop: canDrop,
        onUpdateKeyboardDrop: onUpdateKeyboardDrop,
        onRevealItem: onRevealItem,
      );
    }
    return KeyEventResult.handled;
  }
  if (key == LogicalKeyboardKey.space && !filtered && !moving && !creating) {
    if (event is KeyDownEvent) onStartKeyboardDrag(item.id);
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
      onRevealItem(target, focus: true);
    }
    return KeyEventResult.handled;
  }
  if (key == LogicalKeyboardKey.arrowRight) {
    if (item.hasChildren) {
      if (!isExpanded(item.id)) {
        onToggle(item.id);
      } else if (index + 1 < items.length) {
        onRevealItem(index + 1, focus: true);
      }
    }
    return KeyEventResult.handled;
  }
  if (key == LogicalKeyboardKey.arrowLeft) {
    if (item.hasChildren && isExpanded(item.id)) {
      onToggle(item.id);
    } else if (item.parentId != null) {
      final parent = items.indexWhere((row) => row.id == item.parentId);
      if (parent >= 0) onRevealItem(parent, focus: true);
    }
    return KeyEventResult.handled;
  }
  return KeyEventResult.ignored;
}

KeyEventResult _stepKeyboardDrop({
  required List<DocumentTreeItem> items,
  required int index,
  required LogicalKeyboardKey key,
  required TreeDropIntent? keyboardDrop,
  required bool Function(TreeDropIntent intent) canDrop,
  required ValueChanged<TreeDropIntent> onUpdateKeyboardDrop,
  required void Function(int targetIndex, {required bool focus}) onRevealItem,
}) {
  final source = items[index];
  final destination = items.indexWhere(
    (item) => item.id == keyboardDrop?.targetId,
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
      if (!canDrop(intent)) continue;
      onUpdateKeyboardDrop(intent);
      onRevealItem(next, focus: false);
      break;
    }
  } else {
    final inside = key == LogicalKeyboardKey.arrowRight;
    final target = inside
        ? (destination >= 0
              ? items[destination].id
              : (index > 0 ? items[index - 1].id : null))
        : (destination >= 0 && keyboardDrop?.kind == TreeDropKind.inside
              ? items[destination].id
              : items[cursor].parentId);
    if (target != null) {
      final intent = TreeDropIntent(
        documentId: source.id,
        targetId: target,
        kind: inside ? TreeDropKind.inside : TreeDropKind.after,
      );
      if (canDrop(intent)) onUpdateKeyboardDrop(intent);
    }
  }
  return KeyEventResult.handled;
}
