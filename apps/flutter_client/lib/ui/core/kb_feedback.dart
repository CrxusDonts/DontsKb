import 'dart:math' as math;

// Shares Flutter Material primitives with workspace screens and dialog helpers.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import 'kb_status.dart';
import 'kb_tokens.dart';

/// Opens a modal dialog with the Warm Editorial [KbTokens.scrim] backdrop
/// instead of Flutter's default black54 overlay.
Future<T?> showKbDialog<T>({
  required BuildContext context,
  required WidgetBuilder builder,
  bool barrierDismissible = true,
  RouteSettings? routeSettings,
}) {
  return showDialog<T>(
    context: context,
    barrierDismissible: barrierDismissible,
    barrierColor: context.kb.scrim,
    routeSettings: routeSettings,
    builder: builder,
  );
}

/// Shows a lightweight Warm Editorial toast notification using [ShadToaster]
/// when available, falling back to [ScaffoldMessenger] inside isolated tests.
void showKbToast(
  BuildContext context,
  String message, {
  KbStatusTone tone = KbStatusTone.neutral,
  Duration? duration,
}) {
  final kb = context.kb;
  final toaster = ShadToaster.maybeOf(context);
  final effectiveDuration =
      duration ??
      (tone == KbStatusTone.danger
          ? const Duration(seconds: 4)
          : const Duration(milliseconds: 2800));
  if (toaster != null) {
    final compact = isCompactViewport(context);
    final isDanger = tone == KbStatusTone.danger;
    final bg = isDanger ? kb.dangerTint : kb.floatBg;
    final fg = isDanger ? kb.danger : kb.floatFg;
    final borderColor = isDanger
        ? kb.danger.withValues(alpha: 0.25)
        : Colors.transparent;
    toaster.show(
      ShadToast(
        alignment: Alignment.topCenter,
        duration: effectiveDuration,
        backgroundColor: bg,
        radius: kb.borderRadiusSurface,
        shadows: kb.shadowOverlay,
        border: ShadBorder.all(color: borderColor, width: 1),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 9),
        showCloseIconOnlyWhenHovered: !compact,
        description: Text(
          message,
          style: kb.uiTextStyle(fontSize: 13, height: 1.35, color: fg),
        ),
      ),
    );
    return;
  }
  final viewport = MediaQuery.maybeSizeOf(context);
  final floatBottomLeft = viewport != null && viewport.width >= 600;
  ScaffoldMessenger.maybeOf(context)
    ?..hideCurrentSnackBar()
    ..showSnackBar(
      SnackBar(
        content: Text(message),
        duration: effectiveDuration,
        behavior: floatBottomLeft ? SnackBarBehavior.floating : null,
        margin: floatBottomLeft
            ? EdgeInsets.fromLTRB(
                16,
                0,
                math.max(16.0, viewport.width - 280.0),
                12,
              )
            : null,
      ),
    );
}

/// Compact single-row Warm Editorial notice banner replacing multi-padded
/// Material alert wrappers and feature-local alert/error banners.
class KbBanner extends StatelessWidget {
  const KbBanner({
    super.key,
    required this.message,
    this.tone = KbStatusTone.warning,
    this.icon,
    this.trailing,
    this.onDismiss,
    this.margin,
    this.rounded = false,
    this.bordered = false,
    this.borderRadius,
    this.padding = const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
  });

  final String message;
  final KbStatusTone tone;
  final IconData? icon;
  final Widget? trailing;
  final VoidCallback? onDismiss;
  final EdgeInsetsGeometry? margin;
  final bool rounded;
  final bool bordered;
  final BorderRadiusGeometry? borderRadius;
  final EdgeInsetsGeometry padding;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final (Color bg, Color fg, IconData fallbackIcon) = switch (tone) {
      KbStatusTone.danger => (
        kb.dangerTint,
        kb.danger,
        LucideIcons.circleAlert,
      ),
      KbStatusTone.warning => (
        kb.warningTint,
        kb.warning,
        LucideIcons.triangleAlert,
      ),
      KbStatusTone.success => (
        kb.successTint,
        kb.success,
        LucideIcons.circleCheck,
      ),
      KbStatusTone.primary => (kb.tint, kb.tintFg, LucideIcons.sparkles),
      KbStatusTone.neutral => (kb.subtle, kb.fgMuted, LucideIcons.info),
    };

