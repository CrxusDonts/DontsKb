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

/// Default width (in logical pixels) of the workspace sidebar.
const double kWorkspaceSidebarDefaultWidth = 248.0;

/// Minimum user-resizable width of the workspace sidebar.
const double kWorkspaceSidebarMinWidth = 200.0;

/// Maximum user-resizable width of the workspace sidebar.
const double kWorkspaceSidebarMaxWidth = 340.0;

/// SharedPreferences key used to persist the user's preferred sidebar width.
const String kWorkspaceSidebarWidthPreferenceKey = 'workspace.sidebarWidth';

/// Shared Warm Editorial workspace layout frame that combines:
/// - A user-resizable fixed-pixel sidebar (`[minWidth..maxWidth]`, default
///   [kWorkspaceSidebarDefaultWidth]) powered by [MultiSplitView] and persisted
///   via [SharedPreferencesAsync].
/// - A 1px [KbTokens.line] hairline divider with an expanded drag buffer that
///   highlights on hover/drag.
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

class _WorkspaceSidebarFrameState extends State<WorkspaceSidebarFrame> {
  static const _sidebarAreaId = 'workspace-sidebar';
  static const _contentAreaId = 'workspace-content';

  late final SharedPreferencesAsync _preferences =
      widget.preferences ?? SharedPreferencesAsync();
  late final MultiSplitViewController _splitController;
  late ValueNotifier<double> _sharedWidth;
  late double _sidebarWidth;
  bool _userDragged = false;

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

  Widget _buildContentSlot({required bool providesExpandHost}) {
    final collapsed =
        widget.hidden || WorkspaceSidebarChromeScope.isCollapsedOf(context);
    final content = WorkspaceSidebarChromeScope(
      isCollapsed: collapsed,
      child: KeyedSubtree(key: widget.contentKey, child: widget.content),
    );
    if (!providesExpandHost) return content;
    return _WorkspaceShellExpandHost(
      handlesCollapsedExpand: true,
      child: content,
    );
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final showSidebar = !widget.hidden && widget.sidebar != null;
    final ancestorHandlesExpand = _WorkspaceShellExpandHost.of(context);
    final handlesExpandHere =
        !ancestorHandlesExpand && widget.onExpandSidebar != null;

    if (showSidebar) {
      return MultiSplitViewTheme(
        data: MultiSplitViewThemeData(
          dividerThickness: 1,
          dividerHandleBuffer: 4,
        ),
        child: MultiSplitView(
          controller: _splitController,
          antiAliasingWorkaround: true,
          onDividerDragUpdate: (_) => _syncWidthFromController(persist: false),
          onDividerDragEnd: (_) => _syncWidthFromController(persist: true),
          dividerBuilder:
              (axis, index, resizable, dragging, highlighted, themeData) =>
                  AnimatedContainer(
                    duration: KbMotion.fastOf(context),
                    curve: KbMotion.curve,
                    color: dragging
                        ? kb.primary
                        : highlighted
                        ? kb.lineStrong
                        : kb.line,
                  ),
          builder: (context, area) {
            if (area.id == _sidebarAreaId) {
              return ColoredBox(color: kb.sidebar, child: widget.sidebar!);
            }
            return _buildContentSlot(providesExpandHost: handlesExpandHere);
          },
        ),
      );
    }

    if (widget.hidden && handlesExpandHere) {
      return Stack(
        fit: StackFit.expand,
        children: <Widget>[
          _buildContentSlot(providesExpandHost: true),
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
    }

    return _buildContentSlot(providesExpandHost: handlesExpandHere);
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
              border: Border.all(color: kb.line),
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
        ? kb.tint.withValues(alpha: 0.65)
        : _pressed || _hovered
        ? kb.hover
        : Colors.transparent;
    final iconColor = widget.selected
        ? kb.primary
        : _hovered
        ? kb.fg
        : kb.fgMuted;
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
              padding: const EdgeInsets.only(right: 10),
              decoration: BoxDecoration(
                color: background,
                borderRadius: kb.borderRadiusMenuItem,
                border: _focused
                    ? Border.all(color: kb.primary, width: 1.5)
                    : Border.all(color: Colors.transparent),
              ),
              child: Row(
                children: <Widget>[
                  AnimatedContainer(
                    duration: KbMotion.fastOf(context),
                    curve: KbMotion.curve,
                    width: 2,
                    height: widget.selected ? 18 : 0,
                    margin: const EdgeInsets.only(right: 8),
                    decoration: BoxDecoration(
                      color: widget.selected ? kb.primary : Colors.transparent,
                      borderRadius: BorderRadius.circular(999),
                    ),
                  ),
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
    this.size = 28,
    this.iconSize = 15,
    this.color,
  });

  final String tooltip;
  final IconData icon;
  final VoidCallback? onPressed;
  final bool selected;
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
        ? kb.tint
        : (_hovered && enabled)
        ? kb.hover
        : Colors.transparent;
    final fg = !enabled
        ? kb.fgFaint
        : widget.selected
        ? kb.tintFg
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
                child: Icon(widget.icon, size: widget.iconSize, color: fg),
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
  });

  final bool open;
  final Widget content;
  final Widget? panel;
  final VoidCallback onDismiss;
  final double narrowBreakpoint;
  final double wideWidth;
  final double narrowWidth;

  @override
  State<WorkspaceContextPanelHost> createState() =>
      _WorkspaceContextPanelHostState();
}

class _WorkspaceContextPanelHostState extends State<WorkspaceContextPanelHost>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller = AnimationController(
    vsync: this,
    value: widget.open ? 1.0 : 0.0,
  );
  late final CurvedAnimation _curve = CurvedAnimation(
    parent: _controller,
    curve: KbMotion.curve,
    reverseCurve: KbMotion.curve,
  );
  Widget? _cachedPanel;

