import 'dart:ui' show lerpDouble;

// Shares Flutter Material ThemeExtension with MaterialApp.router.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';

/// Warm Editorial design tokens matching `packages/ui/src/kit/theme.css`
/// and `docs/design/design-system.md`.
@immutable
class KbTokens extends ThemeExtension<KbTokens> {
  const KbTokens({
    required this.brightness,
    required this.paper,
    required this.sidebar,
    required this.panel,
    required this.shellFrom,
    required this.shellTo,
    required this.surface,
    required this.subtle,
    required this.fg,
    required this.fgMuted,
    required this.fgFaint,
    required this.primary,
    required this.primaryHover,
    required this.onPrimary,
    required this.tint,
    required this.tintFg,
    required this.line,
    required this.lineStrong,
    required this.control,
    required this.hover,
    required this.ring,
    required this.overlay,
    required this.scrim,
    required this.floatBg,
    required this.floatFg,
    required this.codeBg,
    required this.codeFg,
    required this.codeHead,
    required this.codeMuted,
    required this.danger,
    required this.dangerTint,
    required this.warning,
    required this.warningTint,
    required this.success,
    required this.successTint,
    this.radiusMenuItem = 6,
    this.radiusControl = 8,
    this.radiusCard = 8,
    this.radiusSurface = 10,
    this.radiusDialog = 12,
    this.radiusGroup = 14,
    this.radiusComposer = 20,
    required this.shadowSurface,
    required this.shadowCard,
    required this.shadowOverlay,
    this.fontUi = defaultFontUi,
    this.fontUiFallback = defaultFontUiFallback,
    this.fontSerif = defaultFontSerif,
    this.fontSerifFallback = defaultFontSerifFallback,
    this.fontMono = defaultFontMono,
    this.fontMonoFallback = defaultFontMonoFallback,
  });

  static const String defaultFontUi = 'CupertinoSystemText';
  static const List<String> defaultFontUiFallback = <String>[
    'PingFang SC',
    'Hiragino Sans GB',
    'Noto Sans SC',
    'sans-serif',
  ];

  static const String defaultFontSerif = 'Songti SC';
  static const List<String> defaultFontSerifFallback = <String>[
    'STSong',
    'Noto Serif SC',
    'Georgia',
    'serif',
  ];

  static const String defaultFontMono = 'JetBrains Mono';
  static const List<String> defaultFontMonoFallback = <String>[
    'SF Mono',
    'Menlo',
    'Monaco',
    'Consolas',
    'monospace',
  ];

  final Brightness brightness;

  // Surfaces
  final Color paper;
  final Color sidebar;
  final Color panel;
  final Color shellFrom;
  final Color shellTo;
  final Color surface;
  final Color subtle;

  // Typography / Ink
  final Color fg;
  final Color fgMuted;
  final Color fgFaint;

  // Brand / Accent (Terracotta)
  final Color primary;
  final Color primaryHover;
  final Color onPrimary;
  final Color tint;
  final Color tintFg;

  // Borders & Interactive States
  final Color line;
  final Color lineStrong;
  final Color control;
  final Color hover;
  final Color ring;
  final Color overlay;
  final Color scrim;

  // Floating Surfaces (Tooltips, Toasts, Floating Toolbars)
  final Color floatBg;
  final Color floatFg;

  // Code Blocks
  final Color codeBg;
  final Color codeFg;
  final Color codeHead;
  final Color codeMuted;

  // Semantic Status
  final Color danger;
  final Color dangerTint;
  final Color warning;
  final Color warningTint;
  final Color success;
  final Color successTint;

  // Radii
  final double radiusMenuItem;
  final double radiusControl;
  final double radiusCard;
  final double radiusSurface;
  final double radiusDialog;
  final double radiusGroup;
  final double radiusComposer;

  // Shadows
  final List<BoxShadow> shadowSurface;
  final List<BoxShadow> shadowCard;
  final List<BoxShadow> shadowOverlay;

