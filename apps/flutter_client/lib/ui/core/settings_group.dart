// Shares Flutter Material Ink/Divider semantics with workspace pages.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import 'kb_glass.dart';
import 'kb_motion.dart';
import 'kb_tokens.dart';

/// Native 26px floating frosted-glass settings group container (`DESIGN.md` §4).
class SettingsGroup extends StatelessWidget {
  const SettingsGroup({
    super.key,
    this.title,
    this.trailing,
    this.footer,
    required this.children,
    this.margin = const EdgeInsets.only(bottom: 14),
    this.enableBlur = true,
  });

  /// Optional 15px/w600 `ink2` section label above the glass panel.
  final String? title;

  /// Optional widget aligned to the right of [title].
  final Widget? trailing;

  /// Optional muted caption rendered below the glass panel.
  final String? footer;

  /// Rows rendered inside the group; 0.5px hairlines are inserted between items
  /// with no trailing divider after the final row.
  final List<Widget> children;

  /// Outer spacing around the group. Defaults to `14px` bottom gap.
  final EdgeInsetsGeometry margin;

  /// Whether backdrop blur is active on the glass panel.
  final bool enableBlur;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final visibleChildren = children;

    return Padding(
      padding: margin,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          if (title != null || trailing != null)
            Padding(
              padding: const EdgeInsets.only(left: 18, right: 18, bottom: 8),
              child: Row(
                children: <Widget>[
                  if (title != null)
                    Expanded(
                      child: Text(
                        title!,
                        style: kb.uiTextStyle(
                          fontSize: 15,
                          fontWeight: FontWeight.w600,
                          height: 1.3,
                          color: kb.ink2,
                        ),
                      ),
                    ),
                  ?trailing,
                ],
              ),
            ),
          KbGlassPanel(
            radius: kb.radiusPanel,
            enableBlur: enableBlur,
            padding: const EdgeInsets.symmetric(vertical: 4),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                for (var i = 0; i < visibleChildren.length; i++) ...<Widget>[
                  visibleChildren[i],
                  if (i < visibleChildren.length - 1)
                    Divider(
                      height: 0.5,
                      thickness: 0.5,
                      indent: 18,
                      color: kb.hairline,
                    ),
                ],
              ],
            ),
          ),
          if (footer != null)
            Padding(
              padding: const EdgeInsets.only(left: 18, right: 18, top: 8),
              child: Text(
                footer!,
                style: kb.uiTextStyle(
                  fontSize: 12.5,
                  height: 1.45,
                  color: kb.ink2,
                ),
              ),
            ),
        ],
      ),
    );
  }
}

/// Single row inside a [SettingsGroup]: system-UI title + optional description
/// on the left, control on the right, and optional inline [expandedChild].
class SettingsRow extends StatefulWidget {
  const SettingsRow({
    super.key,
    required this.title,
    this.description,
    this.descriptionMaxLines = 2,
    this.leading,
    this.trailing,
    this.expandedChild,
    this.onTap,
    this.padding = const EdgeInsets.symmetric(horizontal: 18, vertical: 13),
  });

  final String title;
  final String? description;
  final int? descriptionMaxLines;
  final Widget? leading;
  final Widget? trailing;
  final Widget? expandedChild;
  final VoidCallback? onTap;
  final EdgeInsetsGeometry padding;

  @override
  State<SettingsRow> createState() => _SettingsRowState();
}

class _SettingsRowState extends State<SettingsRow> {
  bool _hovered = false;
  bool _pressed = false;
  bool _focused = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final interactive = widget.onTap != null;

    final labelColumn = Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        Text(
          widget.title,
          style: kb.uiTextStyle(
            fontSize: 15,
            fontWeight: FontWeight.w500,
            height: 1.35,
            color: kb.ink,
          ),
        ),
        if (widget.description != null) ...<Widget>[
          const SizedBox(height: 2),
          Text(
            widget.description!,
            maxLines: widget.descriptionMaxLines,
            overflow: widget.descriptionMaxLines != null
                ? TextOverflow.ellipsis
                : null,
            style: kb.uiTextStyle(
              fontSize: 13,
              fontWeight: FontWeight.w400,
              height: 1.4,
              color: kb.ink2,
            ),
          ),
        ],
      ],
    );

    final keepInlineTrailing =
        widget.trailing is Switch || widget.trailing is ShadSwitch;

    Widget rowContent = Padding(
      padding: widget.padding,
      child: widget.trailing == null || keepInlineTrailing
          ? Row(
              crossAxisAlignment: CrossAxisAlignment.center,
              children: <Widget>[
                if (widget.leading != null) ...<Widget>[
                  widget.leading!,
                  const SizedBox(width: 12),
                ],
                Expanded(child: labelColumn),
                if (widget.trailing != null) ...<Widget>[
                  const SizedBox(width: 12),
                  widget.trailing!,
                ],
              ],
            )
          : LayoutBuilder(
              builder: (context, constraints) {
                final stackTrailing =
                    constraints.hasBoundedWidth && constraints.maxWidth < 420;
                if (!stackTrailing) {
                  return Row(
                    crossAxisAlignment: CrossAxisAlignment.center,
                    children: <Widget>[
                      if (widget.leading != null) ...<Widget>[
                        widget.leading!,
                        const SizedBox(width: 12),
                      ],
                      Expanded(child: labelColumn),
                      const SizedBox(width: 12),
                      widget.trailing!,
                    ],
                  );
                }
                return Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  mainAxisSize: MainAxisSize.min,
                  children: <Widget>[
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.center,
                      children: <Widget>[
                        if (widget.leading != null) ...<Widget>[
                          widget.leading!,
                          const SizedBox(width: 12),
                        ],
                        Expanded(child: labelColumn),
                      ],
                    ),
                    const SizedBox(height: 8),
                    Align(
                      alignment: Alignment.centerLeft,
                      child: widget.trailing!,
                    ),
                  ],
                );
              },
            ),
    );

    if (interactive) {
      final reduced = KbMotion.isReduced(context);
      rowContent = Focus(
        onFocusChange: (focused) => setState(() => _focused = focused),
        onKeyEvent: (_, event) {
          if (event is KeyDownEvent &&
              (event.logicalKey == LogicalKeyboardKey.enter ||
                  event.logicalKey == LogicalKeyboardKey.space)) {
            widget.onTap?.call();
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
                decoration: BoxDecoration(
                  color: _hovered || _pressed ? kb.hover : Colors.transparent,
                  border: _focused
                      ? Border.all(color: kb.amber, width: 1.5)
                      : null,
                ),
                child: rowContent,
              ),
            ),
          ),
        ),
      );
    }

    if (widget.expandedChild == null) {
      return rowContent;
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        rowContent,
        Container(
          decoration: BoxDecoration(
            color: kb.well.withValues(alpha: 0.55),
            border: Border(top: BorderSide(color: kb.hairline, width: 0.5)),
          ),
          padding: const EdgeInsets.fromLTRB(18, 12, 18, 12),
          child: widget.expandedChild,
        ),
      ],
    );
  }
}
