// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../platform/window_chrome.dart';
import '../ui/core/ui_core.dart';
import 'workspace_shell.dart';

enum WorkspaceAccountAction { settings, trash, shortcuts, logout }

const workspacePrimarySections = [
  ('/agent', 'Agent', LucideIcons.sparkles, 'nav-agent'),
  ('/documents', '知识库', LucideIcons.bookOpen, 'nav-documents'),
  ('/captures', '收集箱', LucideIcons.inbox, 'nav-captures'),
  ('/blog', '博客管理', LucideIcons.globe, 'nav-blog'),
];

class WorkspaceSidebarHeader extends StatelessWidget {
  const WorkspaceSidebarHeader({
    super.key,
    required this.path,
    required this.onToggle,
    required this.onSearch,
    required this.onNavigate,
  });

  final String path;
  final VoidCallback onToggle;
  final VoidCallback onSearch;
  final ValueChanged<String> onNavigate;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        SizedBox(
          height: kMacTitlebarHeight,
          child: Padding(
            padding: const EdgeInsets.only(left: 10, right: 8),
            child: Row(
              children: <Widget>[
                Expanded(
                  child: WindowDragArea(
                    child: SizedBox(
                      height: kMacTitlebarHeight,
                      child: Row(
                        children: <Widget>[
                          const MacTrafficLightSpacer(),
                          Container(
                            width: 22,
                            height: 22,
                            decoration: BoxDecoration(
                              color: kb.accent,
                              borderRadius: kb.borderRadiusMenuItem,
                            ),
                            child: Icon(
                              LucideIcons.bookOpen,
                              size: 13,
                              color: kb.onPrimary,
                            ),
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Text(
                              'DontsKb',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: kb.serifTextStyle(
                                fontSize: 15,
                                fontWeight: FontWeight.w700,
                                height: 1.2,
                                color: kb.fg,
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
                  size: 28,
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
          padding: const EdgeInsets.fromLTRB(10, 2, 10, 0),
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
                  selected: path == route,
                  onTap: () {
                    WorkspaceMobileDrawerScope.maybeOf(context)?.closeDrawer();
                    onNavigate(route);
                  },
                ),
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 8),
                child: Container(
                  height: 1,
                  color: kb.line.withValues(alpha: 0.65),
                ),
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
  });

  final String path;
  final String username;
  final ValueChanged<String> onNavigate;
  final VoidCallback onQuickCapture;
  final ValueChanged<WorkspaceAccountAction> onAccountAction;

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

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Padding(
      padding: const EdgeInsets.fromLTRB(10, 6, 10, 10),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Container(height: 1, color: kb.line.withValues(alpha: 0.65)),
          const SizedBox(height: 6),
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
          const SizedBox(height: 2),
          Row(
            children: <Widget>[
              Expanded(
                child: ShadPopover(
                  controller: _accountPopover,
                  padding: const EdgeInsets.all(4),
                  decoration: ShadDecoration(
                    color: kb.surface,
                    shadows: kb.shadowOverlay,
                    border: ShadBorder.all(
                      radius: kb.borderRadiusCard,
                      width: 0,
                    ),
                  ),
                  popover: (_) => SizedBox(
                    width: 184,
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
                          padding: const EdgeInsets.symmetric(vertical: 3),
                          child: Divider(height: 1, color: kb.line),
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
              const SizedBox(width: 4),
              WorkspaceIconButton(
                key: const ValueKey('sidebar-quick-capture-button'),
                tooltip: '快速收集',
                icon: LucideIcons.plus,
                size: 30,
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

class _SidebarSearchButton extends StatefulWidget {
  const _SidebarSearchButton({required this.onTap});

  final VoidCallback onTap;

  @override
  State<_SidebarSearchButton> createState() => _SidebarSearchButtonState();
}

class _SidebarSearchButtonState extends State<_SidebarSearchButton> {
  bool _hovered = false;
  bool _focused = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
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
          onExit: (_) => setState(() => _hovered = false),
          child: GestureDetector(
            key: const ValueKey('sidebar-search-button'),
            behavior: HitTestBehavior.opaque,
            onTap: widget.onTap,
            child: AnimatedContainer(
              duration: KbMotion.fastOf(context),
              curve: KbMotion.curve,
              height: 33,
              padding: const EdgeInsets.symmetric(horizontal: 9),
              decoration: BoxDecoration(
                color: _hovered
                    ? Color.alphaBlend(kb.hover, kb.surface)
                    : kb.surface,
                borderRadius: kb.borderRadiusControl,
                border: _focused
                    ? Border.all(color: kb.primary, width: 1.5)
                    : null,
                boxShadow: _hovered ? kb.shadowSurface : kb.shadowCard,
              ),
              child: Row(
                children: <Widget>[
                  Icon(LucideIcons.search, size: 14, color: kb.fgMuted),
                  const SizedBox(width: 7),
                  Expanded(
                    child: Text(
                      '搜索或执行命令',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: kb.uiTextStyle(
                        fontSize: 12.5,
                        color: kb.fgMuted,
                        height: 1.2,
                      ),
                    ),
                  ),
                  const SizedBox(width: 6),
                  const KbKbd('⌘K', fontSize: 10.5),
                ],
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

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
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
          onExit: (_) => setState(() => _hovered = false),
          child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTap: widget.onTap,
            child: AnimatedContainer(
              duration: KbMotion.fastOf(context),
              curve: KbMotion.curve,
              height: 32,
              padding: const EdgeInsets.symmetric(horizontal: 8),
              decoration: BoxDecoration(
                color: _hovered ? kb.hover : Colors.transparent,
                borderRadius: kb.borderRadiusMenuItem,
                border: _focused
                    ? Border.all(color: kb.primary, width: 1.5)
                    : null,
              ),
              child: Row(
                children: <Widget>[
                  Container(
                    width: 20,
                    height: 20,
                    decoration: BoxDecoration(
                      color: kb.subtle,
                      borderRadius: kb.borderRadiusMenuItem,
                    ),
                    alignment: Alignment.center,
                    child: Icon(LucideIcons.user, size: 12, color: kb.fg),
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
                        color: kb.fg,
                      ),
                    ),
                  ),
                  Icon(LucideIcons.chevronsUpDown, size: 13, color: kb.fgFaint),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class WorkspaceMobileBottomNav extends StatelessWidget {
  const WorkspaceMobileBottomNav({
    super.key,
    required this.currentPath,
    required this.onSelect,
  });

  final String currentPath;
  final ValueChanged<String> onSelect;

  static const _destinations = <(String, String, IconData, String)>[
    ('/documents', '知识库', LucideIcons.bookOpen, 'mobile-nav-documents'),
    ('/captures', '收集箱', LucideIcons.inbox, 'mobile-nav-captures'),
    ('/agent', 'Agent', LucideIcons.sparkles, 'mobile-nav-agent'),
    ('/blog', '博客', LucideIcons.globe, 'mobile-nav-blog'),
    ('/settings', '设置', LucideIcons.settings, 'mobile-nav-settings'),
  ];

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return DecoratedBox(
      decoration: BoxDecoration(
        color: kb.surface,
        border: Border(top: BorderSide(color: kb.line)),
      ),
      child: SafeArea(
        top: false,
        child: SizedBox(
          height: 54,
          child: Row(
            children: <Widget>[
              for (final (route, label, icon, keyName) in _destinations)
                Expanded(
                  child: Semantics(
                    button: true,
                    selected: currentPath == route,
                    label: label,
                    child: InkWell(
                      key: ValueKey(keyName),
                      splashFactory: NoSplash.splashFactory,
                      onTap: () => onSelect(route),
                      child: Column(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: <Widget>[
                          Icon(
                            icon,
                            size: 18,
                            color: currentPath == route
                                ? kb.primary
                                : kb.fgMuted,
                          ),
                          const SizedBox(height: 2),
                          Text(
                            label,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: kb.uiTextStyle(
                              fontSize: 10.5,
                              fontWeight: currentPath == route
                                  ? FontWeight.w600
                                  : FontWeight.w400,
                              color: currentPath == route
                                  ? kb.primary
                                  : kb.fgMuted,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
            ],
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

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final fg = widget.destructive ? kb.danger : kb.fg;
    final iconColor = widget.destructive ? kb.danger : kb.fgMuted;
    final hoverBg = widget.destructive ? kb.dangerTint : kb.hover;
    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: widget.onTap,
        child: Container(
          constraints: const BoxConstraints(minHeight: 30),
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 5),
          decoration: BoxDecoration(
            color: _hovered ? hoverBg : Colors.transparent,
            borderRadius: kb.borderRadiusMenuItem,
          ),
          child: Row(
            children: <Widget>[
              Icon(widget.icon, size: 14, color: iconColor),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  widget.label,
                  style: kb.uiTextStyle(fontSize: 13, color: fg),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