    return Semantics(
      liveRegion: true,
      child: Container(
        width: rounded ? null : double.infinity,
        margin: margin,
        padding: padding,
        decoration: BoxDecoration(
          color: bg,
          borderRadius: rounded ? (borderRadius ?? kb.borderRadiusCard) : null,
          border: rounded
              ? (bordered
                    ? Border.all(color: fg.withValues(alpha: 0.25))
                    : null)
              : Border(
                  bottom: BorderSide(color: kb.line.withValues(alpha: 0.7)),
                ),
        ),
        child: trailing == null
            ? Row(
                children: <Widget>[
                  Icon(icon ?? fallbackIcon, size: 15, color: fg),
                  const SizedBox(width: 9),
                  Expanded(
                    child: Text(
                      message,
                      style: kb.uiTextStyle(
                        fontSize: rounded ? 12.5 : 13,
                        fontWeight: rounded ? FontWeight.w400 : FontWeight.w500,
                        height: rounded ? 1.4 : 1.35,
                        color: fg,
                      ),
                    ),
                  ),
                  if (onDismiss != null)
                    IconButton(
                      onPressed: onDismiss,
                      icon: Icon(LucideIcons.x, size: 14, color: fg),
                      tooltip: '关闭提示',
                      visualDensity: VisualDensity.compact,
                      constraints: const BoxConstraints(
                        minWidth: 26,
                        minHeight: 26,
                      ),
                      padding: EdgeInsets.zero,
                    ),
                ],
              )
            : LayoutBuilder(
                builder: (context, constraints) {
                  final stackTrailing =
                      constraints.hasBoundedWidth && constraints.maxWidth < 420;
                  final messageRow = Row(
                    crossAxisAlignment: stackTrailing
                        ? CrossAxisAlignment.start
                        : CrossAxisAlignment.center,
                    children: <Widget>[
                      Padding(
                        padding: EdgeInsets.only(top: stackTrailing ? 2 : 0),
                        child: Icon(icon ?? fallbackIcon, size: 15, color: fg),
                      ),
                      const SizedBox(width: 9),
                      Expanded(
                        child: Text(
                          message,
                          style: kb.uiTextStyle(
                            fontSize: rounded ? 12.5 : 13,
                            fontWeight: rounded
                                ? FontWeight.w400
                                : FontWeight.w500,
                            height: rounded ? 1.4 : 1.35,
                            color: fg,
                          ),
                        ),
                      ),
                      if (!stackTrailing) ...<Widget>[
                        const SizedBox(width: 10),
                        trailing!,
                      ],
                      if (onDismiss != null)
                        IconButton(
                          onPressed: onDismiss,
                          icon: Icon(LucideIcons.x, size: 14, color: fg),
                          tooltip: '关闭提示',
                          visualDensity: VisualDensity.compact,
                          constraints: const BoxConstraints(
                            minWidth: 26,
                            minHeight: 26,
                          ),
                          padding: EdgeInsets.zero,
                        ),
                    ],
                  );
                  if (!stackTrailing) return messageRow;
                  return Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    mainAxisSize: MainAxisSize.min,
                    children: <Widget>[
                      messageRow,
                      const SizedBox(height: 8),
                      Padding(
                        padding: const EdgeInsets.only(left: 24),
                        child: Align(
                          alignment: Alignment.centerLeft,
                          child: trailing!,
                        ),
                      ),
                    ],
                  );
                },
              ),
      ),
    );
  }
}
