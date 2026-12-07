// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../ui/core/ui_core.dart';

/// Compact capsule chip used in the [WorkspaceQuickCaptureSheet] toolbar strip.
class QuickCaptureToolChip extends StatelessWidget {
  const QuickCaptureToolChip({
    super.key,
    required this.icon,
    required this.label,
    required this.onTap,
    this.active = false,
  });

  final IconData icon;
  final String label;
  final bool active;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final enabled = onTap != null;
    final fg = !enabled
        ? kb.ink3
        : active
        ? kb.amber
        : kb.ink2;
    return Semantics(
      button: true,
      enabled: enabled,
      label: label,
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: onTap,
        child: Container(
          height: 32,
          padding: const EdgeInsets.symmetric(horizontal: 11),
          decoration: BoxDecoration(
            color: kb.well,
            borderRadius: kb.borderRadiusFull,
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Icon(icon, size: 14, color: fg),
              const SizedBox(width: 5),
              Text(
                label,
                style: kb.uiTextStyle(
                  fontSize: 12.5,
                  fontWeight: FontWeight.w500,
                  color: fg,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Primary (warm-glow) or secondary (well) capsule submit button in
/// [WorkspaceQuickCaptureSheet].
class QuickCaptureActionButton extends StatelessWidget {
  const QuickCaptureActionButton({
    super.key,
    required this.label,
    required this.primary,
    required this.enabled,
    required this.onTap,
    this.icon,
    this.minWidth = 0,
  });

  final String label;
  final IconData? icon;
  final bool primary;
  final bool enabled;
  final double minWidth;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final bg = primary
        ? (enabled ? kb.glow : kb.well)
        : (enabled ? kb.well : kb.well.withValues(alpha: 0.55));
    final fg = !enabled
        ? kb.ink3
        : primary
        ? kb.onGlow
        : kb.ink;

    return Semantics(
      button: true,
      enabled: enabled,
      label: label,
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: enabled ? onTap : null,
        child: Container(
          constraints: BoxConstraints(minWidth: minWidth, minHeight: 44),
          padding: const EdgeInsets.symmetric(horizontal: 14),
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: bg,
            borderRadius: kb.borderRadiusFull,
            border: Border.all(
              color: primary ? kb.rimFlat : kb.hairline,
              width: 0.5,
            ),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            mainAxisAlignment: MainAxisAlignment.center,
            children: <Widget>[
              if (icon != null) ...<Widget>[
                Icon(icon, size: 15, color: enabled ? kb.amber : kb.ink3),
                const SizedBox(width: 6),
              ],
              Flexible(
                child: Text(
                  label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: kb.uiTextStyle(
                    fontSize: 14,
                    fontWeight: FontWeight.w600,
                    color: fg,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Inline tag input bar shown when the user toggles tags in
/// [WorkspaceQuickCaptureSheet].
class QuickCaptureTagInputRow extends StatelessWidget {
  const QuickCaptureTagInputRow({
    super.key,
    required this.controller,
    required this.enabled,
    required this.onSubmit,
  });

  final TextEditingController controller;
  final bool enabled;
  final VoidCallback onSubmit;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final border = OutlineInputBorder(
      borderRadius: kb.borderRadiusFull,
      borderSide: BorderSide(color: kb.hairline, width: 0.5),
    );
    return Row(
      children: <Widget>[
        Expanded(
          child: TextField(
            key: const ValueKey('quick-capture-tag-input'),
            controller: controller,
            enabled: enabled,
            textInputAction: TextInputAction.done,
            onSubmitted: (_) => onSubmit(),
            style: kb.uiTextStyle(fontSize: 14, color: kb.ink),
            decoration: InputDecoration(
              isDense: true,
              hintText: '输入标签后回车',
              hintStyle: kb.uiTextStyle(fontSize: 13.5, color: kb.ink3),
              contentPadding: const EdgeInsets.symmetric(
                horizontal: 12,
                vertical: 9,
              ),
              filled: true,
              fillColor: kb.well.withValues(alpha: 0.5),
              border: border,
              enabledBorder: border,
            ),
          ),
        ),
        const SizedBox(width: 8),
        KbGlassCircleButton(
          key: const ValueKey('quick-capture-tag-add'),
          tooltip: '添加标签',
          icon: LucideIcons.plus,
          size: 36,
          iconSize: 16,
          enableBlur: false,
          showShadow: false,
          onPressed: enabled ? onSubmit : null,
        ),
      ],
    );
  }
}
