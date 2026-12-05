import 'dart:ui' as ui;

// Shares Flutter Material semantics/tooltips with workspace controls.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'kb_motion.dart';
import 'kb_tokens.dart';

/// Four-tier Native glass / reading surface materials (`DESIGN.md` §2 & §4).
enum KbGlassMaterial {
  /// Standard frosted glass (`0.72` light / `0.60` dark) for panels & tiles.
  glass,

  /// Clearer hero glass (`0.50` light / `0.40` dark) for first scenic panel.
  clear,

  /// Slightly denser chrome (`0.82` light / `0.78` dark) for floating nav bars
  /// and circular toolbar buttons over scrolling content.
  chrome,

  /// Approach A high-legibility reading surface (`0.92` tint, never blurred).
  /// Safe over embedded `WKWebView` / `AppKitView` / `AndroidViewSurface`.
  reading,
}

/// Native floating frosted-glass panel with continuous 24/26/28/full corners,
/// 0.5px top-lit white gradient rim, single soft light shadow (none in dark),
/// optional [BackdropFilter] blur, and high-contrast solid fallback.
///
/// Platform view guardrail:
/// - Never set [enableBlur] to `true` on overlays/popovers that can cover
///   `EditorView` (`WKWebView` / `AndroidViewSurface`). Use
///   [KbGlassPanel.reading] (which always disables blur) instead.
class KbGlassPanel extends StatelessWidget {
  const KbGlassPanel({
    super.key,
    required this.child,
    this.material = KbGlassMaterial.glass,
    this.radius,
    this.borderRadius,
    this.padding,
    this.margin,
    this.width,
    this.height,
    this.constraints,
    this.enableBlur = true,
    this.blurSigma,
    this.showShadow = true,
    this.shadows,
    this.showRim = true,
    this.color,
    this.solid = false,
  });

  const KbGlassPanel.clear({
    super.key,
    required this.child,
    this.radius,
    this.borderRadius,
    this.padding,
    this.margin,
    this.width,
    this.height,
    this.constraints,
    this.enableBlur = true,
    this.blurSigma,
    this.showShadow = true,
    this.shadows,
    this.showRim = true,
    this.color,
    this.solid = false,
  }) : material = KbGlassMaterial.clear;

  const KbGlassPanel.chrome({
    super.key,
    required this.child,
    this.radius,
    this.borderRadius,
    this.padding,
    this.margin,
    this.width,
    this.height,
    this.constraints,
    this.enableBlur = true,
    this.blurSigma,
    this.showShadow = true,
    this.shadows,
    this.showRim = true,
    this.color,
    this.solid = false,
  }) : material = KbGlassMaterial.chrome;

  /// Approach A reading sheet / WebView-safe overlay (`0.92`, zero blur).
  const KbGlassPanel.reading({
    super.key,
    required this.child,
    this.radius,
    this.borderRadius,
    this.padding,
    this.margin,
    this.width,
    this.height,
    this.constraints,
    this.showShadow = true,
    this.shadows,
    this.showRim = true,
    this.color,
    this.solid = false,
  }) : material = KbGlassMaterial.reading,
       enableBlur = false,
       blurSigma = null;

  final Widget child;
  final KbGlassMaterial material;
  final double? radius;
  final BorderRadius? borderRadius;
  final EdgeInsetsGeometry? padding;
  final EdgeInsetsGeometry? margin;
  final double? width;
  final double? height;
  final BoxConstraints? constraints;
  final bool enableBlur;
  final double? blurSigma;
  final bool showShadow;
  final List<BoxShadow>? shadows;
  final bool showRim;
  final Color? color;
  final bool solid;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final highContrast = MediaQuery.maybeHighContrastOf(context) ?? false;
    final resolvedRadius =
        borderRadius ??
        BorderRadius.circular(
          radius ??
              (material == KbGlassMaterial.reading
                  ? kb.radiusHeroPanel
                  : kb.radiusPanel),
        );
    final useSolid = solid || highContrast;
    final shouldBlur =
        enableBlur && !useSolid && material != KbGlassMaterial.reading;
    final effectiveSigma =
        blurSigma ??
        (material == KbGlassMaterial.chrome ? kb.blurChrome : kb.blurGlass);

