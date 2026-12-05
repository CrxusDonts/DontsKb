import 'dart:async';

// Shares Flutter Material types with MaterialApp.router and workspace chrome.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:multi_split_view/multi_split_view.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../platform/window_chrome.dart';
import '../ui/core/ui_core.dart';
import 'responsive_layout.dart';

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
  State<WorkspaceSidebarFrame> createState() => _WorkspaceSidebarFrameState();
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

class _WorkspaceSidebarFrameState extends State<WorkspaceSidebarFrame> {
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

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final compact = isCompactViewport(context);
    final hasSidebar = widget.sidebar != null;
    final showSidebar = !compact && !widget.hidden && hasSidebar;
    final ancestorHandlesExpand = _WorkspaceShellExpandHost.of(context);
    final handlesExpandHere =
        !compact && !ancestorHandlesExpand && widget.onExpandSidebar != null;

    if (compact) {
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
          ? Stack(
              fit: StackFit.expand,
              children: <Widget>[
                ExcludeSemantics(
                  excluding: _mobileDrawerOpen,
                  child: ExcludeFocus(
                    excluding: _mobileDrawerOpen,
                    child: slot,
                  ),
                ),
                Positioned.fill(
                  child: KbPanelTransition(
                    open: _mobileDrawerOpen,
                    builder: (context, progress, child) {
                      if (progress == 0 && !_mobileDrawerOpen) {
                        return const SizedBox.shrink();
                      }
                      return IgnorePointer(
                        ignoring: !_mobileDrawerOpen,
                        child: ExcludeSemantics(
                          excluding: !_mobileDrawerOpen,
                          child: ExcludeFocus(
                            excluding: !_mobileDrawerOpen,
                            child: Stack(
                              fit: StackFit.expand,
                              children: [
                                GestureDetector(
                                  key: const ValueKey('mobile-sidebar-scrim'),
                                  behavior: HitTestBehavior.opaque,
                                  onTap: _closeMobileDrawer,
                                  child: ColoredBox(
                                    color: kb.scrim.withValues(
                                      alpha: kb.scrim.a * progress,
                                    ),
                                  ),
                                ),
                                Positioned(
                                  top: 0,
                                  bottom: 0,
                                  left: drawerWidth * (progress - 1),
                                  width: drawerWidth,
                                  child: child!,
                                ),
                              ],
                            ),
                          ),
                        ),
                      );
                    },
                    child: CallbackShortcuts(
                      bindings: <ShortcutActivator, VoidCallback>{
                        const SingleActivator(LogicalKeyboardKey.escape):
                            _closeMobileDrawer,
                      },
                      child: FocusScope(
                        autofocus: true,
                        // WebView-safe 28px drawer: readingSurface (~0.92), no BackdropFilter.
                        child: KbGlassPanel.reading(
                          key: const ValueKey('mobile-sidebar-drawer'),
                          borderRadius: BorderRadius.horizontal(
                            right: Radius.circular(kb.radiusHeroPanel),
                          ),
                          shadows: kb.shadowOverlay,
                          child: SafeArea(top: false, child: widget.sidebar!),
                        ),
                      ),
                    ),
                  ),
                ),
              ],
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
            child: _CollapsedSidebarExpandControl(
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

/// Wraps a desktop floating left-edge sidebar [KbGlassPanel] with outer
/// margins and windowed macOS traffic-light top clearance.
///
/// On windowed macOS (`isMacOS && !isFullScreen`), reserves
/// [kMacTrafficLightTopClearance] (`36px`) above the panel with a top
/// [WindowDragArea] strip so system traffic lights sit over open atmospheric
/// canvas without intersecting the rounded panel corner. Smoothly collapses
/// back to [kWorkspaceFloatingMargin] (`12px`) in full-screen macOS, on
/// non-macOS targets, or when [applyMacTopClearance] is `false`.
class WorkspaceFloatingSidebarShell extends StatefulWidget {
  const WorkspaceFloatingSidebarShell({
    super.key,
    required this.child,
    this.width,
    this.chromeController,
    this.applyMacTopClearance = true,
  });

  final Widget child;
  final double? width;
  final WindowChromeController? chromeController;
  final bool applyMacTopClearance;

  @override
  State<WorkspaceFloatingSidebarShell> createState() =>
      _WorkspaceFloatingSidebarShellState();
}

class _WorkspaceFloatingSidebarShellState
    extends State<WorkspaceFloatingSidebarShell> {
  WindowChromeController get _controller =>
      widget.chromeController ?? WindowChromeController.instance;

  @override
  void initState() {
    super.initState();
    if (widget.applyMacTopClearance) {
      unawaited(_controller.initialize());
    }
  }

  @override
  void didUpdateWidget(covariant WorkspaceFloatingSidebarShell oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.applyMacTopClearance &&
        (oldWidget.chromeController != widget.chromeController ||
            !oldWidget.applyMacTopClearance)) {
      unawaited(_controller.initialize());
    }
  }

  Widget _buildFrame(
    BuildContext context, {
    required bool needsTrafficLightTopClearance,
    required Widget panel,
  }) {
    final topInset = needsTrafficLightTopClearance
        ? kMacTrafficLightTopClearance
        : kWorkspaceFloatingMargin;
    final stack = Stack(
      fit: StackFit.expand,
      clipBehavior: Clip.none,
      children: <Widget>[
        if (needsTrafficLightTopClearance)
          Positioned(
            top: 0,
            left: 0,
            right: 0,
            height: kMacTrafficLightTopClearance,
            child: WindowDragArea(
              key: const ValueKey('sidebar-mac-titlebar-drag-strip'),
              controller: _controller,
              behavior: HitTestBehavior.opaque,
              child: const SizedBox.expand(),
            ),
          ),
        AnimatedPadding(
          duration: KbMotion.fastOf(context),
          curve: KbMotion.curve,
          padding: EdgeInsets.fromLTRB(
            kWorkspaceFloatingMargin,
            topInset,
            0,
            kWorkspaceFloatingMargin,
          ),
          child: panel,
        ),
      ],
    );
    if (widget.width case final width?) {
      return SizedBox(width: width + kWorkspaceFloatingMargin, child: stack);
    }
    return stack;
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final panel = KbGlassPanel(
      key: const ValueKey('workspace-sidebar-panel'),
      material: KbGlassMaterial.glass,
      radius: kb.radiusPanel,
      child: widget.child,
    );
    if (!widget.applyMacTopClearance || !_controller.isMacOS) {
      return _buildFrame(
        context,
        needsTrafficLightTopClearance: false,
        panel: panel,
      );
    }
    return ValueListenableBuilder<bool>(
      valueListenable: _controller.isFullScreen,
      child: panel,
      builder: (context, isFullScreen, child) => _buildFrame(
        context,
        needsTrafficLightTopClearance: !isFullScreen,
        panel: child!,
      ),
    );
  }
}

class _CollapsedSidebarExpandControl extends StatelessWidget {
  const _CollapsedSidebarExpandControl({
    required this.onExpand,
    this.chromeController,
  });

  final VoidCallback onExpand;
  final WindowChromeController? chromeController;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(left: 10, right: 6),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.center,
        children: <Widget>[
          WindowDragArea(
            controller: chromeController,
            child: SizedBox(
              height: kMacTitlebarHeight,
              child: MacTrafficLightSpacer(controller: chromeController),
            ),
          ),
          KbGlassCircleButton(
            key: const ValueKey('sidebar-expand-button'),
            tooltip: '展开侧栏',
            icon: LucideIcons.panelLeftOpen,
            size: 32,
            iconSize: 15,
            onPressed: onExpand,
          ),
        ],
      ),
    );
  }
}

