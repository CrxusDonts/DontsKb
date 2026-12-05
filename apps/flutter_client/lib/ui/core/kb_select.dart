// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/workspace_theme.dart';
import 'kb_motion.dart';
import 'kb_tokens.dart';

/// Visual trigger surface for [KbSelect].
enum KbSelectVariant {
  /// Standard Native form field capsule (`glassSolid` + `0.5px hairline`).
  field,

  /// Floating frosted filter pill (`glass` + `0.5px rimFlat` + `shadowGlass`).
  glass,

  /// Compact recessed inline filter pill (`well` fill, borderless at rest).
  well,
}

/// Option descriptor for [KbSelect].
@immutable
class KbSelectOption<T> {
  const KbSelectOption({required this.value, required this.label, this.icon});

  final T value;
  final String label;
  final IconData? icon;
}

/// Unified Stringers Native dropdown/select replacing raw Material
/// `DropdownButton` and `DropdownButtonFormField`.
///
/// Renders a Native capsule trigger (`9999px`) and a WebView-safe `26px`
/// `readingSurfaceSolid` floating menu panel with `0.5px` top-lit rim,
/// `8px` `well` hover pills, and an `amber` active checkmark (zero
/// `BackdropFilter` so it remains crisp over embedded `EditorView`s).
class KbSelect<T> extends StatefulWidget {
  const KbSelect({
    super.key,
    required this.options,
    required this.onChanged,
    this.value,
    this.label,
    this.placeholder,
    this.leadingIcon,
    this.enabled = true,
    this.expanded = true,
    this.minWidth,
    this.maxWidth,
    this.maxHeight,
    this.variant = KbSelectVariant.field,
    this.semanticLabel,
  });

  final T? value;
  final List<KbSelectOption<T>> options;
  final ValueChanged<T?>? onChanged;
  final String? label;
  final String? placeholder;
  final IconData? leadingIcon;
  final bool enabled;
  final bool expanded;
  final double? minWidth;
  final double? maxWidth;
  final double? maxHeight;
  final KbSelectVariant variant;
  final String? semanticLabel;

  @override
  State<KbSelect<T>> createState() => _KbSelectState<T>();
}

class _KbSelectState<T> extends State<KbSelect<T>> {
  late final ShadSelectController<T> _controller;
  late final ShadPopoverController _popoverController;

  bool get _hasSelectedOption =>
      widget.value != null &&
      widget.options.any((option) => option.value == widget.value);

  Set<T> get _resolvedSelection =>
      _hasSelectedOption ? <T>{widget.value as T} : <T>{};

  @override
  void initState() {
    super.initState();
    _controller = ShadSelectController<T>(initialValue: _resolvedSelection);
    _popoverController = ShadPopoverController();
  }

  @override
  void didUpdateWidget(covariant KbSelect<T> oldWidget) {
    super.didUpdateWidget(oldWidget);
    final next = _resolvedSelection;
    final current = _controller.value;
    if (current.length != next.length || !current.containsAll(next)) {
      _controller.value = next;
    }
  }

  @override
  void dispose() {
    _controller.dispose();
    _popoverController.dispose();
    super.dispose();
  }

  String _labelFor(T value) {
    for (final option in widget.options) {
      if (option.value == value) return option.label;
    }
    return '$value';
  }