  // Local System Font Stacks (no remote font fetching)
  final String fontUi;
  final List<String> fontUiFallback;
  final String fontSerif;
  final List<String> fontSerifFallback;
  final String fontMono;
  final List<String> fontMonoFallback;

  BorderRadius get borderRadiusMenuItem =>
      BorderRadius.circular(radiusMenuItem);
  BorderRadius get borderRadiusControl => BorderRadius.circular(radiusControl);
  BorderRadius get borderRadiusCard => BorderRadius.circular(radiusCard);
  BorderRadius get borderRadiusSurface => BorderRadius.circular(radiusSurface);
  BorderRadius get borderRadiusDialog => BorderRadius.circular(radiusDialog);
  BorderRadius get borderRadiusGroup => BorderRadius.circular(radiusGroup);
  BorderRadius get borderRadiusComposer =>
      BorderRadius.circular(radiusComposer);

  TextStyle uiTextStyle({
    double? fontSize,
    FontWeight? fontWeight,
    double? height,
    double? letterSpacing,
    Color? color,
  }) {
    return TextStyle(
      fontFamily: fontUi,
      fontFamilyFallback: fontUiFallback,
      fontSize: fontSize,
      fontWeight: fontWeight,
      height: height,
      letterSpacing: letterSpacing,
      color: color ?? fg,
    );
  }

  TextStyle serifTextStyle({
    double? fontSize,
    FontWeight? fontWeight,
    double? height,
    double? letterSpacing,
    Color? color,
  }) {
    return TextStyle(
      fontFamily: fontSerif,
      fontFamilyFallback: fontSerifFallback,
      fontSize: fontSize,
      fontWeight: fontWeight,
      height: height,
      letterSpacing: letterSpacing,
      color: color ?? fg,
    );
  }

  TextStyle monoTextStyle({
    double? fontSize,
    FontWeight? fontWeight,
    double? height,
    double? letterSpacing,
    Color? color,
  }) {
    return TextStyle(
      fontFamily: fontMono,
      fontFamilyFallback: fontMonoFallback,
      fontSize: fontSize,
      fontWeight: fontWeight,
      height: height,
      letterSpacing: letterSpacing,
      color: color ?? fg,
    );
  }

  static const KbTokens light = KbTokens(
    brightness: Brightness.light,
    paper: Color(0xFFFAF8F5),
    sidebar: Color(0xFFF3EFEA),
    panel: Color(0xFFF7F4EF),
    shellFrom: Color(0xFFF3EFEA),
    shellTo: Color(0xFFFAF8F5),
    surface: Color(0xFFFFFFFF),
    subtle: Color(0xFFEFEAE3),
    fg: Color(0xFF1E1C1A),
    fgMuted: Color(0xFF6E655D),
    fgFaint: Color(0xFF9A9087),
    primary: Color(0xFFB84A39),
    primaryHover: Color(0xFF9E3C2D),
    onPrimary: Color(0xFFFFFFFF),
    tint: Color(0xFFF7EBE8),
    tintFg: Color(0xFF8F3426),
    line: Color(0xFFE7E1D9),
    lineStrong: Color(0xFFD6CEC3),
    control: Color(0xFFDDD5CA),
    hover: Color.fromRGBO(30, 28, 26, 0.045),
    ring: Color.fromRGBO(184, 74, 57, 0.24),
    overlay: Color.fromRGBO(255, 255, 255, 0.96),
    scrim: Color.fromRGBO(24, 20, 18, 0.32),
    floatBg: Color(0xFF24211E),
    floatFg: Color(0xFFFAF8F5),
    codeBg: Color(0xFF211E1B),
    codeFg: Color(0xFFEDE7DF),
    codeHead: Color(0xFF2B2723),
    codeMuted: Color(0xFF9C9389),
    danger: Color(0xFFB43C2E),
    dangerTint: Color(0xFFFBECE9),
    warning: Color(0xFFB45309),
    warningTint: Color(0xFFFEF3E2),
    success: Color(0xFF2F6B4F),
    successTint: Color(0xFFEAF3EE),
    shadowSurface: <BoxShadow>[
      BoxShadow(
        color: Color.fromRGBO(30, 24, 20, 0.04),
        offset: Offset(0, 1),
        blurRadius: 3,
      ),
      BoxShadow(
        color: Color.fromRGBO(30, 24, 20, 0.03),
        offset: Offset(0, 1),
        blurRadius: 2,
      ),
    ],
    shadowCard: <BoxShadow>[
      BoxShadow(
        color: Color.fromRGBO(30, 24, 20, 0.04),
        offset: Offset(0, 1),
        blurRadius: 2,
      ),
    ],
    shadowOverlay: <BoxShadow>[
      BoxShadow(
        color: Color.fromRGBO(30, 24, 20, 0.14),
        offset: Offset(0, 10),
        blurRadius: 28,
      ),
      BoxShadow(
        color: Color.fromRGBO(30, 24, 20, 0.06),
        offset: Offset(0, 2),
        blurRadius: 6,
      ),
    ],
  );