/// Native sidebar navigation row with capsule active pill (`well` fill, amber
/// icon, semibold ink label), bare icons, amber focus ring, and zero ripple.
class WorkspaceNavItem extends StatefulWidget {
  const WorkspaceNavItem({
    super.key,
    required this.label,
    required this.icon,
    required this.onTap,
    this.selected = false,
    this.trailing,
    this.tooltip,
  });

  final String label;
  final IconData icon;
  final VoidCallback onTap;
  final bool selected;
  final Widget? trailing;
  final String? tooltip;

  @override
  State<WorkspaceNavItem> createState() => _WorkspaceNavItemState();
}

class _WorkspaceNavItemState extends State<WorkspaceNavItem> {
  bool _hovered = false;
  bool _focused = false;
  bool _pressed = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final reduced = KbMotion.isReduced(context);
    final background = widget.selected
        ? kb.well
        : _pressed || _hovered
        ? kb.hover
        : Colors.transparent;
    final iconColor = widget.selected
        ? kb.amber
        : _hovered
        ? kb.ink
        : kb.ink2;
    final labelColor = widget.selected || _hovered ? kb.ink : kb.ink2;

    Widget row = Semantics(
      button: true,
      selected: widget.selected,
      label: widget.label,
      child: Focus(
        onFocusChange: (focused) => setState(() => _focused = focused),
        onKeyEvent: (node, event) {
          if (event is KeyDownEvent &&
              (event.logicalKey == LogicalKeyboardKey.enter ||
                  event.logicalKey == LogicalKeyboardKey.space)) {
            widget.onTap();
            return KeyEventResult.handled;
          }
          return KeyEventResult.ignored;
        },
        child: MouseRegion(
          cursor: SystemMouseCursors.click,
          onEnter: (_) => setState(() => _hovered = true),
          onExit: (_) => setState(() {
            _hovered = false;
            _pressed = false;
          }),
          child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTapDown: (_) => setState(() => _pressed = true),
            onTapUp: (_) => setState(() => _pressed = false),
            onTapCancel: () => setState(() => _pressed = false),
            onTap: widget.onTap,
            child: AnimatedScale(
              scale: _pressed && !reduced ? 0.985 : 1.0,
              duration: KbMotion.pressOf(context),
              curve: KbMotion.curve,
              child: AnimatedContainer(
                duration: KbMotion.overlayOf(context),
                curve: KbMotion.curve,
                height: 34,
                padding: const EdgeInsets.symmetric(horizontal: 11),
                decoration: BoxDecoration(
                  color: background,
                  borderRadius: kb.borderRadiusFull,
                  border: _focused
                      ? Border.all(color: kb.amber, width: 1.5)
                      : null,
                ),
                child: Row(
                  children: <Widget>[
                    TweenAnimationBuilder<Color?>(
                      tween: ColorTween(end: iconColor),
                      duration: KbMotion.overlayOf(context),
                      curve: KbMotion.curve,
                      builder: (context, color, _) => Icon(
                        widget.icon,
                        size: 16,
                        color: color ?? iconColor,
                      ),
                    ),
                    const SizedBox(width: 9),
                    Expanded(
                      child: TweenAnimationBuilder<Color?>(
                        tween: ColorTween(end: labelColor),
                        duration: KbMotion.overlayOf(context),
                        curve: KbMotion.curve,
                        builder: (context, color, _) => Text(
                          widget.label,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: kb.uiTextStyle(
                            fontSize: 13.5,
                            fontWeight: widget.selected
                                ? FontWeight.w600
                                : FontWeight.w400,
                            height: 1.25,
                            color: color ?? labelColor,
                          ),
                        ),
                      ),
                    ),
                    if (widget.trailing != null) ...<Widget>[
                      const SizedBox(width: 6),
                      widget.trailing!,
                    ],
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );

    if (widget.tooltip != null) {
      row = Tooltip(message: widget.tooltip!, child: row);
    }

    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 1.5),
      child: row,
    );
  }
}

/// Compact Native circular icon button with amber selected highlight, hover
/// transition, required accessible tooltip, and no Material ripple.
class WorkspaceIconButton extends StatefulWidget {
  const WorkspaceIconButton({
    super.key,
    required this.tooltip,
    required this.icon,
    required this.onPressed,
    this.selected = false,
    this.busy = false,
    this.size = 30,
    this.iconSize = 15,
    this.color,
  });

  final String tooltip;
  final IconData icon;
  final VoidCallback? onPressed;
  final bool selected;
  final bool busy;
  final double size;
  final double iconSize;
  final Color? color;

  @override
  State<WorkspaceIconButton> createState() => _WorkspaceIconButtonState();
}

class _WorkspaceIconButtonState extends State<WorkspaceIconButton> {
  bool _hovered = false;
  bool _pressed = false;
  bool _focused = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final enabled = widget.onPressed != null;
    final bg = widget.selected
        ? kb.well
        : (_hovered && enabled)
        ? kb.hover
        : Colors.transparent;
    final fg = !enabled
        ? kb.ink3
        : widget.selected
        ? kb.amber
        : widget.color ?? (_hovered ? kb.ink : kb.ink2);

    return Tooltip(
      message: widget.tooltip,
      child: Semantics(
        button: true,
        enabled: enabled,
        label: widget.tooltip,
        child: Focus(
          onFocusChange: (focused) => setState(() => _focused = focused),
          onKeyEvent: (node, event) {
            if (enabled &&
                event is KeyDownEvent &&
                (event.logicalKey == LogicalKeyboardKey.enter ||
                    event.logicalKey == LogicalKeyboardKey.space)) {
              widget.onPressed?.call();
              return KeyEventResult.handled;
            }
            return KeyEventResult.ignored;
          },
          child: MouseRegion(
            cursor: enabled
                ? SystemMouseCursors.click
                : SystemMouseCursors.basic,
            onEnter: (_) => setState(() => _hovered = true),
            onExit: (_) => setState(() {
              _hovered = false;
              _pressed = false;
            }),
            child: GestureDetector(
              behavior: HitTestBehavior.opaque,
              onTapDown: enabled
                  ? (_) => setState(() => _pressed = true)
                  : null,
              onTapUp: enabled ? (_) => setState(() => _pressed = false) : null,
              onTapCancel: enabled
                  ? () => setState(() => _pressed = false)
                  : null,
              onTap: widget.onPressed,
              child: AnimatedScale(
                scale: (_pressed && enabled && !KbMotion.isReduced(context))
                    ? 0.96
                    : 1.0,
                duration: KbMotion.pressOf(context),
                curve: KbMotion.curve,
                child: AnimatedOpacity(
                  opacity: (_pressed && enabled && !KbMotion.isReduced(context))
                      ? 0.72
                      : 1.0,
                  duration: KbMotion.pressOf(context),
                  curve: KbMotion.curve,
                  child: AnimatedContainer(
                    duration: KbMotion.overlayOf(context),
                    curve: KbMotion.curve,
                    width: widget.size,
                    height: widget.size,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(
                      color: bg,
                      borderRadius: kb.borderRadiusFull,
                      border: _focused
                          ? Border.all(color: kb.amber, width: 1.5)
                          : null,
                    ),
                    child: widget.busy
                        ? KbSpinner(color: fg)
                        : Icon(widget.icon, size: widget.iconSize, color: fg),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Hosts a right-hand contextual panel alongside [content]:
/// - On wide viewports (`>= narrowBreakpoint`), floats [panel] as a 26px
///   frosted [KbGlassPanel] beside [content] with an air gap (never blurring
///   over `EditorView`).
/// - On narrow viewports (`< narrowBreakpoint`), slides [panel] in from the
///   right with 28px left corners using WebView-safe [KbGlassPanel.reading]
///   (no [BackdropFilter]), [KbTokens.scrim], click-outside dismissal, and
///   Escape key dismissal.
///
/// Guardrail: [content] is never wrapped in Opacity/Scale/Clip animations so
/// embedded `WKWebView` / `AppKitView` / `AndroidViewSurface` hosts stay stable.
class WorkspaceContextPanelHost extends StatefulWidget {
  const WorkspaceContextPanelHost({
    super.key,
    required this.open,
    required this.content,
    required this.panel,
    required this.onDismiss,
    this.narrowBreakpoint = 760,
    this.wideWidth = 390,
    this.narrowWidth = 360,
    this.layout,
    this.divider,
    this.panelScope,
    this.dismissLabel,
  });

  final bool open;
  final Widget content;
  final Widget? panel;
  final VoidCallback onDismiss;
  final double narrowBreakpoint;
  final double wideWidth;
  final double narrowWidth;
  final ({bool docked, double width})? layout;
  final Widget? divider;
  final Object? panelScope;
  final String? dismissLabel;

  @override
  State<WorkspaceContextPanelHost> createState() =>
      _WorkspaceContextPanelHostState();
}

class _WorkspaceContextPanelHostState extends State<WorkspaceContextPanelHost> {
  static const double _dockedGap = 10.0;

  // Keeps an open context panel mounted when resizing across docked/drawer.
  final _panelSlotKey = GlobalKey();
  Widget? _exitingPanel;

  @override
  void didUpdateWidget(WorkspaceContextPanelHost oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.panelScope != oldWidget.panelScope || widget.open) {
      _exitingPanel = null;
    } else if (oldWidget.open) {
      _exitingPanel = oldWidget.panel;
    }
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final activePanel = widget.open ? widget.panel : _exitingPanel;
    final viewportWidth = MediaQuery.sizeOf(context).width;
    final docked =
        widget.layout?.docked ?? viewportWidth >= widget.narrowBreakpoint;
    final width =
        widget.layout?.width ??
        (docked
            ? (viewportWidth < 1040
                  ? (viewportWidth * 0.37).clamp(
                      widget.wideWidth.clamp(0.0, 300.0),
                      widget.wideWidth,
                    )
                  : widget.wideWidth)
            : widget.narrowWidth.clamp(
                0.0,
                (viewportWidth - 32).clamp(0.0, widget.narrowWidth),
              ));
    final modal = !docked && widget.open;
    final content = ExcludeSemantics(
      excluding: modal,
      child: ExcludeFocus(excluding: modal, child: widget.content),
    );
    final panelSlot = activePanel == null
        ? null
        : KeyedSubtree(key: _panelSlotKey, child: activePanel);
    final panel = panelSlot == null
        ? null
        : IgnorePointer(
            ignoring: !widget.open,
            child: ExcludeSemantics(
              excluding: !widget.open,
              child: ExcludeFocus(
                excluding: !widget.open,
                child: docked
                    // Docked beside content (never overlapping EditorView): floating 26px glass.
                    ? Padding(
                        padding: const EdgeInsets.fromLTRB(
                          0,
                          kWorkspaceFloatingMargin,
                          kWorkspaceFloatingMargin,
                          kWorkspaceFloatingMargin,
                        ),
                        child: KbGlassPanel(
                          material: KbGlassMaterial.glass,
                          radius: kb.radiusPanel,
                          child: panelSlot,
                        ),
                      )
                    : CallbackShortcuts(
                        bindings: {
                          const SingleActivator(LogicalKeyboardKey.escape):
                              widget.onDismiss,
                        },
                        child: FocusScope(
                          autofocus: modal,
                          child: Focus(
                            autofocus: modal,
                            // Slide-over drawer may overlay EditorView: WebView-safe readingSurface.
                            child: KbGlassPanel.reading(
                              key: const ValueKey('context-panel-drawer'),
                              borderRadius: BorderRadius.horizontal(
                                left: Radius.circular(kb.radiusHeroPanel),
                              ),
                              shadows: kb.shadowOverlay,
                              child: SafeArea(top: false, child: panelSlot),
                            ),
                          ),
                        ),
                      ),
              ),
            ),
          );
    final dockedTotalWidth = width + kWorkspaceFloatingMargin;
    return KbPanelTransition(
      open: widget.open,
      child: content,
      onHidden: () {
        if (mounted && !widget.open && _exitingPanel != null) {
          setState(() => _exitingPanel = null);
        }
      },
      builder: (context, progress, main) {
        final showPanel = panel != null && (widget.open || progress > 0);
        final visibleWidth =
            progress * (docked ? dockedTotalWidth + _dockedGap : width);
        return Stack(
          fit: StackFit.expand,
          children: [
            Positioned.fill(
              right: docked && showPanel ? visibleWidth : 0,
              child: main!,
            ),
            if (showPanel) ...[
              if (!docked)
                Positioned.fill(
                  child: IgnorePointer(
                    ignoring: !widget.open,
                    child: ModalBarrier(
                      key: const ValueKey('context-panel-scrim'),
                      color: kb.scrim.withValues(alpha: kb.scrim.a * progress),
                      onDismiss: widget.onDismiss,
                      semanticsLabel:
                          widget.dismissLabel ??
                          MaterialLocalizations.of(context)
                              .modalBarrierDismissLabel,
                    ),
                  ),
                ),
              Positioned(
                top: 0,
                bottom: 0,
                right: docked
                    ? visibleWidth - dockedTotalWidth - _dockedGap
                    : visibleWidth - width,
                width: docked ? dockedTotalWidth : width,
                child: panel,
              ),
              if (docked && widget.open && widget.divider != null)
                Positioned(
                  top: kWorkspaceFloatingMargin,
                  bottom: kWorkspaceFloatingMargin,
                  right: visibleWidth - _dockedGap,
                  width: _dockedGap,
                  child: widget.divider!,
                ),
            ],
          ],
        );
      },
    );
  }
}
