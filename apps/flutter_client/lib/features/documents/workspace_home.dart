// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/workspace_shell.dart';
import '../../data/api_client.dart';
import '../../platform/window_chrome.dart';
import '../../ui/core/ui_core.dart';
import 'document_ui_helpers.dart';
import 'workspace_activity.dart';
import 'workspace_activity_data.dart';

class WorkspaceHome extends StatefulWidget {
  const WorkspaceHome({
    super.key,
    required this.api,
    required this.onCreate,
    required this.onImport,
    this.onImportHtml,
    required this.onOpenDocument,
    this.onQuickCapture,
    this.onOpenCaptures,
    this.onOpenCapture,
    this.onCaptureCountChanged,
    this.onShowAllDocuments,
    this.onOpenAgentConversation,
    this.onSearch,
    this.username,
    this.authenticatedScope,
  });

  final ApiClient api;
  final VoidCallback onCreate;
  final VoidCallback onImport;
  final VoidCallback? onImportHtml;
  final ValueChanged<String> onOpenDocument;
  final VoidCallback? onQuickCapture;
  final VoidCallback? onOpenCaptures;
  final VoidCallback? onShowAllDocuments;
  final ValueChanged<String>? onOpenCapture;
  final ValueChanged<int>? onCaptureCountChanged;
  final ValueChanged<String>? onOpenAgentConversation;
  final VoidCallback? onSearch;
  final String? username;
  final Object? Function()? authenticatedScope;

  @override
  State<WorkspaceHome> createState() => _WorkspaceHomeState();
}

typedef _CapturePreviews = ({List<Map> items, int count});

class _WorkspaceHomeState extends State<WorkspaceHome> {
  late final Object? _owner = widget.authenticatedScope?.call();
  Future<List<Map>>? _navigation;
  Future<_CapturePreviews>? _captures;
  int _activityRefreshGeneration = 0;

  bool _authorized() =>
      widget.authenticatedScope == null ||
      (_owner != null && _owner == widget.authenticatedScope?.call());

  @override
  void initState() {
    super.initState();
    if (_authorized()) {
      _navigation = _loadNavigation();
      if (widget.onOpenCaptures != null) _captures = _loadCaptures();
    }
  }

  Future<List<Map>> _loadNavigation() async {
    final data = await widget.api.get('/api/v1/navigation') as Map;
    return (data['recent'] as List).cast<Map>().take(8).toList();
  }

  Future<_CapturePreviews> _loadCaptures() async {
    final result = await Future.wait([
      widget.api.get('/api/v1/captures', query: {'view': 'all', 'limit': 3}),
      widget.api.get('/api/v1/captures/stats'),
    ]);
    final count = (result[1] as Map)['total'] as int;
    if (mounted && _authorized()) {
      widget.onCaptureCountChanged?.call(count);
    }
    return (
      items: ((result[0] as Map)['items'] as List).cast<Map>(),
      count: count,
    );
  }

  Future<void> _refreshAll() async {
    if (!_authorized()) return;
    final nextNav = _loadNavigation();
    final nextCaptures = widget.onOpenCaptures != null ? _loadCaptures() : null;
    setState(() {
      _navigation = nextNav;
      if (nextCaptures != null) _captures = nextCaptures;
      _activityRefreshGeneration++;
    });
    await Future.wait([
      nextNav.then<void>((_) {}, onError: (_) {}),
      if (nextCaptures != null)
        nextCaptures.then<void>((_) {}, onError: (_) {}),
    ]);
  }

  VoidCallback? _openActivityItem(WorkspaceActivityItem item) {
    final open = switch (item.kind) {
      WorkspaceActivityKind.document => widget.onOpenDocument,
      WorkspaceActivityKind.capture => widget.onOpenCapture,
      WorkspaceActivityKind.conversation => widget.onOpenAgentConversation,
    };
    return open == null
        ? null
        : () {
            if (_authorized()) open(item.id);
          };
  }

