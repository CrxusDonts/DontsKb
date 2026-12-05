// Shares Flutter Material types with the workspace.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../app/workspace_theme.dart' show ensureKbShadTheme;
import '../../ui/core/ui_core.dart';

export '../../app/workspace_theme.dart' show ensureKbShadTheme;

/// Quiet Native circular icon button with `well` active pill, amber active
/// tint, `scale 0.97 + opacity 0.7` press feedback, and accessible [Tooltip].
class DocumentIconButton extends StatefulWidget {
  const DocumentIconButton({
    super.key,
    required this.icon,
    required this.tooltip,
    required this.onPressed,
    this.active = false,
    this.iconColor,
    this.busy = false,
    this.activeColor,
    this.size = 30,
    this.iconSize = 16,
  });

  final IconData icon;
  final String tooltip;
  final VoidCallback? onPressed;
  final bool active;
  final Color? iconColor;
  final bool busy;
  final Color? activeColor;
  final double size;
  final double iconSize;

  @override
  State<DocumentIconButton> createState() => _DocumentIconButtonState();
}

class _DocumentIconButtonState extends State<DocumentIconButton> {
  bool _hovered = false;
  bool _pressed = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final enabled = widget.onPressed != null;
    final bg = widget.active
        ? kb.well
        : (_hovered && enabled ? kb.hover : Colors.transparent);
    final fg = !enabled
        ? kb.ink3
        : widget.active
        ? (widget.activeColor ?? kb.amber)
        : (widget.iconColor ?? (_hovered ? kb.ink : kb.ink2));
    final reduced = KbMotion.isReduced(context);
    final duration = KbMotion.fastOf(context);

    final button = AnimatedContainer(
      duration: duration,
      curve: KbMotion.curve,
      width: widget.size,
      height: widget.size,
      decoration: BoxDecoration(color: bg, borderRadius: kb.borderRadiusFull),
      alignment: Alignment.center,
      child: widget.busy
          ? KbSpinner(color: fg)
          : Icon(widget.icon, size: widget.iconSize, color: fg),
    );

    return Tooltip(
      message: widget.tooltip,
      child: Semantics(
        button: true,
        enabled: enabled,
        selected: widget.active,
        label: widget.tooltip,
        child: MouseRegion(
          cursor: enabled ? SystemMouseCursors.click : SystemMouseCursors.basic,
          onEnter: (_) => setState(() => _hovered = true),
          onExit: (_) => setState(() {
            _hovered = false;
            _pressed = false;
          }),
          child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTapDown: enabled ? (_) => setState(() => _pressed = true) : null,
            onTapUp: enabled ? (_) => setState(() => _pressed = false) : null,
            onTapCancel: enabled
                ? () => setState(() => _pressed = false)
                : null,
            onTap: widget.onPressed,
            child: reduced
                ? button
                : AnimatedScale(
                    scale: _pressed ? 0.97 : 1.0,
                    duration: duration,
                    curve: KbMotion.curve,
                    child: AnimatedOpacity(
                      opacity: _pressed ? 0.7 : 1.0,
                      duration: duration,
                      curve: KbMotion.curve,
                      child: button,
                    ),
                  ),
          ),
        ),
      ),
    );
  }
}

/// Native popover/dropdown menu item with 8px ribbon highlight, bare ink2 icon,
/// and optional shortcut keycap or danger tone.
class DocumentMenuItem extends StatefulWidget {
  const DocumentMenuItem({
    super.key,
    required this.label,
    required this.onPressed,
    this.icon,
    this.shortcut,
    this.danger = false,
    this.enabled = true,
  });

  final String label;
  final VoidCallback onPressed;
  final IconData? icon;
  final String? shortcut;
  final bool danger;
  final bool enabled;

  @override
  State<DocumentMenuItem> createState() => _DocumentMenuItemState();
}

