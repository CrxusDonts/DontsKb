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
    this.enabled = true,
  });

  final T value;
  final String label;
  final IconData? icon;
  final Key? key;
  final bool enabled;
}

/// Native full-capsule segmented control (`well` track + gliding
/// `segmentThumb` pill with `shadowSegment`, `DESIGN.md` §4).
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
    final selectedIndex = options.indexWhere((option) => option.value == value);

    final children = <Widget>[
      for (final option in options)
        _KbSegmentItem(
          key: option.key,
          label: option.label,
          icon: option.icon,
          selected: option.value == value,
          enabled: interactive && option.enabled,
          expand: expand,
          padding: effectiveItemPadding,
          fontSize: fontSize ?? (compact ? 12 : 13),
          selectedFontWeight: selectedFontWeight ?? FontWeight.w600,
          onTap: interactive && option.enabled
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
      child: KbSlidingTrack(
        selectedIndex: selectedIndex,
        expand: expand,
        duration: KbMotion.segment,
        curve: KbMotion.curve,
        thumb: DecoratedBox(
          key: const ValueKey('kb-segmented-thumb'),
          decoration: BoxDecoration(
            color: kb.segmentThumb,
            borderRadius: kb.borderRadiusFull,
            boxShadow: kb.shadowSegment,
          ),
        ),
        children: children,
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
    final bg = !widget.selected && _hovered && widget.enabled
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
            duration: KbMotion.overlayOf(context),
            curve: KbMotion.curve,
            padding: widget.padding,
            alignment: widget.expand ? Alignment.center : null,
            decoration: BoxDecoration(
              color: bg,
              borderRadius: kb.borderRadiusFull,
            ),
            child: TweenAnimationBuilder<Color?>(
              tween: ColorTween(end: fg),
              duration: KbMotion.segmentOf(context),
              curve: KbMotion.curve,
              builder: (context, animatedColor, _) {
                final resolvedFg = animatedColor ?? fg;
                return Center(
                  widthFactor: widget.expand ? null : 1.0,
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: <Widget>[
                      if (widget.icon != null) ...<Widget>[
                        Icon(widget.icon, size: 13, color: resolvedFg),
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
                            color: resolvedFg,
                          ),
                        ),
                      ),
                    ],
                  ),
                );
              },
            ),
          ),
        ),
      ),
    );
  }
}
