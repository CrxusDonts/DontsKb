import 'dart:io';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../platform/window_chrome.dart';
import '../ui/core/ui_core.dart';
import 'responsive_layout.dart';
import 'workspace_navigation.dart';
import 'workspace_shell.dart';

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
                              'DontsApp',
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