    final fillColor =
        color ??
        switch (material) {
          KbGlassMaterial.glass =>
            useSolid
                ? kb.glassSolid
                : shouldBlur
                ? kb.glass
                : kb.glassFallback,
          KbGlassMaterial.clear =>
            useSolid
                ? kb.glassClearSolid
                : shouldBlur
                ? kb.glassClear
                : kb.glassFallback,
          KbGlassMaterial.chrome =>
            useSolid
                ? kb.glassSolid
                : shouldBlur
                ? kb.glassChrome
                : kb.glassFallback,
          KbGlassMaterial.reading =>
            useSolid ? kb.readingSurfaceSolid : kb.readingSurface,
        };

    final effectiveShadows = !showShadow || highContrast
        ? const <BoxShadow>[]
        : (shadows ?? kb.shadowGlass);

    Widget surface = DecoratedBox(
      decoration: BoxDecoration(color: fillColor),
      child: padding == null ? child : Padding(padding: padding!, child: child),
    );

    if (showRim) {
      surface = CustomPaint(
        foregroundPainter: _KbGlassRimPainter(
          borderRadius: resolvedRadius,
          topColor: highContrast ? kb.hairline : kb.rimTop,
          bottomColor: highContrast ? kb.hairline : kb.rimBottom,
          strokeWidth: highContrast ? 1.0 : 0.5,
        ),
        child: surface,
      );
    }

    if (shouldBlur) {
      surface = BackdropFilter(
        filter: ui.ImageFilter.blur(
          sigmaX: effectiveSigma,
          sigmaY: effectiveSigma,
        ),
        child: surface,
      );
    }

    return Container(
      margin: margin,
      width: width,
      height: height,
      constraints: constraints,
      decoration: BoxDecoration(
        borderRadius: resolvedRadius,
        boxShadow: effectiveShadows,
      ),
      child: ClipRRect(borderRadius: resolvedRadius, child: surface),
    );
  }
}

/// Floating full-capsule glass container (for context switchers, tab bars, and
/// floating pills).
class KbGlassCapsule extends StatelessWidget {
  const KbGlassCapsule({
    super.key,
    required this.child,
    this.material = KbGlassMaterial.chrome,
    this.padding,
    this.margin,
    this.height,
    this.constraints,
    this.enableBlur = true,
    this.showShadow = true,
    this.shadows,
    this.color,
  });

  final Widget child;
  final KbGlassMaterial material;
  final EdgeInsetsGeometry? padding;
  final EdgeInsetsGeometry? margin;
  final double? height;
  final BoxConstraints? constraints;
  final bool enableBlur;
  final bool showShadow;
  final List<BoxShadow>? shadows;
  final Color? color;

  @override
  Widget build(BuildContext context) {
    return KbGlassPanel(
      material: material,
      borderRadius: context.kb.borderRadiusFull,
      padding: padding,
      margin: margin,
      height: height,
      constraints: constraints,
      enableBlur: enableBlur,
      showShadow: showShadow,
      shadows: shadows,
      color: color,
      child: child,
    );
  }
}

/// Approach A 28px static reading sheet (`0.92` or solid `#FBFBFA`/`#151518`),
/// always free of [BackdropFilter] and dynamic clip animations so embedded
/// `WKWebView` / `AppKitView` / `AndroidViewSurface` editors stay flicker-free.
class KbReadingSheet extends StatelessWidget {
  const KbReadingSheet({
    super.key,
    required this.child,
    this.padding,
    this.margin,
    this.solid = false,
    this.showShadow = true,
    this.radius,
  });

  final Widget child;
  final EdgeInsetsGeometry? padding;
  final EdgeInsetsGeometry? margin;
  final bool solid;
  final bool showShadow;
  final double? radius;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return KbGlassPanel.reading(
      radius: radius ?? kb.radiusHeroPanel,
      padding: padding,
      margin: margin,
      solid: solid,
      showShadow: showShadow,
      child: child,
    );
  }
}

/// Floating circular glass action button (40px desktop / 44px mobile / 62px
/// detached bottom action) with Native press feedback (`scale 0.97` +
/// `opacity 0.7`) and optional [glow] primary fill (`#F2C97A` + `#111113` ink).
class KbGlassCircleButton extends StatefulWidget {
  const KbGlassCircleButton({
    super.key,
    required this.onPressed,
    this.icon,
    this.child,
    this.tooltip,
    this.semanticLabel,
    this.size = 40,
    this.iconSize = 18,
    this.iconColor,
    this.material = KbGlassMaterial.chrome,
    this.selected = false,
    this.glow = false,
    this.enableBlur = true,
    this.showShadow = true,
  }) : assert(
         icon != null || child != null,
         'Either icon or child must be provided.',
       );

