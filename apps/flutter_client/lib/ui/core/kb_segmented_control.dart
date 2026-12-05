// Shares Flutter Material colors and cursors with Native controls.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import 'kb_motion.dart';
import 'kb_tokens.dart';

/// Option item displayed inside [KbSegmentedControl].
class KbSegmentedOption<T> {
  const KbSegmentedOption({
    required this.value,
    required this.label,
    this.icon,
    this.key,
  });

  final T value;
  final String label;
  final IconData? icon;
  final Key? key;
}

/// Native full-capsule segmented control (`well` track + raised `segmentThumb`
/// pill with `shadowSegment`, `DESIGN.md` §4).
class KbSegmentedControl<T> extends StatelessWidget {
  const KbSegmentedControl({
    super.key,
    required this.value,
    required this.options,
    required this.onChanged,
    this.enabled = true,
    this.compact = false,
    this.expand = false,
    this.semanticLabel,
    this.trackColor,
    this.trackBorder,
    this.trackRadius,
    this.trackPadding,
    this.itemPadding,
    this.fontSize,
    this.selectedFontWeight,
  });

  final T value;
  final List<KbSegmentedOption<T>> options;
  final ValueChanged<T>? onChanged;
  final bool enabled;
  final bool compact;
  final bool expand;
  final String? semanticLabel;
  final Color? trackColor;
  final BoxBorder? trackBorder;
  final BorderRadiusGeometry? trackRadius;
  final EdgeInsetsGeometry? trackPadding;
  final EdgeInsetsGeometry? itemPadding;
  final double? fontSize;
  final FontWeight? selectedFontWeight;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final interactive = enabled && onChanged != null;
    final effectiveTrackPadding = trackPadding ?? const EdgeInsets.all(2);
    final effectiveItemPadding =
        itemPadding ??
        (compact
            ? const EdgeInsets.symmetric(horizontal: 10, vertical: 4)
            : const EdgeInsets.symmetric(horizontal: 12, vertical: 5));

    final children = <Widget>[
      for (final option in options)
        _KbSegmentItem(
          key: option.key,
          label: option.label,
          icon: option.icon,
          selected: option.value == value,
          enabled: interactive,
          expand: expand,
          padding: effectiveItemPadding,
          fontSize: fontSize ?? (compact ? 12 : 13),
          selectedFontWeight: selectedFontWeight ?? FontWeight.w600,
          onTap: interactive
              ? () {
                  if (option.value != value) onChanged!(option.value);
                }
              : null,
        ),
    ];

    final control = Container(
      constraints: BoxConstraints(minHeight: compact ? 28 : 32),
      padding: effectiveTrackPadding,
      decoration: BoxDecoration(
        color: trackColor ?? kb.well,
        borderRadius: trackRadius ?? kb.borderRadiusFull,
        border: trackBorder,
      ),
      child: Row(
        mainAxisSize: expand ? MainAxisSize.max : MainAxisSize.min,
        children: expand
            ? <Widget>[for (final child in children) Expanded(child: child)]
            : children,
      ),
    );
    if (semanticLabel == null) return control;
    return Semantics(label: semanticLabel, child: control);
  }
}

class _KbSegmentItem extends StatefulWidget {
  const _KbSegmentItem({
    super.key,
    required this.label,
    required this.selected,
    required this.enabled,
    required this.expand,
    required this.padding,
    required this.fontSize,
    required this.selectedFontWeight,
    required this.onTap,
    this.icon,
  });

  final String label;
  final IconData? icon;
  final bool selected;
  final bool enabled;
  final bool expand;
  final EdgeInsetsGeometry padding;
  final double fontSize;
  final FontWeight selectedFontWeight;
  final VoidCallback? onTap;

  @override
  State<_KbSegmentItem> createState() => _KbSegmentItemState();
}

class _KbSegmentItemState extends State<_KbSegmentItem> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final bg = widget.selected
        ? kb.segmentThumb
        : _hovered && widget.enabled
        ? kb.hover
        : Colors.transparent;
    final fg = !widget.enabled
        ? kb.ink3
        : widget.selected
        ? kb.ink
        : _hovered
        ? kb.ink
        : kb.ink2;

    return Semantics(
      button: true,
      selected: widget.selected,
      enabled: widget.enabled,
      child: MouseRegion(
        cursor: widget.enabled
            ? SystemMouseCursors.click
            : SystemMouseCursors.basic,
        onEnter: (_) => setState(() => _hovered = true),
        onExit: (_) => setState(() => _hovered = false),
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: widget.onTap,
          child: AnimatedContainer(
            duration: KbMotion.tabOf(context),
            curve: KbMotion.curve,
            padding: widget.padding,
            alignment: widget.expand ? Alignment.center : null,
            decoration: BoxDecoration(
              color: bg,
              borderRadius: kb.borderRadiusFull,
              boxShadow: widget.selected ? kb.shadowSegment : null,
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              mainAxisAlignment: MainAxisAlignment.center,
              children: <Widget>[
                if (widget.icon != null) ...<Widget>[
                  Icon(widget.icon, size: 13, color: fg),
                  const SizedBox(width: 5),
                ],
                Flexible(
                  child: Text(
                    widget.label,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: kb.uiTextStyle(
                      fontSize: widget.fontSize,
                      fontWeight: widget.selected
                          ? widget.selectedFontWeight
                          : FontWeight.w500,
                      height: 1.25,
                      color: fg,
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
