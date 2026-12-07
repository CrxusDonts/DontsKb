import 'dart:async';

// Shares Flutter Material types with MaterialApp.router and workspace chrome.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:multi_split_view/multi_split_view.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../platform/window_chrome.dart';
import '../ui/core/ui_core.dart';
import 'responsive_layout.dart';
import 'workspace_floating_sidebar_shell.dart';
import 'workspace_shell.dart';

/// Shared Native floating glass workspace layout frame:
/// - Desktop (`>= 680px`): floats the user-resizable left sidebar inside a 12px
///   outer margin (with [kMacTrafficLightTopClearance] `36px` top clearance and
///   a top [WindowDragArea] strip on windowed macOS, collapsing back to 12px in
///   full-screen macOS or non-macOS) as a 26px frosted [KbGlassPanel] over
///   [KbAtmosphereBackdrop], separated from [content] by a transparent
///   resizable air gutter (revealing a subtle 2px amber indicator only while
///   hovered/dragged).
/// - Collapsed (`hidden == true`): smoothly slides the floating sidebar out and
///   floats a circular [KbGlassCircleButton] (`'展开侧栏'`) after
///   [MacTrafficLightSpacer].
/// - Compact mobile (`< 680px`): presents a slide-over drawer with 28px exposed
///   right corners using WebView-safe [KbGlassPanel.reading] (no
///   [BackdropFilter] over `EditorView`).
///
/// Guardrail: [content] is never wrapped in opacity, scale, or dynamic clip
/// animations, and sidebar [BackdropFilter] stays strictly beside [content]
/// (never overlapping embedded `WKWebView` / `AppKitView` / `AndroidViewSurface`).
class WorkspaceSidebarFrame extends StatefulWidget {
  const WorkspaceSidebarFrame({
    super.key,
    required this.content,
    this.sidebar,
    this.hidden = false,
    this.onExpandSidebar,
    this.defaultWidth = kWorkspaceSidebarDefaultWidth,
    this.minWidth = kWorkspaceSidebarMinWidth,
    this.maxWidth = kWorkspaceSidebarMaxWidth,
    this.preferenceKey = kWorkspaceSidebarWidthPreferenceKey,
    this.preferences,
    this.chromeController,
    this.contentKey,
  });

  /// Primary workspace content pane.
  final Widget content;

  /// Optional left sidebar widget. When `null` or when [hidden] is `true`,
  /// only [content] is shown.
  final Widget? sidebar;

  /// Whether the sidebar is currently collapsed.
  final bool hidden;

  /// Invoked when the user clicks the floating `'展开侧栏'` button shown while
  /// [hidden] is `true`.
  final VoidCallback? onExpandSidebar;

  final double defaultWidth;
  final double minWidth;
  final double maxWidth;
  final String preferenceKey;
  final SharedPreferencesAsync? preferences;
  final WindowChromeController? chromeController;
  final Key? contentKey;

  static final Map<String, ValueNotifier<double>> _sharedWidths =
      <String, ValueNotifier<double>>{};

  static ValueNotifier<double> _widthNotifierFor(
    String key,
    double initialWidth,
  ) =>
      _sharedWidths.putIfAbsent(key, () => ValueNotifier<double>(initialWidth));

  /// Clears in-memory shared sidebar width state between tests.
  @visibleForTesting
  static void resetSharedWidthsForTesting() {
    for (final notifier in _sharedWidths.values) {
      notifier.dispose();
    }
    _sharedWidths.clear();
  }

  @override
  State<WorkspaceSidebarFrame> createState() => WorkspaceSidebarFrameState();
}

class _WorkspaceShellExpandHost extends InheritedWidget {
  const _WorkspaceShellExpandHost({
    required this.handlesCollapsedExpand,
    required super.child,
  });

  final bool handlesCollapsedExpand;

  static bool of(BuildContext context) {
    return context
            .dependOnInheritedWidgetOfExactType<_WorkspaceShellExpandHost>()
            ?.handlesCollapsedExpand ??
        false;
  }

