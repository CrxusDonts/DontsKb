// Shares Flutter Material types with MaterialApp.router and existing features.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../ui/core/kb_tokens.dart';

typedef WorkspaceMaterialOverlayThemes = ({
  DialogThemeData dialogTheme,
  BottomSheetThemeData bottomSheetTheme,
  PopupMenuThemeData popupMenuTheme,
  MenuThemeData menuTheme,
  MenuButtonThemeData menuButtonTheme,
  DropdownMenuThemeData dropdownMenuTheme,
  SnackBarThemeData snackBarTheme,
  TooltipThemeData tooltipTheme,
  DatePickerThemeData datePickerTheme,
  TimePickerThemeData timePickerTheme,
});

WorkspaceMaterialOverlayThemes buildWorkspaceMaterialOverlayThemes({
  required Brightness brightness,
  required KbTokens tokens,
  required RoundedRectangleBorder buttonShape,
  required TextStyle controlTextStyle,
}) {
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

  return (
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
  );
}