  IconData? _iconFor(T value) {
    for (final option in widget.options) {
      if (option.value == value) return option.icon;
    }
    return null;
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final interactive =
        widget.enabled && widget.onChanged != null && widget.options.isNotEmpty;
    final compact = widget.variant != KbSelectVariant.field;
    final triggerFill = switch (widget.variant) {
      KbSelectVariant.field => kb.glassSolid,
      KbSelectVariant.glass => kb.glass,
      KbSelectVariant.well => kb.well,
    };
    final triggerBorder = switch (widget.variant) {
      KbSelectVariant.field => ShadBorder.all(
        width: 0.5,
        color: kb.hairline,
        radius: kb.borderRadiusFull,
      ),
      KbSelectVariant.glass => ShadBorder.all(
        width: 0.5,
        color: kb.rimFlat,
        radius: kb.borderRadiusFull,
      ),
      KbSelectVariant.well => ShadBorder.all(
        width: 0.5,
        color: Colors.transparent,
        radius: kb.borderRadiusFull,
      ),
    };
    final triggerShadows = widget.variant == KbSelectVariant.well
        ? const <BoxShadow>[]
        : kb.shadowGlass;

    final triggerTextStyle = kb.uiTextStyle(
      fontSize: compact ? 12.5 : 13.5,
      fontWeight: FontWeight.w400,
      height: 1.3,
      color: interactive ? kb.ink : kb.ink3,
    );
    final placeholderStyle = kb.uiTextStyle(
      fontSize: compact ? 12.5 : 13.5,
      fontWeight: FontWeight.w400,
      height: 1.3,
      color: kb.ink3,
    );

    final decoration = ShadDecoration(
      color: triggerFill,
      shadows: triggerShadows,
      border: triggerBorder,
      focusedBorder: ShadBorder.all(
        width: 1,
        color: kb.amber,
        radius: kb.borderRadiusFull,
      ),
      secondaryFocusedBorder: ShadBorder.all(
        width: 2,
        color: kb.ring,
        radius: kb.borderRadiusFull,
        offset: 1,
      ),
    );

    final select = ensureKbShadTheme(
      context,
      child: LayoutBuilder(
        builder: (context, constraints) {
          final useFullWidth = widget.expanded && constraints.hasBoundedWidth;
          final effectiveMinWidth = useFullWidth
              ? constraints.maxWidth
              : (widget.minWidth ?? (compact ? 88.0 : 128.0));
          final effectiveMaxWidth = useFullWidth
              ? constraints.maxWidth
              : (widget.maxWidth ?? double.infinity);

          final widgetSelect = ShadSelect<T>(
            controller: _controller,
            popoverController: _popoverController,
            enabled: interactive,
            effects: KbMotion.overlayInEffects(context),
            popoverReverseDuration: KbMotion.overlayOf(context),
            minWidth: effectiveMinWidth,
            maxWidth: effectiveMaxWidth,
            maxHeight: widget.maxHeight ?? 340,
            decoration: decoration,
            padding: compact
                ? const EdgeInsets.symmetric(horizontal: 12, vertical: 6)
                : const EdgeInsets.symmetric(horizontal: 14, vertical: 9),
            optionsPadding: const EdgeInsets.all(8),
            placeholderStyle: placeholderStyle,
            placeholder: Row(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                if (widget.leadingIcon != null) ...<Widget>[
                  Icon(widget.leadingIcon, size: 13.5, color: kb.ink2),
                  const SizedBox(width: 6),
                ],
                Flexible(
                  child: Text(
                    widget.placeholder ?? '请选择',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: placeholderStyle,
                  ),
                ),
              ],
            ),
            trailing: Padding(
              padding: const EdgeInsets.only(left: 6),
              child: Icon(
                compact ? LucideIcons.chevronsUpDown : LucideIcons.chevronDown,
                size: compact ? 12.5 : 15,
                color: interactive ? kb.ink3 : kb.ink3.withValues(alpha: 0.6),
              ),
            ),
            onChanged: interactive ? widget.onChanged : null,
            selectedOptionBuilder: (context, value) {
              final icon = _iconFor(value) ?? widget.leadingIcon;
              return Row(
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  if (icon != null) ...<Widget>[
                    Icon(
                      icon,
                      size: compact ? 13 : 15,
                      color: interactive ? kb.ink2 : kb.ink3,
                    ),
                    const SizedBox(width: 6),
                  ],
                  Flexible(
                    child: Text(
                      _labelFor(value),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: triggerTextStyle,
                    ),
                  ),
                ],
              );
            },
            options: <Widget>[
              for (final option in widget.options)
                ShadOption<T>(
                  value: option.value,
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: <Widget>[
                      if (option.icon != null) ...<Widget>[
                        Icon(option.icon, size: 15, color: kb.ink2),
                        const SizedBox(width: 8),
                      ],
                      Flexible(
                        child: Text(
                          option.label,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                    ],
                  ),
                ),
            ],
          );

          if (useFullWidth) {
            return SizedBox(width: constraints.maxWidth, child: widgetSelect);
          }
          return widgetSelect;
        },
      ),
    );

    final body = widget.label == null
        ? select
        : Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              GestureDetector(
                behavior: HitTestBehavior.opaque,
                onTap: interactive ? _popoverController.toggle : null,
                child: Padding(
                  padding: const EdgeInsets.only(left: 2, bottom: 5),
                  child: Text(
                    widget.label!,
                    style: kb.uiTextStyle(
                      fontSize: 12.5,
                      fontWeight: FontWeight.w500,
                      color: kb.ink2,
                    ),
                  ),
                ),
              ),
              select,
            ],
          );

    return Semantics(label: widget.semanticLabel ?? widget.label, child: body);
  }
}

