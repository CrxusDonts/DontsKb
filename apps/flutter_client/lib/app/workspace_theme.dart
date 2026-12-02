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

/// Builds the Warm Editorial [ShadThemeData] mapped 1:1 from [KbTokens].
ShadThemeData workspaceShadTheme(Brightness brightness, {KbTokens? palette}) {
  final tokens = palette ?? KbTokens.forBrightness(brightness);
  final scheme = ShadColorScheme(
    background: tokens.paper,
    foreground: tokens.fg,
    card: tokens.surface,
    cardForeground: tokens.fg,
    popover: tokens.surface,
    popoverForeground: tokens.fg,
    primary: tokens.primary,
    primaryForeground: tokens.onPrimary,
    secondary: tokens.subtle,
    secondaryForeground: tokens.fg,
    muted: tokens.subtle,
    mutedForeground: tokens.fgMuted,
    accent: tokens.tint,
    accentForeground: tokens.tintFg,
    destructive: tokens.danger,
    destructiveForeground: tokens.onPrimary,
    border: tokens.line,
    input: tokens.control,
    ring: tokens.ring,
    selection: tokens.tint,
  );

  final textTheme = ShadTextTheme.custom(
    family: tokens.fontUi,
    h1Large: tokens.serifTextStyle(
      fontSize: 32,
      fontWeight: FontWeight.w600,
      height: 1.25,
      letterSpacing: -0.32,
      color: tokens.fg,
    ),
    h1: tokens.uiTextStyle(
      fontSize: 28,
      fontWeight: FontWeight.w600,
      height: 1.3,
      letterSpacing: -0.28,
      color: tokens.fg,
    ),
    h2: tokens.uiTextStyle(
      fontSize: 19,
      fontWeight: FontWeight.w600,
      height: 1.35,
      letterSpacing: -0.15,
      color: tokens.fg,
    ),
    h3: tokens.uiTextStyle(
      fontSize: 17,
      fontWeight: FontWeight.w600,
      height: 1.4,
      color: tokens.fg,
    ),
    h4: tokens.uiTextStyle(
      fontSize: 15,
      fontWeight: FontWeight.w600,
      height: 1.4,
      color: tokens.fg,
    ),
    p: tokens.uiTextStyle(
      fontSize: 16,
      fontWeight: FontWeight.w400,
      height: 1.8,
      color: tokens.fg,
    ),
    blockquote: tokens.uiTextStyle(
      fontSize: 15,
      fontWeight: FontWeight.w400,
      height: 1.65,
      color: tokens.fgMuted,
    ),
    table: tokens.uiTextStyle(
      fontSize: 13,
      fontWeight: FontWeight.w400,
      height: 1.5,
      color: tokens.fg,
    ),
    list: tokens.uiTextStyle(
      fontSize: 13,
      fontWeight: FontWeight.w400,
      height: 1.5,
      color: tokens.fg,
    ),
    lead: tokens.uiTextStyle(
      fontSize: 15,
      fontWeight: FontWeight.w400,
      height: 1.6,
      color: tokens.fgMuted,
    ),
    large: tokens.uiTextStyle(
      fontSize: 16,
      fontWeight: FontWeight.w600,
      height: 1.4,
      color: tokens.fg,
    ),
    small: tokens.uiTextStyle(
      fontSize: 13,
      fontWeight: FontWeight.w500,
      height: 1.4,
      color: tokens.fg,
    ),
    muted: tokens.uiTextStyle(
      fontSize: 12,
      fontWeight: FontWeight.w400,
      height: 1.45,
      color: tokens.fgMuted,
    ),
  );

  final badgeShape = RoundedRectangleBorder(
    borderRadius: tokens.borderRadiusMenuItem,
  );

  final buttonTextStyle = tokens.uiTextStyle(
    fontSize: 12.5,
    fontWeight: FontWeight.w500,
    height: 1.25,
  );

  return ShadThemeData(
    brightness: brightness,
    colorScheme: scheme,
    radius: tokens.borderRadiusControl,
    textTheme: textTheme,
    decoration: ShadDecoration(
      secondaryBorder: ShadBorder.all(width: 0),
      secondaryFocusedBorder: ShadBorder.all(
        width: 2,
        color: tokens.ring,
        radius: tokens.borderRadiusControl,
        offset: 2,
      ),
    ),
    primaryButtonTheme: ShadButtonTheme(
      backgroundColor: tokens.primary,
      hoverBackgroundColor: tokens.primaryHover,
      foregroundColor: tokens.onPrimary,
      hoverForegroundColor: tokens.onPrimary,
      textStyle: buttonTextStyle,
      decoration: ShadDecoration(
        shadows: tokens.shadowCard,
        border: ShadBorder.all(radius: tokens.borderRadiusControl, width: 0),
      ),
    ),
    secondaryButtonTheme: ShadButtonTheme(
      backgroundColor: tokens.surface,
      hoverBackgroundColor: tokens.subtle,
      foregroundColor: tokens.fg,
      hoverForegroundColor: tokens.fg,
      textStyle: buttonTextStyle,
      decoration: ShadDecoration(
        shadows: tokens.shadowCard,
        border: ShadBorder.all(
          radius: tokens.borderRadiusControl,
          color: tokens.line.withValues(alpha: 0.7),
          width: 1,
        ),
      ),
    ),
    outlineButtonTheme: ShadButtonTheme(
      backgroundColor: tokens.surface,
      hoverBackgroundColor: Color.alphaBlend(tokens.hover, tokens.surface),
      foregroundColor: tokens.fg,
      hoverForegroundColor: tokens.fg,
      textStyle: buttonTextStyle,
      decoration: ShadDecoration(
        shadows: tokens.shadowCard,
        border: ShadBorder.all(
          radius: tokens.borderRadiusControl,
          color: tokens.line.withValues(alpha: 0.7),
          width: 1,
        ),
      ),
    ),
    ghostButtonTheme: ShadButtonTheme(
      hoverBackgroundColor: tokens.hover,
      foregroundColor: tokens.fg,
      hoverForegroundColor: tokens.fg,
      textStyle: buttonTextStyle,
      decoration: ShadDecoration(
        border: ShadBorder.all(radius: tokens.borderRadiusControl, width: 0),
      ),
    ),
    destructiveButtonTheme: ShadButtonTheme(
      backgroundColor: tokens.danger,
      hoverBackgroundColor: tokens.danger.withValues(alpha: 0.9),
      foregroundColor: tokens.onPrimary,
      hoverForegroundColor: tokens.onPrimary,
      textStyle: buttonTextStyle,
      decoration: ShadDecoration(
        border: ShadBorder.all(radius: tokens.borderRadiusControl, width: 0),
      ),
    ),
    buttonSizesTheme: const ShadButtonSizesTheme(
      regular: ShadButtonSizeTheme(
        height: 34,
        padding: EdgeInsets.symmetric(horizontal: 14, vertical: 6),
      ),
      sm: ShadButtonSizeTheme(
        height: 30,
        padding: EdgeInsets.symmetric(horizontal: 11),
      ),
      lg: ShadButtonSizeTheme(
        height: 40,
        padding: EdgeInsets.symmetric(horizontal: 20, vertical: 8),
      ),
      icon: ShadButtonSizeTheme(
        height: 32,
        width: 32,
        padding: EdgeInsets.zero,
      ),
    ),
    primaryBadgeTheme: ShadBadgeTheme(
      backgroundColor: tokens.tint,
      hoverBackgroundColor: tokens.tint,
      foregroundColor: tokens.tintFg,
      shape: badgeShape.copyWith(side: BorderSide.none),
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
    ),
    secondaryBadgeTheme: ShadBadgeTheme(
      backgroundColor: tokens.subtle,
      hoverBackgroundColor: tokens.subtle,
      foregroundColor: tokens.fgMuted,
      shape: badgeShape.copyWith(side: BorderSide.none),
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
    ),
    destructiveBadgeTheme: ShadBadgeTheme(
      backgroundColor: tokens.dangerTint,
      hoverBackgroundColor: tokens.dangerTint,
      foregroundColor: tokens.danger,
      shape: badgeShape.copyWith(side: BorderSide.none),
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
    ),
    outlineBadgeTheme: ShadBadgeTheme(
      foregroundColor: tokens.fg,
      shape: badgeShape.copyWith(
        side: BorderSide(color: tokens.line.withValues(alpha: 0.75)),
      ),
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
    ),
    cardTheme: ShadCardTheme(
      backgroundColor: tokens.surface,
      padding: const EdgeInsets.all(16),
      border: ShadBorder.all(
        color: tokens.line.withValues(alpha: 0.6),
        width: 1,
      ),
      radius: tokens.borderRadiusCard,
      shadows: tokens.shadowCard,
    ),
    inputTheme: ShadInputTheme(
      style: textTheme.small.copyWith(
        fontWeight: FontWeight.w400,
        color: tokens.fg,
      ),
      placeholderStyle: textTheme.small.copyWith(
        fontWeight: FontWeight.w400,
        color: tokens.fgFaint,
      ),
      decoration: ShadDecoration(
        color: tokens.surface,
        border: ShadBorder.all(
          width: 1,
          color: tokens.line.withValues(alpha: 0.85),
          radius: tokens.borderRadiusControl,
        ),
        focusedBorder: ShadBorder.all(
          width: 1,
          color: tokens.control,
          radius: tokens.borderRadiusControl,
        ),
        secondaryFocusedBorder: ShadBorder.all(
          width: 2,
          color: tokens.ring,
          radius: tokens.borderRadiusControl,
          offset: 1,
        ),
      ),
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
    ),
    textareaTheme: ShadTextareaTheme(
      style: textTheme.small.copyWith(
        fontWeight: FontWeight.w400,
        height: 1.55,
        color: tokens.fg,
      ),
      placeholderStyle: textTheme.small.copyWith(
        fontWeight: FontWeight.w400,
        color: tokens.fgFaint,
      ),
      decoration: ShadDecoration(
        color: tokens.surface,
        border: ShadBorder.all(
          width: 1,
          color: tokens.line.withValues(alpha: 0.85),
          radius: tokens.borderRadiusControl,
        ),
        focusedBorder: ShadBorder.all(
          width: 1,
          color: tokens.control,
          radius: tokens.borderRadiusControl,
        ),
      ),
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
    ),
    tooltipTheme: ShadTooltipTheme(
      duration: KbMotion.overlay,
      reverseDuration: Duration.zero,
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
      decoration: ShadDecoration(
        color: tokens.floatBg,
        shadows: tokens.shadowOverlay,
        border: ShadBorder.all(radius: tokens.borderRadiusMenuItem, width: 0),
      ),
    ),
    popoverTheme: ShadPopoverTheme(
      reverseDuration: KbMotion.fast,
      shadows: tokens.shadowOverlay,
      padding: const EdgeInsets.all(6),
      decoration: ShadDecoration(
        color: tokens.surface,
        shadows: tokens.shadowOverlay,
        border: ShadBorder.all(
          radius: tokens.borderRadiusSurface,
          color: tokens.line.withValues(alpha: 0.65),
          width: 1,
        ),
      ),
    ),
    primaryDialogTheme: ShadDialogTheme(
      backgroundColor: tokens.surface,
      radius: tokens.borderRadiusDialog,
      shadows: tokens.shadowOverlay,
      padding: const EdgeInsets.all(20),
      titleStyle: textTheme.h3,
      descriptionStyle: textTheme.muted,
    ),
    alertDialogTheme: ShadDialogTheme(
      backgroundColor: tokens.surface,
      radius: tokens.borderRadiusDialog,
      shadows: tokens.shadowOverlay,
      padding: const EdgeInsets.all(20),
      titleStyle: textTheme.h3,
      descriptionStyle: textTheme.muted,
    ),
    sheetTheme: ShadSheetTheme(
      backgroundColor: tokens.surface,
      radius: BorderRadius.zero,
      shadows: tokens.shadowOverlay,
      expandCrossSide: true,
    ),
    tabsTheme: ShadTabsTheme(
      padding: const EdgeInsets.all(3),
      decoration: ShadDecoration(
        color: tokens.sidebar,
        border: ShadBorder.all(
          radius: tokens.borderRadiusControl,
          color: tokens.line,
          width: 1,
        ),
      ),
      tabDecoration: ShadDecoration(
        border: ShadBorder.all(radius: tokens.borderRadiusMenuItem, width: 0),
      ),
      tabSelectedBackgroundColor: tokens.surface,
      tabSelectedHoverBackgroundColor: tokens.surface,
      tabForegroundColor: tokens.fgMuted,
      tabSelectedForegroundColor: tokens.fg,
      tabSelectedShadows: tokens.shadowCard,
      tabPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
    ),
    accordionTheme: ShadAccordionTheme(
      duration: KbMotion.panel,
      curve: KbMotion.curve,
      underlineTitleOnHover: false,
      padding: const EdgeInsets.symmetric(vertical: 10),
      titleStyle: textTheme.small,
    ),
    separatorTheme: ShadSeparatorTheme(color: tokens.line, thickness: 1),
    resizableTheme: ShadResizableTheme(
      showHandle: false,
      dividerThickness: 1,
      dividerSize: 6,
      dividerColor: tokens.line,
    ),
    sonnerTheme: const ShadSonnerTheme(
      alignment: Alignment.bottomCenter,
      padding: EdgeInsets.all(16),
      animationDuration: KbMotion.overlay,
      animationCurve: KbMotion.curve,
    ),
    primaryToastTheme: ShadToastTheme(
      alignment: Alignment.bottomCenter,
      backgroundColor: tokens.floatBg,
      titleStyle: textTheme.small.copyWith(color: tokens.floatFg),
      descriptionStyle: textTheme.muted.copyWith(
        color: tokens.floatFg.withValues(alpha: 0.85),
      ),
      border: ShadBorder.all(
        color: tokens.lineStrong.withValues(alpha: 0.2),
        radius: tokens.borderRadiusSurface,
        width: 1,
      ),
      shadows: tokens.shadowOverlay,
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
    ),
    contextMenuTheme: ShadContextMenuTheme(
      selectedBackgroundColor: tokens.hover,
      textStyle: textTheme.small.copyWith(fontWeight: FontWeight.w400),
      trailingTextStyle: textTheme.muted,
    ),
    switchTheme: ShadSwitchTheme(
      width: 34,
      height: 20,
      margin: 2,
      checkedTrackColor: tokens.primary,
      uncheckedTrackColor: tokens.control,
      thumbColor: tokens.surface,
    ),
  );
}

