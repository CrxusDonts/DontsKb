// Shares Flutter Material Ink/Divider semantics with workspace pages.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import 'kb_tokens.dart';

/// Diffused-shadow 18px-radius settings card container matching Light Editorial
/// Paper `SettingsGroup` (`docs/design/design-system.md`).
class SettingsGroup extends StatelessWidget {
  const SettingsGroup({
    super.key,
    this.title,
    this.trailing,
    this.footer,
    required this.children,
    this.margin = const EdgeInsets.only(bottom: 14),
  });

  /// Optional 12px muted header above the group card.
  final String? title;

  /// Optional widget aligned to the right of [title].
  final Widget? trailing;

  /// Optional muted caption rendered below the group card.
  final String? footer;

  /// Rows rendered inside the group; 1px hairlines are inserted between items
  /// with no trailing divider after the final row.
  final List<Widget> children;

  /// Outer spacing around the group. Defaults to `14px` bottom gap.
  final EdgeInsetsGeometry margin;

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
              padding: const EdgeInsets.only(left: 2, right: 2, bottom: 6),
              child: Row(
                children: <Widget>[
                  if (title != null)
                    Expanded(
                      child: Text(
                        title!,
                        style: kb.uiTextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w500,
                          color: kb.fgMuted,
                        ),
                      ),
                    ),
                  ?trailing,
                ],
              ),
            ),
          Container(
            decoration: BoxDecoration(
              color: kb.surface,
              borderRadius: kb.borderRadiusGroup,
              boxShadow: kb.shadowCard,
            ),
            clipBehavior: Clip.antiAlias,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                for (var i = 0; i < visibleChildren.length; i++) ...<Widget>[
                  visibleChildren[i],
                  if (i < visibleChildren.length - 1)
                    Divider(
                      height: 1,
                      thickness: 1,
                      color: kb.line.withValues(alpha: 0.7),
                    ),
                ],
              ],
            ),
          ),
          if (footer != null)
            Padding(
              padding: const EdgeInsets.only(left: 2, right: 2, top: 6),
              child: Text(
                footer!,
                style: kb.uiTextStyle(
                  fontSize: 11.5,
                  height: 1.45,
                  color: kb.fgFaint,
                ),
              ),
            ),
        ],
      ),
    );
  }
}

/// Single row inside a [SettingsGroup]: 13px label + optional 11.5px
/// description on the left, control on the right, and optional inline
/// [expandedChild] rendered beneath the row.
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
    this.padding = const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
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
            fontSize: 13,
            fontWeight: FontWeight.w500,
            height: 1.35,
            color: kb.fg,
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
              fontSize: 11.5,
              fontWeight: FontWeight.w400,
              height: 1.4,
              color: kb.fgMuted,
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
                  const SizedBox(width: 10),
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
                        const SizedBox(width: 10),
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
                          const SizedBox(width: 10),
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
          onExit: (_) => setState(() => _hovered = false),
          child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTap: widget.onTap,
            child: DecoratedBox(
              decoration: BoxDecoration(
                color: _hovered ? kb.hover : Colors.transparent,
                border: _focused
                    ? Border.all(color: kb.primary, width: 1.5)
                    : null,
              ),
              child: rowContent,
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
            color: kb.paper,
            border: Border(
              top: BorderSide(color: kb.line.withValues(alpha: 0.7)),
            ),
          ),
          padding: const EdgeInsets.fromLTRB(14, 12, 14, 12),
          child: widget.expandedChild,
        ),
      ],
    );
  }
}
