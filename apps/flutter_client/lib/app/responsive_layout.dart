import 'dart:io';
import 'dart:ui' show DisplayFeature, DisplayFeatureState, DisplayFeatureType;

import 'package:flutter/widgets.dart';

/// Viewport width below which non-touch desktop windows fall back to compact
/// single-pane layout. Keeps 800x600 desktop/widget-test surfaces on desktop.
const double kCompactViewportBreakpoint = 680.0;

/// Touch mobile width at or above which unfolded portrait foldables use the
/// roomy single-pane layout (`600 <= width < 720`, e.g. Xiaomi 18 Fold ~590-640dp).
const double kFoldablePortraitBreakpoint = 600.0;

/// Touch mobile width at or above which unfolded wide foldables and tablets
/// switch to the 64dp left Navigation Rail + Master-Detail split layout
/// (`width >= 720`, e.g. Xiaomi 18 Fold unfolded ~840x590dp).
const double kFoldableWideBreakpoint = 720.0;

/// Four-tier responsive shell mode across phones, foldables, and desktops.
enum WorkspaceViewportMode {
  /// Compact phone cover / narrow window (`width < 600` touch or `< 680` non-touch).
  compact,

  /// Unfolded foldable in portrait (`600 <= width < 720` on touch mobile).
  foldablePortrait,

  /// Unfolded wide foldable / tablet (`width >= 720` on touch mobile).
  foldableWide,

  /// Desktop multi-pane workspace (`width >= 680` on non-touch platforms).
  desktop,
}

/// Optional inherited override allowing `DontsKbApp(isMobile: ...)` and widget
/// tests running on desktop hosts to declare touch-mobile device mode across
/// the entire subtree.
class WorkspaceDeviceScope extends InheritedWidget {
  const WorkspaceDeviceScope({
    super.key,
    required this.isMobile,
    required super.child,
  });

  final bool isMobile;

  static bool? maybeIsMobileOf(BuildContext context) => context
      .dependOnInheritedWidgetOfExactType<WorkspaceDeviceScope>()
      ?.isMobile;

  @override
  bool updateShouldNotify(covariant WorkspaceDeviceScope oldWidget) =>
      isMobile != oldWidget.isMobile;
}

/// Returns whether the client is running on a touch mobile device (Android/iOS)
/// or an explicit [isMobileOverride] / [WorkspaceDeviceScope] test override.
bool isTouchMobileDevice(BuildContext context, {bool? isMobileOverride}) {
  if (isMobileOverride != null) return isMobileOverride;
  final scoped = WorkspaceDeviceScope.maybeIsMobileOf(context);
  if (scoped != null) return scoped;
  return Platform.isAndroid || Platform.isIOS;
}

/// Resolves the active [WorkspaceViewportMode] from device type and viewport width:
/// - Desktop (`!isTouchMobile && width >= 680`): [WorkspaceViewportMode.desktop]
/// - Touch mobile `width >= 720`: [WorkspaceViewportMode.foldableWide]
/// - Touch mobile `600 <= width < 720`: [WorkspaceViewportMode.foldablePortrait]
/// - Otherwise (`width < 600` or narrow non-touch `< 680`): [WorkspaceViewportMode.compact]
WorkspaceViewportMode workspaceViewportModeOf(
  BuildContext context, {
  bool? isMobileOverride,
}) {
  final width = MediaQuery.sizeOf(context).width;
  final touchMobile = isTouchMobileDevice(
    context,
    isMobileOverride: isMobileOverride,
  );
  if (!touchMobile) {
    return width >= kCompactViewportBreakpoint
        ? WorkspaceViewportMode.desktop
        : WorkspaceViewportMode.compact;
  }
  if (width >= kFoldableWideBreakpoint) {
    return WorkspaceViewportMode.foldableWide;
  }
  if (width >= kFoldablePortraitBreakpoint) {
    return WorkspaceViewportMode.foldablePortrait;
  }
  return WorkspaceViewportMode.compact;
}

/// Whether the active viewport is narrow (`width < 680`).
bool isCompactViewport(BuildContext context) =>
    MediaQuery.sizeOf(context).width < kCompactViewportBreakpoint;

/// Whether the shell is in single-pane mobile mode (`compact` or `foldablePortrait`).
bool isMobileSinglePane(BuildContext context, {bool? isMobileOverride}) {
  final mode = workspaceViewportModeOf(
    context,
    isMobileOverride: isMobileOverride,
  );
  return mode == WorkspaceViewportMode.compact ||
      mode == WorkspaceViewportMode.foldablePortrait;
}

/// Whether the shell is in unfolded wide-foldable / tablet mode (`foldableWide`).
bool isFoldableWide(BuildContext context, {bool? isMobileOverride}) =>
    workspaceViewportModeOf(context, isMobileOverride: isMobileOverride) ==
    WorkspaceViewportMode.foldableWide;

/// Whether immediate pointer drag-and-drop (e.g. `Draggable<String>` on the
/// document tree) must be disabled so vertical touch scrolling is never hijacked.
bool isTouchDragDisabled(BuildContext context, {bool? isMobileOverride}) =>
    isTouchMobileDevice(context, isMobileOverride: isMobileOverride) ||
    isCompactViewport(context);

/// Returns the bounding rectangle of a vertical separating hinge/fold when
/// running unfolded on a foldable Android device, or `null` otherwise.
Rect? verticalHingeBounds(BuildContext context) {
  for (final DisplayFeature feature in MediaQuery.displayFeaturesOf(context)) {
    final isFoldOrHinge =
        feature.type == DisplayFeatureType.hinge ||
        feature.type == DisplayFeatureType.fold;
    if (!isFoldOrHinge) continue;
    if (feature.state == DisplayFeatureState.postureHalfOpened ||
        feature.bounds.width > 0) {
      if (feature.bounds.height > feature.bounds.width) {
        return feature.bounds;
      }
    }
  }
  return null;
}