/// Light Editorial Paper typography & 1% accent theme for `GptMarkdown`.
GptMarkdownThemeData kbGptMarkdownTheme(KbTokens tokens) =>
    GptMarkdownThemeData(
      brightness: tokens.brightness,
      highlightColor: tokens.accentSoft,
      h1: tokens.uiTextStyle(
        fontSize: 19,
        fontWeight: FontWeight.w600,
        height: 1.38,
        letterSpacing: -0.2,
        color: tokens.fg,
      ),
      h2: tokens.uiTextStyle(
        fontSize: 16.5,
        fontWeight: FontWeight.w600,
        height: 1.4,
        letterSpacing: -0.1,
        color: tokens.fg,
      ),
      h3: tokens.uiTextStyle(
        fontSize: 15,
        fontWeight: FontWeight.w600,
        height: 1.42,
        color: tokens.fg,
      ),
      h4: tokens.uiTextStyle(
        fontSize: 14,
        fontWeight: FontWeight.w600,
        height: 1.45,
        color: tokens.fg,
      ),
      h5: tokens.uiTextStyle(
        fontSize: 13.5,
        fontWeight: FontWeight.w600,
        height: 1.45,
        color: tokens.fg,
      ),
      h6: tokens.uiTextStyle(
        fontSize: 13,
        fontWeight: FontWeight.w600,
        height: 1.45,
        color: tokens.fgMuted,
      ),
      autoAddDividerLineAfterH1: false,
      hrLineThickness: 1,
      hrLineColor: tokens.line,
      linkColor: tokens.accent,
      linkHoverColor: tokens.accentFg,
    );

