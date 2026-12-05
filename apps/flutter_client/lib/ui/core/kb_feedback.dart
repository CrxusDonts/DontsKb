import 'dart:math' as math;

// Shares Flutter Material primitives with workspace screens and dialog helpers.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../app/workspace_navigation.dart';
import 'kb_motion.dart';
import 'kb_status.dart';
import 'kb_tokens.dart';

/// Resolves the subtle `0.5px` Native overlay perimeter rim so popups, sheets,
/// dialogs, and floating toasts remain cleanly edged on both warm-white
/// reading sheets and dark obsidian surfaces.
Color kbOverlayRimColor(KbTokens kb) => kb.brightness == Brightness.dark
    ? kb.rimFlat
    : Color.alphaBlend(kb.hairline.withValues(alpha: 0.65), kb.rimFlat);

/// Standard Native `36×5px` pill grabber bar placed at the top of bottom
/// sheets (`DESIGN.md` §4 Sheets).
class KbSheetGrabber extends StatelessWidget {
  const KbSheetGrabber({
    super.key,
    this.margin = const EdgeInsets.only(top: 10, bottom: 8),
  });

  final EdgeInsetsGeometry margin;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Center(
      child: Container(
        width: 36,
        height: 5,
        margin: margin,
        decoration: BoxDecoration(
          color: kb.ink3,
          borderRadius: kb.borderRadiusFull,
        ),
      ),
    );
  }
}

/// Opens a Native modal bottom sheet with `28px` top continuous corners,
/// opaque WebView-safe [KbTokens.readingSurfaceSolid], `0.5px` top rim, and
/// [KbTokens.scrim] barrier.
Future<T?> showKbBottomSheet<T>({
  required BuildContext context,
  required WidgetBuilder builder,
  bool isScrollControlled = true,
  bool isDismissible = true,
  bool enableDrag = true,
  bool useRootNavigator = true,
  bool useSafeArea = true,
  bool showDragHandle = false,
  BoxConstraints? constraints,
}) {
  final kb = context.kb;
  final reduced = KbMotion.isReduced(context);
  return showModalBottomSheet<T>(
    context: context,
    useRootNavigator: useRootNavigator,
    isScrollControlled: isScrollControlled,
    isDismissible: isDismissible,
    enableDrag: enableDrag,
    useSafeArea: useSafeArea,
    showDragHandle: showDragHandle,
    sheetAnimationStyle: reduced
        ? AnimationStyle.noAnimation
        : const AnimationStyle(
            duration: KbMotion.navPill,
            reverseDuration: KbMotion.crossFade,
            curve: KbMotion.easeOut,
            reverseCurve: KbMotion.easeIn,
          ),
    backgroundColor: kb.readingSurfaceSolid,
    barrierColor: kb.scrim,
    elevation: 0,
    clipBehavior: Clip.antiAlias,
    constraints: constraints,
    shape: RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(
        top: Radius.circular(kb.radiusHeroPanel),
      ),
      side: BorderSide(color: kbOverlayRimColor(kb), width: 0.5),
    ),
    builder: builder,
  );
}

/// Opens a modal dialog with the Native [KbTokens.scrim] backdrop and crisp
/// Native scale (`0.96 -> 1.0`) + fade (`200ms` enter / `140ms` exit).
///
/// Set [containsPlatformView] to `true` whenever the dialog hosts an
/// `EditorView`, `HtmlRuntimePreview`, `DrawioDialog`, or `WebViewWidget` so
/// the platform view is NEVER wrapped in `FadeTransition`, `ScaleTransition`,
/// or `Transform` animations.
Future<T?> showKbDialog<T>({
  required BuildContext context,
  required WidgetBuilder builder,
  bool barrierDismissible = true,
  bool useRootNavigator = true,
  bool useSafeArea = true,
  bool containsPlatformView = false,
  RouteSettings? routeSettings,
}) {
  final kb = context.kb;
  final reduced = KbMotion.isReduced(context);
  final animate = !containsPlatformView && !reduced;
  final navigator = Navigator.of(context, rootNavigator: useRootNavigator);
  final themes = InheritedTheme.capture(from: context, to: navigator.context);
  final barrierLabel = Localizations.of<MaterialLocalizations>(
    context,
    MaterialLocalizations,
  )?.modalBarrierDismissLabel;

  return navigator.push<T>(
    _KbDialogRoute<T>(
      animate ? KbMotion.overlay : Duration.zero,
      barrierDismissible: barrierDismissible,
      barrierColor: kb.scrim,
      barrierLabel: barrierLabel,
      settings: routeSettings,
      transitionDuration: animate ? KbMotion.view : Duration.zero,
      pageBuilder: (routeContext, _, _) {
        final content = Builder(builder: builder);
        return themes.wrap(useSafeArea ? SafeArea(child: content) : content);
      },
      transitionBuilder: (routeContext, animation, _, child) {
        if (!animate) return child;
        final curved = CurvedAnimation(
          parent: animation,
          curve: KbMotion.easeOut,
          reverseCurve: KbMotion.easeIn,
        );
        return FadeTransition(
          opacity: curved,
          child: AnimatedBuilder(
            animation: curved,
            child: child,
            builder: (context, inner) {
              final t = curved.value;
              final scale = 0.96 + 0.04 * t;
              final dy = 6.0 * (1 - t);
              return Transform.translate(
                offset: Offset(0, dy),
                child: Transform.scale(scale: scale, child: inner),
              );
            },
          ),
        );
      },
    ),
  );
}

