import 'dart:math';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import '../agent/agent_page_reference.dart';
import 'document_tree_move.dart';

class DocumentTreeRow extends StatefulWidget {
  const DocumentTreeRow({
    super.key,
    required this.item,
    required this.focus,
    required this.selected,
    required this.expanded,
    required this.onOpen,
    required this.onToggle,
    required this.onMenu,
    required this.onKey,
    required this.onBlur,
    this.onCreateChild,
    this.keyboardDrop,
    this.agentReference,
  });

  final DocumentTreeItem item;
  final FocusNode focus;
  final bool selected;
  final bool expanded;
  final VoidCallback onOpen;
  final VoidCallback onToggle;
  final void Function(Offset anchor) onMenu;
  final KeyEventResult Function(KeyEvent event) onKey;
  final VoidCallback onBlur;
  final VoidCallback? onCreateChild;
  final TreeDropKind? keyboardDrop;
  final AgentPageReference? agentReference;

  @override
  State<DocumentTreeRow> createState() => _DocumentTreeRowState();
}

class _DocumentTreeRowState extends State<DocumentTreeRow>
    with AutomaticKeepAliveClientMixin<DocumentTreeRow> {
  bool _hovered = false;
  bool _focused = false;

  @override
  bool get wantKeepAlive => _focused;

  @override
  Widget build(BuildContext context) {
    super.build(context);
    final kb = context.kb;
    final drop = widget.keyboardDrop;
    final item = widget.item;
    final isHighlighted = widget.selected || drop == TreeDropKind.inside;
    final mark = BorderSide(color: kb.primary, width: 2);
    final showActions = _hovered || _focused || widget.selected;
    final fg = widget.selected ? kb.fg : kb.fg;
    final iconColor = widget.selected ? kb.fg : kb.fgMuted;

    return Padding(
      padding: const EdgeInsets.only(bottom: 2),
      child: Focus(
        canRequestFocus: false,
        skipTraversal: true,
        onFocusChange: (active) {
          setState(() => _focused = active);
          updateKeepAlive();
          if (!active) widget.onBlur();
        },
        onKeyEvent: (_, event) => widget.focus.hasPrimaryFocus
            ? widget.onKey(event)
            : KeyEventResult.ignored,
        child: MouseRegion(
          onEnter: (_) => setState(() => _hovered = true),
          onExit: (_) => setState(() => _hovered = false),
          child: Semantics(
            selected: widget.selected,
            expanded: item.hasChildren ? widget.expanded : null,
            child: Material(
              color: isHighlighted ? kb.subtle : Colors.transparent,
              borderRadius: kb.borderRadiusMenuItem,
              child: DecoratedBox(
                decoration: BoxDecoration(
                  borderRadius: kb.borderRadiusMenuItem,
                  border: switch (drop) {
                    TreeDropKind.before => Border(top: mark),
                    TreeDropKind.after => Border(bottom: mark),
                    TreeDropKind.inside => Border.all(
                      color: kb.primary.withValues(alpha: 0.45),
                      width: 1,
                    ),
                    _ => null,
                  },
                ),
                child: InkWell(
                  focusNode: widget.focus,
                  borderRadius: kb.borderRadiusMenuItem,
                  hoverColor: isHighlighted ? Colors.transparent : kb.hover,
                  focusColor: kb.ring,
                  splashFactory: NoSplash.splashFactory,
                  onTap: widget.onOpen,
                  onSecondaryTapUp: (details) {
                    widget.focus.requestFocus();
                    widget.onMenu(details.globalPosition);
                  },
                  child: Row(
                    children: [
                      SizedBox(width: min(item.depth, 8) * 16.0 + 4),
                      if (item.hasChildren)
                        SizedBox(
                          width: 20,
                          height: 28,
                          child: Tooltip(
                            message:
                                '${widget.expanded ? '折叠' : '展开'}页面：${item.title}',
                            child: GestureDetector(
                              behavior: HitTestBehavior.opaque,
                              onTap: widget.onToggle,
                              child: Center(
                                child: AnimatedRotation(
                                  turns: widget.expanded ? 0.25 : 0,
                                  duration: KbMotion.fastOf(context),
                                  curve: KbMotion.curve,
                                  child: Icon(
                                    LucideIcons.chevronRight,
                                    size: 13,
                                    color: iconColor,
                                  ),
                                ),
                              ),
                            ),
                          ),
                        )
                      else
                        const SizedBox(width: 20),
                      Icon(
                        item.hasChildren
                            ? (widget.expanded
                                  ? LucideIcons.folderOpen
                                  : LucideIcons.folder)
                            : LucideIcons.fileText,
                        size: 14,
                        color: iconColor,
                      ),
                      const SizedBox(width: 7),
                      Expanded(
                        child: Text(
                          item.title,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: kb.uiTextStyle(
                            fontSize: 13,
                            fontWeight: widget.selected
                                ? FontWeight.w500
                                : FontWeight.w400,
                            color: fg,
                          ),
                        ),
                      ),
                      if (showActions)
                        IgnorePointer(
                          ignoring: !showActions,
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              if (widget.agentReference case final reference?)
                                _AgentReferenceGrip(
                                  reference: reference,
                                  color: iconColor,
                                  focus: widget.focus,
                                ),
                              if (widget.onCreateChild case final createChild?)
                                _TreeInlineAction(
                                  tooltip: '新建子页面：${item.title}',
                                  icon: LucideIcons.plus,
                                  color: iconColor,
                                  onTap: createChild,
                                ),
                              Builder(
                                builder: (anchor) => _TreeInlineAction(
                                  tooltip: '页面操作：${item.title}',
                                  icon: LucideIcons.ellipsis,
                                  color: iconColor,
                                  onTap: () {
                                    final box =
                                        anchor.findRenderObject()! as RenderBox;
                                    widget.onMenu(
                                      box.localToGlobal(
                                        box.size.bottomRight(Offset.zero),
                                      ),
                                    );
                                  },
                                ),
                              ),
                            ],
                          ),
                        ),
                      const SizedBox(width: 2),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _TreeInlineAction extends StatefulWidget {
  const _TreeInlineAction({
    required this.tooltip,
    required this.icon,
    required this.color,
    required this.onTap,
  });

  final String tooltip;
  final IconData icon;
  final Color color;
  final VoidCallback onTap;

  @override
  State<_TreeInlineAction> createState() => _TreeInlineActionState();
}

class _TreeInlineActionState extends State<_TreeInlineAction> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Tooltip(
      message: widget.tooltip,
      child: Semantics(
        button: true,
        label: widget.tooltip,
        child: MouseRegion(
          cursor: SystemMouseCursors.click,
          onEnter: (_) => setState(() => _hovered = true),
          onExit: (_) => setState(() => _hovered = false),
          child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTap: widget.onTap,
            child: AnimatedContainer(
              duration: KbMotion.fastOf(context),
              curve: KbMotion.curve,
              width: 22,
              height: 24,
              decoration: BoxDecoration(
                color: _hovered ? kb.hover : Colors.transparent,
                borderRadius: kb.borderRadiusMenuItem,
              ),
              alignment: Alignment.center,
              child: Icon(
                widget.icon,
                size: 13.5,
                color: _hovered ? kb.fg : widget.color,
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _AgentReferenceGrip extends StatelessWidget {
  const _AgentReferenceGrip({
    required this.reference,
    required this.color,
    required this.focus,
  });

  final AgentPageReference reference;
  final Color color;
  final FocusNode focus;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Draggable<AgentPageReference>(
      data: reference,
      maxSimultaneousDrags: 1,
      dragAnchorStrategy: pointerDragAnchorStrategy,
      feedback: Material(
        color: Colors.transparent,
        child: Container(
          constraints: const BoxConstraints(maxWidth: 220),
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
          decoration: BoxDecoration(
            color: kb.surface,
            borderRadius: kb.borderRadiusMenuItem,
            boxShadow: kb.shadowOverlay,
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(LucideIcons.fileText, size: 13, color: kb.fgMuted),
              const SizedBox(width: 6),
              Flexible(
                child: Text(
                  reference.title,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: kb.uiTextStyle(fontSize: 12.5),
                ),
              ),
            ],
          ),
        ),
      ),
      child: Tooltip(
        message: '拖拽到 Agent 输入框引用页面：${reference.title}',
        child: GestureDetector(
          onTap: focus.requestFocus,
          excludeFromSemantics: true,
          child: MouseRegion(
            cursor: SystemMouseCursors.grab,
            child: SizedBox(
              width: 18,
              height: 26,
              child: Icon(LucideIcons.gripVertical, size: 13, color: color),
            ),
          ),
        ),
      ),
    );
  }
}