  @override
  void initState() {
    super.initState();
    _cachedPanel = widget.panel;
    _controller.addStatusListener(_handleStatus);
  }

  void _handleStatus(AnimationStatus status) {
    if (status == AnimationStatus.dismissed && !widget.open && mounted) {
      setState(() => _cachedPanel = null);
    }
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final duration = KbMotion.panelOf(context);
    _controller.duration = duration;
    _controller.reverseDuration = duration;
  }

  @override
  void didUpdateWidget(covariant WorkspaceContextPanelHost oldWidget) {
    super.didUpdateWidget(oldWidget);
    final duration = KbMotion.panelOf(context);
    _controller.duration = duration;
    _controller.reverseDuration = duration;

    if (widget.panel != null) {
      _cachedPanel = widget.panel;
    }

    if (widget.open && !oldWidget.open) {
      if (duration == Duration.zero) {
        _controller.value = 1.0;
      } else {
        unawaited(_controller.forward());
      }
    } else if (!widget.open && oldWidget.open) {
      if (duration == Duration.zero) {
        _controller.value = 0.0;
        _cachedPanel = null;
      } else {
        unawaited(_controller.reverse());
      }
    }
  }

  @override
  void dispose() {
    _controller.removeStatusListener(_handleStatus);
    _curve.dispose();
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final activePanel = widget.open ? widget.panel : _cachedPanel;
    final viewportWidth = MediaQuery.sizeOf(context).width;
    final narrow = viewportWidth < widget.narrowBreakpoint;

    if (!narrow) {
      final dockedWidth = viewportWidth < 1040
          ? (viewportWidth * 0.37).clamp(300.0, widget.wideWidth)
          : widget.wideWidth;
      return Row(
        children: <Widget>[
          Expanded(child: widget.content),
          if (widget.open && widget.panel != null) ...<Widget>[
            Container(width: 1, color: kb.line),
            SizedBox(
              width: dockedWidth,
              child: ColoredBox(color: kb.panel, child: widget.panel!),
            ),
          ],
        ],
      );
    }

    final showOverlay =
        activePanel != null &&
        (widget.open || _controller.status != AnimationStatus.dismissed);
    final drawerWidth = widget.narrowWidth.clamp(
      280.0,
      (viewportWidth - 32.0).clamp(280.0, widget.narrowWidth),
    );

    return Stack(
      fit: StackFit.expand,
      children: <Widget>[
        widget.content,
        if (showOverlay) ...<Widget>[
          Positioned.fill(
            child: FadeTransition(
              opacity: _curve,
              child: IgnorePointer(
                ignoring: !widget.open,
                child: GestureDetector(
                  key: const ValueKey('context-panel-scrim'),
                  behavior: HitTestBehavior.opaque,
                  onTap: widget.onDismiss,
                  child: ColoredBox(color: kb.scrim),
                ),
              ),
            ),
          ),
          Positioned(
            top: 0,
            bottom: 0,
            right: 0,
            width: drawerWidth,
            child: SlideTransition(
              position: Tween<Offset>(
                begin: const Offset(1, 0),
                end: Offset.zero,
              ).animate(_curve),
              child: CallbackShortcuts(
                bindings: <ShortcutActivator, VoidCallback>{
                  const SingleActivator(LogicalKeyboardKey.escape):
                      widget.onDismiss,
                },
                child: FocusScope(
                  autofocus: widget.open,
                  child: Focus(
                    autofocus: widget.open,
                    child: DecoratedBox(
                      key: const ValueKey('context-panel-drawer'),
                      decoration: BoxDecoration(
                        color: kb.panel,
                        border: Border(left: BorderSide(color: kb.line)),
                        boxShadow: kb.shadowOverlay,
                      ),
                      child: activePanel,
                    ),
                  ),
                ),
              ),
            ),
          ),
        ],
      ],
    );
  }
}
