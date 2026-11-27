import 'dart:ui' show lerpDouble;

// Shares Flutter Material ThemeExtension with MaterialApp.router.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';

/// Light Editorial Paper (方案 2 轻透暖纸风) design tokens matching
/// `packages/ui/src/kit/theme.css` and `docs/design/design-system.md`.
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
    required this.accent,
    required this.accentSoft,
    required this.accentFg,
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
    this.radiusMenuItem = 8,
    this.radiusControl = 10,
    this.radiusCard = 14,
    this.radiusSurface = 16,
    this.radiusDialog = 18,
    this.radiusGroup = 18,
    this.radiusComposer = 22,
    required this.shadowSurface,
    required this.shadowCard,
    required this.shadowComposer,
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

  // Primary Ink & 1% Terracotta Accent
  final Color primary;
  final Color primaryHover;
  final Color onPrimary;
  final Color accent;
  final Color accentSoft;
  final Color accentFg;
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
  final List<BoxShadow> shadowComposer;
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
    paper: Color(0xFFFCFAF6),
    sidebar: Color(0xFFF5F3EE),
    panel: Color(0xFFF9F7F3),
    shellFrom: Color(0xFFF5F3EE),
    shellTo: Color(0xFFFCFAF6),
    surface: Color(0xFFFFFFFF),
    subtle: Color(0xFFF1EFE9),
    fg: Color(0xFF181816),
    fgMuted: Color(0xFF66635C),
    fgFaint: Color(0xFF9B968D),
    primary: Color(0xFF1A1918),
    primaryHover: Color(0xFF312F2C),
    onPrimary: Color(0xFFFFFFFF),
    accent: Color(0xFFC4573A),
    accentSoft: Color(0xFFF9EDE9),
    accentFg: Color(0xFF9E3E26),
    tint: Color(0xFFF1EFE9),
    tintFg: Color(0xFF181816),
    line: Color(0xFFEBE8E1),
    lineStrong: Color(0xFFDDD8CE),
    control: Color(0xFFDFDBD2),
    hover: Color.fromRGBO(24, 24, 22, 0.042),
    ring: Color.fromRGBO(26, 25, 24, 0.14),
    overlay: Color.fromRGBO(255, 255, 255, 0.96),
    scrim: Color.fromRGBO(24, 20, 18, 0.32),
    floatBg: Color(0xFF1A1918),
    floatFg: Color(0xFFFCFAF6),
    codeBg: Color(0xFF1B1A18),
    codeFg: Color(0xFFEFECE6),
    codeHead: Color(0xFF24221F),
    codeMuted: Color(0xFF9A958C),
    danger: Color(0xFFC0392B),
    dangerTint: Color(0xFFFDF0EE),
    warning: Color(0xFFB35C0E),
    warningTint: Color(0xFFFEF5E7),
    success: Color(0xFF2C6E49),
    successTint: Color(0xFFECF6F0),
    shadowSurface: <BoxShadow>[
      BoxShadow(
        color: Color.fromRGBO(24, 22, 18, 0.045),
        offset: Offset(0, 2),
        blurRadius: 10,
      ),
      BoxShadow(
        color: Color.fromRGBO(24, 22, 18, 0.045),
        blurRadius: 0,
        spreadRadius: 1,
      ),
    ],
    shadowCard: <BoxShadow>[
      BoxShadow(
        color: Color.fromRGBO(24, 22, 18, 0.04),
        offset: Offset(0, 1),
        blurRadius: 4,
      ),
      BoxShadow(
        color: Color.fromRGBO(24, 22, 18, 0.04),
        blurRadius: 0,
        spreadRadius: 1,
      ),
    ],
    shadowComposer: <BoxShadow>[
      BoxShadow(
        color: Color.fromRGBO(24, 22, 18, 0.06),
        offset: Offset(0, 6),
        blurRadius: 24,
      ),
      BoxShadow(
        color: Color.fromRGBO(24, 22, 18, 0.04),
        offset: Offset(0, 1),
        blurRadius: 3,
      ),
      BoxShadow(
        color: Color.fromRGBO(24, 22, 18, 0.06),
        blurRadius: 0,
        spreadRadius: 1,
      ),
    ],
    shadowOverlay: <BoxShadow>[
      BoxShadow(
        color: Color.fromRGBO(24, 22, 18, 0.11),
        offset: Offset(0, 18),
        blurRadius: 44,
      ),
      BoxShadow(
        color: Color.fromRGBO(24, 22, 18, 0.05),
        offset: Offset(0, 4),
        blurRadius: 12,
      ),
      BoxShadow(
        color: Color.fromRGBO(24, 22, 18, 0.05),
        blurRadius: 0,
        spreadRadius: 1,
      ),
    ],
  );

  static const KbTokens dark = KbTokens(
    brightness: Brightness.dark,
    paper: Color(0xFF141312),
    sidebar: Color(0xFF100F0E),
    panel: Color(0xFF121110),
    shellFrom: Color(0xFF100F0E),
    shellTo: Color(0xFF141312),
    surface: Color(0xFF1C1B19),
    subtle: Color(0xFF22201D),
    fg: Color(0xFFF2EFEA),
    fgMuted: Color(0xFF9A958C),
    fgFaint: Color(0xFF68635B),
    primary: Color(0xFFF2EFEA),
    primaryHover: Color(0xFFE2DDD5),
    onPrimary: Color(0xFF141312),
    accent: Color(0xFFDF7358),
    accentSoft: Color(0xFF2A1E1B),
    accentFg: Color(0xFFEEA08C),
    tint: Color(0xFF252320),
    tintFg: Color(0xFFF2EFEA),
    line: Color(0xFF262421),
    lineStrong: Color(0xFF36332E),
    control: Color(0xFF302D29),
    hover: Color.fromRGBO(242, 239, 234, 0.055),
    ring: Color.fromRGBO(242, 239, 234, 0.22),
    overlay: Color.fromRGBO(28, 27, 25, 0.96),
    scrim: Color.fromRGBO(8, 7, 6, 0.62),
    floatBg: Color(0xFF24221F),
    floatFg: Color(0xFFF2EFEA),
    codeBg: Color(0xFF100F0E),
    codeFg: Color(0xFFEAE5DD),
    codeHead: Color(0xFF191816),
    codeMuted: Color(0xFF878178),
    danger: Color(0xFFE67E73),
    dangerTint: Color(0xFF2E1B19),
    warning: Color(0xFFE5A55A),
    warningTint: Color(0xFF2B2116),
    success: Color(0xFF74C198),
    successTint: Color(0xFF182920),
    shadowSurface: <BoxShadow>[
      BoxShadow(
        color: Color.fromRGBO(0, 0, 0, 0.36),
        offset: Offset(0, 4),
        blurRadius: 16,
      ),
      BoxShadow(
        color: Color.fromRGBO(255, 255, 255, 0.065),
        blurRadius: 0,
        spreadRadius: 1,
      ),
    ],
    shadowCard: <BoxShadow>[
      BoxShadow(
        color: Color.fromRGBO(0, 0, 0, 0.28),
        offset: Offset(0, 1),
        blurRadius: 3,
      ),
      BoxShadow(
        color: Color.fromRGBO(255, 255, 255, 0.06),
        blurRadius: 0,
        spreadRadius: 1,
      ),
    ],
    shadowComposer: <BoxShadow>[
      BoxShadow(
        color: Color.fromRGBO(0, 0, 0, 0.48),
        offset: Offset(0, 10),
        blurRadius: 30,
      ),
      BoxShadow(
        color: Color.fromRGBO(255, 255, 255, 0.08),
        blurRadius: 0,
        spreadRadius: 1,
      ),
    ],
    shadowOverlay: <BoxShadow>[
      BoxShadow(
        color: Color.fromRGBO(0, 0, 0, 0.58),
        offset: Offset(0, 20),
        blurRadius: 48,
      ),
      BoxShadow(
        color: Color.fromRGBO(255, 255, 255, 0.08),
        blurRadius: 0,
        spreadRadius: 1,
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
    Color? accent,
    Color? accentSoft,
    Color? accentFg,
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
    List<BoxShadow>? shadowComposer,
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
      accent: accent ?? this.accent,
      accentSoft: accentSoft ?? this.accentSoft,
      accentFg: accentFg ?? this.accentFg,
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
      shadowComposer: shadowComposer ?? this.shadowComposer,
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
      accent: Color.lerp(accent, other.accent, t)!,
      accentSoft: Color.lerp(accentSoft, other.accentSoft, t)!,
      accentFg: Color.lerp(accentFg, other.accentFg, t)!,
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
      shadowComposer:
          BoxShadow.lerpList(shadowComposer, other.shadowComposer, t) ??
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
