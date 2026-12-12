import 'dart:async';
import 'dart:math' as math;

// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../../app/workspace_navigation.dart';
import '../../app/workspace_shell.dart';
import '../../data/api_client.dart';
import '../../platform/window_chrome.dart';
import 'document_ui_helpers.dart';
import 'workspace_activity.dart';
import 'workspace_activity_data.dart';
import 'workspace_home_hero.dart';
import 'workspace_home_previews.dart';
import 'workspace_home_quick_actions.dart';

class _HomeAccountCache {
  WorkspaceHomePages? pages;
  List<Map>? captures;
  int? captureCount;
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
  WorkspaceHomePages? _pages;
  bool _loadingNavigation = false;
  Object? _navigationError;
  int _navigationSequence = 0;
  List<Map>? _captures;
  int? _captureCount;
  bool _loadingCaptures = false;
  Object? _capturesError;
  int _capturesSequence = 0;
  late WorkspaceActivityStateSnapshot _activityState;

  Object? get _cacheScope => widget.authenticatedScope == null ? null : _owner;

  bool _authorized() =>
      widget.authenticatedScope == null ||
      (_owner != null && _owner == widget.authenticatedScope?.call());

  @override
  void initState() {
    super.initState();
    if (_authorized()) {
      final cached = WorkspaceHome._peekAccountCache(widget.api, _cacheScope);
      if (cached != null) {
        _pages = cached.pages;
        _captures = cached.captures;
        _captureCount = cached.captureCount;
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
      final items = (
        recent: (data['recent'] as List).cast<Map>(),
        favorites: (data['favorites'] as List?)?.cast<Map>() ?? const <Map>[],
      );
      if (!mounted || sequence != _navigationSequence || !_authorized()) return;
      WorkspaceHome._ensureAccountCache(widget.api, _cacheScope).pages = items;
      setState(() {
        _pages = items;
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
    // 列表和统计分别显示，统计不可用时仍可打开已返回的卡片。
    unawaited(_loadCaptureCount(sequence));
    try {
      final result = await widget.api.get(
        '/api/v1/captures',
        query: {'view': 'recent', 'limit': 3},
      ) as Map;
      final items = (result['items'] as List).cast<Map>().take(3).toList();
      if (!mounted || sequence != _capturesSequence || !_authorized()) return;
      WorkspaceHome._ensureAccountCache(widget.api, _cacheScope).captures =
          items;
      setState(() {
        _captures = items;
        _loadingCaptures = false;
        _capturesError = null;
      });
    } catch (error) {
      if (!mounted || sequence != _capturesSequence || !_authorized()) return;
      setState(() {
        _loadingCaptures = false;
        _capturesError = error;
      });
    }
  }

  Future<void> _loadCaptureCount(int sequence) async {
    int? count;
    try {
      final stats = await widget.api.get('/api/v1/captures/stats') as Map;
      count = stats['total'] as int?;
    } catch (_) {
      // 统计失败不能把未知数量显示成零，也不影响列表的错误处理。
    }
    if (!mounted || sequence != _capturesSequence || !_authorized()) return;
    WorkspaceHome._ensureAccountCache(widget.api, _cacheScope).captureCount =
        count;
    setState(() => _captureCount = count);
    if (count != null) widget.onCaptureCountChanged?.call(count);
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
                WorkspaceHomeRecentSection(
                  now: now,
                  compact: compact,
                  pages: _pages,
                  loading: _loadingNavigation,
                  error: _navigationError,
                  onRetry: () => unawaited(_loadNavigation()),
                  onShowAllDocuments: widget.onShowAllDocuments,
                  onOpenDocument: (id) {
                    if (_authorized()) widget.onOpenDocument(id);
                  },
                ),
                if (widget.onOpenCaptures != null)
                  WorkspaceHomeCapturesSection(
                    now: now,
                    compact: compact,
                    items: _captures,
                    count: _captureCount,
                    loading: _loadingCaptures,
                    error: _capturesError,
                    onRetry: () => unawaited(_loadCaptures()),
                    onOpenCaptures: widget.onOpenCaptures,
                    onOpenCapture: (id) {
                      if (!_authorized()) return;
                      final open = widget.onOpenCapture;
                      if (id is String && open != null) {
                        open(id);
                      } else {
                        widget.onOpenCaptures?.call();
                      }
                    },
                  ),
              ];
              return Padding(
                padding: EdgeInsets.fromLTRB(
                  compact ? 20 : 28,
                  14,
                  compact ? 20 : 28,
                  math.max(44.0, bottomClearance + 20.0),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    WorkspaceHomeHero(
                      now: now,
                      compact: compact,
                      username: widget.username,
                      activityState: _activityState,
                    ),
                    const SizedBox(height: 12),
                    WorkspaceHomeQuickActions(
                      compact: compact,
                      onCreate: widget.onCreate,
                      onQuickCapture: widget.onQuickCapture,
                      onImportMarkdown: () {
                        if (_authorized()) widget.onImport();
                      },
                      onImportHtml: widget.onImportHtml == null
                          ? null
                          : () {
                              if (_authorized()) widget.onImportHtml?.call();
                            },
                      onShowAllDocuments: widget.onShowAllDocuments,
                      onSearch: widget.onSearch,
                      onOpenCaptures: widget.onOpenCaptures,
                    ),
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
                    SizedBox(height: compact ? 20 : 24),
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
            WorkspaceHomeMobileTopBar(
              drawer: drawer,
              onQuickCapture: widget.onQuickCapture,
              onSearch: widget.onSearch,
            )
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
}
