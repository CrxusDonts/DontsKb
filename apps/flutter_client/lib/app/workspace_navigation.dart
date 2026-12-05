// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/scheduler.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

export 'workspace_mobile_bottom_nav.dart';
export 'workspace_sidebar_footer.dart';
export 'workspace_sidebar_header.dart';

enum WorkspaceAccountAction { settings, trash, shortcuts, logout }

const workspacePrimarySections = [
  ('/documents', '首页', LucideIcons.house, 'nav-documents'),
  ('/captures', '收集箱', LucideIcons.inbox, 'nav-captures'),
  ('/agent', 'Agent', LucideIcons.sparkles, 'nav-agent'),
];

/// Height of the Native floating mobile glass capsule tab bar (`DESIGN.md` §4).
const double kWorkspaceMobileBottomNavHeight = 62.0;

/// Recommended bottom scroll padding when content flows under the floating bar.
const double kWorkspaceMobileBottomNavClearance = 100.0;

/// Total non-overlapping height reserved when a compact route keeps pinned
/// bottom controls (such as an Agent composer or WebView editor) above the bar.
const double kWorkspaceMobileBottomBarSpace = 86.0;

/// Configurable trailing detached 62px circle action on [WorkspaceMobileBottomNav]
/// (e.g., `/captures` swaps the default Search circle for a Glow `+` action).
@immutable
class WorkspaceMobileTrailingAction {
  const WorkspaceMobileTrailingAction({
    this.key,
    required this.icon,
    required this.tooltip,
    required this.onPressed,
    this.glow = false,
    this.semanticLabel,
  });

  final Key? key;
  final IconData icon;
  final String tooltip;
  final VoidCallback onPressed;
  final bool glow;
  final String? semanticLabel;
}

class _WorkspaceMobileNavSlotEntry {
  const _WorkspaceMobileNavSlotEntry({
    required this.owner,
    this.trailingAction,
    this.overlayContent = false,
    this.hideBottomNav = false,
  });

  final Object owner;
  final WorkspaceMobileTrailingAction? trailingAction;
  final bool overlayContent;
  final bool hideBottomNav;
}

/// Route-scoped controller allowing compact mobile screens to customize the
/// detached trailing circle action or opt into scrolling content behind the
/// floating 62px glass tab bar.
class WorkspaceMobileNavSlotController extends ChangeNotifier {
  final Map<String, _WorkspaceMobileNavSlotEntry> _entries =
      <String, _WorkspaceMobileNavSlotEntry>{};
  bool _pendingNotify = false;
  bool _disposed = false;

  WorkspaceMobileTrailingAction? trailingActionFor(String path) =>
      _entries[path]?.trailingAction;

  bool overlaysContentFor(String path) =>
      _entries[path]?.overlayContent ?? false;

  bool hidesBottomNavFor(String path) => _entries[path]?.hideBottomNav ?? false;

  void bind(
    String path,
    Object owner, {
    WorkspaceMobileTrailingAction? trailingAction,
    bool overlayContent = false,
    bool hideBottomNav = false,
  }) {
    if (_disposed) return;
    _entries[path] = _WorkspaceMobileNavSlotEntry(
      owner: owner,
      trailingAction: trailingAction,
      overlayContent: overlayContent,
      hideBottomNav: hideBottomNav,
    );
    _scheduleNotify();
  }

  void unbind(String path, Object owner) {
    if (_disposed) return;
    final current = _entries[path];
    if (current == null || !identical(current.owner, owner)) return;
    _entries.remove(path);
    _scheduleNotify();
  }

  void _scheduleNotify() {
    if (_disposed) return;
    final phase = SchedulerBinding.instance.schedulerPhase;
    if (phase == SchedulerPhase.persistentCallbacks ||
        phase == SchedulerPhase.midFrameMicrotasks) {
      if (_pendingNotify) return;
      _pendingNotify = true;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        _pendingNotify = false;
        if (!_disposed) notifyListeners();
      });
    } else {
      notifyListeners();
    }
  }

  @override
  void dispose() {
    _disposed = true;
    _entries.clear();
    super.dispose();
  }
}

/// Exposes the enclosing [WorkspaceMobileNavSlotController] and current bottom
/// floating nav clearance to child routes inside [DontsKbApp].
class WorkspaceMobileNavScope extends InheritedWidget {
  const WorkspaceMobileNavScope({
    super.key,
    required this.controller,
    required this.bottomClearance,
    required super.child,
  });

  final WorkspaceMobileNavSlotController controller;
  final double bottomClearance;

  static WorkspaceMobileNavScope? maybeOf(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<WorkspaceMobileNavScope>();

  @override
  bool updateShouldNotify(covariant WorkspaceMobileNavScope oldWidget) =>
      controller != oldWidget.controller ||
      bottomClearance != oldWidget.bottomClearance;
}