  String _relative(Object? value, DateTime now) {
    final date = value is String ? DateTime.tryParse(value)?.toLocal() : null;
    if (date == null) return '';
    final diff = now.difference(date);
    if (diff.isNegative || diff.inMinutes < 1) return '刚刚';
    if (diff.inHours < 1) return '${diff.inMinutes} 分钟前';
    if (diff.inDays < 1) return '${diff.inHours} 小时前';
    if (diff.inDays < 7) return '${diff.inDays} 天前';
    return '${date.month} 月 ${date.day} 日';
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final now = DateTime.now();
    final sidebarCollapsed = WorkspaceSidebarChromeScope.isCollapsedOf(context);
    final drawer = WorkspaceMobileDrawerScope.maybeOf(context);
    final compactDrawerAvailable =
        drawer != null && drawer.isCompact && drawer.hasDrawer;
    return ensureKbShadTheme(
      context,
      child: Column(
        children: [
          if (compactDrawerAvailable)
            DecoratedBox(
              decoration: BoxDecoration(
                border: Border(bottom: BorderSide(color: kb.line)),
              ),
              child: SizedBox(
                height: kMacTitlebarHeight,
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 10),
                  child: Row(
                    children: [
                      const WorkspaceMobileDrawerButton(),
                      Icon(LucideIcons.bookOpen, size: 16, color: kb.accent),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          'DontsKb',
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
            )
          else
            WindowDragArea(
              child: SizedBox(
                height: sidebarCollapsed
                    ? kMacTitlebarHeight
                    : kMacTitlebarHeight / 2,
              ),
            ),
          Expanded(
            child: RefreshIndicator(
              onRefresh: _refreshAll,
              child: SingleChildScrollView(
                physics: const AlwaysScrollableScrollPhysics(),
                child: Center(
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 1120),
                    child: LayoutBuilder(
                      builder: (context, constraints) {
                        final compact = constraints.maxWidth < 690;
                        final previews = [
                          _recentSection(now),
                          if (widget.onOpenCaptures != null)
                            _capturesSection(now),
                        ];
                        return Padding(
                          padding: EdgeInsets.fromLTRB(
                            compact ? 15 : 28,
                            compact ? 13 : 18,
                            compact ? 15 : 28,
                            44,
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              _buildHeader(context, now, compact: compact),
                              SizedBox(height: compact ? 15 : 20),
                              WorkspaceActivity(
                                key: ValueKey(_activityRefreshGeneration),
                                api: widget.api,
                                authorized: _authorized,
                                openItem: _openActivityItem,
                              ),
                              if (_authorized()) ...[
                                SizedBox(height: compact ? 14 : 20),
                                if (compact || previews.length == 1)
                                  for (final (index, section)
                                      in previews.indexed) ...[
                                    if (index > 0) const SizedBox(height: 16),
                                    section,
                                  ]
                                else
                                  Row(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      Expanded(child: previews[0]),
                                      const SizedBox(width: 18),
                                      Expanded(child: previews[1]),
                                    ],
                                  ),
                              ],
                            ],
                          ),
                        );
                      },
                    ),
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildHeader(
    BuildContext context,
    DateTime now, {
    required bool compact,
  }) {
    final kb = context.kb;
    final greeting = now.hour < 12
        ? '早上好'
        : now.hour < 18
        ? '下午好'
        : '晚上好';
    final weekday = ['一', '二', '三', '四', '五', '六', '日'][now.weekday - 1];
    final username = widget.username;
    final heading = Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Flexible(
          child: Text(
            username == null || username.isEmpty
                ? greeting
                : '$greeting，$username',
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: kb.serifTextStyle(
              fontSize: compact ? 23 : 27,
              height: 1.2,
              fontWeight: FontWeight.w600,
            ),
          ),
        ),
        const SizedBox(width: 9),
        Flexible(
          child: Text(
            '${activityDateLabel(now)} · 星期$weekday',
            textAlign: compact ? TextAlign.end : TextAlign.start,
            style: kb.uiTextStyle(fontSize: 11, color: kb.fgMuted),
          ),
        ),
      ],
    );
    final create = ShadButton(
      size: compact ? ShadButtonSize.sm : ShadButtonSize.regular,
      onPressed: widget.onCreate,
      leading: const Icon(LucideIcons.plus, size: 15),
      child: const Text('新建页面'),
    );
    final capture = widget.onQuickCapture == null
        ? null
        : ShadButton.secondary(
            size: compact ? ShadButtonSize.sm : ShadButtonSize.regular,
            onPressed: widget.onQuickCapture,
            leading: const Icon(LucideIcons.penLine, size: 14),
            child: const Text('随手记'),
          );
    final actionHeight = compact ? 30.0 : 34.0;
    final import = SizedBox(
      height: actionHeight,
      width: actionHeight,
      child: DecoratedBox(
        decoration: BoxDecoration(
          color: kb.surface,
          border: Border.all(color: kb.line.withValues(alpha: 0.7)),
          borderRadius: kb.borderRadiusControl,
          boxShadow: kb.shadowCard,
        ),
        child: PopupMenuButton<bool>(
          tooltip: '导入',
          padding: EdgeInsets.zero,
          iconSize: 15,
          constraints: const BoxConstraints(minWidth: 140),
          icon: Icon(LucideIcons.upload, size: 15, color: kb.fg),
          onSelected: (html) {
            if (!_authorized()) return;
            if (html) {
              widget.onImportHtml?.call();
            } else {
              widget.onImport();
            }
          },
          itemBuilder: (_) => [
            const PopupMenuItem(value: false, child: Text('导入 Markdown')),
            if (widget.onImportHtml != null)
              const PopupMenuItem(value: true, child: Text('导入 HTML')),
          ],
        ),
      ),
    );
    if (compact && MediaQuery.textScalerOf(context).scale(13) <= 17) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          heading,
          const SizedBox(height: 8),
          Row(
            children: [
              Expanded(child: create),
              if (capture != null) ...[
                const SizedBox(width: 8),
                Expanded(child: capture),
              ],
              const SizedBox(width: 8),
              import,
            ],
          ),
        ],
      );
    }
    return Wrap(
      spacing: 8,
      runSpacing: 8,
      alignment: WrapAlignment.spaceBetween,
      crossAxisAlignment: WrapCrossAlignment.center,
      children: [
        heading,
        Wrap(
          spacing: 8,
          runSpacing: 8,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [create, ?capture, import],
        ),
      ],
    );
  }

  Widget _recentSection(DateTime now) => FutureBuilder<List<Map>>(
    future: _navigation,
    builder: (context, snapshot) => _HomePreviewSection(
      title: '继续写作',
      link: '全部页面',
      onOpenList: widget.onShowAllDocuments,
      children: [
        if (snapshot.connectionState != ConnectionState.done)
          const _HomePreviewStatus('正在加载最近的页面…', loading: true)
        else if (snapshot.hasError)
          _HomePreviewStatus(
            '最近的页面暂时无法加载',
            onRetry: () => setState(() => _navigation = _loadNavigation()),
          )
        else if (snapshot.requireData.isEmpty)
          const _HomePreviewStatus('还没有最近访问的页面'),
        for (final page in snapshot.data ?? const <Map>[])
          _HomePreviewRow(
            title: (page['title'] as String?)?.trim().isNotEmpty == true
                ? page['title'] as String
                : '无标题',
            meta: _relative(page['visitedAt'] ?? page['updatedAt'], now),
            onTap: () {
              if (_authorized()) widget.onOpenDocument(page['id'] as String);
            },
          ),
      ],
    ),
  );

  Widget _capturesSection(DateTime now) => FutureBuilder<_CapturePreviews>(
    future: _captures,
    builder: (context, snapshot) => _HomePreviewSection(
      title: '待整理收集',
      link: '进入收集箱',
      onOpenList: widget.onOpenCaptures,
      count: snapshot.data?.count,
      children: [
        if (snapshot.connectionState != ConnectionState.done)
          const _HomePreviewStatus('正在加载收集…', loading: true)
        else if (snapshot.hasError)
          _HomePreviewStatus(
            '收集暂时无法加载',
            onRetry: () => setState(() => _captures = _loadCaptures()),
          )
        else if (snapshot.requireData.items.isEmpty)
          const _HomePreviewStatus('暂无收集卡片'),
        for (final capture in snapshot.data?.items ?? const <Map>[])
          _HomePreviewRow(
            title:
                (capture['displayTitle'] as String?)?.trim().isNotEmpty == true
                ? capture['displayTitle'] as String
                : (capture['rawText'] as String?)?.trim().isNotEmpty == true
                ? capture['rawText'] as String
                : '未命名收集',
            meta: [
              _relative(capture['createdAt'], now),
              capture['sourceHostname'] as String? ?? '收集',
            ].where((part) => part.isNotEmpty).join(' · '),
            onTap: () {
              if (!_authorized()) return;
              final id = capture['id'];
              final open = widget.onOpenCapture;
              if (id is String && open != null) {
                open(id);
              } else {
                widget.onOpenCaptures?.call();
              }
            },
          ),
      ],
    ),
  );
}

class _HomePreviewSection extends StatelessWidget {
  const _HomePreviewSection({
    required this.title,
    required this.link,
    required this.children,
    this.onOpenList,
    this.count,
  });

  final String title;
  final String link;
  final VoidCallback? onOpenList;
  final int? count;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            Flexible(
              child: Text(
                title,
                style: kb.serifTextStyle(
                  fontSize: 16,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
            if ((count ?? 0) > 0) ...[
              const SizedBox(width: 7),
              KbStatusPill(label: '$count', tone: KbStatusTone.neutral),
            ],
            const Spacer(),
            if (onOpenList != null)
              TextButton.icon(
                iconAlignment: IconAlignment.end,
                icon: const Icon(LucideIcons.chevronRight, size: 13),
                style: TextButton.styleFrom(
                  foregroundColor: kb.fgMuted,
                  padding: const EdgeInsets.symmetric(horizontal: 6),
                ),
                onPressed: onOpenList,
                label: Text(
                  link,
                  style: kb.uiTextStyle(fontSize: 11, color: kb.fgMuted),
                ),
              ),
          ],
        ),
        for (final (index, child) in children.indexed) ...[
          if (index > 0) const SizedBox(height: 7),
          child,
        ],
      ],
    );
  }
}

