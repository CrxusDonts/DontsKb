// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../data/api_client.dart';
import '../ui/core/ui_core.dart';
import 'workspace_mobile_activity_card.dart';
import 'workspace_theme.dart';

/// Opens the Native mobile account & tools bottom sheet triggered by `[👤]`
/// in [WorkspaceMobileTopBar] or [WorkspaceFoldableRail].
Future<void> showWorkspaceMobileAccountSheet({
  required BuildContext context,
  required ApiClient api,
  required bool Function() authorized,
  required String username,
  required String themePreference,
  required ValueChanged<String> onSelectTheme,
  required VoidCallback onSearch,
  required VoidCallback onOpenBlog,
  required VoidCallback onOpenTrash,
  required VoidCallback onOpenSettings,
  required VoidCallback onSignOut,
  Object? cacheScope,
}) {
  return showKbBottomSheet<void>(
    context: context,
    builder: (sheetContext) => ensureKbShadTheme(
      sheetContext,
      child: WorkspaceMobileAccountSheet(
        api: api,
        authorized: authorized,
        cacheScope: cacheScope,
        username: username,
        themePreference: themePreference,
        onSelectTheme: onSelectTheme,
        onSearch: onSearch,
        onOpenBlog: onOpenBlog,
        onOpenTrash: onOpenTrash,
        onOpenSettings: onOpenSettings,
        onSignOut: onSignOut,
      ),
    ),
  );
}

/// Native mobile account & tools sheet:
/// - Account header + 3-way theme toggle (`跟随系统 / 浅色 / 深色`)
/// - Global search shortcut row
/// - Compact Writing Activity summary card reusing `/api/v1/workspace/activity`
///   with an inline expandable heatmap (WebView-safe, zero `BackdropFilter`)
/// - 52dp rows for `博客管理`, `回收站`, `设置`, and `退出登录`.
class WorkspaceMobileAccountSheet extends StatefulWidget {
  const WorkspaceMobileAccountSheet({
    super.key,
    required this.api,
    required this.authorized,
    required this.username,
    required this.themePreference,
    required this.onSelectTheme,
    required this.onSearch,
    required this.onOpenBlog,
    required this.onOpenTrash,
    required this.onOpenSettings,
    required this.onSignOut,
    this.cacheScope,
  });

  final ApiClient api;
  final bool Function() authorized;
  final Object? cacheScope;
  final String username;
  final String themePreference;
  final ValueChanged<String> onSelectTheme;
  final VoidCallback onSearch;
  final VoidCallback onOpenBlog;
  final VoidCallback onOpenTrash;
  final VoidCallback onOpenSettings;
  final VoidCallback onSignOut;

  @override
  State<WorkspaceMobileAccountSheet> createState() =>
      _WorkspaceMobileAccountSheetState();
}

