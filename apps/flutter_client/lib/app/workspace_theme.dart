// Shares Flutter Material types with MaterialApp.router and existing features.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:gpt_markdown/gpt_markdown.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../ui/core/kb_motion.dart';
import '../ui/core/kb_tokens.dart';

/// Ensures [ShadTheme] is present even when a screen or dialog is rendered
/// inside a standalone Material route or widget test without [ShadApp].
Widget ensureKbShadTheme(BuildContext context, {required Widget child}) {
  if (ShadTheme.maybeOf(context) != null) return child;
  return ShadTheme(
    data: workspaceShadTheme(Theme.of(context).brightness),
    child: child,
  );
}

/// Wraps [appBuilder] in [ShadApp.custom] while accepting Flutter's [ThemeMode].
///
/// Under Flutter 3.50.1, `shadcn_ui` 0.61.x uses `package:material_ui`'s
/// `ThemeMode` while existing workspace screens use `package:flutter/material.dart`'s
/// [ThemeMode]. Bridging via [theme]/[darkTheme] lets callers drive light,
/// dark, and system modes cleanly without importing transitive `material_ui`.
Widget buildWorkspaceShadApp({
  ThemeMode themeMode = ThemeMode.system,
  required WidgetBuilder appBuilder,
}) {
  return switch (themeMode) {
    ThemeMode.light => ShadApp.custom(
      theme: workspaceShadTheme(Brightness.light),
      darkTheme: workspaceShadTheme(Brightness.light),
      appBuilder: appBuilder,
    ),
    ThemeMode.dark => ShadApp.custom(
      theme: workspaceShadTheme(Brightness.dark),
      darkTheme: workspaceShadTheme(Brightness.dark),
      appBuilder: appBuilder,
    ),
    ThemeMode.system => ShadApp.custom(
      theme: workspaceShadTheme(Brightness.light),
      darkTheme: workspaceShadTheme(Brightness.dark),
      appBuilder: appBuilder,
    ),
  };
}