class _HomePreviewRow extends StatelessWidget {
  const _HomePreviewRow({
    required this.title,
    required this.meta,
    required this.onTap,
  });

  final String title;
  final String meta;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Material(
      color: kb.surface,
      clipBehavior: Clip.antiAlias,
      shape: RoundedRectangleBorder(
        side: BorderSide(color: kb.line),
        borderRadius: kb.borderRadiusCard,
      ),
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 10),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      title,
                      style: kb.uiTextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w500,
                      ),
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                    ),
                    if (meta.isNotEmpty) ...[
                      const SizedBox(height: 4),
                      Text(
                        meta,
                        style: kb.uiTextStyle(fontSize: 11, color: kb.fgMuted),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                    ],
                  ],
                ),
              ),
              const SizedBox(width: 8),
              Icon(LucideIcons.chevronRight, size: 14, color: kb.fgMuted),
            ],
          ),
        ),
      ),
    );
  }
}

class _HomePreviewStatus extends StatelessWidget {
  const _HomePreviewStatus(this.label, {this.onRetry, this.loading = false});

  final String label;
  final VoidCallback? onRetry;
  final bool loading;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Padding(
      padding: const EdgeInsets.only(top: 6),
      child: Wrap(
        crossAxisAlignment: WrapCrossAlignment.center,
        spacing: 6,
        children: [
          if (loading)
            KbLoadingStatus(
              label,
              style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
            )
          else
            Text(label, style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted)),
          if (onRetry != null)
            TextButton(onPressed: onRetry, child: const Text('重试')),
        ],
      ),
    );
  }
}
