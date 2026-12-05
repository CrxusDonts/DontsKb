import 'dart:async';
import 'dart:math' as math;

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/workspace_navigation.dart';
import '../../app/workspace_shell.dart';
import '../../data/api_client.dart';
import '../../platform/window_chrome.dart';
import '../../ui/core/ui_core.dart';
import 'document_ui_helpers.dart';
import 'workspace_activity.dart';
import 'workspace_activity_data.dart';

typedef _CapturePreviews = ({List<Map> items, int count});

class _HomeAccountCache {
  List<Map>? recentPages;
  _CapturePreviews? capturePreviews;
}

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

  static final _cacheByApi = Expando<Map<Object, _HomeAccountCache>>();
  static final _defaultScope = Object();

  static _HomeAccountCache? _peekAccountCache(ApiClient api, Object? scope) {
    final byAccount = _cacheByApi[api];
    if (byAccount == null) return null;
    return byAccount[scope ?? _defaultScope];
  }

  static _HomeAccountCache _ensureAccountCache(ApiClient api, Object? scope) {
    var byAccount = _cacheByApi[api];
    if (byAccount == null) {
      byAccount = <Object, _HomeAccountCache>{};
      _cacheByApi[api] = byAccount;
    }
    return byAccount.putIfAbsent(scope ?? _defaultScope, _HomeAccountCache.new);
  }

  /// Clears cached home previews and activity snapshots associated with [api].
  static void clearCacheForApi(ApiClient api) {
    _cacheByApi[api]?.clear();
    WorkspaceActivity.clearCacheForApi(api);
  }

  @override
  State<WorkspaceHome> createState() => _WorkspaceHomeState();
}

class _WorkspaceHomeState extends State<WorkspaceHome> {
  late final Object? _owner = widget.authenticatedScope?.call();
  final _activityKey = GlobalKey<WorkspaceActivityState>();
  List<Map>? _recentPages;
  bool _loadingNavigation = false;
  Object? _navigationError;
  int _navigationSequence = 0;
  _CapturePreviews? _capturePreviews;
  bool _loadingCaptures = false;
  Object? _capturesError;
  int _capturesSequence = 0;
  late WorkspaceActivityStateSnapshot _activityState;

  Object? get _cacheScope => widget.authenticatedScope == null ? null : _owner;
  int? get _captureTotal => _capturePreviews?.count;

  bool _authorized() =>
      widget.authenticatedScope == null ||
      (_owner != null && _owner == widget.authenticatedScope?.call());

  @override
  void initState() {
    super.initState();
    if (_authorized()) {
      final cached = WorkspaceHome._peekAccountCache(widget.api, _cacheScope);
      if (cached != null) {
        _recentPages = cached.recentPages;
        _capturePreviews = cached.capturePreviews;
      }
      _activityState =
          WorkspaceActivity.peekCachedState(
            widget.api,
            cacheScope: _cacheScope,
          ) ??
          (
            loading: true,
            hasError: false,
            range: WorkspaceActivityRange.month,
            summaryRange: null,
            summary: null,
          );
      unawaited(_loadNavigation(fromInit: true));
      if (widget.onOpenCaptures != null) {
        unawaited(_loadCaptures(fromInit: true));
      }
    } else {
      _activityState = (
        loading: false,
        hasError: false,
        range: WorkspaceActivityRange.month,
        summaryRange: null,
        summary: null,
      );
    }
  }

  Future<void> _loadNavigation({bool fromInit = false}) async {
    if (!_authorized()) return;
    final sequence = ++_navigationSequence;
    if (fromInit) {
      _loadingNavigation = true;
      _navigationError = null;
    } else if (mounted) {
      setState(() {
        _loadingNavigation = true;
        _navigationError = null;
      });
    }
    try {
      final data = await widget.api.get('/api/v1/navigation') as Map;
      final items = (data['recent'] as List).cast<Map>().take(8).toList();
      if (!mounted || sequence != _navigationSequence || !_authorized()) return;
      WorkspaceHome._ensureAccountCache(widget.api, _cacheScope).recentPages =
          items;
      setState(() {
        _recentPages = items;
        _loadingNavigation = false;
        _navigationError = null;
      });
    } catch (error) {
      if (!mounted || sequence != _navigationSequence || !_authorized()) return;
      setState(() {
        _loadingNavigation = false;
        _navigationError = error;
      });
    }
  }