/// Builds the Stringers Native [ShadThemeData] mapped 1:1 from [KbTokens].
///
/// Primary [ShadButton] uses Glow (`#F2C97A`/`#F3CB84`) + constant Ink
/// (`#111113`), while [ShadColorScheme.primary] stays Ink to keep foreground,
/// border, and indicator usages WCAG-readable across all screens.
ShadThemeData workspaceShadTheme(Brightness brightness, {KbTokens? palette}) {
  final tokens = palette ?? KbTokens.forBrightness(brightness);
  final scheme = ShadColorScheme(
    background: tokens.canvas,
    foreground: tokens.ink,
    card: tokens.glassSolid,
    cardForeground: tokens.ink,
    popover: tokens.readingSurfaceSolid,
    popoverForeground: tokens.ink,
    primary: tokens.primary,
    primaryForeground: tokens.onPrimary,
    secondary: tokens.well,
    secondaryForeground: tokens.ink,
    muted: tokens.well,
    mutedForeground: tokens.ink2,
    accent: tokens.well,
    accentForeground: tokens.ink,
    destructive: tokens.dangerSolid,
    destructiveForeground: tokens.onDanger,
    border: tokens.hairline,
    input: tokens.control,
    ring: tokens.ring,
    selection: tokens.accentSoft,
  );

  final textTheme = ShadTextTheme.custom(
    family: tokens.fontUi,
    h1Large: tokens.uiTextStyle(
      fontSize: 34,
      fontWeight: FontWeight.w700,
      height: 1.18,
      color: tokens.ink,
    ),
    h1: tokens.uiTextStyle(
      fontSize: 28,
      fontWeight: FontWeight.w700,
      height: 1.24,
      color: tokens.ink,
    ),
    h2: tokens.uiTextStyle(
      fontSize: 20,
      fontWeight: FontWeight.w600,
      height: 1.32,
      color: tokens.ink,
    ),
    h3: tokens.uiTextStyle(
      fontSize: 17,
      fontWeight: FontWeight.w600,
      height: 1.38,
      color: tokens.ink,
    ),
    h4: tokens.uiTextStyle(
      fontSize: 15,
      fontWeight: FontWeight.w600,
      height: 1.4,
      color: tokens.ink,
    ),
    p: tokens.uiTextStyle(
      fontSize: 16,
      fontWeight: FontWeight.w400,
      height: 1.75,
      color: tokens.ink,
    ),
    blockquote: tokens.uiTextStyle(
      fontSize: 15,
      fontWeight: FontWeight.w400,
      height: 1.65,
      color: tokens.ink2,
    ),
    table: tokens.uiTextStyle(
      fontSize: 13.5,
      fontWeight: FontWeight.w400,
      height: 1.5,
      color: tokens.ink,
    ),
    list: tokens.uiTextStyle(
      fontSize: 13.5,
      fontWeight: FontWeight.w400,
      height: 1.5,
      color: tokens.ink,
    ),
    lead: tokens.uiTextStyle(
      fontSize: 15,
      fontWeight: FontWeight.w400,
      height: 1.55,
      color: tokens.ink2,
    ),
    large: tokens.uiTextStyle(
      fontSize: 17,
      fontWeight: FontWeight.w600,
      height: 1.35,
      color: tokens.ink,
    ),
    small: tokens.uiTextStyle(
      fontSize: 13.5,
      fontWeight: FontWeight.w500,
      height: 1.35,
      color: tokens.ink,
    ),
    muted: tokens.uiTextStyle(
      fontSize: 12.5,
      fontWeight: FontWeight.w400,
      height: 1.45,
      color: tokens.ink2,
    ),
  );

  final badgeShape = RoundedRectangleBorder(
    borderRadius: tokens.borderRadiusFull,
  );

  final buttonTextStyle = tokens.uiTextStyle(
    fontSize: 13,
    fontWeight: FontWeight.w500,
    height: 1.25,
  );

  final primaryButtonTextStyle = tokens.uiTextStyle(
    fontSize: 13.5,
    fontWeight: FontWeight.w600,
    height: 1.25,
  );

  final secondaryHover = Color.alphaBlend(tokens.hover, tokens.glassSolid);
  final overlayRim = brightness == Brightness.dark
      ? tokens.rimFlat
      : Color.alphaBlend(
          tokens.hairline.withValues(alpha: 0.65),
          tokens.rimFlat,
        );
  final tooltipRim = brightness == Brightness.dark
      ? tokens.rimFlat
      : const Color(0x24FFFFFF);

  return ShadThemeData(
    brightness: brightness,
    colorScheme: scheme,
    radius: tokens.borderRadiusFull,
    textTheme: textTheme,
    decoration: ShadDecoration(
      secondaryBorder: ShadBorder.all(width: 0),
      secondaryFocusedBorder: ShadBorder.all(
        width: 2,
        color: tokens.ring,
        radius: tokens.borderRadiusFull,
        offset: 2,
      ),
    ),
    primaryButtonTheme: ShadButtonTheme(
      backgroundColor: tokens.glow,
      hoverBackgroundColor: tokens.glowHover,
      foregroundColor: tokens.onGlow,
      hoverForegroundColor: tokens.onGlow,
      textStyle: primaryButtonTextStyle,
      decoration: ShadDecoration(
        shadows: tokens.shadowGlass,
        border: ShadBorder.all(
          radius: tokens.borderRadiusFull,
          color: tokens.rimFlat,
          width: 0.5,
        ),
      ),
    ),
    secondaryButtonTheme: ShadButtonTheme(
      backgroundColor: tokens.glassSolid,
      hoverBackgroundColor: secondaryHover,
      foregroundColor: tokens.ink,
      hoverForegroundColor: tokens.ink,
      textStyle: buttonTextStyle,
      decoration: ShadDecoration(
        shadows: tokens.shadowGlass,
        border: ShadBorder.all(
          radius: tokens.borderRadiusFull,
          color: tokens.rimFlat,
          width: 0.5,
        ),
      ),
    ),
    outlineButtonTheme: ShadButtonTheme(
      backgroundColor: tokens.glassSolid,
      hoverBackgroundColor: secondaryHover,
      foregroundColor: tokens.ink,
      hoverForegroundColor: tokens.ink,
      textStyle: buttonTextStyle,
      decoration: ShadDecoration(
        shadows: tokens.shadowGlass,
        border: ShadBorder.all(
          radius: tokens.borderRadiusFull,
          color: tokens.hairline,
          width: 0.5,
        ),
      ),
    ),
    ghostButtonTheme: ShadButtonTheme(
      hoverBackgroundColor: tokens.hover,
      foregroundColor: tokens.ink,
      hoverForegroundColor: tokens.ink,
      textStyle: buttonTextStyle,
      decoration: ShadDecoration(
        border: ShadBorder.all(radius: tokens.borderRadiusFull, width: 0),
      ),
    ),
    destructiveButtonTheme: ShadButtonTheme(
      backgroundColor: tokens.dangerSolid,
      hoverBackgroundColor: Color.alphaBlend(tokens.hover, tokens.dangerSolid),
      foregroundColor: tokens.onDanger,
      hoverForegroundColor: tokens.onDanger,
      textStyle: primaryButtonTextStyle,
      decoration: ShadDecoration(
        border: ShadBorder.all(radius: tokens.borderRadiusFull, width: 0),
      ),
    ),
    buttonSizesTheme: const ShadButtonSizesTheme(
      regular: ShadButtonSizeTheme(
        height: 36,
        padding: EdgeInsets.symmetric(horizontal: 16, vertical: 6),
      ),
      sm: ShadButtonSizeTheme(
        height: 30,
        padding: EdgeInsets.symmetric(horizontal: 12),
      ),
      lg: ShadButtonSizeTheme(
        height: 46,
        padding: EdgeInsets.symmetric(horizontal: 22, vertical: 10),
      ),
      icon: ShadButtonSizeTheme(
        height: 34,
        width: 34,
        padding: EdgeInsets.zero,
      ),
    ),
    primaryBadgeTheme: ShadBadgeTheme(
      backgroundColor: tokens.accentSoft,
      hoverBackgroundColor: tokens.accentSoft,
      foregroundColor: tokens.accentFg,
      shape: badgeShape.copyWith(side: BorderSide.none),
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
    ),
    secondaryBadgeTheme: ShadBadgeTheme(
      backgroundColor: tokens.well,
      hoverBackgroundColor: tokens.well,
      foregroundColor: tokens.ink2,
      shape: badgeShape.copyWith(side: BorderSide.none),
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
    ),
    destructiveBadgeTheme: ShadBadgeTheme(
      backgroundColor: tokens.dangerTint,
      hoverBackgroundColor: tokens.dangerTint,
      foregroundColor: tokens.danger,
      shape: badgeShape.copyWith(side: BorderSide.none),
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
    ),
    outlineBadgeTheme: ShadBadgeTheme(
      foregroundColor: tokens.ink,
      shape: badgeShape.copyWith(
        side: BorderSide(color: tokens.hairline, width: 0.5),
      ),
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
    ),
    cardTheme: ShadCardTheme(
      backgroundColor: tokens.glassSolid,
      padding: const EdgeInsets.all(18),
      border: ShadBorder.all(color: tokens.rimFlat, width: 0.5),
      radius: tokens.borderRadiusPanel,
      shadows: tokens.shadowGlass,
    ),
    inputTheme: ShadInputTheme(
      style: textTheme.small.copyWith(
        fontWeight: FontWeight.w400,
        color: tokens.ink,
      ),
      placeholderStyle: textTheme.small.copyWith(
        fontWeight: FontWeight.w400,
        color: tokens.ink3,
      ),
      cursorColor: tokens.amber,
      decoration: ShadDecoration(
        color: tokens.glassSolid,
        border: ShadBorder.all(
          width: 0.5,
          color: tokens.hairline,
          radius: tokens.borderRadiusFull,
        ),
        focusedBorder: ShadBorder.all(
          width: 1,
          color: tokens.amber,
          radius: tokens.borderRadiusFull,
        ),
        secondaryFocusedBorder: ShadBorder.all(
          width: 2,
          color: tokens.ring,
          radius: tokens.borderRadiusFull,
          offset: 1,
        ),
      ),
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
    ),
    textareaTheme: ShadTextareaTheme(
      style: textTheme.small.copyWith(
        fontWeight: FontWeight.w400,
        height: 1.55,
        color: tokens.ink,
      ),
      placeholderStyle: textTheme.small.copyWith(
        fontWeight: FontWeight.w400,
        color: tokens.ink3,
      ),
      decoration: ShadDecoration(
        color: tokens.glassSolid,
        border: ShadBorder.all(
          width: 0.5,
          color: tokens.hairline,
          radius: tokens.borderRadiusTile,
        ),
        focusedBorder: ShadBorder.all(
          width: 1,
          color: tokens.amber,
          radius: tokens.borderRadiusTile,
        ),
        secondaryFocusedBorder: ShadBorder.all(
          width: 2,
          color: tokens.ring,
          radius: tokens.borderRadiusTile,
          offset: 1,
        ),
      ),
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
    ),
    tooltipTheme: ShadTooltipTheme(
      waitDuration: const Duration(milliseconds: 400),
      duration: KbMotion.overlay,
      reverseDuration: Duration.zero,
      padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 6),
      decoration: ShadDecoration(
        color: tokens.floatBg,
        shadows: tokens.shadowOverlay,
        border: ShadBorder.all(
          radius: tokens.borderRadiusFull,
          color: tooltipRim,
          width: 0.5,
        ),
      ),
    ),
    selectTheme: ShadSelectTheme(
      minWidth: 120,
      maxHeight: 360,
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
      optionsPadding: const EdgeInsets.all(8),
      effects: KbMotion.popoverEffects,
      popoverReverseDuration: KbMotion.overlay,
      shadows: tokens.shadowGlass,
      placeholderStyle: textTheme.small.copyWith(
        fontWeight: FontWeight.w400,
        color: tokens.ink3,
      ),
      decoration: ShadDecoration(
        color: tokens.glassSolid,
        shadows: tokens.shadowGlass,
        border: ShadBorder.all(
          width: 0.5,
          color: tokens.hairline,
          radius: tokens.borderRadiusFull,
        ),
        focusedBorder: ShadBorder.all(
          width: 1,
          color: tokens.amber,
          radius: tokens.borderRadiusFull,
        ),
        secondaryFocusedBorder: ShadBorder.all(
          width: 2,
          color: tokens.ring,
          radius: tokens.borderRadiusFull,
          offset: 1,
        ),
      ),
    ),
    optionTheme: ShadOptionTheme(
      radius: tokens.borderRadiusRibbon,
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
      hoveredBackgroundColor: tokens.well,
      selectedBackgroundColor: tokens.well.withValues(alpha: 0.55),
      selectedIconColor: tokens.amber,
      textStyle: textTheme.small.copyWith(
        fontWeight: FontWeight.w400,
        color: tokens.ink,
      ),
      selectedTextStyle: textTheme.small.copyWith(
        fontWeight: FontWeight.w600,
        color: tokens.ink,
      ),
    ),
    // WebView-safe popover: opaque readingSurfaceSolid + 0.5px rim, zero blur.
    popoverTheme: ShadPopoverTheme(
      effects: KbMotion.popoverEffects,
      reverseDuration: KbMotion.overlay,
      shadows: tokens.shadowGlass,
      padding: const EdgeInsets.all(6),
      decoration: ShadDecoration(
        color: tokens.readingSurfaceSolid,
        shadows: tokens.shadowGlass,
        border: ShadBorder.all(
          radius: tokens.borderRadiusPanel,
          color: overlayRim,
          width: 0.5,
        ),
      ),
    ),
    // WebView-safe dialogs: 28px readingSurfaceSolid without BackdropFilter.
    primaryDialogTheme: ShadDialogTheme(
      backgroundColor: tokens.readingSurfaceSolid,
      radius: tokens.borderRadiusHeroPanel,
      removeBorderRadiusWhenTiny: false,
      border: Border.all(color: overlayRim, width: 0.5),
      shadows: tokens.shadowGlass,
      padding: const EdgeInsets.all(22),
      animateIn: KbMotion.defaultDialogInEffects,
      animateOut: KbMotion.defaultDialogOutEffects,
      titleStyle: textTheme.h3,
      descriptionStyle: textTheme.muted,
    ),
    alertDialogTheme: ShadDialogTheme(
      backgroundColor: tokens.readingSurfaceSolid,
      radius: tokens.borderRadiusHeroPanel,
      removeBorderRadiusWhenTiny: false,
      border: Border.all(color: overlayRim, width: 0.5),
      shadows: tokens.shadowGlass,
      padding: const EdgeInsets.all(22),
      animateIn: KbMotion.defaultDialogInEffects,
      animateOut: KbMotion.defaultDialogOutEffects,
      titleStyle: textTheme.h3,
      descriptionStyle: textTheme.muted,
    ),
    sheetTheme: ShadSheetTheme(
      backgroundColor: tokens.readingSurfaceSolid,
      radius: BorderRadius.vertical(
        top: Radius.circular(tokens.radiusHeroPanel),
      ),
      shadows: tokens.shadowGlass,
      expandCrossSide: true,
      showDragHandle: true,
      dragHandleColor: tokens.ink3,
      dragHandleWidth: 36,
      dragHandleHeight: 5,
      dragHandleRadius: tokens.borderRadiusFull,
    ),
    tabsTheme: ShadTabsTheme(
      padding: const EdgeInsets.all(2),
      decoration: ShadDecoration(
        color: tokens.well,
        border: ShadBorder.all(radius: tokens.borderRadiusFull, width: 0),
      ),
      tabDecoration: ShadDecoration(
        border: ShadBorder.all(radius: tokens.borderRadiusFull, width: 0),
      ),
      tabSelectedBackgroundColor: tokens.segmentThumb,
      tabSelectedHoverBackgroundColor: tokens.segmentThumb,
      tabForegroundColor: tokens.ink2,
      tabSelectedForegroundColor: tokens.ink,
      tabSelectedShadows: tokens.shadowSegment,
      tabPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 5),
    ),
    accordionTheme: ShadAccordionTheme(
      duration: KbMotion.panel,
      curve: KbMotion.curve,
      underlineTitleOnHover: false,
      padding: const EdgeInsets.symmetric(vertical: 10),
      titleStyle: textTheme.small,
    ),
    separatorTheme: ShadSeparatorTheme(color: tokens.hairline, thickness: 0.5),
    resizableTheme: const ShadResizableTheme(
      showHandle: false,
      dividerThickness: 1,
      dividerSize: 8,
      dividerColor: Colors.transparent,
    ),
    sonnerTheme: const ShadSonnerTheme(
      alignment: Alignment.bottomCenter,
      padding: EdgeInsets.all(16),
      animationDuration: KbMotion.overlay,
      animationCurve: KbMotion.curve,
    ),
    primaryToastTheme: ShadToastTheme(
      alignment: Alignment.bottomCenter,
      constraints: const BoxConstraints(maxWidth: 440),
      backgroundColor: tokens.readingSurfaceSolid,
      animateIn: KbMotion.defaultToastInEffects,
      animateOut: KbMotion.defaultToastOutEffects,
      titleStyle: textTheme.small.copyWith(
        fontWeight: FontWeight.w500,
        color: tokens.ink,
      ),
      descriptionStyle: textTheme.small.copyWith(
        fontWeight: FontWeight.w500,
        color: tokens.ink,
      ),
      border: ShadBorder.all(
        color: overlayRim,
        radius: tokens.borderRadiusFull,
        width: 0.5,
      ),
      radius: tokens.borderRadiusFull,
      shadows: tokens.shadowGlass,
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.center,
    ),
    destructiveToastTheme: ShadToastTheme(
      alignment: Alignment.bottomCenter,
      constraints: const BoxConstraints(maxWidth: 440),
      backgroundColor: tokens.readingSurfaceSolid,
      animateIn: KbMotion.defaultToastInEffects,
      animateOut: KbMotion.defaultToastOutEffects,
      titleStyle: textTheme.small.copyWith(
        fontWeight: FontWeight.w500,
        color: tokens.danger,
      ),
      descriptionStyle: textTheme.small.copyWith(
        fontWeight: FontWeight.w500,
        color: tokens.danger,
      ),
      border: ShadBorder.all(
        color: tokens.danger.withValues(alpha: 0.4),
        radius: tokens.borderRadiusFull,
        width: 0.5,
      ),
      radius: tokens.borderRadiusFull,
      shadows: tokens.shadowGlass,
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.center,
    ),
    contextMenuTheme: ShadContextMenuTheme(
      padding: const EdgeInsets.all(8),
      itemPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
      height: 34,
      selectedBackgroundColor: tokens.well,
      shadows: tokens.shadowGlass,
      effects: KbMotion.popoverEffects,
      popoverReverseDuration: KbMotion.overlay,
      decoration: ShadDecoration(
        color: tokens.readingSurfaceSolid,
        shadows: tokens.shadowGlass,
        border: ShadBorder.all(
          radius: tokens.borderRadiusPanel,
          color: overlayRim,
          width: 0.5,
        ),
      ),
      itemDecoration: ShadDecoration(
        border: ShadBorder.all(radius: tokens.borderRadiusRibbon, width: 0),
        secondaryBorder: ShadBorder.none,
        secondaryFocusedBorder: ShadBorder.none,
      ),
      textStyle: textTheme.small.copyWith(
        fontWeight: FontWeight.w400,
        color: tokens.ink,
      ),
      trailingTextStyle: textTheme.muted,
    ),
    switchTheme: ShadSwitchTheme(
      width: 38,
      height: 22,
      margin: 2,
      checkedTrackColor: tokens.amber,
      uncheckedTrackColor: brightness == Brightness.dark
          ? tokens.control
          : tokens.well,
      thumbColor: const Color(0xFFFFFFFF),
    ),
  );
}

