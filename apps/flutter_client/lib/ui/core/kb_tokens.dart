import 'dart:ui' show FontFeature, lerpDouble;

// Shares Flutter Material ThemeExtension with MaterialApp.router.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';

/// Stringers Native design tokens matching `DESIGN.md`,
/// `docs/superpowers/specs/2026-12-05-native-redesign-design.md`, and
/// `packages/ui/src/kit/theme.css`.
///
/// Contrast guardrail: [primary] / [onPrimary] remain high-contrast Ink so
/// existing `primary` foreground/border call sites never lose readability.
/// Native primary capsule CTAs bind explicitly to [glow], [glowHover], and
/// [onGlow] (`#111113` in both light and dark appearances).
@immutable
class KbTokens extends ThemeExtension<KbTokens> {
  const KbTokens({
    required this.brightness,
    // Native atomic palette
    required this.canvas,
    required this.well,
    required this.hairline,
    required this.ink,
    required this.ink2,
    required this.ink3,
    required this.amber,
    required this.glow,
    required this.glowHover,
    required this.onGlow,
    required this.mist,
    required this.dusk,
    required this.glass,
    required this.glassChrome,
    required this.glassFallback,
    required this.glassClear,
    required this.glassClearSolid,
    required this.glassSolid,
    required this.readingSurface,
    required this.readingSurfaceSolid,
    required this.rimTop,
    required this.rimBottom,
    required this.rimFlat,
    required this.dangerSolid,
    required this.onDanger,
    required this.segmentThumb,
    // Primary Ink foreground & rationed Amber companions
    required this.onPrimary,
    required this.accentSoft,
    required this.accentFg,
    // Borders & interactive states
    required this.lineStrong,
    required this.control,
    required this.hover,
    required this.ring,
    required this.scrim,
    // Floating dark tooltips / batch pills
    required this.floatBg,
    required this.floatFg,
    // Code blocks
    required this.codeBg,
    required this.codeFg,
    required this.codeHead,
    required this.codeMuted,
    required this.codeKeyword,
    required this.codeString,
    required this.codeNumber,
    required this.codeFunction,
    required this.codeType,
    required this.codeProperty,
    // Semantic status
    required this.danger,
    required this.dangerTint,
    required this.warningTint,
    required this.success,
    required this.successTint,
    // Blur & radii
    this.blurGlass = 24,
    this.blurChrome = 26,
    this.radiusTrack = 4,
    this.radiusRibbon = 8,
    this.radiusTile = 24,
    this.radiusPanel = 26,
    this.radiusHeroPanel = 28,
    this.radiusFull = 9999,
    // Shadows
    required this.shadowGlass,
    required this.shadowSegment,
    required this.shadowOverlay,
    // Local system font stacks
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

  // Native atomic palette
  final Color canvas;
  final Color well;
  final Color hairline;
  final Color ink;
  final Color ink2;
  final Color ink3;
  final Color amber;
  final Color glow;
  final Color glowHover;
  final Color onGlow;
  final Color mist;
  final Color dusk;
  final Color glass;
  final Color glassChrome;
  final Color glassFallback;
  final Color glassClear;
  final Color glassClearSolid;
  final Color glassSolid;
  final Color readingSurface;
  final Color readingSurfaceSolid;
  final Color rimTop;
  final Color rimBottom;
  final Color rimFlat;
  final Color dangerSolid;
  final Color onDanger;
  final Color segmentThumb;

  // Primary Ink foreground & rationed Amber companions
  final Color onPrimary;
  final Color accentSoft;
  final Color accentFg;

  // Borders & interactive states
  final Color lineStrong;
  final Color control;
  final Color hover;
  final Color ring;
  final Color scrim;

  // Floating dark tooltips / batch pills
  final Color floatBg;
  final Color floatFg;

  // Code blocks
  final Color codeBg;
  final Color codeFg;
  final Color codeHead;
  final Color codeMuted;
  final Color codeKeyword;
  final Color codeString;
  final Color codeNumber;
  final Color codeFunction;
  final Color codeType;
  final Color codeProperty;

  // Semantic status
  final Color danger;
  final Color dangerTint;
  final Color warningTint;
  final Color success;
  final Color successTint;

  // Blur radii
  final double blurGlass;
  final double blurChrome;

  // Native radius scale (nothing between 8 and 24)
  final double radiusTrack;
  final double radiusRibbon;
  final double radiusTile;
  final double radiusPanel;
  final double radiusHeroPanel;
  final double radiusFull;

  // Shadows for panels, selected segments and overlays.
  final List<BoxShadow> shadowGlass;
  final List<BoxShadow> shadowSegment;
  final List<BoxShadow> shadowOverlay;

  // Local System Font Stacks (no remote font fetching)
  final String fontUi;
  final List<String> fontUiFallback;
  final String fontSerif;
  final List<String> fontSerifFallback;
  final String fontMono;
  final List<String> fontMonoFallback;

  // Legacy 1-to-1 semantic aliases (computed getters prevent light/dark drift)
  Color get paper => canvas;
  Color get sidebar => glass;
  Color get panel => glass;
  Color get surface => glassSolid;
  Color get subtle => well;
  Color get fg => ink;
  Color get fgMuted => ink2;
  Color get fgFaint => ink3;
  Color get primary => ink;
  Color get accent => amber;
  Color get tint => well;
  Color get tintFg => ink;
  Color get line => hairline;
  Color get overlay => glass;
  Color get warning => amber;
  double get radiusMenuItem => radiusRibbon;
  double get radiusControl => radiusFull;

  BorderRadius get borderRadiusTrack => BorderRadius.circular(radiusTrack);
  BorderRadius get borderRadiusRibbon => BorderRadius.circular(radiusRibbon);
  BorderRadius get borderRadiusMenuItem =>
      BorderRadius.circular(radiusMenuItem);
  BorderRadius get borderRadiusControl => BorderRadius.circular(radiusControl);
  BorderRadius get borderRadiusTile => BorderRadius.circular(radiusTile);
  BorderRadius get borderRadiusPanel => BorderRadius.circular(radiusPanel);
  BorderRadius get borderRadiusHeroPanel =>
      BorderRadius.circular(radiusHeroPanel);
  BorderRadius get borderRadiusFull => BorderRadius.circular(radiusFull);

  TextStyle uiTextStyle({
    double? fontSize,
    FontWeight? fontWeight,
    double? height,
    double? letterSpacing,
    Color? color,
    List<FontFeature>? fontFeatures,
  }) {
    return TextStyle(
      fontFamily: fontUi,
      fontFamilyFallback: fontUiFallback,
      fontSize: fontSize,
      fontWeight: fontWeight,
      height: height,
      letterSpacing: letterSpacing,
      color: color ?? ink,
      fontFeatures: fontFeatures,
    );
  }

  /// System UI text style with tabular numerals enabled for rows, stamps, and
  /// metrics (`tabular-nums`).
  TextStyle tabularTextStyle({
    double? fontSize,
    FontWeight? fontWeight,
    double? height,
    double? letterSpacing,
    Color? color,
  }) {
    return uiTextStyle(
      fontSize: fontSize,
      fontWeight: fontWeight,
      height: height,
      letterSpacing: letterSpacing,
      color: color,
      fontFeatures: const <FontFeature>[FontFeature.tabularFigures()],
    );
  }

  /// Serif text style reserved exclusively for optional long-form reading prose.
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
      color: color ?? ink,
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
      color: color ?? ink,
    );
  }