class _KbDialogRoute<T> extends RawDialogRoute<T> {
  _KbDialogRoute(
    this._reverseTransitionDuration, {
    required super.pageBuilder,
    required super.transitionBuilder,
    required super.transitionDuration,
    super.barrierDismissible,
    super.barrierColor,
    super.barrierLabel,
    super.settings,
  });

  final Duration _reverseTransitionDuration;

  @override
  Duration get reverseTransitionDuration => _reverseTransitionDuration;
}

/// Shows a lightweight Native floating capsule toast notification using
/// [ShadToaster] when available, falling back to an identically styled
/// floating capsule [SnackBar] inside isolated tests.
///
/// Uses [KbTokens.readingSurfaceSolid] (zero `BackdropFilter`) so toasts stay
/// crisp over embedded `EditorView`s, and automatically clears the `62px`
/// mobile floating bottom navigation bar on compact viewports.
void showKbToast(
  BuildContext context,
  String message, {
  KbStatusTone tone = KbStatusTone.neutral,
  Duration? duration,
  String? actionLabel,
  VoidCallback? onAction,
  bool? showCloseIcon,
}) {
  final kb = context.kb;
  final compact = isCompactViewport(context);
  final bottomPadding = MediaQuery.maybePaddingOf(context)?.bottom ?? 0.0;
  final bottomOffset =
      bottomPadding + (compact ? kWorkspaceMobileBottomNavClearance : 20.0);
  final effectiveDuration =
      duration ??
      (tone == KbStatusTone.danger
          ? const Duration(seconds: 4)
          : const Duration(milliseconds: 2800));
  final hasAction = actionLabel != null && onAction != null;
  final displayClose = showCloseIcon ?? hasAction;

  final (
    Color bg,
    Color fg,
    Color borderColor,
    IconData? icon,
    Color iconColor,
  ) = switch (tone) {
    KbStatusTone.danger => (
      Color.alphaBlend(kb.dangerTint, kb.readingSurfaceSolid),
      kb.danger,
      kb.danger.withValues(alpha: 0.36),
      LucideIcons.circleAlert,
      kb.danger,
    ),
    KbStatusTone.warning => (
      kb.readingSurfaceSolid,
      kb.ink,
      kbOverlayRimColor(kb),
      LucideIcons.triangleAlert,
      kb.amber,
    ),
    KbStatusTone.success => (
      kb.readingSurfaceSolid,
      kb.ink,
      kbOverlayRimColor(kb),
      LucideIcons.circleCheck,
      kb.success,
    ),
    KbStatusTone.primary => (
      kb.readingSurfaceSolid,
      kb.ink,
      kbOverlayRimColor(kb),
      LucideIcons.sparkles,
      kb.amber,
    ),
    KbStatusTone.neutral => (
      kb.readingSurfaceSolid,
      kb.ink,
      kbOverlayRimColor(kb),
      null,
      kb.ink2,
    ),
  };

  Widget buildContent({required VoidCallback onDismiss}) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        if (icon != null) ...<Widget>[
          Icon(icon, size: 15, color: iconColor),
          const SizedBox(width: 8),
        ],
        Flexible(
          child: Text(
            message,
            style: kb.uiTextStyle(
              fontSize: 13.5,
              fontWeight: FontWeight.w500,
              height: 1.35,
              color: fg,
            ),
          ),
        ),
        if (hasAction) ...<Widget>[
          const SizedBox(width: 12),
          _KbToastActionPill(
            label: actionLabel,
            onPressed: () {
              onDismiss();
              onAction();
            },
          ),
        ],
        if (displayClose) ...<Widget>[
          const SizedBox(width: 6),
          _KbToastCloseButton(onPressed: onDismiss),
        ],
      ],
    );
  }

  final toaster = ShadToaster.maybeOf(context);
  if (toaster != null) {
    final horizontalEnd = displayClose ? 10.0 : (hasAction ? 10.0 : 16.0);
    toaster.show(
      ShadToast(
        alignment: Alignment.bottomCenter,
        offset: Offset(16, bottomOffset),
        duration: effectiveDuration,
        backgroundColor: bg,
        radius: kb.borderRadiusFull,
        shadows: kb.shadowGlass,
        constraints: const BoxConstraints(maxWidth: 440),
        border: ShadBorder.all(
          color: borderColor,
          radius: kb.borderRadiusFull,
          width: 0.5,
        ),
        padding: EdgeInsets.fromLTRB(16, 9, horizontalEnd, 9),
        mainAxisSize: MainAxisSize.min,
        closeIcon: const SizedBox.shrink(),
        animateIn: KbMotion.toastInEffects(context),
        animateOut: KbMotion.toastOutEffects(context),
        description: buildContent(onDismiss: () => toaster.hide()),
      ),
    );
    return;
  }

  final messenger = ScaffoldMessenger.maybeOf(context);
  if (messenger == null) return;
  final viewportWidth = MediaQuery.maybeSizeOf(context)?.width;
  final floatBottomLeft = viewportWidth != null && viewportWidth >= 600;
  final snackMargin = floatBottomLeft
      ? EdgeInsets.fromLTRB(16, 0, math.max(16.0, viewportWidth - 280.0), 12)
      : EdgeInsets.fromLTRB(16, 0, 16, bottomOffset);
  messenger
    ..hideCurrentSnackBar()
    ..showSnackBar(
      SnackBar(
        content: buildContent(onDismiss: messenger.hideCurrentSnackBar),
        duration: effectiveDuration,
        behavior: SnackBarBehavior.floating,
        backgroundColor: bg,
        elevation: kb.brightness == Brightness.light ? 8 : 0,
        padding: EdgeInsets.fromLTRB(
          16,
          9,
          displayClose || hasAction ? 10 : 16,
          9,
        ),
        margin: snackMargin,
        shape: RoundedRectangleBorder(
          borderRadius: kb.borderRadiusFull,
          side: BorderSide(color: borderColor, width: 0.5),
        ),
      ),
    );
}

