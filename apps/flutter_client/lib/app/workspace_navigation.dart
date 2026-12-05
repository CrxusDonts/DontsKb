import 'dart:io';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/scheduler.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../platform/window_chrome.dart';
import '../ui/core/ui_core.dart';
import 'responsive_layout.dart';
import 'workspace_shell.dart';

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

class WorkspaceSidebarHeader extends StatelessWidget {
  const WorkspaceSidebarHeader({
    super.key,
    required this.path,
    required this.onToggle,
    required this.onSearch,
    required this.onNavigate,
    this.homeSelected,
    this.captureCount = 0,
  });

  final String path;
  final VoidCallback onToggle;
  final VoidCallback onSearch;
  final ValueChanged<String> onNavigate;
  final bool? homeSelected;
  final int captureCount;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        SizedBox(
          height: kMacTitlebarHeight,
          child: Padding(
            padding: const EdgeInsets.only(left: 14, right: 10),
            child: Row(
              children: <Widget>[
                Expanded(
                  child: WindowDragArea(
                    child: SizedBox(
                      height: kMacTitlebarHeight,
                      child: Row(
                        children: <Widget>[
                          Icon(LucideIcons.bookOpen, size: 18, color: kb.amber),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Text(
                              'DontsKb',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: kb.uiTextStyle(
                                fontSize: 15.5,
                                fontWeight: FontWeight.w700,
                                height: 1.2,
                                color: kb.ink,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
                WorkspaceIconButton(
                  key: const ValueKey('sidebar-collapse-button'),
                  tooltip:
                      WorkspaceMobileDrawerScope.maybeOf(context)?.isCompact ==
                          true
                      ? '关闭导航栏'
                      : '折叠侧栏',
                  icon: LucideIcons.panelLeftClose,
                  size: 30,
                  iconSize: 15,
                  onPressed: () {
                    final drawer = WorkspaceMobileDrawerScope.maybeOf(context);
                    if (drawer != null && drawer.isCompact) {
                      drawer.closeDrawer();
                    } else {
                      onToggle();
                    }
                  },
                ),
              ],
            ),
          ),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(10, 4, 10, 0),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              _SidebarSearchButton(
                onTap: () {
                  WorkspaceMobileDrawerScope.maybeOf(context)?.closeDrawer();
                  onSearch();
                },
              ),
              const SizedBox(height: 10),
              for (final (route, label, icon, keyName)
                  in workspacePrimarySections)
                WorkspaceNavItem(
                  key: ValueKey(keyName),
                  label: label,
                  icon: icon,
                  selected: route == '/documents'
                      ? (homeSelected ?? path == '/documents')
                      : path == route,
                  trailing: route == '/captures' && captureCount > 0
                      ? _SidebarCountBadge(
                          key: const ValueKey('nav-captures-count-badge'),
                          count: captureCount,
                          selected: path == route,
                        )
                      : null,
                  onTap: () {
                    WorkspaceMobileDrawerScope.maybeOf(context)?.closeDrawer();
                    onNavigate(route);
                  },
                ),
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 8),
                child: Container(height: 0.5, color: kb.hairline),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

class WorkspaceSidebarFooter extends StatefulWidget {
  const WorkspaceSidebarFooter({
    super.key,
    required this.path,
    required this.username,
    required this.onNavigate,
    required this.onQuickCapture,
    required this.onAccountAction,
    this.themePreference = 'system',
    this.onToggleTheme,
  });

  final String path;
  final String username;
  final ValueChanged<String> onNavigate;
  final VoidCallback onQuickCapture;
  final ValueChanged<WorkspaceAccountAction> onAccountAction;
  final String themePreference;
  final VoidCallback? onToggleTheme;

  @override
  State<WorkspaceSidebarFooter> createState() => _WorkspaceSidebarFooterState();
}

class _WorkspaceSidebarFooterState extends State<WorkspaceSidebarFooter> {
  final _accountPopover = ShadPopoverController();

  @override
  void dispose() {
    _accountPopover.dispose();
    super.dispose();
  }

  (IconData, String) _themeButtonMeta() => switch (widget.themePreference) {
    'light' => (LucideIcons.sun, '主题：浅色'),
    'dark' => (LucideIcons.moon, '主题：深色'),
    _ => (LucideIcons.monitor, '主题：跟随系统'),
  };

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final (themeIcon, themeTooltip) = _themeButtonMeta();
    return Padding(
      padding: const EdgeInsets.fromLTRB(10, 6, 10, 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Container(height: 0.5, color: kb.hairline),
          const SizedBox(height: 6),
          WorkspaceNavItem(
            key: const ValueKey('nav-blog'),
            label: '博客管理',
            icon: LucideIcons.globe,
            selected: widget.path == '/blog',
            onTap: () {
              WorkspaceMobileDrawerScope.maybeOf(context)?.closeDrawer();
              widget.onNavigate('/blog');
            },
          ),
          WorkspaceNavItem(
            key: const ValueKey('nav-settings'),
            label: '设置',
            icon: LucideIcons.settings,
            selected: widget.path == '/settings',
            onTap: () {
              WorkspaceMobileDrawerScope.maybeOf(context)?.closeDrawer();
              widget.onNavigate('/settings');
            },
          ),
          const SizedBox(height: 4),
          Row(
            children: <Widget>[
              Expanded(
                child: ShadPopover(
                  controller: _accountPopover,
                  effects: KbMotion.overlayInEffects(context),
                  reverseDuration: KbMotion.overlayOf(context),
                  padding: const EdgeInsets.all(6),
                  popover: (_) => SizedBox(
                    width: 188,
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: <Widget>[
                        _AccountPopoverOption(
                          icon: LucideIcons.settings,
                          label: '设置',
                          onTap: () {
                            _accountPopover.hide();
                            WorkspaceMobileDrawerScope.maybeOf(context)
                                ?.closeDrawer();
                            widget.onAccountAction(
                              WorkspaceAccountAction.settings,
                            );
                          },
                        ),
                        _AccountPopoverOption(
                          icon: LucideIcons.trash2,
                          label: '回收站',
                          onTap: () {
                            _accountPopover.hide();
                            WorkspaceMobileDrawerScope.maybeOf(context)
                                ?.closeDrawer();
                            widget.onAccountAction(
                              WorkspaceAccountAction.trash,
                            );
                          },
                        ),
                        if (!isCompactViewport(context) && !Platform.isAndroid)
                          _AccountPopoverOption(
                            icon: LucideIcons.keyboard,
                            label: '键盘快捷键',
                            onTap: () {
                              _accountPopover.hide();
                              WorkspaceMobileDrawerScope.maybeOf(context)
                                  ?.closeDrawer();
                              widget.onAccountAction(
                                WorkspaceAccountAction.shortcuts,
                              );
                            },
                          ),
                        Padding(
                          padding: const EdgeInsets.symmetric(vertical: 4),
                          child: Divider(
                            height: 0.5,
                            thickness: 0.5,
                            color: kb.hairline,
                          ),
                        ),
                        _AccountPopoverOption(
                          icon: LucideIcons.logOut,
                          label: '退出登录',
                          destructive: true,
                          onTap: () {
                            _accountPopover.hide();
                            WorkspaceMobileDrawerScope.maybeOf(context)
                                ?.closeDrawer();
                            widget.onAccountAction(
                              WorkspaceAccountAction.logout,
                            );
                          },
                        ),
                      ],
                    ),
                  ),
                  child: Tooltip(
                    message: '账户',
                    child: _AccountMenuTrigger(
                      key: const ValueKey('sidebar-account-menu'),
                      username: widget.username,
                      onTap: _accountPopover.toggle,
                    ),
                  ),
                ),
              ),
              if (widget.onToggleTheme case final toggleTheme?) ...<Widget>[
                const SizedBox(width: 2),
                WorkspaceIconButton(
                  key: const ValueKey('sidebar-theme-toggle-button'),
                  tooltip: themeTooltip,
                  icon: themeIcon,
                  size: 32,
                  iconSize: 15,
                  onPressed: toggleTheme,
                ),
              ],
              const SizedBox(width: 2),
              WorkspaceIconButton(
                key: const ValueKey('sidebar-quick-capture-button'),
                tooltip: '快速收集',
                icon: LucideIcons.plus,
                size: 32,
                iconSize: 15,
                onPressed: () {
                  WorkspaceMobileDrawerScope.maybeOf(context)?.closeDrawer();
                  widget.onQuickCapture();
                },
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _SidebarCountBadge extends StatelessWidget {
  const _SidebarCountBadge({
    super.key,
    required this.count,
    required this.selected,
  });

  final int count;
  final bool selected;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Text(
      count > 99 ? '99+' : '$count',
      style: kb.tabularTextStyle(
        fontSize: 12,
        fontWeight: selected ? FontWeight.w600 : FontWeight.w400,
        height: 1.15,
        color: selected ? kb.ink : kb.ink2,
      ),
    );
  }
}

class _SidebarSearchButton extends StatefulWidget {
  const _SidebarSearchButton({required this.onTap});

  final VoidCallback onTap;

  @override
  State<_SidebarSearchButton> createState() => _SidebarSearchButtonState();
}

class _SidebarSearchButtonState extends State<_SidebarSearchButton> {
  bool _hovered = false;
  bool _focused = false;
  bool _pressed = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final reduced = KbMotion.isReduced(context);
    return Semantics(
      button: true,
      label: '搜索或执行命令',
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
            key: const ValueKey('sidebar-search-button'),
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
                  color: _hovered
                      ? Color.alphaBlend(kb.hover, kb.well)
                      : kb.well,
                  borderRadius: kb.borderRadiusFull,
                  border: _focused
                      ? Border.all(color: kb.amber, width: 1.5)
                      : null,
                ),
                child: Row(
                  children: <Widget>[
                    Icon(LucideIcons.search, size: 14, color: kb.ink2),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        '搜索或执行命令',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: kb.uiTextStyle(
                          fontSize: 12.5,
                          color: kb.ink2,
                          height: 1.2,
                        ),
                      ),
                    ),
                    if (!isCompactViewport(context) &&
                        !Platform.isAndroid) ...<Widget>[
                      const SizedBox(width: 6),
                      const KbKbd('⌘K', fontSize: 10.5),
                    ],
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _AccountMenuTrigger extends StatefulWidget {
  const _AccountMenuTrigger({
    super.key,
    required this.username,
    required this.onTap,
  });

  final String username;
  final VoidCallback onTap;

  @override
  State<_AccountMenuTrigger> createState() => _AccountMenuTriggerState();
}

class _AccountMenuTriggerState extends State<_AccountMenuTrigger> {
  bool _hovered = false;
  bool _focused = false;
  bool _pressed = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final reduced = KbMotion.isReduced(context);
    return Semantics(
      button: true,
      label: '账户',
      child: Focus(
        onFocusChange: (focused) => setState(() => _focused = focused),
        onKeyEvent: (_, event) {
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
                padding: const EdgeInsets.symmetric(horizontal: 9),
                decoration: BoxDecoration(
                  color: _hovered || _pressed ? kb.hover : Colors.transparent,
                  borderRadius: kb.borderRadiusFull,
                  border: _focused
                      ? Border.all(color: kb.amber, width: 1.5)
                      : null,
                ),
                child: Row(
                  children: <Widget>[
                    Container(
                      width: 22,
                      height: 22,
                      decoration: BoxDecoration(
                        color: kb.well,
                        shape: BoxShape.circle,
                      ),
                      alignment: Alignment.center,
                      child: Icon(LucideIcons.user, size: 12, color: kb.ink2),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        widget.username,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: kb.uiTextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w500,
                          color: kb.ink,
                        ),
                      ),
                    ),
                    Icon(LucideIcons.chevronsUpDown, size: 13, color: kb.ink3),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Iconic Native floating mobile bottom bar (`DESIGN.md` §4):
/// - Left: 62px floating frosted-glass capsule (`首页 / 收集箱 / Agent`) with
///   inset `well` active pill and amber selected icon + 10px/w600 label.
/// - Right (10px gap): detached 62px floating glass circle (Search by default,
///   or custom [trailingAction] such as Glow `+` on `/captures`).
class WorkspaceMobileBottomNav extends StatelessWidget {
  const WorkspaceMobileBottomNav({
    super.key,
    required this.currentPath,
    required this.onSelect,
    required this.onSearch,
    this.captureCount = 0,
    this.agentHasAttention = false,
    this.trailingAction,
    this.enableBlur = true,
    this.showBottomScrim = false,
  });

  final String currentPath;
  final ValueChanged<String> onSelect;
  final VoidCallback onSearch;
  final int captureCount;
  final bool agentHasAttention;
  final WorkspaceMobileTrailingAction? trailingAction;
  final bool enableBlur;
  final bool showBottomScrim;

  static const _destinations = <(String, String, IconData, String)>[
    ('/documents', '首页', LucideIcons.house, 'mobile-nav-documents'),
    ('/captures', '收集箱', LucideIcons.inbox, 'mobile-nav-captures'),
    ('/agent', 'Agent', LucideIcons.sparkles, 'mobile-nav-agent'),
  ];

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final trailing = trailingAction;

    final barRow = SafeArea(
      top: false,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(20, 8, 20, 16),
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 390),
            child: Row(
              children: <Widget>[
                Expanded(
                  child: KbGlassCapsule(
                    key: const ValueKey('mobile-nav-capsule'),
                    material: KbGlassMaterial.chrome,
                    height: kWorkspaceMobileBottomNavHeight,
                    padding: const EdgeInsets.all(4),
                    enableBlur: enableBlur,
                    child: KbSlidingTrack(
                      selectedIndex: _destinations.indexWhere(
                        (d) => d.$1 == currentPath,
                      ),
                      expand: true,
                      duration: KbMotion.navPill,
                      curve: KbMotion.easeOut,
                      thumb: DecoratedBox(
                        key: const ValueKey('mobile-nav-active-pill'),
                        decoration: BoxDecoration(
                          color: kb.well,
                          borderRadius: kb.borderRadiusFull,
                        ),
                      ),
                      children: <Widget>[
                        for (final (route, label, icon, keyName)
                            in _destinations)
                          _FloatingMobileTab(
                            key: ValueKey(keyName),
                            label: label,
                            icon: icon,
                            selected: currentPath == route,
                            showDot:
                                (route == '/captures' && captureCount > 0) ||
                                (route == '/agent' && agentHasAttention),
                            onTap: () => onSelect(route),
                          ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                if (trailing != null)
                  KbGlassCircleButton(
                    key: trailing.key,
                    tooltip: trailing.tooltip,
                    semanticLabel: trailing.semanticLabel ?? trailing.tooltip,
                    icon: trailing.icon,
                    size: kWorkspaceMobileBottomNavHeight,
                    iconSize: 24,
                    glow: trailing.glow,
                    enableBlur: enableBlur,
                    onPressed: trailing.onPressed,
                  )
                else
                  KbGlassCircleButton(
                    key: const ValueKey('mobile-nav-search'),
                    tooltip: '搜索',
                    semanticLabel: '搜索',
                    icon: LucideIcons.search,
                    size: kWorkspaceMobileBottomNavHeight,
                    iconSize: 22,
                    enableBlur: enableBlur,
                    onPressed: onSearch,
                  ),
              ],
            ),
          ),
        ),
      ),
    );

    if (!showBottomScrim) return barRow;

    return Stack(
      alignment: Alignment.bottomCenter,
      children: <Widget>[
        Positioned(
          left: 0,
          right: 0,
          bottom: 0,
          height: 112,
          child: IgnorePointer(
            child: DecoratedBox(
              decoration: BoxDecoration(
                gradient: LinearGradient(
                  begin: Alignment.bottomCenter,
                  end: Alignment.topCenter,
                  colors: <Color>[
                    kb.canvas.withValues(alpha: 0.85),
                    kb.canvas.withValues(alpha: 0.35),
                    kb.canvas.withValues(alpha: 0),
                  ],
                  stops: const <double>[0.0, 0.55, 1.0],
                ),
              ),
            ),
          ),
        ),
        barRow,
      ],
    );
  }
}

class _FloatingMobileTab extends StatefulWidget {
  const _FloatingMobileTab({
    super.key,
    required this.label,
    required this.icon,
    required this.selected,
    required this.showDot,
    required this.onTap,
  });

  final String label;
  final IconData icon;
  final bool selected;
  final bool showDot;
  final VoidCallback onTap;

  @override
  State<_FloatingMobileTab> createState() => _FloatingMobileTabState();
}

class _FloatingMobileTabState extends State<_FloatingMobileTab> {
  bool _pressed = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final fg = widget.selected ? kb.amber : kb.ink;
    final reduced = KbMotion.isReduced(context);

    final pill = TweenAnimationBuilder<Color?>(
      tween: ColorTween(end: fg),
      duration: KbMotion.navPillOf(context),
      curve: KbMotion.easeOut,
      builder: (context, animatedColor, _) {
        final resolvedFg = animatedColor ?? fg;
        return Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: <Widget>[
            Stack(
              clipBehavior: Clip.none,
              children: <Widget>[
                Icon(widget.icon, size: 22, color: resolvedFg),
                if (widget.showDot)
                  Positioned(
                    right: -4,
                    top: -2,
                    child: SizedBox.square(
                      dimension: 6,
                      child: DecoratedBox(
                        decoration: BoxDecoration(
                          color: kb.amber,
                          shape: BoxShape.circle,
                        ),
                      ),
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 2),
            Text(
              widget.label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: kb.uiTextStyle(
                fontSize: 10,
                fontWeight: FontWeight.w600,
                height: 1.2,
                color: resolvedFg,
              ),
            ),
          ],
        );
      },
    );

    return Semantics(
      button: true,
      selected: widget.selected,
      label: widget.label,
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTapDown: (_) => setState(() => _pressed = true),
        onTapUp: (_) => setState(() => _pressed = false),
        onTapCancel: () => setState(() => _pressed = false),
        onTap: widget.onTap,
        child: reduced
            ? pill
            : AnimatedScale(
                scale: _pressed ? 0.97 : 1.0,
                duration: KbMotion.pressOf(context),
                curve: KbMotion.curve,
                child: AnimatedOpacity(
                  opacity: _pressed ? 0.7 : 1.0,
                  duration: KbMotion.pressOf(context),
                  curve: KbMotion.curve,
                  child: pill,
                ),
              ),
      ),
    );
  }
}

class _AccountPopoverOption extends StatefulWidget {
  const _AccountPopoverOption({
    required this.icon,
    required this.label,
    required this.onTap,
    this.destructive = false,
  });

  final IconData icon;
  final String label;
  final VoidCallback onTap;
  final bool destructive;

  @override
  State<_AccountPopoverOption> createState() => _AccountPopoverOptionState();
}

class _AccountPopoverOptionState extends State<_AccountPopoverOption> {
  bool _hovered = false;
  bool _pressed = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final reduced = KbMotion.isReduced(context);
    final fg = widget.destructive ? kb.danger : kb.ink;
    final iconColor = widget.destructive ? kb.danger : kb.ink2;
    final hoverBg = widget.destructive ? kb.dangerTint : kb.well;
    return MouseRegion(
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
            constraints: const BoxConstraints(minHeight: 34),
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
            decoration: BoxDecoration(
              color: _hovered || _pressed ? hoverBg : Colors.transparent,
              borderRadius: kb.borderRadiusRibbon,
            ),
            child: Row(
              children: <Widget>[
                Icon(widget.icon, size: 15, color: iconColor),
                const SizedBox(width: 9),
                Expanded(
                  child: Text(
                    widget.label,
                    style: kb.uiTextStyle(fontSize: 13.5, color: fg),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
