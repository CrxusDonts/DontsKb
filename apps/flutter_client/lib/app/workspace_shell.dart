// Shares Flutter Material types with MaterialApp.router and workspace chrome.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../ui/core/ui_core.dart';

export 'workspace_context_panel_host.dart';
export 'workspace_floating_sidebar_shell.dart'
    show WorkspaceFloatingSidebarShell;
export 'workspace_foldable_rail.dart';
export 'workspace_mobile_account_sheet.dart';
export 'workspace_mobile_shell_scope.dart';
export 'workspace_quick_capture_sheet.dart';
export 'workspace_shell_controls.dart';
export 'workspace_sidebar_frame.dart';
export 'workspace_sidebar_slot.dart';

/// Default width (in logical pixels) of the workspace sidebar.
const double kWorkspaceSidebarDefaultWidth = 248.0;

/// Minimum user-resizable width of the workspace sidebar.
const double kWorkspaceSidebarMinWidth = 200.0;

/// Maximum user-resizable width of the workspace sidebar.
const double kWorkspaceSidebarMaxWidth = 340.0;

/// Outer floating margin around desktop glass sidebar and right panels.
const double kWorkspaceFloatingMargin = 12.0;

/// Air gutter between desktop floating sidebar and primary workspace content.
const double kWorkspaceSidebarGutter = 12.0;

/// SharedPreferences key used to persist the user's preferred sidebar width.
const String kWorkspaceSidebarWidthPreferenceKey = 'workspace.sidebarWidth';

/// Exposes whether the enclosing [WorkspaceSidebarFrame] is collapsed so top
/// bars rendered by route content can reserve leading clearance for the macOS
/// traffic lights and floating expand button.
class WorkspaceSidebarChromeScope extends InheritedWidget {
  const WorkspaceSidebarChromeScope({
    super.key,
    required this.isCollapsed,
    required super.child,
  });

  final bool isCollapsed;

  static bool isCollapsedOf(BuildContext context) {
    return context
            .dependOnInheritedWidgetOfExactType<WorkspaceSidebarChromeScope>()
            ?.isCollapsed ??
        false;
  }

  @override
  bool updateShouldNotify(covariant WorkspaceSidebarChromeScope oldWidget) =>
      isCollapsed != oldWidget.isCollapsed;
}

/// Exposes slide-over sidebar drawer state on compact mobile viewports so
/// top bars and sidebar navigation items can open or dismiss the drawer.
class WorkspaceMobileDrawerScope extends InheritedWidget {
  const WorkspaceMobileDrawerScope({
    super.key,
    required this.isCompact,
    required this.hasDrawer,
    required this.isDrawerOpen,
    required this.openDrawer,
    required this.closeDrawer,
    required super.child,
  });

  final bool isCompact;
  final bool hasDrawer;
  final bool isDrawerOpen;
  final VoidCallback openDrawer;
  final VoidCallback closeDrawer;

  static WorkspaceMobileDrawerScope? maybeOf(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<WorkspaceMobileDrawerScope>();

  @override
  bool updateShouldNotify(covariant WorkspaceMobileDrawerScope oldWidget) =>
      isCompact != oldWidget.isCompact ||
      hasDrawer != oldWidget.hasDrawer ||
      isDrawerOpen != oldWidget.isDrawerOpen;
}

/// Renders a Native floating glass circle trigger for opening the slide-over
/// sidebar drawer on compact mobile viewports; returns [SizedBox.shrink] on
/// wide layouts.
class WorkspaceMobileDrawerButton extends StatelessWidget {
  const WorkspaceMobileDrawerButton({super.key, this.size = 38});

  final double size;

  @override
  Widget build(BuildContext context) {
    final drawer = WorkspaceMobileDrawerScope.maybeOf(context);
    if (drawer == null || !drawer.isCompact || !drawer.hasDrawer) {
      return const SizedBox.shrink();
    }
    return Padding(
      padding: const EdgeInsets.only(right: 8),
      child: KbGlassCircleButton(
        key: const ValueKey('mobile-drawer-open-button'),
        tooltip: '打开导航栏',
        icon: LucideIcons.menu,
        size: size,
        iconSize: 17,
        onPressed: drawer.openDrawer,
      ),
    );
  }
}