/// Native typography, Light/Dark adaptive code styling & rationed amber accent
/// theme for `GptMarkdown`.
GptMarkdownThemeData kbGptMarkdownTheme(KbTokens tokens) =>
    GptMarkdownThemeData(
      brightness: tokens.brightness,
      highlightColor: tokens.accentSoft,
      inlineCode: InlineCodeStyle(
        fontFamily: tokens.fontMono,
        fontFamilyFallback: tokens.fontMonoFallback,
        color: tokens.accentFg,
        backgroundColor: tokens.well,
        borderColor: tokens.hairline,
        borderWidth: 0.5,
        borderRadius: Radius.circular(tokens.radiusRibbon),
      ),
      styleSheet: GptMarkdownStyleSheet(
        codeBlock: CodeBlockStyle(
          backgroundColor: tokens.codeBg,
          borderColor: tokens.hairline,
          borderWidth: 0.5,
          borderRadius: Radius.circular(tokens.radiusTile),
          fontFamily: tokens.fontMono,
          textColor: tokens.codeFg,
          languageStyle: tokens.monoTextStyle(
            fontSize: 11.5,
            fontWeight: FontWeight.w500,
            color: tokens.codeMuted,
          ),
        ),
      ),
      h1: tokens.uiTextStyle(
        fontSize: 19,
        fontWeight: FontWeight.w600,
        height: 1.38,
        letterSpacing: -0.2,
        color: tokens.ink,
      ),
      h2: tokens.uiTextStyle(
        fontSize: 16.5,
        fontWeight: FontWeight.w600,
        height: 1.4,
        letterSpacing: -0.1,
        color: tokens.ink,
      ),
      h3: tokens.uiTextStyle(
        fontSize: 15,
        fontWeight: FontWeight.w600,
        height: 1.42,
        color: tokens.ink,
      ),
      h4: tokens.uiTextStyle(
        fontSize: 14,
        fontWeight: FontWeight.w600,
        height: 1.45,
        color: tokens.ink,
      ),
      h5: tokens.uiTextStyle(
        fontSize: 13.5,
        fontWeight: FontWeight.w600,
        height: 1.45,
        color: tokens.ink,
      ),
      h6: tokens.uiTextStyle(
        fontSize: 13,
        fontWeight: FontWeight.w600,
        height: 1.45,
        color: tokens.ink2,
      ),
      autoAddDividerLineAfterH1: false,
      hrLineThickness: 0.5,
      hrLineColor: tokens.hairline,
      linkColor: tokens.amber,
      linkHoverColor: tokens.accentFg,
    );

