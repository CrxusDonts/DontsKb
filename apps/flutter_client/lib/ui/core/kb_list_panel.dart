// Shares Flutter Material Divider/Semantics with workspace pages.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import 'kb_figure.dart';
import 'kb_glass.dart';
import 'kb_motion.dart';
import 'kb_tokens.dart';

/// Visual state for a [KbListRow]. At most one row per list should be [current].
enum KbListRowState { normal, current, inactive }

/// Native 26px floating glass list panel (`DESIGN.md` §4).
///
/// Renders optional 15pt/w600 `ink2` section [title] above the panel, wraps
/// [children] with 4pt vertical padding, and separates rows with 0.5pt
/// [KbTokens.hairline] dividers inset by [dividerIndent] (default `60.0`).
class KbListPanel extends StatelessWidget {
  const KbListPanel({
    super.key,
    required this.children,
    this.title,
    this.trailing,
    this.footer,
    this.material = KbGlassMaterial.glass,
    this.enableBlur = true,
    this.dividerIndent = 60.0,
    this.showDividers = true,
    this.margin = EdgeInsets.zero,
    this.padding = const EdgeInsets.symmetric(vertical: 4),
  });

  final List<Widget> children;
  final String? title;
  final Widget? trailing;
  final String? footer;
  final KbGlassMaterial material;
  final bool enableBlur;
  final double dividerIndent;
  final bool showDividers;
  final EdgeInsetsGeometry margin;
  final EdgeInsetsGeometry padding;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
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
            material: material,
            radius: kb.radiusPanel,
            enableBlur: enableBlur,
            padding: padding,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                for (var i = 0; i < children.length; i++) ...<Widget>[
                  children[i],
                  if (showDividers && i < children.length - 1)
                    Divider(
                      height: 0.5,
                      thickness: 0.5,
                      indent: dividerIndent,
                      endIndent: 0,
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
                  fontSize: 13,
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

/// Native list row (54pt single-line / 66pt with [subtitle]), bare 18pt icon in
/// a 30pt leading column, 12pt gap, tabular trailing value, optional chevron,
/// and optional [isCurrent] amber highlight.
class KbListRow extends StatefulWidget {
  const KbListRow({
    super.key,
    required this.title,
    this.subtitle,
    this.icon,
    this.leading,
    this.trailingText,
    this.trailing,
    this.showChevron = false,
    this.isCurrent = false,
    this.state,
    this.dense = false,
    this.onTap,
    this.padding,
  });

  final String title;
  final String? subtitle;
  final IconData? icon;
  final Widget? leading;
  final String? trailingText;
  final Widget? trailing;
  final bool showChevron;
  final bool isCurrent;
  final KbListRowState? state;
  final bool dense;
  final VoidCallback? onTap;
  final EdgeInsetsGeometry? padding;

  @override
  State<KbListRow> createState() => _KbListRowState();
}

class _KbListRowState extends State<KbListRow> {
  bool _hovered = false;
  bool _pressed = false;
  bool _focused = false;

  KbListRowState get _resolvedState =>
      widget.state ??
      (widget.isCurrent ? KbListRowState.current : KbListRowState.normal);

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final state = _resolvedState;
    final interactive = widget.onTap != null;
    final hasSubtitle = widget.subtitle != null && widget.subtitle!.isNotEmpty;
    final minHeight = widget.dense
        ? (hasSubtitle ? 54.0 : 44.0)
        : (hasSubtitle ? 66.0 : 54.0);

    final iconColor = switch (state) {
      KbListRowState.current => kb.amber,
      KbListRowState.inactive => kb.ink3,
      KbListRowState.normal => kb.ink2,
    };
    final titleColor = state == KbListRowState.inactive ? kb.ink2 : kb.ink;
    final subtitleColor = state == KbListRowState.current ? kb.amber : kb.ink2;
    final trailingColor = state == KbListRowState.current ? kb.ink : kb.ink2;

    final Widget? leadingSlot = widget.leading != null
        ? SizedBox(width: 30, child: Center(child: widget.leading))
        : widget.icon != null
        ? SizedBox(
            width: 30,
            child: Center(
              child: Icon(
                widget.icon,
                size: widget.dense ? 16 : 18,
                color: iconColor,
              ),
            ),
          )
        : null;

    Widget row = AnimatedContainer(
      duration: KbMotion.overlayOf(context),
      curve: KbMotion.curve,
      constraints: BoxConstraints(minHeight: minHeight),
      padding:
          widget.padding ??
          const EdgeInsets.symmetric(horizontal: 18, vertical: 8),
      decoration: BoxDecoration(
        color: interactive && (_hovered || _pressed)
            ? kb.hover
            : Colors.transparent,
        border: _focused ? Border.all(color: kb.amber, width: 1.5) : null,
      ),
      child: Row(
        children: <Widget>[
          if (leadingSlot != null) ...<Widget>[
            leadingSlot,
            const SizedBox(width: 12),
          ],
          Expanded(
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                Text(
                  widget.title,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: kb.uiTextStyle(
                    fontSize: widget.dense ? 15 : 17,
                    fontWeight: state == KbListRowState.current
                        ? FontWeight.w600
                        : FontWeight.w400,
                    height: 1.3,
                    color: titleColor,
                  ),
                ),
                if (hasSubtitle) ...<Widget>[
                  const SizedBox(height: 2),
                  Text(
                    widget.subtitle!,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: kb.uiTextStyle(
                      fontSize: widget.dense ? 13 : 15,
                      fontWeight: FontWeight.w400,
                      height: 1.3,
                      color: subtitleColor,
                    ),
                  ),
                ],
              ],
            ),
          ),
          if (widget.trailing != null ||
              widget.trailingText != null ||
              widget.showChevron) ...<Widget>[
            const SizedBox(width: 10),
            Row(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                if (widget.trailing != null)
                  widget.trailing!
                else if (widget.trailingText != null)
                  Text(
                    widget.trailingText!,
                    style: kb.tabularTextStyle(
                      fontSize: widget.dense ? 14 : 17,
                      fontWeight: state == KbListRowState.current
                          ? FontWeight.w600
                          : FontWeight.w400,
                      height: 1.3,
                      color: trailingColor,
                    ),
                  ),
                if (widget.showChevron) ...<Widget>[
                  if (widget.trailing != null || widget.trailingText != null)
                    const SizedBox(width: 8),
                  Icon(LucideIcons.chevronRight, size: 14, color: kb.ink3),
                ],
              ],
            ),
          ],
        ],
      ),
    );