  @override
  bool updateShouldNotify(covariant _WorkspaceShellExpandHost oldWidget) =>
      handlesCollapsedExpand != oldWidget.handlesCollapsedExpand;
}

class WorkspaceSidebarFrameState extends State<WorkspaceSidebarFrame> {
  static const _sidebarAreaId = 'workspace-sidebar';
  static const _contentAreaId = 'workspace-content';

  late final SharedPreferencesAsync _preferences =
      widget.preferences ?? SharedPreferencesAsync();
  late final MultiSplitViewController _splitController;
  late ValueNotifier<double> _sharedWidth;
  late double _sidebarWidth;
  // The outer frame gains or loses its own sidebar as routes change.
  final _contentSlotKey = GlobalKey();
  bool _userDragged = false;
  bool _mobileDrawerOpen = false;

  WindowChromeController get _chromeController =>
      widget.chromeController ?? WindowChromeController.instance;

  @override
  void initState() {
    super.initState();
    unawaited(_chromeController.initialize());
    final initial = widget.defaultWidth.clamp(widget.minWidth, widget.maxWidth);
    _sharedWidth = WorkspaceSidebarFrame._widthNotifierFor(
      widget.preferenceKey,
      initial,
    );
    _sidebarWidth = _sharedWidth.value
        .clamp(widget.minWidth, widget.maxWidth)
        .toDouble();
    _splitController = MultiSplitViewController(
      areas: <Area>[
        Area(
          id: _sidebarAreaId,
          size: _sidebarWidth + kWorkspaceFloatingMargin,
          min: widget.minWidth + kWorkspaceFloatingMargin,
          max: widget.maxWidth + kWorkspaceFloatingMargin,
        ),
        Area(id: _contentAreaId, flex: 1),
      ],
    );
    _sharedWidth.addListener(_handleSharedWidthChanged);
    unawaited(_restoreWidth());
  }

