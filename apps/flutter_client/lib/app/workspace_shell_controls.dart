// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../ui/core/ui_core.dart';

/// Native sidebar navigation row with capsule active pill (`well` fill, amber
/// icon, semibold ink label), bare icons, amber focus ring, and zero ripple.
class WorkspaceNavItem extends StatefulWidget {
  const WorkspaceNavItem({
    super.key,
    required this.label,
    required this.icon,
    required this.onTap,
    this.selected = false,
    this.trailing,
    this.tooltip,
  });

  final String label;
  final IconData icon;
  final VoidCallback onTap;
  final bool selected;
  final Widget? trailing;
  final String? tooltip;

  @override
  State<WorkspaceNavItem> createState() => _WorkspaceNavItemState();
}

class _WorkspaceNavItemState extends State<WorkspaceNavItem> {
  bool _hovered = false;
  bool _focused = false;
  bool _pressed = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final reduced = KbMotion.isReduced(context);
    final background = widget.selected
        ? kb.well
        : _pressed || _hovered
        ? kb.hover
        : Colors.transparent;
    final iconColor = widget.selected
        ? kb.amber
        : _hovered
        ? kb.ink
        : kb.ink2;
    final labelColor = widget.selected || _hovered ? kb.ink : kb.ink2;

    Widget row = Semantics(
      button: true,
      selected: widget.selected,
      label: widget.label,
      child: Focus(
        onFocusChange: (focused) => setState(() => _focused = focused),
        onKeyEvent: (node, event) {
          if (event is KeyDownEvent &&
              (event.logicalKey == LogicalKeyboardKey.enter ||
                  event.logicalKey == LogicalKeyboardKey.space)) {
            widget.onTap();
            return KeyEventResult.handled;
          }
          return KeyEventResult.ignored;
        },
        child: MouseRegion(
          cursor: SystemMouseCursors.click,
          onEnter: (_) => setState(() => _hovered = true),
          onExit: (_) => setState(() {
            _hovered = false;
            _pressed = false;
          }),
          child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTapDown: (_) => setState(() => _pressed = true),
            onTapUp: (_) => setState(() => _pressed = false),
            onTapCancel: () => setState(() => _pressed = false),
            onTap: widget.onTap,
            child: AnimatedScale(
              scale: _pressed && !reduced ? 0.985 : 1.0,
              duration: KbMotion.pressOf(context),
              curve: KbMotion.curve,
              child: AnimatedContainer(
                duration: KbMotion.overlayOf(context),
                curve: KbMotion.curve,
                height: 34,
                padding: const EdgeInsets.symmetric(horizontal: 11),
                decoration: BoxDecoration(
                  color: background,
                  borderRadius: kb.borderRadiusFull,
                  border: _focused
                      ? Border.all(color: kb.amber, width: 1.5)
                      : null,
                ),
                child: Row(
                  children: <Widget>[
                    TweenAnimationBuilder<Color?>(
                      tween: ColorTween(end: iconColor),
                      duration: KbMotion.overlayOf(context),
                      curve: KbMotion.curve,
                      builder: (context, color, _) => Icon(
                        widget.icon,
                        size: 16,
                        color: color ?? iconColor,
                      ),
                    ),
                    const SizedBox(width: 9),
                    Expanded(
                      child: TweenAnimationBuilder<Color?>(
                        tween: ColorTween(end: labelColor),
                        duration: KbMotion.overlayOf(context),
                        curve: KbMotion.curve,
                        builder: (context, color, _) => Text(
                          widget.label,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: kb.uiTextStyle(
                            fontSize: 13.5,
                            fontWeight: widget.selected
                                ? FontWeight.w600
                                : FontWeight.w400,
                            height: 1.25,
                            color: color ?? labelColor,
                          ),
                        ),
                      ),
                    ),
                    if (widget.trailing != null) ...<Widget>[
                      const SizedBox(width: 6),
                      widget.trailing!,
                    ],
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );

    if (widget.tooltip != null) {
      row = Tooltip(message: widget.tooltip!, child: row);
    }

    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 1.5),
      child: row,
    );
  }
}

/// Compact Native circular icon button with amber selected highlight, hover
/// transition, required accessible tooltip, and no Material ripple.
class WorkspaceIconButton extends StatefulWidget {
  const WorkspaceIconButton({
    super.key,
    required this.tooltip,
    required this.icon,
    required this.onPressed,
    this.selected = false,
    this.busy = false,
    this.size = 30,
    this.iconSize = 15,
    this.color,
  });

  final String tooltip;
  final IconData icon;
  final VoidCallback? onPressed;
  final bool selected;
  final bool busy;
  final double size;
  final double iconSize;
  final Color? color;

  @override
  State<WorkspaceIconButton> createState() => _WorkspaceIconButtonState();
}

class _WorkspaceIconButtonState extends State<WorkspaceIconButton> {
  bool _hovered = false;
  bool _pressed = false;
  bool _focused = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final enabled = widget.onPressed != null;
    final bg = widget.selected
        ? kb.well
        : (_hovered && enabled)
        ? kb.hover
        : Colors.transparent;
    final fg = !enabled
        ? kb.ink3
        : widget.selected
        ? kb.amber
        : widget.color ?? (_hovered ? kb.ink : kb.ink2);

    return Tooltip(
      message: widget.tooltip,
      child: Semantics(
        button: true,
        enabled: enabled,
        label: widget.tooltip,
        child: Focus(
          onFocusChange: (focused) => setState(() => _focused = focused),
          onKeyEvent: (node, event) {
            if (enabled &&
                event is KeyDownEvent &&
                (event.logicalKey == LogicalKeyboardKey.enter ||
                    event.logicalKey == LogicalKeyboardKey.space)) {
              widget.onPressed?.call();
              return KeyEventResult.handled;
            }
            return KeyEventResult.ignored;
          },
          child: MouseRegion(
            cursor: enabled
                ? SystemMouseCursors.click
                : SystemMouseCursors.basic,
            onEnter: (_) => setState(() => _hovered = true),
            onExit: (_) => setState(() {
              _hovered = false;
              _pressed = false;
            }),
            child: GestureDetector(
              behavior: HitTestBehavior.opaque,
              onTapDown: enabled
                  ? (_) => setState(() => _pressed = true)
                  : null,
              onTapUp: enabled ? (_) => setState(() => _pressed = false) : null,
              onTapCancel: enabled
                  ? () => setState(() => _pressed = false)
                  : null,
              onTap: widget.onPressed,
              child: AnimatedScale(
                scale: (_pressed && enabled && !KbMotion.isReduced(context))
                    ? 0.96
                    : 1.0,
                duration: KbMotion.pressOf(context),
                curve: KbMotion.curve,
                child: AnimatedOpacity(
                  opacity: (_pressed && enabled && !KbMotion.isReduced(context))
                      ? 0.72
                      : 1.0,
                  duration: KbMotion.pressOf(context),
                  curve: KbMotion.curve,
                  child: AnimatedContainer(
                    duration: KbMotion.overlayOf(context),
                    curve: KbMotion.curve,
                    width: widget.size,
                    height: widget.size,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(
                      color: bg,
                      borderRadius: kb.borderRadiusFull,
                      border: _focused
                          ? Border.all(color: kb.amber, width: 1.5)
                          : null,
                    ),
                    child: widget.busy
                        ? KbSpinner(color: fg)
                        : Icon(widget.icon, size: widget.iconSize, color: fg),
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