    if (!interactive) return row;

    return Semantics(
      button: true,
      selected: state == KbListRowState.current,
      child: Focus(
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
            child: KbMotion.isReduced(context)
                ? row
                : AnimatedScale(
                    scale: _pressed ? 0.985 : 1.0,
                    duration: KbMotion.pressOf(context),
                    curve: KbMotion.curve,
                    child: AnimatedOpacity(
                      opacity: _pressed ? 0.78 : 1.0,
                      duration: KbMotion.pressOf(context),
                      curve: KbMotion.curve,
                      child: row,
                    ),
                  ),
          ),
        ),
      ),
    );
  }
}

/// Native 24px single-row shortcut / next-up glass panel (72pt tall, 22pt amber
/// glyph in a 30pt column, 17pt/w600 title, 15pt `ink2` subtitle, trailing
/// chevron).
class KbSingleRowPanel extends StatefulWidget {
  const KbSingleRowPanel({
    super.key,
    required this.title,
    this.subtitle,
    this.icon,
    this.trailing,
    this.showChevron = true,
    this.onTap,
    this.enableBlur = true,
  });

  final String title;
  final String? subtitle;
  final IconData? icon;
  final Widget? trailing;
  final bool showChevron;
  final VoidCallback? onTap;
  final bool enableBlur;

  @override
  State<KbSingleRowPanel> createState() => _KbSingleRowPanelState();
}