/// Builds the Native Material [ThemeData] with [NoSplash.splashFactory]
/// and attaches [KbTokens] as a [ThemeExtension].
ThemeData workspaceTheme(Brightness brightness, {KbTokens? palette}) {
  final tokens = palette ?? KbTokens.forBrightness(brightness);
  final scheme =
      ColorScheme.fromSeed(
        seedColor: tokens.amber,
        brightness: brightness,
      ).copyWith(
        primary: tokens.primary,
        onPrimary: tokens.onPrimary,
        primaryContainer: tokens.well,
        onPrimaryContainer: tokens.ink,
        secondary: tokens.primary,
        onSecondary: tokens.onPrimary,
        secondaryContainer: tokens.well,
        onSecondaryContainer: tokens.ink,
        surface: tokens.canvas,
        surfaceContainerLowest: tokens.glassSolid,
        surfaceContainerLow: tokens.readingSurfaceSolid,
        surfaceContainer: tokens.glassSolid,
        surfaceContainerHigh: tokens.well,
        onSurface: tokens.ink,
        onSurfaceVariant: tokens.ink2,
        outline: tokens.control,
        outlineVariant: tokens.hairline,
        error: tokens.dangerSolid,
        onError: tokens.onDanger,
        errorContainer: tokens.dangerTint,
        onErrorContainer: tokens.danger,
      );

  final border = OutlineInputBorder(
    borderRadius: tokens.borderRadiusFull,
    borderSide: BorderSide(color: tokens.hairline, width: 0.5),
  );
  final buttonShape = RoundedRectangleBorder(
    borderRadius: tokens.borderRadiusFull,
  );
  final controlTextStyle = tokens.uiTextStyle(
    fontSize: 13.5,
    fontWeight: FontWeight.w500,
    height: 1.25,
  );
  final overlayRim = brightness == Brightness.dark
      ? tokens.rimFlat
      : Color.alphaBlend(
          tokens.hairline.withValues(alpha: 0.65),
          tokens.rimFlat,
        );
  final tooltipRim = brightness == Brightness.dark
      ? tokens.rimFlat
      : const Color(0x24FFFFFF);
  final lightOverlayShadow = brightness == Brightness.light
      ? const Color(0x14111113)
      : Colors.transparent;
  final overlayElevation = brightness == Brightness.light ? 10.0 : 0.0;
  final pickerConfirmStyle = FilledButton.styleFrom(
    shape: RoundedRectangleBorder(
      borderRadius: tokens.borderRadiusFull,
      side: BorderSide(color: tokens.rimFlat, width: 0.5),
    ),
    minimumSize: const Size(0, 34),
    padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 7),
    textStyle: controlTextStyle.copyWith(fontWeight: FontWeight.w600),
    splashFactory: NoSplash.splashFactory,
    backgroundColor: tokens.glow,
    foregroundColor: tokens.onGlow,
  );
  final pickerCancelStyle = TextButton.styleFrom(
    shape: buttonShape,
    minimumSize: const Size(0, 34),
    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 7),
    textStyle: controlTextStyle,
    splashFactory: NoSplash.splashFactory,
    foregroundColor: tokens.ink2,
  );

  final base = ThemeData(
    useMaterial3: true,
    brightness: brightness,
    visualDensity: VisualDensity.compact,
    fontFamily: tokens.fontUi,
    fontFamilyFallback: tokens.fontUiFallback,
    splashFactory: NoSplash.splashFactory,
    splashColor: Colors.transparent,
    highlightColor: Colors.transparent,
    hoverColor: tokens.hover,
    focusColor: tokens.ring,
    colorScheme: scheme,
    scaffoldBackgroundColor: tokens.canvas,
    textSelectionTheme: TextSelectionThemeData(
      cursorColor: tokens.amber,
      selectionColor: tokens.amber.withValues(
        alpha: brightness == Brightness.dark ? 0.36 : 0.28,
      ),
      selectionHandleColor: tokens.amber,
    ),
    extensions: <ThemeExtension<dynamic>>[tokens],
    dividerTheme: DividerThemeData(
      color: tokens.hairline,
      thickness: 0.5,
      space: 0.5,
    ),
    cardTheme: CardThemeData(
      color: tokens.glassSolid,
      elevation: 0,
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(
        borderRadius: tokens.borderRadiusTile,
        side: BorderSide(color: tokens.rimFlat, width: 0.5),
      ),
    ),
    dialogTheme: DialogThemeData(
      backgroundColor: tokens.readingSurfaceSolid,
      surfaceTintColor: Colors.transparent,
      barrierColor: tokens.scrim,
      elevation: overlayElevation,
      shadowColor: lightOverlayShadow,
      clipBehavior: Clip.antiAlias,
      insetPadding: const EdgeInsets.symmetric(horizontal: 24, vertical: 24),
      actionsPadding: const EdgeInsets.fromLTRB(20, 6, 20, 16),
      titleTextStyle: tokens.uiTextStyle(
        fontSize: 17,
        fontWeight: FontWeight.w600,
        height: 1.35,
        color: tokens.ink,
      ),
      contentTextStyle: tokens.uiTextStyle(
        fontSize: 14,
        height: 1.55,
        color: tokens.ink2,
      ),
      shape: RoundedRectangleBorder(
        borderRadius: tokens.borderRadiusHeroPanel,
        side: BorderSide(color: overlayRim, width: 0.5),
      ),
    ),
    bottomSheetTheme: BottomSheetThemeData(
      backgroundColor: tokens.readingSurfaceSolid,
      modalBackgroundColor: tokens.readingSurfaceSolid,
      surfaceTintColor: Colors.transparent,
      modalBarrierColor: tokens.scrim,
      elevation: 0,
      modalElevation: 0,
      clipBehavior: Clip.antiAlias,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(
          top: Radius.circular(tokens.radiusHeroPanel),
        ),
        side: BorderSide(color: overlayRim, width: 0.5),
      ),
      dragHandleColor: tokens.ink3,
      dragHandleSize: const Size(36, 5),
    ),
    popupMenuTheme: PopupMenuThemeData(
      color: tokens.readingSurfaceSolid,
      surfaceTintColor: Colors.transparent,
      elevation: overlayElevation,
      shadowColor: lightOverlayShadow,
      menuPadding: const EdgeInsets.all(8),
      position: PopupMenuPosition.under,
      iconColor: tokens.ink2,
      iconSize: 18,
      shape: RoundedRectangleBorder(
        borderRadius: tokens.borderRadiusPanel,
        side: BorderSide(color: overlayRim, width: 0.5),
      ),
      textStyle: tokens.uiTextStyle(
        fontSize: 13.5,
        height: 1.35,
        color: tokens.ink,
      ),
      labelTextStyle: WidgetStateProperty.resolveWith<TextStyle>(
        (states) => tokens.uiTextStyle(
          fontSize: 13.5,
          height: 1.35,
          color: states.contains(WidgetState.disabled)
              ? tokens.ink3
              : tokens.ink,
        ),
      ),
    ),
    menuTheme: MenuThemeData(
      style: MenuStyle(
        backgroundColor: WidgetStatePropertyAll<Color>(
          tokens.readingSurfaceSolid,
        ),
        surfaceTintColor: const WidgetStatePropertyAll<Color>(
          Colors.transparent,
        ),
        elevation: WidgetStatePropertyAll<double>(overlayElevation),
        shadowColor: WidgetStatePropertyAll<Color>(lightOverlayShadow),
        padding: const WidgetStatePropertyAll<EdgeInsetsGeometry>(
          EdgeInsets.all(8),
        ),
        shape: WidgetStatePropertyAll<OutlinedBorder>(
          RoundedRectangleBorder(
            borderRadius: tokens.borderRadiusPanel,
            side: BorderSide(color: overlayRim, width: 0.5),
          ),
        ),
      ),
    ),
    menuButtonTheme: MenuButtonThemeData(
      style: ButtonStyle(
        shape: WidgetStatePropertyAll<OutlinedBorder>(
          RoundedRectangleBorder(borderRadius: tokens.borderRadiusRibbon),
        ),
        padding: const WidgetStatePropertyAll<EdgeInsetsGeometry>(
          EdgeInsets.symmetric(horizontal: 10, vertical: 8),
        ),
        minimumSize: const WidgetStatePropertyAll<Size>(Size(168, 36)),
        overlayColor: WidgetStateProperty.resolveWith<Color?>((states) {
          if (states.contains(WidgetState.hovered) ||
              states.contains(WidgetState.focused)) {
            return tokens.well;
          }
          return Colors.transparent;
        }),
        foregroundColor: WidgetStateProperty.resolveWith<Color>(
          (states) =>
              states.contains(WidgetState.disabled) ? tokens.ink3 : tokens.ink,
        ),
        iconColor: WidgetStateProperty.resolveWith<Color>(
          (states) =>
              states.contains(WidgetState.disabled) ? tokens.ink3 : tokens.ink2,
        ),
        iconSize: const WidgetStatePropertyAll<double>(18),
        textStyle: WidgetStatePropertyAll<TextStyle>(
          tokens.uiTextStyle(fontSize: 13.5, height: 1.35, color: tokens.ink),
        ),
        splashFactory: NoSplash.splashFactory,
      ),
    ),
    dropdownMenuTheme: DropdownMenuThemeData(
      textStyle: tokens.uiTextStyle(fontSize: 13.5, color: tokens.ink),
      menuStyle: MenuStyle(
        backgroundColor: WidgetStatePropertyAll<Color>(
          tokens.readingSurfaceSolid,
        ),
        surfaceTintColor: const WidgetStatePropertyAll<Color>(
          Colors.transparent,
        ),
        elevation: WidgetStatePropertyAll<double>(overlayElevation),
        shadowColor: WidgetStatePropertyAll<Color>(lightOverlayShadow),
        padding: const WidgetStatePropertyAll<EdgeInsetsGeometry>(
          EdgeInsets.all(8),
        ),
        shape: WidgetStatePropertyAll<OutlinedBorder>(
          RoundedRectangleBorder(
            borderRadius: tokens.borderRadiusPanel,
            side: BorderSide(color: overlayRim, width: 0.5),
          ),
        ),
      ),
    ),
    snackBarTheme: SnackBarThemeData(
      behavior: SnackBarBehavior.floating,
      backgroundColor: tokens.readingSurfaceSolid,
      elevation: brightness == Brightness.light ? 8 : 0,
      insetPadding: const EdgeInsets.fromLTRB(16, 0, 16, 20),
      shape: RoundedRectangleBorder(
        borderRadius: tokens.borderRadiusFull,
        side: BorderSide(color: overlayRim, width: 0.5),
      ),
      contentTextStyle: tokens.uiTextStyle(
        fontSize: 13.5,
        fontWeight: FontWeight.w500,
        height: 1.35,
        color: tokens.ink,
      ),
      actionTextColor: tokens.onGlow,
      actionBackgroundColor: tokens.glow,
      disabledActionTextColor: tokens.ink3,
      disabledActionBackgroundColor: tokens.well,
      closeIconColor: tokens.ink2,
    ),
    tooltipTheme: TooltipThemeData(
      waitDuration: const Duration(milliseconds: 400),
      padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 6),
      decoration: BoxDecoration(
        color: tokens.floatBg,
        borderRadius: tokens.borderRadiusFull,
        border: Border.all(color: tooltipRim, width: 0.5),
        boxShadow: tokens.shadowOverlay,
      ),
      textStyle: tokens.uiTextStyle(
        fontSize: 12,
        fontWeight: FontWeight.w500,
        height: 1.3,
        color: tokens.floatFg,
      ),
    ),
    datePickerTheme: DatePickerThemeData(
      backgroundColor: tokens.readingSurfaceSolid,
      surfaceTintColor: Colors.transparent,
      elevation: overlayElevation,
      shadowColor: lightOverlayShadow,
      shape: RoundedRectangleBorder(
        borderRadius: tokens.borderRadiusHeroPanel,
        side: BorderSide(color: overlayRim, width: 0.5),
      ),
      headerBackgroundColor: tokens.readingSurfaceSolid,
      headerForegroundColor: tokens.ink,
      headerHeadlineStyle: tokens.uiTextStyle(
        fontSize: 22,
        fontWeight: FontWeight.w600,
        color: tokens.ink,
      ),
      headerHelpStyle: tokens.uiTextStyle(
        fontSize: 12.5,
        fontWeight: FontWeight.w600,
        color: tokens.ink2,
      ),
      weekdayStyle: tokens.uiTextStyle(
        fontSize: 12,
        fontWeight: FontWeight.w600,
        color: tokens.ink2,
      ),
      dayStyle: tokens.tabularTextStyle(fontSize: 13.5, color: tokens.ink),
      dayForegroundColor: WidgetStateProperty.resolveWith<Color>((states) {
        if (states.contains(WidgetState.selected)) return tokens.onGlow;
        if (states.contains(WidgetState.disabled)) return tokens.ink3;
        return tokens.ink;
      }),
      dayBackgroundColor: WidgetStateProperty.resolveWith<Color?>((states) {
        if (states.contains(WidgetState.selected)) return tokens.glow;
        return null;
      }),
      dayOverlayColor: WidgetStateProperty.resolveWith<Color?>((states) {
        if (states.contains(WidgetState.hovered) ||
            states.contains(WidgetState.focused)) {
          return tokens.well;
        }
        return Colors.transparent;
      }),
      todayForegroundColor: WidgetStateProperty.resolveWith<Color>((states) {
        if (states.contains(WidgetState.selected)) return tokens.onGlow;
        return tokens.amber;
      }),
      todayBackgroundColor: WidgetStateProperty.resolveWith<Color?>((states) {
        if (states.contains(WidgetState.selected)) return tokens.glow;
        return Colors.transparent;
      }),
      todayBorder: BorderSide(color: tokens.amber, width: 1.2),
      yearStyle: tokens.tabularTextStyle(fontSize: 14, color: tokens.ink),
      yearForegroundColor: WidgetStateProperty.resolveWith<Color>((states) {
        if (states.contains(WidgetState.selected)) return tokens.onGlow;
        if (states.contains(WidgetState.disabled)) return tokens.ink3;
        return tokens.ink;
      }),
      yearBackgroundColor: WidgetStateProperty.resolveWith<Color?>((states) {
        if (states.contains(WidgetState.selected)) return tokens.glow;
        return null;
      }),
      dividerColor: tokens.hairline,
      confirmButtonStyle: pickerConfirmStyle,
      cancelButtonStyle: pickerCancelStyle,
    ),
    timePickerTheme: TimePickerThemeData(
      backgroundColor: tokens.readingSurfaceSolid,
      elevation: overlayElevation,
      shape: RoundedRectangleBorder(
        borderRadius: tokens.borderRadiusHeroPanel,
        side: BorderSide(color: overlayRim, width: 0.5),
      ),
      dialBackgroundColor: tokens.well,
      dialHandColor: tokens.glow,
      dialTextColor: WidgetStateColor.resolveWith((states) {
        if (states.contains(WidgetState.selected)) return tokens.onGlow;
        return tokens.ink;
      }),
      dialTextStyle: tokens.tabularTextStyle(
        fontSize: 14,
        fontWeight: FontWeight.w500,
      ),
      hourMinuteColor: WidgetStateColor.resolveWith((states) {
        if (states.contains(WidgetState.selected)) return tokens.accentSoft;
        return tokens.well;
      }),
      hourMinuteTextColor: WidgetStateColor.resolveWith((states) {
        if (states.contains(WidgetState.selected)) return tokens.accentFg;
        return tokens.ink;
      }),
      hourMinuteTextStyle: tokens.tabularTextStyle(
        fontSize: 36,
        fontWeight: FontWeight.w500,
      ),
      hourMinuteShape: RoundedRectangleBorder(
        borderRadius: tokens.borderRadiusTile,
      ),
      dayPeriodColor: WidgetStateColor.resolveWith((states) {
        if (states.contains(WidgetState.selected)) return tokens.accentSoft;
        return tokens.well;
      }),
      dayPeriodTextColor: WidgetStateColor.resolveWith((states) {
        if (states.contains(WidgetState.selected)) return tokens.accentFg;
        return tokens.ink2;
      }),
      dayPeriodBorderSide: BorderSide(color: tokens.hairline, width: 0.5),
      dayPeriodShape: RoundedRectangleBorder(
        borderRadius: tokens.borderRadiusFull,
      ),
      entryModeIconColor: tokens.ink2,
      helpTextStyle: tokens.uiTextStyle(
        fontSize: 12.5,
        fontWeight: FontWeight.w600,
        color: tokens.ink2,
      ),
      timeSelectorSeparatorColor: WidgetStatePropertyAll<Color>(tokens.ink2),
      confirmButtonStyle: pickerConfirmStyle,
      cancelButtonStyle: pickerCancelStyle,
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        shape: RoundedRectangleBorder(
          borderRadius: tokens.borderRadiusFull,
          side: BorderSide(color: tokens.rimFlat, width: 0.5),
        ),
        minimumSize: const Size(0, 36),
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
        textStyle: controlTextStyle.copyWith(fontWeight: FontWeight.w600),
        splashFactory: NoSplash.splashFactory,
        backgroundColor: tokens.glow,
        foregroundColor: tokens.onGlow,
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        shape: buttonShape,
        minimumSize: const Size(0, 36),
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
        textStyle: controlTextStyle,
        splashFactory: NoSplash.splashFactory,
        backgroundColor: tokens.glassSolid,
        foregroundColor: tokens.ink,
        side: BorderSide(color: tokens.hairline, width: 0.5),
      ),
    ),
    textButtonTheme: TextButtonThemeData(
      style: TextButton.styleFrom(
        shape: buttonShape,
        minimumSize: const Size(0, 32),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
        textStyle: controlTextStyle,
        splashFactory: NoSplash.splashFactory,
        foregroundColor: tokens.ink,
      ),
    ),
    iconButtonTheme: IconButtonThemeData(
      style: IconButton.styleFrom(
        splashFactory: NoSplash.splashFactory,
        hoverColor: tokens.hover,
        highlightColor: Colors.transparent,
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      isDense: true,
      filled: true,
      fillColor: tokens.glassSolid,
      contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      hintStyle: tokens.uiTextStyle(fontSize: 13.5, color: tokens.ink3),
      labelStyle: tokens.uiTextStyle(fontSize: 13.5, color: tokens.ink2),
      floatingLabelStyle: tokens.uiTextStyle(
        fontSize: 12,
        fontWeight: FontWeight.w500,
        color: tokens.ink2,
      ),
      border: border,
      enabledBorder: border,
      focusedBorder: border.copyWith(
        borderSide: BorderSide(color: tokens.amber, width: 1.5),
      ),
    ),
    scrollbarTheme: ScrollbarThemeData(
      thickness: const WidgetStatePropertyAll<double>(5),
      radius: const Radius.circular(4),
      thumbColor: WidgetStateProperty.resolveWith<Color?>((states) {
        final alpha = states.contains(WidgetState.hovered) ? 0.45 : 0.25;
        return tokens.ink2.withValues(alpha: alpha);
      }),
    ),
    chipTheme: ChipThemeData(
      backgroundColor: tokens.well,
      selectedColor: tokens.accentSoft,
      disabledColor: tokens.well.withValues(alpha: 0.6),
      side: BorderSide.none,
      shape: RoundedRectangleBorder(borderRadius: tokens.borderRadiusFull),
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
      labelPadding: const EdgeInsets.symmetric(horizontal: 4),
      labelStyle: tokens.uiTextStyle(
        fontSize: 12.5,
        fontWeight: FontWeight.w500,
        color: tokens.ink2,
      ),
      secondaryLabelStyle: tokens.uiTextStyle(
        fontSize: 12.5,
        fontWeight: FontWeight.w500,
        color: tokens.accentFg,
      ),
    ),
    checkboxTheme: CheckboxThemeData(
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(6)),
      side: BorderSide(color: tokens.control, width: 1.2),
      fillColor: WidgetStateProperty.resolveWith<Color>((states) {
        if (states.contains(WidgetState.selected)) return tokens.ink;
        return tokens.glassSolid;
      }),
      checkColor: WidgetStatePropertyAll<Color>(tokens.onPrimary),
    ),
    switchTheme: SwitchThemeData(
      thumbColor: const WidgetStatePropertyAll<Color>(Color(0xFFFFFFFF)),
      trackColor: WidgetStateProperty.resolveWith<Color>((states) {
        if (states.contains(WidgetState.selected)) return tokens.amber;
        return brightness == Brightness.dark ? tokens.control : tokens.well;
      }),
      trackOutlineColor: const WidgetStatePropertyAll<Color>(
        Colors.transparent,
      ),
    ),
    listTileTheme: ListTileThemeData(
      dense: true,
      shape: RoundedRectangleBorder(borderRadius: tokens.borderRadiusRibbon),
      contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 2),
      titleTextStyle: tokens.uiTextStyle(
        fontSize: 14,
        fontWeight: FontWeight.w500,
        color: tokens.ink,
      ),
      subtitleTextStyle: tokens.uiTextStyle(fontSize: 12.5, color: tokens.ink2),
      iconColor: tokens.ink2,
    ),
    expansionTileTheme: ExpansionTileThemeData(
      shape: const Border(),
      collapsedShape: const Border(),
      tilePadding: const EdgeInsets.symmetric(horizontal: 14),
      childrenPadding: EdgeInsets.zero,
      iconColor: tokens.ink2,
      collapsedIconColor: tokens.ink2,
      textColor: tokens.ink,
      collapsedTextColor: tokens.ink,
    ),
    progressIndicatorTheme: ProgressIndicatorThemeData(
      color: tokens.amber,
      linearTrackColor: tokens.well,
      circularTrackColor: tokens.well,
    ),
  );

  return base.copyWith(
    textTheme: base.textTheme.copyWith(
      headlineMedium: tokens.uiTextStyle(
        fontSize: 30,
        fontWeight: FontWeight.w700,
        height: 1.22,
        color: tokens.ink,
      ),
      titleLarge: tokens.uiTextStyle(
        fontSize: 20,
        fontWeight: FontWeight.w600,
        height: 1.32,
        color: tokens.ink,
      ),
      titleMedium: tokens.uiTextStyle(
        fontSize: 17,
        fontWeight: FontWeight.w600,
        height: 1.38,
        color: tokens.ink,
      ),
      titleSmall: tokens.uiTextStyle(
        fontSize: 15,
        fontWeight: FontWeight.w600,
        height: 1.4,
        color: tokens.ink,
      ),
      bodyLarge: tokens.uiTextStyle(
        fontSize: 16,
        fontWeight: FontWeight.w400,
        height: 1.75,
        color: tokens.ink,
      ),
      bodyMedium: tokens.uiTextStyle(
        fontSize: 14,
        fontWeight: FontWeight.w400,
        height: 1.5,
        color: tokens.ink,
      ),
      bodySmall: tokens.uiTextStyle(
        fontSize: 12.5,
        fontWeight: FontWeight.w400,
        height: 1.45,
        color: tokens.ink2,
      ),
      labelMedium: tokens.uiTextStyle(
        fontSize: 12.5,
        fontWeight: FontWeight.w500,
        height: 1.35,
        color: tokens.ink2,
      ),
    ),
  );
}
