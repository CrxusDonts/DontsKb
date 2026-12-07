import 'package:flutter/scheduler.dart';
import 'package:flutter/widgets.dart';

class _WorkspaceSidebarSlotEntry {
  const _WorkspaceSidebarSlotEntry({
    required this.owner,
    required this.builder,
    required this.forceHidden,
    this.signature,
  });

  final Object owner;
  final WidgetBuilder builder;
  final bool forceHidden;
  final Object? signature;
}

/// Manages route-scoped contextual sidebar content for the single persistent
/// outer workspace sidebar frame.
///
/// Child workspace screens bind their middle contextual widget (document tree,
/// capture filters, or agent conversation list) to their route path instead of
/// mounting their own inner sidebar frame. Notifications defer to post-frame
/// only when called during Flutter's build/layout phase so interactive updates
/// (filter clicks, tree toggles, search input) still settle synchronously in
/// the same frame.
class WorkspaceSidebarSlotController extends ChangeNotifier {
  final Map<String, _WorkspaceSidebarSlotEntry> _entries =
      <String, _WorkspaceSidebarSlotEntry>{};
  final ValueNotifier<int> _visibilityTick = ValueNotifier<int>(0);
  bool _pendingNotify = false;
  bool _pendingVisibilityNotify = false;
  bool _disposed = false;

  /// Notifies only when a route's [forceHidden] flag (e.g. Focus Mode) changes.
  Listenable get visibilityListenable => _visibilityTick;

  bool isForceHiddenFor(String path) => _entries[path]?.forceHidden ?? false;

  bool hasEntryFor(String path) => _entries.containsKey(path);

  Widget buildFor(BuildContext context, String path) {
    final entry = _entries[path];
    if (entry == null) return const SizedBox.shrink();
    return entry.builder(context);
  }

  void bind(
    String path,
    Object owner, {
    required WidgetBuilder builder,
    bool forceHidden = false,
    Object? signature,
  }) {
    if (_disposed) return;
    final previous = _entries[path];
    final sameOwner = previous != null && identical(previous.owner, owner);
    final visibilityChanged =
        previous == null || (previous.forceHidden != forceHidden);
    final contentChanged =
        !sameOwner ||
        previous.signature == null ||
        signature == null ||
        previous.signature != signature;
    _entries[path] = _WorkspaceSidebarSlotEntry(
      owner: owner,
      builder: builder,
      forceHidden: forceHidden,
      signature: signature,
    );
    if (contentChanged || visibilityChanged) {
      _scheduleNotify(visibilityChanged: visibilityChanged);
    }
  }

  void unbind(String path, Object owner) {
    if (_disposed) return;
    final current = _entries[path];
    if (current == null || !identical(current.owner, owner)) return;
    _entries.remove(path);
    _scheduleNotify(visibilityChanged: true);
  }

  void _scheduleNotify({required bool visibilityChanged}) {
    if (_disposed) return;
    final phase = SchedulerBinding.instance.schedulerPhase;
    if (phase == SchedulerPhase.persistentCallbacks ||
        phase == SchedulerPhase.midFrameMicrotasks) {
      if (visibilityChanged) _pendingVisibilityNotify = true;
      if (_pendingNotify) return;
      _pendingNotify = true;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        _pendingNotify = false;
        final notifyVisibility = _pendingVisibilityNotify;
        _pendingVisibilityNotify = false;
        if (_disposed) return;
        notifyListeners();
        if (notifyVisibility) _visibilityTick.value++;
      });
    } else {
      notifyListeners();
      if (visibilityChanged) _visibilityTick.value++;
    }
  }

  @override
  void dispose() {
    _disposed = true;
    _entries.clear();
    _visibilityTick.dispose();
    super.dispose();
  }
}

/// Exposes the enclosing [WorkspaceSidebarSlotController] to top-level route
/// screens mounted inside the unified workspace shell.
class WorkspaceSidebarSlotScope extends InheritedWidget {
  const WorkspaceSidebarSlotScope({
    super.key,
    required this.controller,
    required super.child,
  });

  final WorkspaceSidebarSlotController controller;

  static WorkspaceSidebarSlotController? maybeOf(BuildContext context) =>
      context
          .dependOnInheritedWidgetOfExactType<WorkspaceSidebarSlotScope>()
          ?.controller;

  @override
  bool updateShouldNotify(covariant WorkspaceSidebarSlotScope oldWidget) =>
      controller != oldWidget.controller;
}