  Future<void> _loadCaptures({bool fromInit = false}) async {
    if (!_authorized()) return;
    final sequence = ++_capturesSequence;
    if (fromInit) {
      _loadingCaptures = true;
      _capturesError = null;
    } else if (mounted) {
      setState(() {
        _loadingCaptures = true;
        _capturesError = null;
      });
    }
    try {
      final result = await Future.wait([
        widget.api.get('/api/v1/captures', query: {'view': 'all', 'limit': 3}),
        widget.api.get('/api/v1/captures/stats'),
      ]);
      final count = (result[1] as Map)['total'] as int;
      final previews = (
        items: ((result[0] as Map)['items'] as List).cast<Map>(),
        count: count,
      );
      if (!mounted || sequence != _capturesSequence || !_authorized()) return;
      WorkspaceHome._ensureAccountCache(
        widget.api,
        _cacheScope,
      ).capturePreviews = previews;
      setState(() {
        _capturePreviews = previews;
        _loadingCaptures = false;
        _capturesError = null;
      });
      widget.onCaptureCountChanged?.call(count);
    } catch (error) {
      if (!mounted || sequence != _capturesSequence || !_authorized()) return;
      setState(() {
        _loadingCaptures = false;
        _capturesError = error;
      });
    }
  }

  Future<void> _refreshAll() async {
    if (!_authorized()) return;
    await Future.wait([
      _loadNavigation(),
      if (widget.onOpenCaptures != null) _loadCaptures(),
      if (_activityKey.currentState case final activity?) activity.refresh(),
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

  IconData _captureKindGlyph(Object? kind) => switch (kind) {
    'link' => LucideIcons.link2,
    'quote' => LucideIcons.quote,
    'image' => LucideIcons.image,
    'note' => LucideIcons.stickyNote,
    _ => LucideIcons.inbox,
  };

  @override
  Widget build(BuildContext context) {
    final now = DateTime.now();
    final platform = Theme.of(context).platform;
    final enablePullToRefresh =
        platform == TargetPlatform.android || platform == TargetPlatform.iOS;
    final sidebarCollapsed = WorkspaceSidebarChromeScope.isCollapsedOf(context);
    final drawer = WorkspaceMobileDrawerScope.maybeOf(context);
    final compactDrawerAvailable =
        drawer != null && drawer.isCompact && drawer.hasDrawer;
    final bottomClearance =
        WorkspaceMobileNavScope.maybeOf(context)?.bottomClearance ?? 0.0;

    final scrollView = SingleChildScrollView(
      physics: enablePullToRefresh
          ? const AlwaysScrollableScrollPhysics()
          : null,
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 1024),
          child: LayoutBuilder(
            builder: (context, constraints) {
              final compact = constraints.maxWidth < 690;
              final previews = [
                _recentSection(now, compact: compact),
                if (widget.onOpenCaptures != null)
                  _capturesSection(now, compact: compact),
              ];
              return Padding(
                padding: EdgeInsets.fromLTRB(
                  compact ? 20 : 28,
                  compact ? 10 : 10,
                  compact ? 20 : 28,
                  math.max(44.0, bottomClearance + 20.0),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    _buildHeroBlock(context, now, compact: compact),
                    const SizedBox(height: 12),
                    WorkspaceActivity(
                      key: _activityKey,
                      api: widget.api,
                      cacheScope: _cacheScope,
                      authorized: _authorized,
                      openItem: _openActivityItem,
                      onStateChanged: (next) {
                        if (mounted && _activityState != next) {
                          setState(() => _activityState = next);
                        }
                      },
                    ),
                    const SizedBox(height: 12),
                    _buildQuickActions(context, compact: compact),
                    if (_authorized()) ...[
                      SizedBox(height: compact ? 20 : 24),
                      if (compact || previews.length == 1)
                        for (final (index, section) in previews.indexed) ...[
                          if (index > 0) const SizedBox(height: 18),
                          section,
                        ]
                      else
                        Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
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
    );

    return ensureKbShadTheme(
      context,
      child: Column(
        children: [
          if (compactDrawerAvailable)
            _buildMobileTopBar(context, drawer)
          else
            WindowDragArea(
              child: SizedBox(
                height: sidebarCollapsed ? kMacTitlebarHeight : 6,
              ),
            ),
          Expanded(
            child: enablePullToRefresh
                ? RefreshIndicator(onRefresh: _refreshAll, child: scrollView)
                : scrollView,
          ),
        ],
      ),
    );
  }

  Widget _buildMobileTopBar(
    BuildContext context,
    WorkspaceMobileDrawerScope drawer,
  ) {
    final kb = context.kb;
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 8, 20, 4),
      child: Row(
        children: [
          Semantics(
            button: true,
            label: '打开导航栏',
            child: Tooltip(
              message: '打开导航栏',
              child: GestureDetector(
                key: const ValueKey('mobile-drawer-open-button'),
                behavior: HitTestBehavior.opaque,
                onTap: drawer.openDrawer,
                child: KbGlassCapsule(
                  height: 44,
                  padding: const EdgeInsets.symmetric(horizontal: 14),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(LucideIcons.bookOpen, size: 15, color: kb.amber),
                      const SizedBox(width: 8),
                      Text(
                        'DontsKb',
                        style: kb.uiTextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.w600,
                          height: 1.2,
                          color: kb.ink,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
          const Spacer(),
          if (widget.onQuickCapture != null)
            KbGlassCircleButton(
              tooltip: '随手记',
              icon: LucideIcons.penLine,
              size: 44,
              iconSize: 19,
              onPressed: widget.onQuickCapture,
            )
          else if (widget.onSearch != null)
            KbGlassCircleButton(
              tooltip: '搜索',
              icon: LucideIcons.search,
              size: 44,
              iconSize: 19,
              onPressed: widget.onSearch,
            ),
        ],
      ),
    );
  }

  Widget _buildHeroBlock(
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
    final eyebrowTitle = username == null || username.isEmpty
        ? greeting
        : '$greeting，$username';
    final dateText = '${activityDateLabel(now)} · 星期$weekday';

    final summary = _activityState.summary;
    final loadingActivity = _activityState.loading && summary == null;
    final activeDays = summary?.activeDays;
    final editedPages = summary?.counts.editedPages;
    final newCaptures = summary?.counts.newCaptures;
    final rangeLabel =
        (_activityState.summaryRange ?? _activityState.range).label;

    final String statement;
    if (loadingActivity) {
      statement = '正在整理你的写作节奏…';
    } else if (_activityState.hasError && summary == null) {
      statement = '随时继续落笔与整理';
    } else if (editedPages != null || newCaptures != null) {
      final parts = <String>[
        if (editedPages != null && editedPages > 0) '编辑 $editedPages 篇',
        if (newCaptures != null && newCaptures > 0) '收集 $newCaptures 条',
      ];
      statement = parts.isEmpty
          ? '准备好写下新的想法'
          : '近 $rangeLabel${parts.join('，')}';
    } else if (_recentPages != null && _recentPages!.isNotEmpty) {
      statement = '近期更新 ${_recentPages!.length} 篇，随时继续落笔';
    } else {
      statement = '安静写作、随时收集';
    }

    final latestTitle = _recentPages != null && _recentPages!.isNotEmpty
        ? ((_recentPages!.first['title'] as String?)?.trim().isNotEmpty == true
              ? _recentPages!.first['title'] as String
              : '无标题')
        : null;
    final String note;
    if (_captureTotal != null && _captureTotal! > 0) {
      note = '收集箱有 $_captureTotal 条待整理';
    } else if (latestTitle != null) {
      note = '上次编辑：$latestTitle';
    } else {
      note = '让知识在安静与秩序中自然沉淀';
    }

    Widget? figureWidget;
    if (loadingActivity) {
      figureWidget = KbSkeleton(
        enabled: true,
        child: Container(
          margin: const EdgeInsets.symmetric(vertical: 4),
          width: 112,
          height: compact ? 58 : 62,
          decoration: BoxDecoration(
            color: kb.well,
            borderRadius: kb.borderRadiusTile,
          ),
        ),
      );
    } else if (activeDays != null) {
      figureWidget = KbFigure(
        size: KbFigureSize.hero,
        compact: compact,
        digitSize: compact ? 60 : 64,
        unitSize: compact ? 24 : 26,
        value: '$activeDays',
        unit: '天',
      );
    } else if (!_activityState.hasError && _recentPages != null) {
      figureWidget = KbFigure(
        size: KbFigureSize.hero,
        compact: compact,
        digitSize: compact ? 60 : 64,
        unitSize: compact ? 24 : 26,
        value: '${_recentPages!.length}',
        unit: '篇',
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          crossAxisAlignment: CrossAxisAlignment.baseline,
          textBaseline: TextBaseline.alphabetic,
          children: [
            Expanded(
              child: Text(
                eyebrowTitle,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: kb.uiTextStyle(
                  fontSize: compact ? 16 : 17,
                  fontWeight: FontWeight.w600,
                  height: 1.3,
                  color: kb.ink2,
                ),
              ),
            ),
            const SizedBox(width: 10),
            Text(
              dateText,
              style: kb.tabularTextStyle(
                fontSize: compact ? 12.5 : 14,
                color: kb.ink2,
              ),
            ),
          ],
        ),
        if (figureWidget != null) ...[const SizedBox(height: 2), figureWidget],
        SizedBox(height: compact ? 4 : 6),
        Text(
          statement,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: kb.uiTextStyle(
            fontSize: compact ? 18 : 20,
            fontWeight: FontWeight.w600,
            height: 1.3,
            color: kb.ink,
          ),
        ),
        const SizedBox(height: 2),
        Text(
          note,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: kb.uiTextStyle(
            fontSize: compact ? 13.5 : 15,
            fontWeight: FontWeight.w400,
            height: 1.35,
            color: kb.ink2,
          ),
        ),
      ],
    );
  }

  Widget _buildQuickActions(BuildContext context, {required bool compact}) {
    final tiles = <Widget>[
      _QuickActionTile(
        icon: LucideIcons.filePlus2,
        label: '新建页面',
        amber: true,
        compact: compact,
        onTap: widget.onCreate,
      ),
      if (widget.onQuickCapture != null)
        _QuickActionTile(
          icon: LucideIcons.penLine,
          label: '随手记',
          compact: compact,
          onTap: widget.onQuickCapture!,
        ),
      _ImportQuickActionTile(
        compact: compact,
        hasHtml: widget.onImportHtml != null,
        onImportMarkdown: () {
          if (_authorized()) widget.onImport();
        },
        onImportHtml: () {
          if (_authorized()) widget.onImportHtml?.call();
        },
      ),
      if (widget.onShowAllDocuments != null)
        _QuickActionTile(
          icon: LucideIcons.files,
          label: '全部页面',
          compact: compact,
          onTap: widget.onShowAllDocuments!,
        )
      else if (widget.onSearch != null)
        _QuickActionTile(
          icon: LucideIcons.search,
          label: '搜索知识',
          compact: compact,
          onTap: widget.onSearch!,
        )
      else if (widget.onOpenCaptures != null)
        _QuickActionTile(
          icon: LucideIcons.inbox,
          label: '收集箱',
          compact: compact,
          onTap: widget.onOpenCaptures!,
        ),
    ];

    final gap = compact ? 10.0 : 12.0;
    return LayoutBuilder(
      builder: (context, constraints) {
        if (constraints.maxWidth < 310 && tiles.length > 2) {
          return Column(
            children: [
              Row(
                children: [
                  Expanded(child: tiles[0]),
                  SizedBox(width: gap),
                  Expanded(child: tiles[1]),
                ],
              ),
              SizedBox(height: gap),
              Row(
                children: [
                  for (var i = 2; i < tiles.length; i++) ...[
                    if (i > 2) SizedBox(width: gap),
                    Expanded(child: tiles[i]),
                  ],
                ],
              ),
            ],
          );
        }
        return Semantics(
          container: true,
          label: '快捷操作',
          child: Row(
            children: [
              for (var i = 0; i < tiles.length; i++) ...[
                if (i > 0) SizedBox(width: gap),
                Expanded(child: tiles[i]),
              ],
            ],
          ),
        );
      },
    );
  }

  Widget _recentSection(DateTime now, {required bool compact}) {
    final headerLink = widget.onShowAllDocuments == null
        ? null
        : _SectionLink(label: '全部页面', onTap: widget.onShowAllDocuments!);
    final pages = _recentPages;
    if (pages == null) {
      if (_navigationError != null && !_loadingNavigation) {
        return KbListPanel(
          title: '继续写作',
          trailing: headerLink,
          showDividers: false,
          children: [
            _HomePreviewStatus(
              '最近的页面暂时无法加载',
              onRetry: () => unawaited(_loadNavigation()),
            ),
          ],
        );
      }
      return KbListPanel(
        title: '继续写作',
        trailing: headerLink,
        children: [
          for (var i = 0; i < 3; i++)
            _HomePreviewSkeletonRow(
              compact: compact,
              titleWidthFactor: i.isEven ? 0.58 : 0.42,
              showTrailing: true,
            ),
        ],
      );
    }
    if (pages.isEmpty) {
      return KbListPanel(
        title: '继续写作',
        trailing: headerLink,
        showDividers: false,
        children: const [_HomePreviewStatus('还没有最近访问的页面')],
      );
    }
    return KbListPanel(
      title: '继续写作',
      trailing: headerLink,
      children: [
        for (final (index, page) in pages.indexed)
          KbListRow(
            icon: LucideIcons.fileText,
            title: (page['title'] as String?)?.trim().isNotEmpty == true
                ? page['title'] as String
                : '无标题',
            subtitle: index == 0 ? '最近编辑' : null,
            trailingText: _relative(
              page['visitedAt'] ?? page['updatedAt'],
              now,
            ),
            isCurrent: index == 0,
            dense: !compact,
            showChevron: true,
            onTap: () {
              if (_authorized()) {
                widget.onOpenDocument(page['id'] as String);
              }
            },
          ),
      ],
    );
  }

  Widget _capturesSection(DateTime now, {required bool compact}) {
    final kb = context.kb;
    final previews = _capturePreviews;
    final count = previews?.count;
    final trailing = Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        if ((count ?? 0) > 0) ...[
          Text(
            '$count 条',
            style: kb.tabularTextStyle(
              fontSize: 13,
              fontWeight: FontWeight.w500,
              color: kb.ink2,
            ),
          ),
          const SizedBox(width: 8),
        ],
        if (widget.onOpenCaptures != null)
          _SectionLink(label: '进入收集箱', onTap: widget.onOpenCaptures!),
      ],
    );

    if (previews == null) {
      if (_capturesError != null && !_loadingCaptures) {
        return KbListPanel(
          title: '待整理收集',
          trailing: trailing,
          showDividers: false,
          children: [
            _HomePreviewStatus(
              '收集暂时无法加载',
              onRetry: () => unawaited(_loadCaptures()),
            ),
          ],
        );
      }
      return KbListPanel(
        title: '待整理收集',
        trailing: trailing,
        children: [
          for (var i = 0; i < 3; i++)
            _HomePreviewSkeletonRow(
              compact: compact,
              titleWidthFactor: i.isEven ? 0.68 : 0.48,
              showTrailing: false,
            ),
        ],
      );
    }
    final items = previews.items;
    if (items.isEmpty) {
      return KbListPanel(
        title: '待整理收集',
        trailing: trailing,
        showDividers: false,
        children: const [_HomePreviewStatus('暂无收集卡片')],
      );
    }
    return KbListPanel(
      title: '待整理收集',
      trailing: trailing,
      children: [
        for (final capture in items)
          KbListRow(
            icon: _captureKindGlyph(capture['kind']),
            title:
                (capture['displayTitle'] as String?)?.trim().isNotEmpty == true
                ? capture['displayTitle'] as String
                : (capture['rawText'] as String?)?.trim().isNotEmpty == true
                ? capture['rawText'] as String
                : '未命名收集',
            subtitle: capture['sourceHostname'] as String? ?? '收集',
            trailingText: _relative(capture['createdAt'], now),
            dense: !compact,
            showChevron: true,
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
    );
  }
}

class _SectionLink extends StatefulWidget {
  const _SectionLink({required this.label, required this.onTap});

  final String label;
  final VoidCallback onTap;

  @override
  State<_SectionLink> createState() => _SectionLinkState();
}

class _SectionLinkState extends State<_SectionLink> {
  bool _hovered = false;
  bool _pressed = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final reduced = KbMotion.isReduced(context);
    final fg = _hovered ? kb.ink : kb.ink2;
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
          scale: _pressed && !reduced ? 0.97 : 1.0,
          duration: KbMotion.pressOf(context),
          curve: KbMotion.curve,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 2),
            child: TweenAnimationBuilder<Color?>(
              tween: ColorTween(end: fg),
              duration: KbMotion.overlayOf(context),
              curve: KbMotion.curve,
              builder: (context, color, _) => Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    widget.label,
                    style: kb.uiTextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w500,
                      color: color ?? fg,
                    ),
                  ),
                  const SizedBox(width: 2),
                  Icon(LucideIcons.chevronRight, size: 13.5, color: kb.ink3),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _QuickActionTile extends StatefulWidget {
  const _QuickActionTile({
    required this.icon,
    required this.label,
    required this.onTap,
    this.amber = false,
    this.compact = false,
  });

  final IconData icon;
  final String label;
  final VoidCallback onTap;
  final bool amber;
  final bool compact;

  @override
  State<_QuickActionTile> createState() => _QuickActionTileState();
}

class _QuickActionTileState extends State<_QuickActionTile> {
  bool _hovered = false;
  bool _pressed = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final reduced = KbMotion.isReduced(context);
    final duration = KbMotion.pressOf(context);
    final tile = KbGlassPanel(
      radius: kb.radiusTile,
      height: widget.compact ? 68 : 76,
      child: AnimatedContainer(
        duration: KbMotion.overlayOf(context),
        curve: KbMotion.curve,
        decoration: BoxDecoration(
          color: _hovered || _pressed ? kb.hover : Colors.transparent,
          borderRadius: kb.borderRadiusTile,
        ),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 10),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Icon(
                widget.icon,
                size: 21,
                color: widget.amber ? kb.amber : kb.ink2,
              ),
              const SizedBox(height: 6),
              Text(
                widget.label,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: kb.uiTextStyle(
                  fontSize: 12.5,
                  fontWeight: FontWeight.w500,
                  height: 1.2,
                  color: kb.ink,
                ),
              ),
            ],
          ),
        ),
      ),
    );

    return Semantics(
      button: true,
      label: widget.label,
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
          child: reduced
              ? tile
              : AnimatedScale(
                  scale: _pressed ? 0.97 : 1.0,
                  duration: duration,
                  curve: KbMotion.curve,
                  child: AnimatedOpacity(
                    opacity: _pressed ? 0.7 : 1.0,
                    duration: duration,
                    curve: KbMotion.curve,
                    child: tile,
                  ),
                ),
        ),
      ),
    );
  }
}

class _ImportQuickActionTile extends StatelessWidget {
  const _ImportQuickActionTile({
    required this.compact,
    required this.hasHtml,
    required this.onImportMarkdown,
    required this.onImportHtml,
  });

