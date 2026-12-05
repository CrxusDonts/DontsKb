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

/// SharedPreferences key used to persist the user's preferred sidebar width.
const String kWorkspaceSidebarWidthPreferenceKey = 'workspace.sidebarWidth';

/// Shared Light Editorial Paper workspace layout frame that combines:
/// - A user-resizable fixed-pixel sidebar (`[minWidth..maxWidth]`, default
///   [kWorkspaceSidebarDefaultWidth]) powered by [MultiSplitView] and persisted
///   via [SharedPreferencesAsync].
/// - A seamless transition from [KbTokens.sidebar] into [KbTokens.paper] that
///   reveals a subtle resize handle only on hover or drag.
/// - A clean collapsed state (`hidden == true`) with no vertical strip: the
///   main [content] takes the full width while a floating top-left expand
///   button (`MacTrafficLightSpacer` + tooltip `'展开侧栏'`) floats in the
///   46px macOS titlebar strip.
///
/// Guardrail: [content] is never wrapped in opacity, scale, or dynamic clip
/// animations so embedded `WKWebView` / `AppKitView` hosts remain flicker-free.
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

  /// Optional left sidebar widget. When `null` (for example, while a child
  /// route temporarily renders its own inner sidebar) or when [hidden] is
  /// `true`, only [content] is shown.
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

/// Renders a Warm Editorial menu trigger for opening the slide-over sidebar
/// drawer on compact mobile viewports; returns [SizedBox.shrink] on wide layouts.
class WorkspaceMobileDrawerButton extends StatelessWidget {
  const WorkspaceMobileDrawerButton({super.key});