  @override
  void didUpdateWidget(covariant WorkspaceSidebarFrame oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.chromeController != widget.chromeController) {
      unawaited(_chromeController.initialize());
    }
    if (oldWidget.preferenceKey != widget.preferenceKey) {
      _sharedWidth.removeListener(_handleSharedWidthChanged);
      final initial = widget.defaultWidth.clamp(
        widget.minWidth,
        widget.maxWidth,
      );
      _sharedWidth = WorkspaceSidebarFrame._widthNotifierFor(
        widget.preferenceKey,
        initial,
      );
      _sharedWidth.addListener(_handleSharedWidthChanged);
      _handleSharedWidthChanged();
    }
  }

  void _handleSharedWidthChanged() {
    if (!mounted) return;
    final clamped = _sharedWidth.value
        .clamp(widget.minWidth, widget.maxWidth)
        .toDouble();
    if ((clamped - _sidebarWidth).abs() < 0.5) return;
    setState(() {
      _sidebarWidth = clamped;
      _splitController.areas.first.size = clamped + kWorkspaceFloatingMargin;
    });
  }

  Future<void> _restoreWidth() async {
    try {
      final saved = await _preferences.getDouble(widget.preferenceKey);
      if (!mounted || _userDragged || saved == null || !saved.isFinite) return;
      final clamped = saved.clamp(widget.minWidth, widget.maxWidth).toDouble();
      if ((clamped - _sidebarWidth).abs() < 0.5) return;
      _sharedWidth.value = clamped;
    } catch (_) {
      // Keep default sidebar width when local preferences are unavailable.
    }
  }

  void _syncWidthFromController({required bool persist}) {
    final currentArea = _splitController.areas.first.size;
    if (currentArea == null || !currentArea.isFinite) return;
    _userDragged = true;
    final clamped = (currentArea - kWorkspaceFloatingMargin)
        .clamp(widget.minWidth, widget.maxWidth)
        .toDouble();
    _sidebarWidth = clamped;
    if ((_sharedWidth.value - clamped).abs() >= 0.5) {
      _sharedWidth.value = clamped;
    }
    if (persist) {
      unawaited(_persistWidth(clamped));
    }
  }

  Future<void> _persistWidth(double width) async {
    try {
      await _preferences.setDouble(widget.preferenceKey, width);
    } catch (_) {
      // Current session already reflects the dragged width.
    }
  }

  @override
  void dispose() {
    _sharedWidth.removeListener(_handleSharedWidthChanged);
    _splitController.dispose();
    super.dispose();
  }

  Widget _buildContentSlot({
    required bool providesExpandHost,
    required bool collapsed,
  }) {
    final effectiveCollapsed =
        collapsed || WorkspaceSidebarChromeScope.isCollapsedOf(context);
    final content = WorkspaceSidebarChromeScope(
      key: _contentSlotKey,
      isCollapsed: effectiveCollapsed,
      child: KeyedSubtree(key: widget.contentKey, child: widget.content),
    );
    if (!providesExpandHost) return content;
    return _WorkspaceShellExpandHost(
      handlesCollapsedExpand: true,
      child: content,
    );
  }

  void _openMobileDrawer() {
    if (!_mobileDrawerOpen && mounted) {
      setState(() => _mobileDrawerOpen = true);
    }
  }

  void _closeMobileDrawer() {
    if (_mobileDrawerOpen && mounted) {
      setState(() => _mobileDrawerOpen = false);
    }
  }

  /// Closes the mobile slide-over drawer when currently open and returns
  /// `true` if the back gesture was consumed.
  bool closeMobileDrawerIfOpen() {
    if (!_mobileDrawerOpen) return false;
    _closeMobileDrawer();
    return true;
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final singlePane = isMobileSinglePane(context);
    final foldableWide = isFoldableWide(context);
    final hasSidebar = widget.sidebar != null;
    final showSidebar = !singlePane && !widget.hidden && hasSidebar;
    final ancestorHandlesExpand = _WorkspaceShellExpandHost.of(context);
    final handlesExpandHere =
        !singlePane && !ancestorHandlesExpand && widget.onExpandSidebar != null;

    if (singlePane) {
      final viewportWidth = MediaQuery.sizeOf(context).width;
      final drawerWidth = (viewportWidth * 0.84).clamp(240.0, 304.0);
      final inherited = WorkspaceMobileDrawerScope.maybeOf(context);
      final hasDrawer = !widget.hidden && hasSidebar;
      final effectiveDrawer = hasDrawer
          ? true
          : (inherited?.hasDrawer ?? false);
      final slot = _buildContentSlot(
        providesExpandHost: false,
        collapsed: false,
      );
      final child = hasDrawer
          ? WorkspaceMobileSidebarDrawerOverlay(
              open: _mobileDrawerOpen,
              drawerWidth: drawerWidth,
              content: slot,
              sidebar: widget.sidebar!,
              onClose: _closeMobileDrawer,
            )
          : slot;

      return PopScope(
        canPop: !(hasDrawer && _mobileDrawerOpen),
        onPopInvokedWithResult: (didPop, _) {
          if (!didPop && hasDrawer && _mobileDrawerOpen) {
            _closeMobileDrawer();
          }
        },
        child: WorkspaceMobileDrawerScope(
          isCompact: true,
          hasDrawer: effectiveDrawer,
          isDrawerOpen: hasDrawer
              ? _mobileDrawerOpen
              : (inherited?.isDrawerOpen ?? false),
          openDrawer: hasDrawer
              ? _openMobileDrawer
              : (inherited?.openDrawer ?? _openMobileDrawer),
          closeDrawer: hasDrawer
              ? _closeMobileDrawer
              : (inherited?.closeDrawer ?? _closeMobileDrawer),
          child: child,
        ),
      );
    }

    final hinge = verticalHingeBounds(context);
    final maxSidebarForHinge =
        hinge != null &&
            hinge.left >= widget.minWidth + kWorkspaceFloatingMargin
        ? (hinge.left - kWorkspaceFloatingMargin - 1).clamp(
            widget.minWidth,
            widget.maxWidth,
          )
        : widget.maxWidth;
    final maxAreaForHinge = maxSidebarForHinge + kWorkspaceFloatingMargin;
    if ((_splitController.areas.first.size ??
            (_sidebarWidth + kWorkspaceFloatingMargin)) >
        maxAreaForHinge) {
      _splitController.areas.first.size = maxAreaForHinge;
    }

    final content = _buildContentSlot(
      providesExpandHost: handlesExpandHere,
      collapsed: widget.hidden,
    );
    final desktopBody = Stack(
      fit: StackFit.expand,
      clipBehavior: Clip.none,
      children: [
        if (!hasSidebar)
          content
        else
          KbPanelTransition(
            open: showSidebar,
            builder: (context, progress, _) {
              final areaWidth =
                  _splitController.areas.first.size ??
                  (_sidebarWidth + kWorkspaceFloatingMargin);
              return Stack(
                clipBehavior: Clip.none,
                children: [
                  Positioned(
                    top: 0,
                    bottom: 0,
                    left:
                        (progress - 1) * (areaWidth + kWorkspaceSidebarGutter),
                    right: 0,
                    child: MultiSplitViewTheme(
                      data: MultiSplitViewThemeData(
                        dividerThickness: kWorkspaceSidebarGutter,
                        dividerHandleBuffer: showSidebar ? 4 : 0,
                      ),
                      child: MultiSplitView(
                        controller: _splitController,
                        resizable: showSidebar,
                        antiAliasingWorkaround: true,
                        onDividerDragUpdate: (_) =>
                            _syncWidthFromController(persist: false),
                        onDividerDragEnd: (_) =>
                            _syncWidthFromController(persist: true),
                        dividerBuilder:
                            (
                              axis,
                              index,
                              resizable,
                              dragging,
                              highlighted,
                              themeData,
                            ) => Center(
                              child: AnimatedContainer(
                                duration: KbMotion.fastOf(context),
                                curve: KbMotion.curve,
                                width: 2,
                                height: dragging
                                    ? 72
                                    : highlighted
                                    ? 48
                                    : 0,
                                decoration: BoxDecoration(
                                  color: dragging
                                      ? kb.amber
                                      : highlighted
                                      ? kb.amber.withValues(alpha: 0.45)
                                      : Colors.transparent,
                                  borderRadius: kb.borderRadiusFull,
                                ),
                              ),
                            ),
                        builder: (context, area) {
                          if (area.id != _sidebarAreaId) return content;
                          return Offstage(
                            offstage: progress == 0,
                            child: ExcludeFocus(
                              excluding: !showSidebar,
                              child: ExcludeSemantics(
                                excluding: !showSidebar,
                                child: IgnorePointer(
                                  ignoring: !showSidebar,
                                  // Flutter-over-Atmosphere glass sidebar (strictly beside content).
                                  child: WorkspaceFloatingSidebarShell(
                                    chromeController: widget.chromeController,
                                    applyMacTopClearance: !foldableWide,
                                    child: widget.sidebar!,
                                  ),
                                ),
                              ),
                            ),
                          );
                        },
                      ),
                    ),
                  ),
                ],
              );
            },
          ),
        if (widget.hidden && handlesExpandHere)
          Positioned(
            top: 0,
            left: 0,
            height: kMacTitlebarHeight,
            child: CollapsedSidebarExpandControl(
              onExpand: widget.onExpandSidebar!,
              chromeController: widget.chromeController,
            ),
          ),
      ],
    );

    return WorkspaceMobileDrawerScope(
      isCompact: false,
      hasDrawer: false,
      isDrawerOpen: false,
      openDrawer: _openMobileDrawer,
      closeDrawer: _closeMobileDrawer,
      child: desktopBody,
    );
  }
}