  static const List<BoxShadow> _lightGlassShadow = <BoxShadow>[
    BoxShadow(
      color: Color.fromRGBO(17, 17, 19, 0.07),
      offset: Offset(0, 10),
      blurRadius: 30,
    ),
  ];

  static const List<BoxShadow> _darkGlassShadow = <BoxShadow>[
    BoxShadow(
      color: Color.fromRGBO(5, 10, 17, 0.18),
      offset: Offset(0, 8),
      blurRadius: 24,
    ),
  ];

  static const KbTokens light = KbTokens(
    brightness: Brightness.light,
    canvas: Color(0xFFF6F6F4),
    well: Color(0xFFECECE9),
    hairline: Color(0xFFDCDCD8),
    ink: Color(0xFF111113),
    ink2: Color(0xFF6E6E73),
    ink3: Color(0xFFB4B4B9),
    amber: Color(0xFFB4791F),
    glow: Color(0xFFF2C97A),
    glowHover: Color(0xFFE9BC64),
    onGlow: Color(0xFF111113),
    mist: Color(0xFFDCE5EB),
    dusk: Color(0xFFF4E2C8),
    glass: Color.fromRGBO(255, 255, 255, 0.72),
    glassChrome: Color.fromRGBO(255, 255, 255, 0.82),
    glassFallback: Color.fromRGBO(255, 255, 255, 0.78),
    glassClear: Color.fromRGBO(255, 255, 255, 0.50),
    glassClearSolid: Color(0xFFF8F8F6),
    glassSolid: Color(0xFFFBFBFA),
    readingSurface: Color.fromRGBO(255, 255, 255, 0.92),
    readingSurfaceSolid: Color(0xFFFBFBFA),
    rimTop: Color.fromRGBO(255, 255, 255, 0.95),
    rimBottom: Color.fromRGBO(255, 255, 255, 0.25),
    rimFlat: Color.fromRGBO(255, 255, 255, 0.80),
    dangerSolid: Color(0xFFC2452D),
    onDanger: Color(0xFFFFFFFF),
    segmentThumb: Color(0xFFFFFFFF),
    onPrimary: Color(0xFFFFFFFF),
    accentSoft: Color.fromRGBO(242, 201, 122, 0.22),
    accentFg: Color(0xFF8C5C14),
    lineStrong: Color(0xFFC8C8C3),
    control: Color(0xFFD4D4CF),
    hover: Color.fromRGBO(17, 17, 19, 0.045),
    ring: Color.fromRGBO(180, 121, 31, 0.28),
    scrim: Color.fromRGBO(17, 17, 19, 0.24),
    floatBg: Color(0xFF1C1C1E),
    floatFg: Color(0xFFF5F5F7),
    codeBg: Color(0xFFF3F3F0),
    codeFg: Color(0xFF18181B),
    codeHead: Color(0xFFECECE8),
    codeMuted: Color(0xFF6E6E73),
    codeKeyword: Color(0xFF793FA0),
    codeString: Color(0xFF2B6B46),
    codeNumber: Color(0xFF9A5D10),
    codeFunction: Color(0xFF215896),
    codeType: Color(0xFF6B3FA0),
    codeProperty: Color(0xFFA13426),
    danger: Color(0xFFC2452D),
    dangerTint: Color.fromRGBO(194, 69, 45, 0.11),
    warningTint: Color.fromRGBO(242, 201, 122, 0.22),
    success: Color(0xFF3F7D58),
    successTint: Color.fromRGBO(63, 125, 88, 0.11),
    shadowGlass: _lightGlassShadow,
    shadowSegment: <BoxShadow>[
      BoxShadow(
        color: Color.fromRGBO(0, 0, 0, 0.08),
        offset: Offset(0, 1),
        blurRadius: 3,
      ),
    ],
    shadowOverlay: <BoxShadow>[
      BoxShadow(
        color: Color.fromRGBO(17, 17, 19, 0.10),
        offset: Offset(0, 14),
        blurRadius: 36,
      ),
    ],
  );

