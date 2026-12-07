// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../ui/core/ui_core.dart';
import 'document_tree_move.dart';

class DocumentTreeDropRow extends StatefulWidget {
  const DocumentTreeDropRow({
    super.key,
    required this.documentId,
    required this.title,
    required this.child,
    required this.canDrop,
    required this.onDrop,
    required this.onDraggingChanged,
    this.dragEnabled = true,
    this.touchDragDisabled,
  });
  final String documentId;
  final String title;
  final Widget child;
  final bool Function(TreeDropIntent) canDrop;
  final ValueChanged<TreeDropIntent> onDrop;
  final ValueChanged<bool> onDraggingChanged;
  final bool dragEnabled;
  final bool? touchDragDisabled;
  @override
  State<DocumentTreeDropRow> createState() => _DocumentTreeDropRowState();
}

class _DocumentTreeDropRowState extends State<DocumentTreeDropRow> {
  final key = GlobalKey();
  TreeDropKind? hover;

  TreeDropKind _kind(Offset point) {
    final box = key.currentContext?.findRenderObject();
    if (box is! RenderBox || !box.hasSize || box.size.height <= 0) {
      return TreeDropKind.inside;
    }
    final y = box.globalToLocal(point).dy / box.size.height;
    return y < .25
        ? TreeDropKind.before
        : y > .75
        ? TreeDropKind.after
        : TreeDropKind.inside;
  }

  TreeDropIntent _intent(String id, TreeDropKind kind) =>
      TreeDropIntent(documentId: id, targetId: widget.documentId, kind: kind);

  @override
  Widget build(BuildContext context) {
    final disableTouchDrag =
        widget.touchDragDisabled ?? isTouchDragDisabled(context);
    if (!widget.dragEnabled || disableTouchDrag) {
      return widget.child;
    }
    final kb = context.kb;
    return DragTarget<String>(
      onWillAcceptWithDetails: (details) => TreeDropKind.values
          .where((kind) => kind != TreeDropKind.root)
          .any((kind) => widget.canDrop(_intent(details.data, kind))),
      onMove: (details) {
        final kind = _kind(details.offset);
        final next = widget.canDrop(_intent(details.data, kind)) ? kind : null;
        if (hover != next) setState(() => hover = next);
      },
      onLeave: (_) {
        if (hover != null) setState(() => hover = null);
      },
      onAcceptWithDetails: (details) {
        final kind = _kind(details.offset);
        if (widget.canDrop(_intent(details.data, kind))) {
          widget.onDrop(_intent(details.data, kind));
        }
        setState(() => hover = null);
      },
      builder: (context, candidates, rejected) => Stack(
        key: key,
        children: [
          Draggable<String>(
            data: widget.documentId,
            maxSimultaneousDrags: widget.dragEnabled ? null : 0,
            dragAnchorStrategy: pointerDragAnchorStrategy,
            onDragStarted: () => widget.onDraggingChanged(true),
            onDragEnd: (_) => widget.onDraggingChanged(false),
            feedback: Material(
              color: Colors.transparent,
              child: KbGlassPanel.reading(
                constraints: const BoxConstraints(maxWidth: 220),
                borderRadius: kb.borderRadiusFull,
                shadows: kb.shadowOverlay,
                padding: const EdgeInsets.symmetric(
                  horizontal: 12,
                  vertical: 6,
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(LucideIcons.fileText, size: 13.5, color: kb.amber),
                    const SizedBox(width: 6),
                    Flexible(
                      child: Text(
                        widget.title,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: kb.uiTextStyle(fontSize: 13, color: kb.ink),
                      ),
                    ),
                  ],
                ),
              ),
            ),
            childWhenDragging: Opacity(opacity: .42, child: widget.child),
            child: widget.child,
          ),
          if (hover != null)
            Positioned.fill(
              child: IgnorePointer(
                child: DecoratedBox(
                  decoration: BoxDecoration(
                    color: hover == TreeDropKind.inside ? kb.well : null,
                    border: switch (hover) {
                      TreeDropKind.before => Border(
                        top: BorderSide(color: kb.amber, width: 2),
                      ),
                      TreeDropKind.after => Border(
                        bottom: BorderSide(color: kb.amber, width: 2),
                      ),
                      TreeDropKind.inside => Border.all(
                        color: kb.amber.withValues(alpha: 0.65),
                        width: 1,
                      ),
                      _ => null,
                    },
                    borderRadius: kb.borderRadiusFull,
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}