  static const KbTokens dark = KbTokens(
    brightness: Brightness.dark,
    paper: Color(0xFF191715),
    sidebar: Color(0xFF141210),
    panel: Color(0xFF161412),
    shellFrom: Color(0xFF141210),
    shellTo: Color(0xFF191715),
    surface: Color(0xFF221F1C),
    subtle: Color(0xFF221F1C),
    fg: Color(0xFFEAE4DC),
    fgMuted: Color(0xFF9C9389),
    fgFaint: Color(0xFF706860),
    primary: Color(0xFFD46A55),
    primaryHover: Color(0xFFE07B66),
    onPrimary: Color(0xFF181412),
    tint: Color(0xFF2E1E1B),
    tintFg: Color(0xFFE89B8B),
    line: Color(0xFF2B2723),
    lineStrong: Color(0xFF3C3630),
    control: Color(0xFF36312C),
    hover: Color.fromRGBO(234, 228, 220, 0.06),
    ring: Color.fromRGBO(212, 106, 85, 0.34),
    overlay: Color.fromRGBO(34, 31, 28, 0.96),
    scrim: Color.fromRGBO(8, 7, 6, 0.62),
    floatBg: Color(0xFF2A2622),
    floatFg: Color(0xFFEAE4DC),
    codeBg: Color(0xFF141210),
    codeFg: Color(0xFFE5DFD6),
    codeHead: Color(0xFF1E1B18),
    codeMuted: Color(0xFF8A8177),
    danger: Color(0xFFE58577),
    dangerTint: Color(0xFF321F1C),
    warning: Color(0xFFE5A358),
    warningTint: Color(0xFF2F2418),
    success: Color(0xFF7CC4A0),
    successTint: Color(0xFF1B2C23),
    shadowSurface: <BoxShadow>[
      BoxShadow(
        color: Color.fromRGBO(0, 0, 0, 0.24),
        offset: Offset(0, 1),
        blurRadius: 3,
      ),
    ],
    shadowCard: <BoxShadow>[
      BoxShadow(
        color: Color.fromRGBO(0, 0, 0, 0.24),
        offset: Offset(0, 1),
        blurRadius: 2,
      ),
    ],
    shadowOverlay: <BoxShadow>[
      BoxShadow(
        color: Color.fromRGBO(0, 0, 0, 0.5),
        offset: Offset(0, 14),
        blurRadius: 34,
      ),
    ],
  );

  static KbTokens forBrightness(Brightness brightness) =>
      brightness == Brightness.dark ? dark : light;

  static KbTokens of(BuildContext context) {
    final theme = Theme.of(context);
    return theme.extension<KbTokens>() ?? forBrightness(theme.brightness);
  }

