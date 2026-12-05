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
  List<Map>? recentPages;
  WorkspaceHomeCapturePreviews? capturePreviews;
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
  WorkspaceHomeCapturePreviews? _capturePreviews;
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
                  pages: _recentPages,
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
                    previews: _capturePreviews,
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
                  compact ? 10 : 10,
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
                      recentPages: _recentPages,
                      captureTotal: _captureTotal,
                    ),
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
