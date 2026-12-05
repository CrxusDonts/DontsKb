// Shares Flutter Material types with MaterialApp.router and existing features.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../ui/core/kb_motion.dart';
import '../ui/core/kb_tokens.dart';

typedef WorkspaceShadOverlayThemes = ({
  ShadTooltipTheme tooltipTheme,
  ShadSelectTheme selectTheme,
  ShadOptionTheme optionTheme,
  ShadPopoverTheme popoverTheme,
  ShadDialogTheme primaryDialogTheme,
  ShadDialogTheme alertDialogTheme,
  ShadSheetTheme sheetTheme,
  ShadTabsTheme tabsTheme,
  ShadAccordionTheme accordionTheme,
  ShadSeparatorTheme separatorTheme,
  ShadResizableTheme resizableTheme,
  ShadSonnerTheme sonnerTheme,
  ShadToastTheme primaryToastTheme,
  ShadToastTheme destructiveToastTheme,
  ShadContextMenuTheme contextMenuTheme,
  ShadSwitchTheme switchTheme,
});

WorkspaceShadOverlayThemes buildWorkspaceShadOverlayThemes({
  required Brightness brightness,
  required KbTokens tokens,
  required ShadTextTheme textTheme,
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

  return (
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