  @override
  KbTokens copyWith({
    Brightness? brightness,
    Color? paper,
    Color? sidebar,
    Color? panel,
    Color? shellFrom,
    Color? shellTo,
    Color? surface,
    Color? subtle,
    Color? fg,
    Color? fgMuted,
    Color? fgFaint,
    Color? primary,
    Color? primaryHover,
    Color? onPrimary,
    Color? tint,
    Color? tintFg,
    Color? line,
    Color? lineStrong,
    Color? control,
    Color? hover,
    Color? ring,
    Color? overlay,
    Color? scrim,
    Color? floatBg,
    Color? floatFg,
    Color? codeBg,
    Color? codeFg,
    Color? codeHead,
    Color? codeMuted,
    Color? danger,
    Color? dangerTint,
    Color? warning,
    Color? warningTint,
    Color? success,
    Color? successTint,
    double? radiusMenuItem,
    double? radiusControl,
    double? radiusCard,
    double? radiusSurface,
    double? radiusDialog,
    double? radiusGroup,
    double? radiusComposer,
    List<BoxShadow>? shadowSurface,
    List<BoxShadow>? shadowCard,
    List<BoxShadow>? shadowOverlay,
    String? fontUi,
    List<String>? fontUiFallback,
    String? fontSerif,
    List<String>? fontSerifFallback,
    String? fontMono,
    List<String>? fontMonoFallback,
  }) {
    return KbTokens(
      brightness: brightness ?? this.brightness,
      paper: paper ?? this.paper,
      sidebar: sidebar ?? this.sidebar,
      panel: panel ?? this.panel,
      shellFrom: shellFrom ?? this.shellFrom,
      shellTo: shellTo ?? this.shellTo,
      surface: surface ?? this.surface,
      subtle: subtle ?? this.subtle,
      fg: fg ?? this.fg,
      fgMuted: fgMuted ?? this.fgMuted,
      fgFaint: fgFaint ?? this.fgFaint,
      primary: primary ?? this.primary,
      primaryHover: primaryHover ?? this.primaryHover,
      onPrimary: onPrimary ?? this.onPrimary,
      tint: tint ?? this.tint,
      tintFg: tintFg ?? this.tintFg,
      line: line ?? this.line,
      lineStrong: lineStrong ?? this.lineStrong,
      control: control ?? this.control,
      hover: hover ?? this.hover,
      ring: ring ?? this.ring,
      overlay: overlay ?? this.overlay,
      scrim: scrim ?? this.scrim,
      floatBg: floatBg ?? this.floatBg,
      floatFg: floatFg ?? this.floatFg,
      codeBg: codeBg ?? this.codeBg,
      codeFg: codeFg ?? this.codeFg,
      codeHead: codeHead ?? this.codeHead,
      codeMuted: codeMuted ?? this.codeMuted,
      danger: danger ?? this.danger,
      dangerTint: dangerTint ?? this.dangerTint,
      warning: warning ?? this.warning,
      warningTint: warningTint ?? this.warningTint,
      success: success ?? this.success,
      successTint: successTint ?? this.successTint,
      radiusMenuItem: radiusMenuItem ?? this.radiusMenuItem,
      radiusControl: radiusControl ?? this.radiusControl,
      radiusCard: radiusCard ?? this.radiusCard,
      radiusSurface: radiusSurface ?? this.radiusSurface,
      radiusDialog: radiusDialog ?? this.radiusDialog,
      radiusGroup: radiusGroup ?? this.radiusGroup,
      radiusComposer: radiusComposer ?? this.radiusComposer,
      shadowSurface: shadowSurface ?? this.shadowSurface,
      shadowCard: shadowCard ?? this.shadowCard,
      shadowOverlay: shadowOverlay ?? this.shadowOverlay,
      fontUi: fontUi ?? this.fontUi,
      fontUiFallback: fontUiFallback ?? this.fontUiFallback,
      fontSerif: fontSerif ?? this.fontSerif,
      fontSerifFallback: fontSerifFallback ?? this.fontSerifFallback,
      fontMono: fontMono ?? this.fontMono,
      fontMonoFallback: fontMonoFallback ?? this.fontMonoFallback,
    );
  }

