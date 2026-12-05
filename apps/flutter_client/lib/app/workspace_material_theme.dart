// Shares Flutter Material types with MaterialApp.router and existing features.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../ui/core/kb_tokens.dart';
import 'workspace_material_overlay_theme.dart';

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
  final overlays = buildWorkspaceMaterialOverlayThemes(
    brightness: brightness,
    tokens: tokens,
    buttonShape: buttonShape,
    controlTextStyle: controlTextStyle,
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
    dialogTheme: overlays.dialogTheme,
    bottomSheetTheme: overlays.bottomSheetTheme,
    popupMenuTheme: overlays.popupMenuTheme,
    menuTheme: overlays.menuTheme,
    menuButtonTheme: overlays.menuButtonTheme,
    dropdownMenuTheme: overlays.dropdownMenuTheme,
    snackBarTheme: overlays.snackBarTheme,
    tooltipTheme: overlays.tooltipTheme,
    datePickerTheme: overlays.datePickerTheme,
    timePickerTheme: overlays.timePickerTheme,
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