  @override
  Widget build(BuildContext context) {
    final drawer = WorkspaceMobileDrawerScope.maybeOf(context);
    if (drawer == null || !drawer.isCompact || !drawer.hasDrawer) {
      return const SizedBox.shrink();
    }
    return Padding(
      padding: const EdgeInsets.only(right: 6),
      child: WorkspaceIconButton(
        key: const ValueKey('mobile-drawer-open-button'),
        tooltip: '打开导航栏',
        icon: LucideIcons.menu,
        size: 30,
        iconSize: 16,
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

  @override
  void initState() {
    super.initState();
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
          size: _sidebarWidth,
          min: widget.minWidth,
          max: widget.maxWidth,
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
      _splitController.areas.first.size = clamped;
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
    final current = _splitController.areas.first.size;
    if (current == null || !current.isFinite) return;
    _userDragged = true;
    final clamped = current.clamp(widget.minWidth, widget.maxWidth).toDouble();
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
                        child: DecoratedBox(
                          key: const ValueKey('mobile-sidebar-drawer'),
                          decoration: BoxDecoration(
                            color: kb.sidebar,
                            boxShadow: kb.shadowOverlay,
                          ),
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
    final maxSidebarForHinge = hinge != null && hinge.left >= widget.minWidth
        ? (hinge.left - 1).clamp(widget.minWidth, widget.maxWidth)
        : widget.maxWidth;
    if ((_splitController.areas.first.size ?? _sidebarWidth) >
        maxSidebarForHinge) {
      _splitController.areas.first.size = maxSidebarForHinge;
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
              final width = _splitController.areas.first.size ?? _sidebarWidth;
              return Stack(
                clipBehavior: Clip.none,
                children: [
                  Positioned(
                    top: 0,
                    bottom: 0,
                    left: (progress - 1) * (width + 1),
                    right: 0,
                    child: MultiSplitViewTheme(
                      data: MultiSplitViewThemeData(
                        dividerThickness: 1,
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
                            ) => AnimatedContainer(
                              duration: KbMotion.fastOf(context),
                              curve: KbMotion.curve,
                              color: dragging
                                  ? kb.primary
                                  : highlighted
                                  ? kb.lineStrong
                                  : Colors.transparent,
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
                                  child: ColoredBox(
                                    color: kb.sidebar,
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

class _CollapsedSidebarExpandControl extends StatelessWidget {
  const _CollapsedSidebarExpandControl({
    required this.onExpand,
    this.chromeController,
  });

  final VoidCallback onExpand;
  final WindowChromeController? chromeController;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Padding(
      padding: const EdgeInsets.only(left: 10, right: 8),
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
          Container(
            decoration: BoxDecoration(
              color: kb.surface,
              borderRadius: kb.borderRadiusMenuItem,
              boxShadow: kb.shadowCard,
            ),
            child: WorkspaceIconButton(
              key: const ValueKey('sidebar-expand-button'),
              tooltip: '展开侧栏',
              icon: LucideIcons.panelLeftOpen,
              size: 28,
              iconSize: 15,
              onPressed: onExpand,
            ),
          ),
        ],
      ),
    );
  }
}

/// Warm Editorial sidebar navigation row with 6px radius, 110ms hover transition,
/// subtle elevated active pill, keyboard focus ring, and zero Material ripple.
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
    final background = widget.selected
        ? kb.subtle
        : _pressed || _hovered
        ? kb.hover
        : Colors.transparent;
    final iconColor = widget.selected || _hovered ? kb.fg : kb.fgMuted;
    final labelColor = widget.selected || _hovered ? kb.fg : kb.fgMuted;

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
            child: AnimatedContainer(
              duration: KbMotion.fastOf(context),
              curve: KbMotion.curve,
              height: 32,
              padding: const EdgeInsets.symmetric(horizontal: 10),
              decoration: BoxDecoration(
                color: background,
                borderRadius: kb.borderRadiusMenuItem,
                border: _focused
                    ? Border.all(color: kb.primary, width: 1.5)
                    : null,
              ),
              child: Row(
                children: <Widget>[
                  Icon(widget.icon, size: 15, color: iconColor),
                  const SizedBox(width: 9),
                  Expanded(
                    child: Text(
                      widget.label,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: kb.uiTextStyle(
                        fontSize: 13,
                        fontWeight: widget.selected
                            ? FontWeight.w500
                            : FontWeight.w400,
                        height: 1.25,
                        color: labelColor,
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
    );

    if (widget.tooltip != null) {
      row = Tooltip(message: widget.tooltip!, child: row);
    }

    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 1),
      child: row,
    );
  }
}

/// Compact Warm Editorial icon button with 6px radius, 110ms hover transition,
/// required accessible tooltip, and no Material ripple.
class WorkspaceIconButton extends StatefulWidget {
  const WorkspaceIconButton({
    super.key,
    required this.tooltip,
    required this.icon,
    required this.onPressed,
    this.selected = false,
    this.busy = false,
    this.size = 28,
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
  bool _focused = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final enabled = widget.onPressed != null;
    final bg = widget.selected
        ? kb.subtle
        : (_hovered && enabled)
        ? kb.hover
        : Colors.transparent;
    final fg = !enabled
        ? kb.fgFaint
        : widget.selected
        ? kb.fg
        : widget.color ?? (_hovered ? kb.fg : kb.fgMuted);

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
            onExit: (_) => setState(() => _hovered = false),
            child: GestureDetector(
              behavior: HitTestBehavior.opaque,
              onTap: widget.onPressed,
              child: AnimatedContainer(
                duration: KbMotion.fastOf(context),
                curve: KbMotion.curve,
                width: widget.size,
                height: widget.size,
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: bg,
                  borderRadius: kb.borderRadiusMenuItem,
                  border: _focused
                      ? Border.all(color: kb.primary, width: 1.5)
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
    );
  }
}

/// Hosts a right-hand contextual panel alongside [content]:
/// - On wide viewports (`>= narrowBreakpoint`), displays [content] and [panel]
///   side-by-side separated by a crisp 1px [KbTokens.line] divider.
/// - On narrow viewports (`< narrowBreakpoint`), overlays [panel] as a smooth
///   slide-over drawer using [KbMotion.panelOf] (`220ms`, instant under reduced
///   motion) with a [KbTokens.scrim] backdrop, click-outside dismissal, and
///   Escape key dismissal.
///
/// Guardrail: [content] is never wrapped in Opacity/Scale/Clip animations so
/// embedded `WKWebView` / `AppKitView` hosts stay stable.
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
    final panel = activePanel == null
        ? null
        : IgnorePointer(
            ignoring: !widget.open,
            child: ExcludeSemantics(
              excluding: !widget.open,
              child: ExcludeFocus(
                excluding: !widget.open,
                child: docked
                    ? ColoredBox(color: kb.panel, child: activePanel)
                    : CallbackShortcuts(
                        bindings: {
                          const SingleActivator(LogicalKeyboardKey.escape):
                              widget.onDismiss,
                        },
                        child: FocusScope(
                          autofocus: modal,
                          child: Focus(
                            autofocus: modal,
                            child: DecoratedBox(
                              key: const ValueKey('context-panel-drawer'),
                              decoration: BoxDecoration(
                                color: kb.panel,
                                boxShadow: kb.shadowOverlay,
                              ),
                              child: SafeArea(top: false, child: activePanel),
                            ),
                          ),
                        ),
                      ),
              ),
            ),
          );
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
        final visibleWidth = progress * (width + (docked ? 1 : 0));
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
                right: visibleWidth - width - (docked ? 1 : 0),
                width: width,
                child: panel,
              ),
              if (docked)
                Positioned(
                  top: 0,
                  bottom: 0,
                  right: visibleWidth - 1,
                  width: 1,
                  child: ColoredBox(color: kb.line),
                ),
              if (docked && widget.open && widget.divider != null)
                Positioned(
                  top: 0,
                  bottom: 0,
                  right: visibleWidth - 4,
                  width: 8,
                  child: widget.divider!,
                ),
            ],
          ],
        );
      },
    );
  }
}
