import 'dart:io' show Platform;

import 'package:flutter/foundation.dart' show kIsWeb;
// Shares Flutter Material primitives with Agent workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../../app/responsive_layout.dart';

/// Width breakpoint (dp) at or above which touch mobile devices (such as
/// unfolded Xiaomi 18 Fold ~840×590dp) switch to the wide-foldable split-pane
/// Agent layout.
const double kAgentFoldableWideBreakpoint = 720.0;

/// Width (dp) of the collapsible touch-native session list on FoldableWide.
const double kAgentFoldableSidebarWidth = 268.0;

/// Returns `true` when running on a touch mobile platform (Android / iOS),
/// allowing explicit override for widget tests or shell wiring.
bool agentIsTouchMobile(BuildContext context, {bool? isMobileOverride}) {
  final effective =
      isMobileOverride ??
      AgentMobileScope.maybeOf(context)?.isMobileOverride ??
      WorkspaceDeviceScope.maybeIsMobileOf(context);
  if (effective != null) return effective;
  return !kIsWeb && (Platform.isAndroid || Platform.isIOS);
}

/// Returns `true` on wide-foldable touch viewports (`isTouchMobile && >= 720dp`).
bool agentIsFoldableWide(BuildContext context, {bool? isMobileOverride}) {
  if (!agentIsTouchMobile(context, isMobileOverride: isMobileOverride)) {
    return false;
  }
  return MediaQuery.sizeOf(context).width >= kAgentFoldableWideBreakpoint;
}

/// Returns `true` for single-pane mobile Agent layouts:
/// - Touch mobile (`Android` / `iOS`): `width < 720dp` (cover & portrait fold).
/// - Non-touch / desktop narrow window: `isCompactViewport(context)` (`< 680dp`).
///
/// Desktop non-touch viewports (`>= 680dp`) always return `false`.
bool agentIsCompactMobile(BuildContext context, {bool? isMobileOverride}) {
  if (agentIsTouchMobile(context, isMobileOverride: isMobileOverride)) {
    return MediaQuery.sizeOf(context).width < kAgentFoldableWideBreakpoint;
  }
  return isCompactViewport(context);
}

/// Whether Agent lists/menus should use 48dp touch-native spacing and hide
/// desktop workspace chrome.
bool agentUsesTouchUi(BuildContext context, {bool? isMobileOverride}) =>
    agentIsTouchMobile(context, isMobileOverride: isMobileOverride) ||
    isCompactViewport(context);

/// Inherited scope propagating mobile override and companion state across the
/// Agent feature subtree so standalone and integrated callers behave uniformly.
class AgentMobileScope extends InheritedWidget {
  const AgentMobileScope({
    super.key,
    required this.isMobileOverride,
    required this.isCompanion,
    required super.child,
  });

  final bool? isMobileOverride;
  final bool isCompanion;

  static AgentMobileScope? maybeOf(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<AgentMobileScope>();

  @override
  bool updateShouldNotify(covariant AgentMobileScope oldWidget) =>
      oldWidget.isMobileOverride != isMobileOverride ||
      oldWidget.isCompanion != isCompanion;
}