  final VoidCallback? onPressed;
  final IconData? icon;
  final Widget? child;
  final String? tooltip;
  final String? semanticLabel;
  final double size;
  final double iconSize;
  final Color? iconColor;
  final KbGlassMaterial material;
  final bool selected;
  final bool glow;
  final bool enableBlur;
  final bool showShadow;

  @override
  State<KbGlassCircleButton> createState() => _KbGlassCircleButtonState();
}

class _KbGlassCircleButtonState extends State<KbGlassCircleButton> {
  bool _hovered = false;
  bool _pressed = false;
  bool _focused = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final enabled = widget.onPressed != null;
    final reduced = KbMotion.isReduced(context);
    final duration = KbMotion.fastOf(context);

    final Color? customFill = widget.glow
        ? (!enabled
              ? kb.well
              : _hovered
              ? kb.glowHover
              : kb.glow)
        : !enabled
        ? kb.well
        : null;

    final fg = !enabled
        ? kb.ink3
        : widget.glow
        ? kb.onGlow
        : widget.iconColor ?? (widget.selected ? kb.amber : kb.ink);

    final circle = KbGlassPanel(
      material: widget.material,
      borderRadius: kb.borderRadiusFull,
      width: widget.size,
      height: widget.size,
      color: customFill,
      enableBlur: widget.enableBlur && !widget.glow && enabled,
      showShadow: widget.showShadow,
      child: DecoratedBox(
        decoration: BoxDecoration(
          color: (!widget.glow && _hovered && enabled)
              ? kb.hover
              : Colors.transparent,
          shape: BoxShape.circle,
          border: _focused ? Border.all(color: kb.amber, width: 1.5) : null,
        ),
        child: Center(
          child:
              widget.child ??
              Icon(widget.icon, size: widget.iconSize, color: fg),
        ),
      ),
    );

    Widget interactive = Semantics(
      button: true,
      enabled: enabled,
      selected: widget.selected,
      label: widget.semanticLabel ?? widget.tooltip,
      child: Focus(
        onFocusChange: (focused) => setState(() => _focused = focused),
        onKeyEvent: (_, event) {
          if (enabled &&
              event is KeyDownEvent &&
              (event.logicalKey == LogicalKeyboardKey.enter ||
                  event.logicalKey == LogicalKeyboardKey.space)) {
            widget.onPressed?.call();
            return KeyEventResult.handled;
          }
          return KeyEventResult.ignored;
        },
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
                ? circle
                : AnimatedScale(
                    scale: _pressed ? 0.97 : 1.0,
                    duration: duration,
                    curve: KbMotion.curve,
                    child: AnimatedOpacity(
                      opacity: _pressed ? 0.7 : 1.0,
                      duration: duration,
                      curve: KbMotion.curve,
                      child: circle,
                    ),
                  ),
          ),
        ),
      ),
    );

    if (widget.tooltip != null && widget.tooltip!.isNotEmpty) {
      interactive = Tooltip(message: widget.tooltip!, child: interactive);
    }

    return interactive;
  }
}

class _KbGlassRimPainter extends CustomPainter {
  const _KbGlassRimPainter({
    required this.borderRadius,
    required this.topColor,
    required this.bottomColor,
    required this.strokeWidth,
  });

  final BorderRadius borderRadius;
  final Color topColor;
  final Color bottomColor;
  final double strokeWidth;

  @override
  void paint(Canvas canvas, Size size) {
    if (size.isEmpty) return;
    final inset = strokeWidth / 2;
    final rect = Rect.fromLTWH(
      inset,
      inset,
      (size.width - strokeWidth).clamp(0.0, size.width),
      (size.height - strokeWidth).clamp(0.0, size.height),
    );
    final rrect = borderRadius.toRRect(rect);
    final paint = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = strokeWidth
      ..shader = ui.Gradient.linear(
        Offset(0, rect.top),
        Offset(0, rect.bottom),
        <Color>[topColor, bottomColor],
      );
    canvas.drawRRect(rrect, paint);
  }

  @override
  bool shouldRepaint(covariant _KbGlassRimPainter oldDelegate) {
    return oldDelegate.borderRadius != borderRadius ||
        oldDelegate.topColor != topColor ||
        oldDelegate.bottomColor != bottomColor ||
        oldDelegate.strokeWidth != strokeWidth;
  }
}