/// Builds a Native-styled [PopupMenuItem] preserving exact `PopupMenuItem<T>`
/// runtime type while rendering an `8px` `well` / `dangerTint` hover pill,
/// bare `16px` leading glyph in `ink2` / `danger`, and optional `amber`
/// trailing checkmark.
PopupMenuItem<T> kbPopupMenuItem<T>(
  BuildContext context, {
  Key? key,
  required T value,
  required String label,
  IconData? icon,
  Widget? trailing,
  bool enabled = true,
  bool selected = false,
  bool destructive = false,
  double height = 36,
  int maxLines = 1,
}) {
  return PopupMenuItem<T>(
    key: key,
    value: value,
    enabled: enabled,
    height: height,
    padding: EdgeInsets.zero,
    child: _KbMenuRowContent(
      label: label,
      icon: icon,
      trailing: trailing,
      enabled: enabled,
      selected: selected,
      destructive: destructive,
      minHeight: height,
      maxLines: maxLines,
    ),
  );
}

/// Non-interactive Native section header row inside a `PopupMenuButton` or
/// `showMenu` list.
PopupMenuItem<T> kbPopupMenuHeader<T>(
  BuildContext context,
  String label, {
  double height = 28,
}) {
  final kb = context.kb;
  return PopupMenuItem<T>(
    enabled: false,
    height: height,
    padding: const EdgeInsets.symmetric(horizontal: 10),
    child: Text(
      label,
      maxLines: 1,
      overflow: TextOverflow.ellipsis,
      style: kb.uiTextStyle(
        fontSize: 11.5,
        fontWeight: FontWeight.w600,
        color: kb.ink2,
      ),
    ),
  );
}

/// Hairline `0.5px` Native divider inside a popup menu.
PopupMenuDivider kbPopupMenuDivider(BuildContext context) {
  return PopupMenuDivider(
    height: 9,
    thickness: 0.5,
    indent: 8,
    endIndent: 8,
    color: context.kb.hairline,
  );
}

class _KbMenuRowContent extends StatefulWidget {
  const _KbMenuRowContent({
    required this.label,
    required this.enabled,
    required this.selected,
    required this.destructive,
    required this.minHeight,
    required this.maxLines,
    this.icon,
    this.trailing,
  });

  final String label;
  final IconData? icon;
  final Widget? trailing;
  final bool enabled;
  final bool selected;
  final bool destructive;
  final double minHeight;
  final int maxLines;

  @override
  State<_KbMenuRowContent> createState() => _KbMenuRowContentState();
}

class _KbMenuRowContentState extends State<_KbMenuRowContent> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final fg = !widget.enabled
        ? kb.ink3
        : widget.destructive
        ? kb.danger
        : kb.ink;
    final iconColor = !widget.enabled
        ? kb.ink3
        : widget.destructive
        ? kb.danger
        : widget.selected
        ? kb.amber
        : kb.ink2;
    final bg = !widget.enabled
        ? Colors.transparent
        : _hovered
        ? (widget.destructive ? kb.dangerTint : kb.well)
        : widget.selected
        ? kb.well.withValues(alpha: 0.55)
        : Colors.transparent;

    return MouseRegion(
      onEnter: widget.enabled ? (_) => setState(() => _hovered = true) : null,
      onExit: widget.enabled ? (_) => setState(() => _hovered = false) : null,
      child: AnimatedContainer(
        duration: KbMotion.fastOf(context),
        curve: KbMotion.curve,
        constraints: BoxConstraints(minHeight: widget.minHeight),
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
        decoration: BoxDecoration(
          color: bg,
          borderRadius: kb.borderRadiusRibbon,
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            if (widget.icon != null) ...<Widget>[
              Icon(widget.icon, size: 16, color: iconColor),
              const SizedBox(width: 9),
            ],
            Flexible(
              child: Text(
                widget.label,
                maxLines: widget.maxLines,
                overflow: TextOverflow.ellipsis,
                style: kb.uiTextStyle(
                  fontSize: 13.5,
                  fontWeight: widget.selected
                      ? FontWeight.w600
                      : FontWeight.w400,
                  height: 1.3,
                  color: fg,
                ),
              ),
            ),
            if (widget.trailing != null) ...<Widget>[
              const SizedBox(width: 10),
              widget.trailing!,
            ],
            if (widget.selected) ...<Widget>[
              const SizedBox(width: 10),
              Icon(LucideIcons.check, size: 15, color: kb.amber),
            ],
          ],
        ),
      ),
    );
  }
}