class _KbToastActionPill extends StatefulWidget {
  const _KbToastActionPill({required this.label, required this.onPressed});

  final String label;
  final VoidCallback onPressed;

  @override
  State<_KbToastActionPill> createState() => _KbToastActionPillState();
}

class _KbToastActionPillState extends State<_KbToastActionPill> {
  bool _hovered = false;
  bool _pressed = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final reduced = KbMotion.isReduced(context);
    return Semantics(
      button: true,
      label: widget.label,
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
          onTap: widget.onPressed,
          child: AnimatedScale(
            scale: _pressed && !reduced ? 0.97 : 1.0,
            duration: KbMotion.pressOf(context),
            curve: KbMotion.curve,
            child: AnimatedContainer(
              duration: KbMotion.overlayOf(context),
              curve: KbMotion.curve,
              decoration: BoxDecoration(
                color: _hovered ? kb.glowHover : kb.glow,
                borderRadius: kb.borderRadiusFull,
                border: Border.all(color: kb.rimFlat, width: 0.5),
              ),
              padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 5),
              child: Text(
                widget.label,
                style: kb.uiTextStyle(
                  fontSize: 12.5,
                  fontWeight: FontWeight.w600,
                  height: 1.2,
                  color: kb.onGlow,
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _KbToastCloseButton extends StatefulWidget {
  const _KbToastCloseButton({required this.onPressed});

  final VoidCallback onPressed;

  @override
  State<_KbToastCloseButton> createState() => _KbToastCloseButtonState();
}

class _KbToastCloseButtonState extends State<_KbToastCloseButton> {
  bool _hovered = false;
  bool _pressed = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final reduced = KbMotion.isReduced(context);
    return Semantics(
      button: true,
      label: '关闭提示',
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
          onTap: widget.onPressed,
          child: AnimatedScale(
            scale: _pressed && !reduced ? 0.94 : 1.0,
            duration: KbMotion.pressOf(context),
            curve: KbMotion.curve,
            child: AnimatedContainer(
              duration: KbMotion.overlayOf(context),
              curve: KbMotion.curve,
              decoration: BoxDecoration(
                color: _hovered ? kb.well : Colors.transparent,
                shape: BoxShape.circle,
              ),
              padding: const EdgeInsets.all(5),
              child: Icon(
                LucideIcons.x,
                size: 14,
                color: _hovered ? kb.ink : kb.ink2,
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Compact Native notice banner replacing Material alert wrappers and
/// feature-local alert/error banners.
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
    this.padding = const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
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
        kb.accentFg,
        LucideIcons.triangleAlert,
      ),
      KbStatusTone.success => (
        kb.successTint,
        kb.success,
        LucideIcons.circleCheck,
      ),
      KbStatusTone.primary => (kb.well, kb.ink, LucideIcons.sparkles),
      KbStatusTone.neutral => (kb.well, kb.ink2, LucideIcons.info),
    };

    return Semantics(
      liveRegion: true,
      child: Container(
        width: rounded ? null : double.infinity,
        margin: margin,
        padding: padding,
        decoration: BoxDecoration(
          color: bg,
          borderRadius: rounded ? (borderRadius ?? kb.borderRadiusTile) : null,
          border: rounded
              ? (bordered
                    ? Border.all(color: fg.withValues(alpha: 0.22), width: 0.5)
                    : null)
              : Border(bottom: BorderSide(color: kb.hairline, width: 0.5)),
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
                        fontSize: rounded ? 13 : 13.5,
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
                            fontSize: rounded ? 13 : 13.5,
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