  static const KbTokens dark = KbTokens(
    brightness: Brightness.dark,
    canvas: Color(0xFF141A22),
    well: Color(0xFF394453),
    hairline: Color(0xFF424C58),
    ink: Color(0xFFEEF1F4),
    ink2: Color(0xFFBDC6D1),
    ink3: Color(0xFFA4B3C3),
    amber: Color(0xFFE9B45C),
    glow: Color(0xFFF3CB84),
    glowHover: Color(0xFFF7D698),
    onGlow: Color(0xFF111113),
    mist: Color(0xFF34465C),
    dusk: Color(0xFF493C39),
    glass: Color.fromRGBO(49, 55, 65, 0.68),
    glassChrome: Color.fromRGBO(55, 65, 79, 0.88),
    glassFallback: Color.fromRGBO(49, 55, 65, 0.91),
    glassClear: Color.fromRGBO(49, 55, 65, 0.46),
    glassClearSolid: Color(0xFF242E39),
    glassSolid: Color(0xFF2A323E),
    readingSurface: Color.fromRGBO(32, 37, 45, 0.96),
    readingSurfaceSolid: Color(0xFF20252D),
    rimTop: Color.fromRGBO(230, 242, 255, 0.14),
    rimBottom: Color.fromRGBO(230, 242, 255, 0.04),
    rimFlat: Color.fromRGBO(230, 242, 255, 0.09),
    dangerSolid: Color(0xFFB83B24),
    onDanger: Color(0xFFFFFFFF),
    segmentThumb: Color(0xFF4A5869),
    onPrimary: Color(0xFF111113),
    accentSoft: Color.fromRGBO(233, 180, 92, 0.18),
    accentFg: Color(0xFFF3CB84),
    lineStrong: Color(0xFF566476),
    control: Color(0xFF4A5869),
    hover: Color.fromRGBO(206, 226, 255, 0.085),
    ring: Color.fromRGBO(233, 180, 92, 0.55),
    scrim: Color.fromRGBO(7, 11, 18, 0.5),
    floatBg: Color(0xFF394555),
    floatFg: Color(0xFFEEF1F4),
    codeBg: Color(0xFF171E27),
    codeFg: Color(0xFFE2EAF4),
    codeHead: Color(0xFF2A333F),
    codeMuted: Color(0xFFBDC6D1),
    codeKeyword: Color(0xFFC8A4ED),
    codeString: Color(0xFF7CC4A0),
    codeNumber: Color(0xFFF3CB84),
    codeFunction: Color(0xFF91BCF5),
    codeType: Color(0xFFD6C5F5),
    codeProperty: Color(0xFFF28B82),
    danger: Color(0xFFFF998A),
    dangerTint: Color.fromRGBO(255, 153, 138, 0.14),
    warningTint: Color.fromRGBO(233, 180, 92, 0.16),
    success: Color(0xFF82CEA5),
    successTint: Color.fromRGBO(130, 206, 165, 0.14),
    shadowGlass: _darkGlassShadow,
    shadowSegment: <BoxShadow>[
      BoxShadow(
        color: Color.fromRGBO(0, 0, 0, 0.3),
        offset: Offset(0, 1),
        blurRadius: 3,
      ),
    ],
    shadowOverlay: <BoxShadow>[
      BoxShadow(
        color: Color.fromRGBO(5, 10, 17, 0.4),
        offset: Offset(0, 14),
        blurRadius: 36,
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
    Color? canvas,
    Color? well,
    Color? hairline,
    Color? ink,
    Color? ink2,
    Color? ink3,
    Color? amber,
    Color? glow,
    Color? glowHover,
    Color? onGlow,
    Color? mist,
    Color? dusk,
    Color? glass,
    Color? glassChrome,
    Color? glassFallback,
    Color? glassClear,
    Color? glassClearSolid,
    Color? glassSolid,
    Color? readingSurface,
    Color? readingSurfaceSolid,
    Color? rimTop,
    Color? rimBottom,
    Color? rimFlat,
    Color? dangerSolid,
    Color? onDanger,
    Color? segmentThumb,
    Color? onPrimary,
    Color? accentSoft,
    Color? accentFg,
    Color? lineStrong,
    Color? control,
    Color? hover,
    Color? ring,
    Color? scrim,
    Color? floatBg,
    Color? floatFg,
    Color? codeBg,
    Color? codeFg,
    Color? codeHead,
    Color? codeMuted,
    Color? codeKeyword,
    Color? codeString,
    Color? codeNumber,
    Color? codeFunction,
    Color? codeType,
    Color? codeProperty,
    Color? danger,
    Color? dangerTint,
    Color? warningTint,
    Color? success,
    Color? successTint,
    double? blurGlass,
    double? blurChrome,
    double? radiusTrack,
    double? radiusRibbon,
    double? radiusTile,
    double? radiusPanel,
    double? radiusHeroPanel,
    double? radiusFull,
    List<BoxShadow>? shadowGlass,
    List<BoxShadow>? shadowSegment,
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
      canvas: canvas ?? this.canvas,
      well: well ?? this.well,
      hairline: hairline ?? this.hairline,
      ink: ink ?? this.ink,
      ink2: ink2 ?? this.ink2,
      ink3: ink3 ?? this.ink3,
      amber: amber ?? this.amber,
      glow: glow ?? this.glow,
      glowHover: glowHover ?? this.glowHover,
      onGlow: onGlow ?? this.onGlow,
      mist: mist ?? this.mist,
      dusk: dusk ?? this.dusk,
      glass: glass ?? this.glass,
      glassChrome: glassChrome ?? this.glassChrome,
      glassFallback: glassFallback ?? this.glassFallback,
      glassClear: glassClear ?? this.glassClear,
      glassClearSolid: glassClearSolid ?? this.glassClearSolid,
      glassSolid: glassSolid ?? this.glassSolid,
      readingSurface: readingSurface ?? this.readingSurface,
      readingSurfaceSolid: readingSurfaceSolid ?? this.readingSurfaceSolid,
      rimTop: rimTop ?? this.rimTop,
      rimBottom: rimBottom ?? this.rimBottom,
      rimFlat: rimFlat ?? this.rimFlat,
      dangerSolid: dangerSolid ?? this.dangerSolid,
      onDanger: onDanger ?? this.onDanger,
      segmentThumb: segmentThumb ?? this.segmentThumb,
      onPrimary: onPrimary ?? this.onPrimary,
      accentSoft: accentSoft ?? this.accentSoft,
      accentFg: accentFg ?? this.accentFg,
      lineStrong: lineStrong ?? this.lineStrong,
      control: control ?? this.control,
      hover: hover ?? this.hover,
      ring: ring ?? this.ring,
      scrim: scrim ?? this.scrim,
      floatBg: floatBg ?? this.floatBg,
      floatFg: floatFg ?? this.floatFg,
      codeBg: codeBg ?? this.codeBg,
      codeFg: codeFg ?? this.codeFg,
      codeHead: codeHead ?? this.codeHead,
      codeMuted: codeMuted ?? this.codeMuted,
      codeKeyword: codeKeyword ?? this.codeKeyword,
      codeString: codeString ?? this.codeString,
      codeNumber: codeNumber ?? this.codeNumber,
      codeFunction: codeFunction ?? this.codeFunction,
      codeType: codeType ?? this.codeType,
      codeProperty: codeProperty ?? this.codeProperty,
      danger: danger ?? this.danger,
      dangerTint: dangerTint ?? this.dangerTint,
      warningTint: warningTint ?? this.warningTint,
      success: success ?? this.success,
      successTint: successTint ?? this.successTint,
      blurGlass: blurGlass ?? this.blurGlass,
      blurChrome: blurChrome ?? this.blurChrome,
      radiusTrack: radiusTrack ?? this.radiusTrack,
      radiusRibbon: radiusRibbon ?? this.radiusRibbon,
      radiusTile: radiusTile ?? this.radiusTile,
      radiusPanel: radiusPanel ?? this.radiusPanel,
      radiusHeroPanel: radiusHeroPanel ?? this.radiusHeroPanel,
      radiusFull: radiusFull ?? this.radiusFull,
      shadowGlass: shadowGlass ?? this.shadowGlass,
      shadowSegment: shadowSegment ?? this.shadowSegment,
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
      canvas: Color.lerp(canvas, other.canvas, t)!,
      well: Color.lerp(well, other.well, t)!,
      hairline: Color.lerp(hairline, other.hairline, t)!,
      ink: Color.lerp(ink, other.ink, t)!,
      ink2: Color.lerp(ink2, other.ink2, t)!,
      ink3: Color.lerp(ink3, other.ink3, t)!,
      amber: Color.lerp(amber, other.amber, t)!,
      glow: Color.lerp(glow, other.glow, t)!,
      glowHover: Color.lerp(glowHover, other.glowHover, t)!,
      onGlow: Color.lerp(onGlow, other.onGlow, t)!,
      mist: Color.lerp(mist, other.mist, t)!,
      dusk: Color.lerp(dusk, other.dusk, t)!,
      glass: Color.lerp(glass, other.glass, t)!,
      glassChrome: Color.lerp(glassChrome, other.glassChrome, t)!,
      glassFallback: Color.lerp(glassFallback, other.glassFallback, t)!,
      glassClear: Color.lerp(glassClear, other.glassClear, t)!,
      glassClearSolid: Color.lerp(glassClearSolid, other.glassClearSolid, t)!,
      glassSolid: Color.lerp(glassSolid, other.glassSolid, t)!,
      readingSurface: Color.lerp(readingSurface, other.readingSurface, t)!,
      readingSurfaceSolid: Color.lerp(
        readingSurfaceSolid,
        other.readingSurfaceSolid,
        t,
      )!,
      rimTop: Color.lerp(rimTop, other.rimTop, t)!,
      rimBottom: Color.lerp(rimBottom, other.rimBottom, t)!,
      rimFlat: Color.lerp(rimFlat, other.rimFlat, t)!,
      dangerSolid: Color.lerp(dangerSolid, other.dangerSolid, t)!,
      onDanger: Color.lerp(onDanger, other.onDanger, t)!,
      segmentThumb: Color.lerp(segmentThumb, other.segmentThumb, t)!,
      onPrimary: Color.lerp(onPrimary, other.onPrimary, t)!,
      accentSoft: Color.lerp(accentSoft, other.accentSoft, t)!,
      accentFg: Color.lerp(accentFg, other.accentFg, t)!,
      lineStrong: Color.lerp(lineStrong, other.lineStrong, t)!,
      control: Color.lerp(control, other.control, t)!,
      hover: Color.lerp(hover, other.hover, t)!,
      ring: Color.lerp(ring, other.ring, t)!,
      scrim: Color.lerp(scrim, other.scrim, t)!,
      floatBg: Color.lerp(floatBg, other.floatBg, t)!,
      floatFg: Color.lerp(floatFg, other.floatFg, t)!,
      codeBg: Color.lerp(codeBg, other.codeBg, t)!,
      codeFg: Color.lerp(codeFg, other.codeFg, t)!,
      codeHead: Color.lerp(codeHead, other.codeHead, t)!,
      codeMuted: Color.lerp(codeMuted, other.codeMuted, t)!,
      codeKeyword: Color.lerp(codeKeyword, other.codeKeyword, t)!,
      codeString: Color.lerp(codeString, other.codeString, t)!,
      codeNumber: Color.lerp(codeNumber, other.codeNumber, t)!,
      codeFunction: Color.lerp(codeFunction, other.codeFunction, t)!,
      codeType: Color.lerp(codeType, other.codeType, t)!,
      codeProperty: Color.lerp(codeProperty, other.codeProperty, t)!,
      danger: Color.lerp(danger, other.danger, t)!,
      dangerTint: Color.lerp(dangerTint, other.dangerTint, t)!,
      warningTint: Color.lerp(warningTint, other.warningTint, t)!,
      success: Color.lerp(success, other.success, t)!,
      successTint: Color.lerp(successTint, other.successTint, t)!,
      blurGlass: lerpDouble(blurGlass, other.blurGlass, t)!,
      blurChrome: lerpDouble(blurChrome, other.blurChrome, t)!,
      radiusTrack: lerpDouble(radiusTrack, other.radiusTrack, t)!,
      radiusRibbon: lerpDouble(radiusRibbon, other.radiusRibbon, t)!,
      radiusTile: lerpDouble(radiusTile, other.radiusTile, t)!,
      radiusPanel: lerpDouble(radiusPanel, other.radiusPanel, t)!,
      radiusHeroPanel: lerpDouble(radiusHeroPanel, other.radiusHeroPanel, t)!,
      radiusFull: lerpDouble(radiusFull, other.radiusFull, t)!,
      shadowGlass:
          BoxShadow.lerpList(shadowGlass, other.shadowGlass, t) ??
          const <BoxShadow>[],
      shadowSegment:
          BoxShadow.lerpList(shadowSegment, other.shadowSegment, t) ??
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
