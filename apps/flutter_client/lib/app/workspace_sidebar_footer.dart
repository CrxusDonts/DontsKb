import 'dart:io';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../ui/core/ui_core.dart';
import 'responsive_layout.dart';
import 'workspace_navigation.dart';
import 'workspace_shell.dart';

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