class _KbSingleRowPanelState extends State<KbSingleRowPanel> {
  bool _hovered = false;
  bool _pressed = false;
  bool _focused = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final interactive = widget.onTap != null;
    final panel = KbGlassPanel(
      radius: kb.radiusTile,
      enableBlur: widget.enableBlur,
      constraints: const BoxConstraints(minHeight: 72),
      child: AnimatedContainer(
        duration: KbMotion.overlayOf(context),
        curve: KbMotion.curve,
        decoration: BoxDecoration(
          color: interactive && (_hovered || _pressed)
              ? kb.hover
              : Colors.transparent,
          borderRadius: kb.borderRadiusTile,
          border: _focused ? Border.all(color: kb.amber, width: 1.5) : null,
        ),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 12),
          child: Row(
            children: <Widget>[
              if (widget.icon != null) ...<Widget>[
                SizedBox(
                  width: 30,
                  child: Center(
                    child: Icon(widget.icon, size: 22, color: kb.amber),
                  ),
                ),
                const SizedBox(width: 14),
              ],
              Expanded(
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: <Widget>[
                    Text(
                      widget.title,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: kb.uiTextStyle(
                        fontSize: 17,
                        fontWeight: FontWeight.w600,
                        height: 1.3,
                        color: kb.ink,
                      ),
                    ),
                    if (widget.subtitle != null &&
                        widget.subtitle!.isNotEmpty) ...<Widget>[
                      const SizedBox(height: 2),
                      Text(
                        widget.subtitle!,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: kb.uiTextStyle(
                          fontSize: 15,
                          fontWeight: FontWeight.w400,
                          height: 1.3,
                          color: kb.ink2,
                        ),
                      ),
                    ],
                  ],
                ),
              ),
              if (widget.trailing != null) ...<Widget>[
                const SizedBox(width: 8),
                widget.trailing!,
              ],
              if (widget.showChevron) ...<Widget>[
                const SizedBox(width: 8),
                Icon(LucideIcons.chevronRight, size: 15, color: kb.ink3),
              ],
            ],
          ),
        ),
      ),
    );

    if (!interactive) return panel;

    return Semantics(
      button: true,
      child: Focus(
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
            child: KbMotion.isReduced(context)
                ? panel
                : AnimatedScale(
                    scale: _pressed ? 0.985 : 1.0,
                    duration: KbMotion.fastOf(context),
                    curve: KbMotion.curve,
                    child: AnimatedOpacity(
                      opacity: _pressed ? 0.7 : 1.0,
                      duration: KbMotion.fastOf(context),
                      curve: KbMotion.curve,
                      child: panel,
                    ),
                  ),
          ),
        ),
      ),
    );
  }
}

/// Native 24px glass stat tile (`18×16` padding, 15pt/w600 `ink2` label, 36pt
/// [KbFigure], optional 15pt `ink2` note).
class KbStatTile extends StatelessWidget {
  const KbStatTile({
    super.key,
    required this.label,
    this.value,
    this.unit,
    this.unitPrefix = false,
    this.parts,
    this.note,
    this.material = KbGlassMaterial.glass,
    this.enableBlur = true,
  });

  final String label;
  final String? value;
  final String? unit;
  final bool unitPrefix;
  final List<KbFigurePart>? parts;
  final String? note;
  final KbGlassMaterial material;
  final bool enableBlur;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return KbGlassPanel(
      material: material,
      radius: kb.radiusTile,
      enableBlur: enableBlur,
      padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          Text(
            label,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: kb.uiTextStyle(
              fontSize: 15,
              fontWeight: FontWeight.w600,
              height: 1.3,
              color: kb.ink2,
            ),
          ),
          const SizedBox(height: 6),
          KbFigure(
            size: KbFigureSize.tile,
            value: value,
            unit: unit,
            unitPrefix: unitPrefix,
            parts: parts,
          ),
          if (note != null && note!.isNotEmpty) ...<Widget>[
            const SizedBox(height: 2),
            Text(
              note!,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: kb.uiTextStyle(
                fontSize: 15,
                fontWeight: FontWeight.w400,
                height: 1.3,
                color: kb.ink2,
              ),
            ),
          ],
        ],
      ),
    );
  }
}

/// Label/value column item for [KbStamps].
@immutable
class KbStampItem {
  const KbStampItem({required this.label, required this.value});

  final String label;
  final String value;
}

/// Native 3-column summary stamps at the foot of a chart/summary panel:
/// left-aligned first, centered middle, right-aligned last (`13pt ink2` label +
/// `17pt/w600 ink` tabular value).
class KbStamps extends StatelessWidget {
  const KbStamps({super.key, required this.items});

  final List<KbStampItem> items;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Row(
      children: <Widget>[
        for (var i = 0; i < items.length; i++)
          Expanded(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: items.length >= 3 && i == items.length - 1
                  ? CrossAxisAlignment.end
                  : items.length >= 3 && i > 0
                  ? CrossAxisAlignment.center
                  : CrossAxisAlignment.start,
              children: <Widget>[
                Text(
                  items[i].label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: kb.uiTextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w400,
                    height: 1.25,
                    color: kb.ink2,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  items[i].value,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: kb.tabularTextStyle(
                    fontSize: 17,
                    fontWeight: FontWeight.w600,
                    height: 1.25,
                    color: kb.ink,
                  ),
                ),
              ],
            ),
          ),
      ],
    );
  }
}