  final bool compact;
  final bool hasHtml;
  final VoidCallback onImportMarkdown;
  final VoidCallback onImportHtml;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return PopupMenuButton<bool>(
      tooltip: '导入',
      padding: EdgeInsets.zero,
      onSelected: (html) => html ? onImportHtml() : onImportMarkdown(),
      itemBuilder: (menuContext) => [
        kbPopupMenuItem<bool>(
          menuContext,
          value: false,
          icon: LucideIcons.fileUp,
          label: '导入 Markdown',
        ),
        if (hasHtml)
          kbPopupMenuItem<bool>(
            menuContext,
            value: true,
            icon: LucideIcons.code,
            label: '导入 HTML',
          ),
      ],
      child: KbGlassPanel(
        radius: kb.radiusTile,
        height: compact ? 68 : 76,
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 10),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Icon(LucideIcons.upload, size: 21, color: kb.ink2),
            const SizedBox(height: 6),
            Text(
              '导入',
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: kb.uiTextStyle(
                fontSize: 12.5,
                fontWeight: FontWeight.w500,
                height: 1.2,
                color: kb.ink,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _HomePreviewSkeletonRow extends StatelessWidget {
  const _HomePreviewSkeletonRow({
    required this.compact,
    required this.titleWidthFactor,
    required this.showTrailing,
  });

  final bool compact;
  final double titleWidthFactor;
  final bool showTrailing;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return KbSkeleton(
      enabled: true,
      child: ConstrainedBox(
        constraints: BoxConstraints(minHeight: compact ? 66 : 54),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 10),
          child: Row(
            children: [
              Container(
                width: 20,
                height: 20,
                margin: const EdgeInsets.symmetric(horizontal: 5),
                decoration: BoxDecoration(
                  color: kb.well,
                  shape: BoxShape.circle,
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    FractionallySizedBox(
                      widthFactor: titleWidthFactor,
                      alignment: Alignment.centerLeft,
                      child: Container(
                        height: 13,
                        decoration: BoxDecoration(
                          color: kb.well,
                          borderRadius: kb.borderRadiusFull,
                        ),
                      ),
                    ),
                    const SizedBox(height: 7),
                    FractionallySizedBox(
                      widthFactor: 0.28,
                      alignment: Alignment.centerLeft,
                      child: Container(
                        height: 10,
                        decoration: BoxDecoration(
                          color: kb.well,
                          borderRadius: kb.borderRadiusFull,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              if (showTrailing) ...[
                const SizedBox(width: 12),
                Container(
                  width: 44,
                  height: 11,
                  decoration: BoxDecoration(
                    color: kb.well,
                    borderRadius: kb.borderRadiusFull,
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

class _HomePreviewStatus extends StatelessWidget {
  const _HomePreviewStatus(this.label, {this.onRetry});

  final String label;
  final VoidCallback? onRetry;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 14),
      child: Wrap(
        crossAxisAlignment: WrapCrossAlignment.center,
        spacing: 8,
        children: [
          Text(label, style: kb.uiTextStyle(fontSize: 13, color: kb.ink2)),
          if (onRetry != null)
            TextButton(onPressed: onRetry, child: const Text('重试')),
        ],
      ),
    );
  }
}