  @override
  KbTokens lerp(covariant ThemeExtension<KbTokens>? other, double t) {
    if (other is! KbTokens) return this;
    return KbTokens(
      brightness: t < 0.5 ? brightness : other.brightness,
      paper: Color.lerp(paper, other.paper, t)!,
      sidebar: Color.lerp(sidebar, other.sidebar, t)!,
      panel: Color.lerp(panel, other.panel, t)!,
      shellFrom: Color.lerp(shellFrom, other.shellFrom, t)!,
      shellTo: Color.lerp(shellTo, other.shellTo, t)!,
      surface: Color.lerp(surface, other.surface, t)!,
      subtle: Color.lerp(subtle, other.subtle, t)!,
      fg: Color.lerp(fg, other.fg, t)!,
      fgMuted: Color.lerp(fgMuted, other.fgMuted, t)!,
      fgFaint: Color.lerp(fgFaint, other.fgFaint, t)!,
      primary: Color.lerp(primary, other.primary, t)!,
      primaryHover: Color.lerp(primaryHover, other.primaryHover, t)!,
      onPrimary: Color.lerp(onPrimary, other.onPrimary, t)!,
      tint: Color.lerp(tint, other.tint, t)!,
      tintFg: Color.lerp(tintFg, other.tintFg, t)!,
      line: Color.lerp(line, other.line, t)!,
      lineStrong: Color.lerp(lineStrong, other.lineStrong, t)!,
      control: Color.lerp(control, other.control, t)!,
      hover: Color.lerp(hover, other.hover, t)!,
      ring: Color.lerp(ring, other.ring, t)!,
      overlay: Color.lerp(overlay, other.overlay, t)!,
      scrim: Color.lerp(scrim, other.scrim, t)!,
      floatBg: Color.lerp(floatBg, other.floatBg, t)!,
      floatFg: Color.lerp(floatFg, other.floatFg, t)!,
      codeBg: Color.lerp(codeBg, other.codeBg, t)!,
      codeFg: Color.lerp(codeFg, other.codeFg, t)!,
      codeHead: Color.lerp(codeHead, other.codeHead, t)!,
      codeMuted: Color.lerp(codeMuted, other.codeMuted, t)!,
      danger: Color.lerp(danger, other.danger, t)!,
      dangerTint: Color.lerp(dangerTint, other.dangerTint, t)!,
      warning: Color.lerp(warning, other.warning, t)!,
      warningTint: Color.lerp(warningTint, other.warningTint, t)!,
      success: Color.lerp(success, other.success, t)!,
      successTint: Color.lerp(successTint, other.successTint, t)!,
      radiusMenuItem: lerpDouble(radiusMenuItem, other.radiusMenuItem, t)!,
      radiusControl: lerpDouble(radiusControl, other.radiusControl, t)!,
      radiusCard: lerpDouble(radiusCard, other.radiusCard, t)!,
      radiusSurface: lerpDouble(radiusSurface, other.radiusSurface, t)!,
      radiusDialog: lerpDouble(radiusDialog, other.radiusDialog, t)!,
      radiusGroup: lerpDouble(radiusGroup, other.radiusGroup, t)!,
      radiusComposer: lerpDouble(radiusComposer, other.radiusComposer, t)!,
      shadowSurface:
          BoxShadow.lerpList(shadowSurface, other.shadowSurface, t) ??
          const <BoxShadow>[],
      shadowCard:
          BoxShadow.lerpList(shadowCard, other.shadowCard, t) ??
          const <BoxShadow>[],
      shadowOverlay:
          BoxShadow.lerpList(shadowOverlay, other.shadowOverlay, t) ??
          const <BoxShadow>[],
      fontUi: t < 0.5 ? fontUi : other.fontUi,
      fontUiFallback: t < 0.5 ? fontUiFallback : other.fontUiFallback,
      fontSerif: t < 0.5 ? fontSerif : other.fontSerif,
      fontSerifFallback: t < 0.5 ? fontSerifFallback : other.fontSerifFallback,
      fontMono: t < 0.5 ? fontMono : other.fontMono,
      fontMonoFallback: t < 0.5 ? fontMonoFallback : other.fontMonoFallback,
    );
  }
}

extension KbTokensBuildContext on BuildContext {
  KbTokens get kb => KbTokens.of(this);
}
