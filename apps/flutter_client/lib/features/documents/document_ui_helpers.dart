// Shares Flutter Material types with the workspace.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/workspace_theme.dart';
import '../../ui/core/ui_core.dart';

/// Ensures a Warm Editorial [ShadTheme] is available even when a feature widget
/// is mounted standalone in a `MaterialApp`-only test harness.
class EnsureDocumentShadTheme extends StatelessWidget {
  const EnsureDocumentShadTheme({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    if (ShadTheme.maybeOf(context) != null) return child;
    return ShadTheme(
      data: workspaceShadTheme(Theme.of(context).brightness),
      child: child,
    );
  }
}

/// Quiet 28–30px Warm Editorial icon button with 6px radius, subtle hover tint,
/// zero Material splash, and accessible [Tooltip].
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

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final enabled = widget.onPressed != null;
    final bg = widget.active
        ? kb.subtle
        : (_hovered && enabled ? kb.hover : Colors.transparent);
    final fg = !enabled
        ? kb.fgFaint
        : widget.active
        ? (widget.activeColor ?? kb.fg)
        : (widget.iconColor ?? (_hovered ? kb.fg : kb.fgMuted));

    return Tooltip(
      message: widget.tooltip,
      child: Semantics(
        button: true,
        enabled: enabled,
        label: widget.tooltip,
        child: MouseRegion(
          cursor: enabled ? SystemMouseCursors.click : SystemMouseCursors.basic,
          onEnter: (_) => setState(() => _hovered = true),
          onExit: (_) => setState(() => _hovered = false),
          child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTap: widget.onPressed,
            child: AnimatedContainer(
              duration: KbMotion.fastOf(context),
              curve: KbMotion.curve,
              width: widget.size,
              height: widget.size,
              decoration: BoxDecoration(
                color: bg,
                borderRadius: kb.borderRadiusMenuItem,
              ),
              alignment: Alignment.center,
              child: widget.busy
                  ? KbSpinner(color: fg)
                  : Icon(widget.icon, size: widget.iconSize, color: fg),
            ),
          ),
        ),
      ),
    );
  }
}

/// Styled popover/dropdown menu item with 6px radius, Lucide icon, and optional
/// shortcut keycap or danger tone.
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
        ? kb.fgFaint
        : widget.danger
        ? kb.danger
        : kb.fg;
    final iconFg = !widget.enabled
        ? kb.fgFaint
        : widget.danger
        ? kb.danger
        : kb.fgMuted;
    final bg = !widget.enabled || !_hovered
        ? Colors.transparent
        : widget.danger
        ? kb.dangerTint
        : kb.hover;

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
            borderRadius: kb.borderRadiusMenuItem,
          ),
          child: Row(
            children: [
              if (widget.icon != null) ...[
                Icon(widget.icon, size: 14, color: iconFg),
                const SizedBox(width: 9),
              ],
              Expanded(
                child: Text(
                  widget.label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: kb.uiTextStyle(
                    fontSize: 13,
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

/// Solid Warm Editorial modal dialog frame (`kb.surface`, `12px` radius,
/// `1px kb.line`, `kb.shadowOverlay`).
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
    return EnsureDocumentShadTheme(
      child: Dialog(
        backgroundColor: Colors.transparent,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        insetPadding: const EdgeInsets.all(20),
        child: Container(
          width: width,
          height: height,
          decoration: BoxDecoration(
            borderRadius: kb.borderRadiusDialog,
            boxShadow: kb.shadowOverlay,
          ),
          child: Material(
            color: kb.surface,
            borderRadius: kb.borderRadiusDialog,
            clipBehavior: Clip.antiAlias,
            child: Column(
              mainAxisSize: height == null
                  ? MainAxisSize.min
                  : MainAxisSize.max,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(20, 14, 14, 14),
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
                                fontSize: 16,
                                fontWeight: FontWeight.w600,
                                height: 1.3,
                              ),
                            ),
                            if (subtitle != null) ...[
                              const SizedBox(height: 3),
                              Text(
                                subtitle!,
                                style: kb.uiTextStyle(
                                  fontSize: 12,
                                  color: kb.fgMuted,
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
                Divider(
                  height: 1,
                  thickness: 1,
                  color: kb.line.withValues(alpha: 0.65),
                ),
                if (height != null)
                  Expanded(child: body)
                else
                  Flexible(child: body),
                if (actions != null && actions!.isNotEmpty) ...[
                  Divider(
                    height: 1,
                    thickness: 1,
                    color: kb.line.withValues(alpha: 0.65),
                  ),
                  Padding(
                    padding: const EdgeInsets.fromLTRB(20, 12, 20, 12),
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

/// Editorial segmented toggle pill (`kb.sidebar` track + `kb.surface` active
/// thumb with `kb.shadowCard`).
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
      padding: const EdgeInsets.all(3),
      decoration: BoxDecoration(
        color: kb.sidebar,
        borderRadius: kb.borderRadiusControl,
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
          duration: KbMotion.fastOf(context),
          curve: KbMotion.curve,
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
          decoration: BoxDecoration(
            color: widget.selected
                ? kb.surface
                : (_hovered && widget.enabled ? kb.hover : Colors.transparent),
            borderRadius: kb.borderRadiusMenuItem,
            boxShadow: widget.selected ? kb.shadowCard : null,
          ),
          child: Text(
            widget.label,
            style: kb.uiTextStyle(
              fontSize: 12,
              fontWeight: widget.selected ? FontWeight.w500 : FontWeight.w400,
              color: !widget.enabled
                  ? kb.fgFaint
                  : widget.selected
                  ? kb.fg
                  : kb.fgMuted,
            ),
          ),
        ),
      ),
    );
  }
}