/// Builds the Warm Editorial Material [ThemeData] with [NoSplash.splashFactory]
/// and attaches [KbTokens] as a [ThemeExtension].
ThemeData workspaceTheme(Brightness brightness, {KbTokens? palette}) {
  final tokens = palette ?? KbTokens.forBrightness(brightness);
  final scheme =
      ColorScheme.fromSeed(
        seedColor: tokens.primary,
        brightness: brightness,
      ).copyWith(
        primary: tokens.primary,
        onPrimary: tokens.onPrimary,
        primaryContainer: tokens.tint,
        onPrimaryContainer: tokens.tintFg,
        secondary: tokens.primary,
        onSecondary: tokens.onPrimary,
        secondaryContainer: tokens.tint,
        onSecondaryContainer: tokens.tintFg,
        surface: tokens.paper,
        surfaceContainerLowest: tokens.surface,
        surfaceContainerLow: tokens.sidebar,
        surfaceContainer: tokens.panel,
        surfaceContainerHigh: tokens.subtle,
        onSurface: tokens.fg,
        onSurfaceVariant: tokens.fgMuted,
        outline: tokens.control,
        outlineVariant: tokens.line,
        error: tokens.danger,
        onError: tokens.onPrimary,
        errorContainer: tokens.dangerTint,
        onErrorContainer: tokens.danger,
      );

  final border = OutlineInputBorder(
    borderRadius: tokens.borderRadiusControl,
    borderSide: BorderSide(color: tokens.line.withValues(alpha: 0.85)),
  );
  final buttonShape = RoundedRectangleBorder(
    borderRadius: tokens.borderRadiusControl,
  );
  final controlTextStyle = tokens.uiTextStyle(
    fontSize: 13,
    fontWeight: FontWeight.w500,
    height: 1.25,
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
    scaffoldBackgroundColor: tokens.paper,
    textSelectionTheme: TextSelectionThemeData(
      cursorColor: tokens.accent,
      selectionColor: tokens.accentSoft,
      selectionHandleColor: tokens.accent,
    ),
    extensions: <ThemeExtension<dynamic>>[tokens],
    dividerTheme: DividerThemeData(color: tokens.line, thickness: 1, space: 1),
    cardTheme: CardThemeData(
      color: tokens.surface,
      elevation: 0,
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(
        borderRadius: tokens.borderRadiusCard,
        side: BorderSide(color: tokens.line.withValues(alpha: 0.65)),
      ),
    ),
    dialogTheme: DialogThemeData(
      backgroundColor: tokens.surface,
      surfaceTintColor: Colors.transparent,
      elevation: 0,
      insetPadding: const EdgeInsets.symmetric(horizontal: 24, vertical: 24),
      actionsPadding: const EdgeInsets.fromLTRB(18, 6, 18, 14),
      titleTextStyle: tokens.uiTextStyle(
        fontSize: 15.5,
        fontWeight: FontWeight.w600,
        height: 1.35,
        color: tokens.fg,
      ),
      contentTextStyle: tokens.uiTextStyle(
        fontSize: 13,
        height: 1.55,
        color: tokens.fgMuted,
      ),
      shape: RoundedRectangleBorder(
        borderRadius: tokens.borderRadiusDialog,
        side: BorderSide(color: tokens.line.withValues(alpha: 0.65)),
      ),
    ),
    popupMenuTheme: PopupMenuThemeData(
      color: tokens.surface,
      surfaceTintColor: Colors.transparent,
      elevation: 8,
      shadowColor: const Color(0x241B1917),
      menuPadding: const EdgeInsets.all(4),
      position: PopupMenuPosition.under,
      shape: RoundedRectangleBorder(
        borderRadius: tokens.borderRadiusSurface,
        side: BorderSide(color: tokens.line.withValues(alpha: 0.65)),
      ),
      textStyle: tokens.uiTextStyle(
        fontSize: 13,
        height: 1.35,
        color: tokens.fg,
      ),
    ),
    snackBarTheme: SnackBarThemeData(
      behavior: SnackBarBehavior.floating,
      backgroundColor: tokens.floatBg,
      elevation: 4,
      shape: RoundedRectangleBorder(borderRadius: tokens.borderRadiusCard),
      contentTextStyle: tokens.uiTextStyle(
        fontSize: 13,
        height: 1.35,
        color: tokens.floatFg,
      ),
      actionTextColor: tokens.primary,
    ),
    tooltipTheme: TooltipThemeData(
      waitDuration: const Duration(milliseconds: 400),
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
      decoration: BoxDecoration(
        color: tokens.floatBg,
        borderRadius: tokens.borderRadiusMenuItem,
        boxShadow: tokens.shadowOverlay,
      ),
      textStyle: tokens.uiTextStyle(
        fontSize: 12,
        height: 1.35,
        color: tokens.floatFg,
      ),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        shape: buttonShape,
        minimumSize: const Size(0, 32),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
        textStyle: controlTextStyle,
        splashFactory: NoSplash.splashFactory,
        backgroundColor: tokens.primary,
        foregroundColor: tokens.onPrimary,
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        shape: buttonShape,
        minimumSize: const Size(0, 32),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
        textStyle: controlTextStyle,
        splashFactory: NoSplash.splashFactory,
        backgroundColor: tokens.surface,
        foregroundColor: tokens.fg,
        side: BorderSide(color: tokens.line.withValues(alpha: 0.7)),
      ),
    ),
    textButtonTheme: TextButtonThemeData(
      style: TextButton.styleFrom(
        shape: buttonShape,
        minimumSize: const Size(0, 30),
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
        textStyle: controlTextStyle,
        splashFactory: NoSplash.splashFactory,
        foregroundColor: tokens.fg,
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
      fillColor: tokens.surface,
      contentPadding: const EdgeInsets.symmetric(horizontal: 11, vertical: 9),
      hintStyle: tokens.uiTextStyle(fontSize: 13, color: tokens.fgFaint),
      labelStyle: tokens.uiTextStyle(fontSize: 13, color: tokens.fgMuted),
      floatingLabelStyle: tokens.uiTextStyle(
        fontSize: 12,
        fontWeight: FontWeight.w500,
        color: tokens.fgMuted,
      ),
      border: border,
      enabledBorder: border,
      focusedBorder: border.copyWith(
        borderSide: BorderSide(color: tokens.primary, width: 1.5),
      ),
    ),
    scrollbarTheme: ScrollbarThemeData(
      thickness: const WidgetStatePropertyAll<double>(6),
      radius: const Radius.circular(3),
      thumbColor: WidgetStateProperty.resolveWith<Color?>((states) {
        final alpha = states.contains(WidgetState.hovered) ? 0.45 : 0.25;
        return tokens.fgMuted.withValues(alpha: alpha);
      }),
    ),
    chipTheme: ChipThemeData(
      backgroundColor: tokens.subtle,
      selectedColor: tokens.tint,
      disabledColor: tokens.subtle.withValues(alpha: 0.6),
      side: BorderSide.none,
      shape: RoundedRectangleBorder(borderRadius: tokens.borderRadiusMenuItem),
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
      labelPadding: const EdgeInsets.symmetric(horizontal: 4),
      labelStyle: tokens.uiTextStyle(
        fontSize: 12,
        fontWeight: FontWeight.w500,
        color: tokens.fg,
      ),
      secondaryLabelStyle: tokens.uiTextStyle(
        fontSize: 12,
        fontWeight: FontWeight.w500,
        color: tokens.tintFg,
      ),
    ),
    checkboxTheme: CheckboxThemeData(
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(4)),
      side: BorderSide(color: tokens.control, width: 1.2),
      fillColor: WidgetStateProperty.resolveWith<Color>((states) {
        if (states.contains(WidgetState.selected)) return tokens.primary;
        return tokens.surface;
      }),
      checkColor: WidgetStatePropertyAll<Color>(tokens.onPrimary),
    ),
    switchTheme: SwitchThemeData(
      thumbColor: WidgetStateProperty.resolveWith<Color>((states) {
        if (states.contains(WidgetState.selected)) return tokens.onPrimary;
        return brightness == Brightness.dark ? tokens.fg : tokens.surface;
      }),
      trackColor: WidgetStateProperty.resolveWith<Color>((states) {
        if (states.contains(WidgetState.selected)) return tokens.primary;
        return tokens.control;
      }),
      trackOutlineColor: const WidgetStatePropertyAll<Color>(
        Colors.transparent,
      ),
    ),
    listTileTheme: ListTileThemeData(
      dense: true,
      shape: RoundedRectangleBorder(borderRadius: tokens.borderRadiusMenuItem),
      contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 2),
      titleTextStyle: tokens.uiTextStyle(
        fontSize: 13,
        fontWeight: FontWeight.w500,
        color: tokens.fg,
      ),
      subtitleTextStyle: tokens.uiTextStyle(
        fontSize: 12,
        color: tokens.fgMuted,
      ),
      iconColor: tokens.fgMuted,
    ),
    expansionTileTheme: ExpansionTileThemeData(
      shape: const Border(),
      collapsedShape: const Border(),
      tilePadding: const EdgeInsets.symmetric(horizontal: 12),
      childrenPadding: EdgeInsets.zero,
      iconColor: tokens.fgMuted,
      collapsedIconColor: tokens.fgMuted,
      textColor: tokens.fg,
      collapsedTextColor: tokens.fg,
    ),
    progressIndicatorTheme: ProgressIndicatorThemeData(
      color: tokens.primary,
      linearTrackColor: tokens.subtle,
      circularTrackColor: tokens.subtle,
    ),
  );

  return base.copyWith(
    textTheme: base.textTheme.copyWith(
      headlineMedium: tokens.uiTextStyle(
        fontSize: 28,
        fontWeight: FontWeight.w600,
        height: 1.3,
        letterSpacing: -0.28,
        color: tokens.fg,
      ),
      titleLarge: tokens.uiTextStyle(
        fontSize: 19,
        fontWeight: FontWeight.w600,
        height: 1.35,
        color: tokens.fg,
      ),
      titleMedium: tokens.uiTextStyle(
        fontSize: 17,
        fontWeight: FontWeight.w600,
        height: 1.4,
        color: tokens.fg,
      ),
      titleSmall: tokens.uiTextStyle(
        fontSize: 14,
        fontWeight: FontWeight.w600,
        height: 1.4,
        color: tokens.fg,
      ),
      bodyLarge: tokens.uiTextStyle(
        fontSize: 16,
        fontWeight: FontWeight.w400,
        height: 1.8,
        color: tokens.fg,
      ),
      bodyMedium: tokens.uiTextStyle(
        fontSize: 13,
        fontWeight: FontWeight.w400,
        height: 1.5,
        color: tokens.fg,
      ),
      bodySmall: tokens.uiTextStyle(
        fontSize: 12,
        fontWeight: FontWeight.w400,
        height: 1.45,
        color: tokens.fgMuted,
      ),
      labelMedium: tokens.uiTextStyle(
        fontSize: 12,
        fontWeight: FontWeight.w500,
        height: 1.35,
        color: tokens.fgMuted,
      ),
    ),
  );
}