class _WorkspaceMobileAccountSheetState
    extends State<WorkspaceMobileAccountSheet> {
  late String _theme = widget.themePreference;

  void _closeAndRun(VoidCallback action) {
    Navigator.of(context).pop();
    action();
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final viewport = MediaQuery.sizeOf(context);
    final initial = _accountAvatarInitial(widget.username);

    return SafeArea(
      top: false,
      child: ConstrainedBox(
        constraints: BoxConstraints(maxHeight: viewport.height * 0.88),
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 18),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              const KbSheetGrabber(),
              Padding(
                padding: const EdgeInsets.fromLTRB(2, 4, 0, 14),
                child: Row(
                  children: <Widget>[
                    Container(
                      width: 40,
                      height: 40,
                      decoration: BoxDecoration(
                        color: kb.well,
                        shape: BoxShape.circle,
                        border: Border.all(color: kb.hairline, width: 0.5),
                      ),
                      alignment: Alignment.center,
                      child: initial != null
                          ? Text(
                              initial,
                              style: kb.uiTextStyle(
                                fontSize: 16,
                                fontWeight: FontWeight.w600,
                                color: kb.ink,
                              ),
                            )
                          : Icon(LucideIcons.user, size: 18, color: kb.ink2),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: <Widget>[
                          Text(
                            widget.username.trim().isEmpty
                                ? '我的工作区'
                                : widget.username.trim(),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: kb.uiTextStyle(
                              fontSize: 16,
                              fontWeight: FontWeight.w600,
                              color: kb.ink,
                            ),
                          ),
                          const SizedBox(height: 1),
                          Text(
                            '外观与工作区工具',
                            style: kb.uiTextStyle(
                              fontSize: 12.5,
                              color: kb.ink2,
                            ),
                          ),
                        ],
                      ),
                    ),
                    KbGlassCircleButton(
                      key: const ValueKey('account-sheet-close'),
                      tooltip: '关闭',
                      icon: LucideIcons.x,
                      size: 36,
                      iconSize: 16,
                      enableBlur: false,
                      showShadow: false,
                      onPressed: () => Navigator.of(context).pop(),
                    ),
                  ],
                ),
              ),
              KbSegmentedControl<String>(
                key: const ValueKey('account-sheet-theme-toggle'),
                value: _theme,
                expand: true,
                semanticLabel: '主题外观',
                options: const <KbSegmentedOption<String>>[
                  KbSegmentedOption<String>(
                    key: ValueKey('account-sheet-theme-system'),
                    value: 'system',
                    label: '跟随系统',
                    icon: LucideIcons.monitor,
                  ),
                  KbSegmentedOption<String>(
                    key: ValueKey('account-sheet-theme-light'),
                    value: 'light',
                    label: '浅色',
                    icon: LucideIcons.sun,
                  ),
                  KbSegmentedOption<String>(
                    key: ValueKey('account-sheet-theme-dark'),
                    value: 'dark',
                    label: '深色',
                    icon: LucideIcons.moon,
                  ),
                ],
                onChanged: (next) {
                  setState(() => _theme = next);
                  widget.onSelectTheme(next);
                },
              ),
              const SizedBox(height: 12),
              _AccountSheetActionRow(
                key: const ValueKey('account-sheet-search'),
                icon: LucideIcons.search,
                label: '全局搜索',
                trailingHint: '文档 · 收集 · 命令',
                roundedCard: true,
                onTap: () => _closeAndRun(widget.onSearch),
              ),
              const SizedBox(height: 10),
              WorkspaceMobileActivityCard(
                api: widget.api,
                authorized: widget.authorized,
                cacheScope: widget.cacheScope,
              ),
              const SizedBox(height: 12),
              DecoratedBox(
                decoration: BoxDecoration(
                  color: kb.well.withValues(alpha: 0.45),
                  borderRadius: kb.borderRadiusTile,
                  border: Border.all(color: kb.hairline, width: 0.5),
                ),
                child: Column(
                  children: <Widget>[
                    _AccountSheetActionRow(
                      key: const ValueKey('account-sheet-blog'),
                      icon: LucideIcons.globe,
                      label: '博客管理',
                      onTap: () => _closeAndRun(widget.onOpenBlog),
                    ),
                    Divider(
                      height: 0.5,
                      thickness: 0.5,
                      indent: 48,
                      color: kb.hairline,
                    ),
                    _AccountSheetActionRow(
                      key: const ValueKey('account-sheet-trash'),
                      icon: LucideIcons.trash2,
                      label: '回收站',
                      onTap: () => _closeAndRun(widget.onOpenTrash),
                    ),
                    Divider(
                      height: 0.5,
                      thickness: 0.5,
                      indent: 48,
                      color: kb.hairline,
                    ),
                    _AccountSheetActionRow(
                      key: const ValueKey('account-sheet-settings'),
                      icon: LucideIcons.settings,
                      label: '设置',
                      onTap: () => _closeAndRun(widget.onOpenSettings),
                    ),
                    Divider(
                      height: 0.5,
                      thickness: 0.5,
                      indent: 48,
                      color: kb.hairline,
                    ),
                    _AccountSheetActionRow(
                      key: const ValueKey('account-sheet-logout'),
                      icon: LucideIcons.logOut,
                      label: '退出登录',
                      destructive: true,
                      showChevron: false,
                      onTap: () => _closeAndRun(widget.onSignOut),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _AccountSheetActionRow extends StatefulWidget {
  const _AccountSheetActionRow({
    super.key,
    required this.icon,
    required this.label,
    required this.onTap,
    this.trailingHint,
    this.destructive = false,
    this.showChevron = true,
    this.roundedCard = false,
  });

  final IconData icon;
  final String label;
  final String? trailingHint;
  final bool destructive;
  final bool showChevron;
  final bool roundedCard;
  final VoidCallback onTap;

  @override
  State<_AccountSheetActionRow> createState() => _AccountSheetActionRowState();
}

class _AccountSheetActionRowState extends State<_AccountSheetActionRow> {
  bool _pressed = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final fg = widget.destructive ? kb.danger : kb.ink;
    final iconColor = widget.destructive ? kb.danger : kb.ink2;

    return Semantics(
      button: true,
      label: widget.label,
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTapDown: (_) => setState(() => _pressed = true),
        onTapUp: (_) => setState(() => _pressed = false),
        onTapCancel: () => setState(() => _pressed = false),
        onTap: widget.onTap,
        child: AnimatedContainer(
          duration: KbMotion.pressOf(context),
          curve: KbMotion.curve,
          constraints: const BoxConstraints(minHeight: 52),
          padding: const EdgeInsets.symmetric(horizontal: 14),
          decoration: BoxDecoration(
            color: widget.roundedCard
                ? (_pressed ? kb.well : kb.well.withValues(alpha: 0.55))
                : (_pressed ? kb.hover : Colors.transparent),
            borderRadius: widget.roundedCard ? kb.borderRadiusTile : null,
            border: widget.roundedCard
                ? Border.all(color: kb.hairline, width: 0.5)
                : null,
          ),
          child: Row(
            children: <Widget>[
              SizedBox(
                width: 24,
                child: Center(
                  child: Icon(widget.icon, size: 18, color: iconColor),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  widget.label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: kb.uiTextStyle(
                    fontSize: 15.5,
                    fontWeight: FontWeight.w500,
                    color: fg,
                  ),
                ),
              ),
              if (widget.trailingHint case final hint?) ...<Widget>[
                Text(
                  hint,
                  style: kb.uiTextStyle(fontSize: 12.5, color: kb.ink2),
                ),
                const SizedBox(width: 6),
              ],
              if (widget.showChevron)
                Icon(LucideIcons.chevronRight, size: 15, color: kb.ink3),
            ],
          ),
        ),
      ),
    );
  }
}

String? _accountAvatarInitial(String username) {
  final trimmed = username.trim();
  if (trimmed.isEmpty) return null;
  return String.fromCharCode(trimmed.runes.first).toUpperCase();
}