class _DocumentMenuItemState extends State<DocumentMenuItem> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final fg = !widget.enabled
        ? kb.ink3
        : widget.danger
        ? kb.danger
        : kb.ink;
    final iconFg = !widget.enabled
        ? kb.ink3
        : widget.danger
        ? kb.danger
        : kb.ink2;
    final bg = !widget.enabled || !_hovered
        ? Colors.transparent
        : widget.danger
        ? kb.dangerTint
        : kb.well;

    return MouseRegion(
      cursor: widget.enabled
          ? SystemMouseCursors.click
          : SystemMouseCursors.basic,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: widget.enabled ? widget.onPressed : null,
        child: AnimatedContainer(
          duration: KbMotion.fastOf(context),
          curve: KbMotion.curve,
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
          decoration: BoxDecoration(
            color: bg,
            borderRadius: kb.borderRadiusRibbon,
          ),
          child: Row(
            children: [
              if (widget.icon != null) ...[
                Icon(widget.icon, size: 15, color: iconFg),
                const SizedBox(width: 9),
              ],
              Expanded(
                child: Text(
                  widget.label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: kb.uiTextStyle(
                    fontSize: 13.5,
                    fontWeight: FontWeight.w400,
                    color: fg,
                  ),
                ),
              ),
              if (widget.shortcut case final shortcut?) ...[
                const SizedBox(width: 12),
                KbKbd(shortcut),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

Future<R?> showDocumentListDialog<R>({
  required BuildContext context,
  required String title,
  required String listLabel,
  required Future<List<dynamic>> Function() load,
  required Widget Function(BuildContext, List<dynamic>) builder,
  double width = 480,
  double height = 380,
  String closeLabel = '关闭',
}) => showKbDialog<R>(
  context: context,
  builder: (_) => KbAsyncView<List<dynamic>>(
    load: load,
    loadingLabel: '正在加载$listLabel…',
    errorLabel: '加载$listLabel失败',
    pendingFrame: (context, body) => DocumentDialogFrame(
      title: title,
      width: width,
      height: height,
      body: body,
      actions: [
        ShadButton.outline(
          onPressed: () => Navigator.pop(context),
          child: Text(closeLabel),
        ),
      ],
    ),
    builder: builder,
  ),
);

/// Native 28px WebView-safe modal dialog frame (`KbGlassPanel.reading`, zero
/// `BackdropFilter`, 0.5px top-lit white rim, `0.5px` hairline dividers).
class DocumentDialogFrame extends StatelessWidget {
  const DocumentDialogFrame({
    super.key,
    required this.title,
    this.subtitle,
    this.width = 520,
    this.height,
    this.headerTrailing,
    required this.body,
    this.actions,
  });

  final String title;
  final String? subtitle;
  final double width;
  final double? height;
  final Widget? headerTrailing;
  final Widget body;
  final List<Widget>? actions;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final compact = isCompactViewport(context);
    return ensureKbShadTheme(
      context,
      child: Dialog(
        backgroundColor: Colors.transparent,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        insetPadding: EdgeInsets.all(compact ? 12 : 20),
        child: KbGlassPanel.reading(
          width: width,
          height: height,
          radius: kb.radiusHeroPanel,
          shadows: kb.shadowOverlay,
          child: Material(
            color: Colors.transparent,
            child: Column(
              mainAxisSize: height == null
                  ? MainAxisSize.min
                  : MainAxisSize.max,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(22, 16, 16, 14),
                  child: Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              title,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: kb.uiTextStyle(
                                fontSize: 17,
                                fontWeight: FontWeight.w600,
                                height: 1.3,
                                color: kb.ink,
                              ),
                            ),
                            if (subtitle != null) ...[
                              const SizedBox(height: 3),
                              Text(
                                subtitle!,
                                style: kb.uiTextStyle(
                                  fontSize: 12.5,
                                  color: kb.ink2,
                                ),
                              ),
                            ],
                          ],
                        ),
                      ),
                      ?headerTrailing,
                    ],
                  ),
                ),
                Divider(height: 0.5, thickness: 0.5, color: kb.hairline),
                if (height != null)
                  Expanded(child: body)
                else
                  Flexible(child: body),
                if (actions != null && actions!.isNotEmpty) ...[
                  Divider(height: 0.5, thickness: 0.5, color: kb.hairline),
                  Padding(
                    padding: const EdgeInsets.fromLTRB(22, 12, 22, 14),
                    child: Wrap(
                      alignment: WrapAlignment.end,
                      spacing: 8,
                      runSpacing: 8,
                      children: actions!,
                    ),
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Native capsule segmented toggle (`well` track + `segmentThumb` raised pill).
class DocumentSegmentedToggle<T> extends StatelessWidget {
  const DocumentSegmentedToggle({
    super.key,
    required this.value,
    required this.options,
    required this.onChanged,
  });

  final T value;
  final List<({T value, String label, bool enabled})> options;
  final ValueChanged<T> onChanged;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Container(
      constraints: const BoxConstraints(minHeight: 32),
      padding: const EdgeInsets.all(2),
      decoration: BoxDecoration(
        color: kb.well,
        borderRadius: kb.borderRadiusFull,
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          for (final option in options)
            _SegmentedChip(
              label: option.label,
              selected: option.value == value,
              enabled: option.enabled,
              onTap: option.enabled ? () => onChanged(option.value) : null,
            ),
        ],
      ),
    );
  }
}

class _SegmentedChip extends StatefulWidget {
  const _SegmentedChip({
    required this.label,
    required this.selected,
    required this.enabled,
    required this.onTap,
  });

  final String label;
  final bool selected;
  final bool enabled;
  final VoidCallback? onTap;

  @override
  State<_SegmentedChip> createState() => _SegmentedChipState();
}

class _SegmentedChipState extends State<_SegmentedChip> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return MouseRegion(
      cursor: widget.enabled
          ? SystemMouseCursors.click
          : SystemMouseCursors.basic,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: GestureDetector(
        onTap: widget.onTap,
        child: AnimatedContainer(
          duration: KbMotion.tabOf(context),
          curve: KbMotion.curve,
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 5),
          decoration: BoxDecoration(
            color: widget.selected
                ? kb.segmentThumb
                : (_hovered && widget.enabled ? kb.hover : Colors.transparent),
            borderRadius: kb.borderRadiusFull,
            boxShadow: widget.selected ? kb.shadowSegment : null,
          ),
          child: Text(
            widget.label,
            style: kb.uiTextStyle(
              fontSize: 12.5,
              fontWeight: widget.selected ? FontWeight.w600 : FontWeight.w500,
              color: !widget.enabled
                  ? kb.ink3
                  : widget.selected
                  ? kb.ink
                  : kb.ink2,
            ),
          ),
        ),
      ),
    );
  }
}
