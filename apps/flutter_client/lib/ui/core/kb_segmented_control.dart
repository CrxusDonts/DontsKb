// Shares Flutter Material colors and cursors with Warm Editorial controls.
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

/// Shared Warm Editorial segmented toggle control supporting icons, compact
/// sizing, disabled state, and custom track styling.
class KbSegmentedControl<T> extends StatelessWidget {
  const KbSegmentedControl({
    super.key,
    required this.value,
    required this.options,
    required this.onChanged,
    this.enabled = true,
    this.compact = false,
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
    final effectiveTrackPadding =
        trackPadding ?? EdgeInsets.all(compact ? 2 : 2.5);
    final effectiveItemPadding =
        itemPadding ??
        (compact
            ? const EdgeInsets.symmetric(horizontal: 10, vertical: 3.5)
            : const EdgeInsets.symmetric(horizontal: 9, vertical: 4));

    final control = Container(
      padding: effectiveTrackPadding,
      decoration: BoxDecoration(
        color: trackColor ?? kb.subtle,
        borderRadius: trackRadius ?? kb.borderRadiusControl,
        border: trackBorder,
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          for (final option in options)
            _KbSegmentItem(
              key: option.key,
              label: option.label,
              icon: option.icon,
              selected: option.value == value,
              enabled: interactive,
              padding: effectiveItemPadding,
              fontSize: fontSize ?? 12,
              selectedFontWeight: selectedFontWeight ?? FontWeight.w500,
              onTap: interactive
                  ? () {
                      if (option.value != value) onChanged!(option.value);
                    }
                  : null,
            ),
        ],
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
        ? kb.surface
        : _hovered && widget.enabled
        ? kb.hover
        : Colors.transparent;
    final fg = !widget.enabled
        ? kb.fgFaint
        : widget.selected
        ? kb.fg
        : kb.fgMuted;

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
            duration: KbMotion.fastOf(context),
            curve: KbMotion.curve,
            padding: widget.padding,
            decoration: BoxDecoration(
              color: bg,
              borderRadius: kb.borderRadiusMenuItem,
              boxShadow: widget.selected ? kb.shadowCard : null,
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                if (widget.icon != null) ...<Widget>[
                  Icon(widget.icon, size: 13, color: fg),
                  const SizedBox(width: 5),
                ],
                Text(
                  widget.label,
                  style: kb.uiTextStyle(
                    fontSize: widget.fontSize,
                    fontWeight: widget.selected
                        ? widget.selectedFontWeight
                        : FontWeight.w400,
                    height: 1.25,
                    color: fg,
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
