import 'dart:async';

import 'package:dio/dio.dart' show CancelToken;
// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../../data/api_client.dart';
import '../../platform/device_time.dart';
import '../../ui/core/ui_core.dart';
import 'workspace_activity_controls.dart';
import 'workspace_activity_data.dart';
import 'workspace_activity_sections.dart';

typedef _ActivityResult = ({
  WorkspaceActivitySummary summary,
  WorkspaceActivityRange range,
  String timeZone,
  DateTime loadedAt,
});

typedef WorkspaceActivityStateSnapshot = ({
  bool loading,
  bool hasError,
  WorkspaceActivityRange range,
  WorkspaceActivityRange? summaryRange,
  WorkspaceActivitySummary? summary,
});

class _ActivityAccountCache {
  WorkspaceActivityRange lastRange = WorkspaceActivityRange.month;
  final Map<WorkspaceActivityRange, _ActivityResult> byRange =
      <WorkspaceActivityRange, _ActivityResult>{};
}

class WorkspaceActivity extends StatefulWidget {
  const WorkspaceActivity({
    super.key,
    required this.api,
    required this.authorized,
    required this.openItem,
    this.cacheScope,
    this.onStateChanged,
  });

  final ApiClient api;
  final bool Function() authorized;
  final VoidCallback? Function(WorkspaceActivityItem item) openItem;
  final Object? cacheScope;
  final ValueChanged<WorkspaceActivityStateSnapshot>? onStateChanged;

  static final _cacheByApi = Expando<Map<Object, _ActivityAccountCache>>();
  static final _defaultScope = Object();

  static _ActivityAccountCache? _peekAccountCache(
    ApiClient api,
    Object? scope,
  ) {
    final byAccount = _cacheByApi[api];
    if (byAccount == null) return null;
    return byAccount[scope ?? _defaultScope];
  }

  static _ActivityAccountCache _ensureAccountCache(
    ApiClient api,
    Object? scope,
  ) {
    var byAccount = _cacheByApi[api];
    if (byAccount == null) {
      byAccount = <Object, _ActivityAccountCache>{};
      _cacheByApi[api] = byAccount;
    }
    return byAccount.putIfAbsent(
      scope ?? _defaultScope,
      _ActivityAccountCache.new,
    );
  }

  /// Returns the latest cached activity snapshot for [api] and [cacheScope],
  /// allowing [WorkspaceHome] to hydrate its Hero synchronously on remount.
  static WorkspaceActivityStateSnapshot? peekCachedState(
    ApiClient api, {
    Object? cacheScope,
  }) {
    final accountCache = _peekAccountCache(api, cacheScope);
    if (accountCache == null) return null;
    final entry =
        accountCache.byRange[accountCache.lastRange] ??
        accountCache.byRange[WorkspaceActivityRange.month] ??
        (accountCache.byRange.isEmpty
            ? null
            : accountCache.byRange.values.first);
    if (entry == null) return null;
    return (
      loading: false,
      hasError: false,
      range: accountCache.lastRange,
      summaryRange: entry.range,
      summary: entry.summary,
    );
  }

  /// Clears all cached activity entries bound to [api] (e.g. on account switch
  /// or sign-out).
  static void clearCacheForApi(ApiClient api) {
    _cacheByApi[api]?.clear();
  }

  @override
  State<WorkspaceActivity> createState() => WorkspaceActivityState();
}

class WorkspaceActivityState extends State<WorkspaceActivity>
    with WidgetsBindingObserver {
  static const _focusRefreshCooldown = Duration(seconds: 30);

  WorkspaceActivityRange _range = WorkspaceActivityRange.month;
  CancelToken? _request;
  int _requestSequence = 0;
  Timer? _midnight;
  DateTime? _loadedOn;
  DateTime? _lastCompletedAt;
  bool _wasBackgrounded = false;
  _ActivityResult? _latest;
  bool _loading = false;
  Object? _error;
  int _skippedDays = 0;
  DateTime? _selected;
  bool _showDay = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    if (widget.authorized()) {
      final cached = WorkspaceActivity._peekAccountCache(
        widget.api,
        widget.cacheScope,
      );
      if (cached != null) {
        _range = cached.lastRange;
        final entry =
            cached.byRange[_range] ??
            cached.byRange[WorkspaceActivityRange.month] ??
            (cached.byRange.isEmpty ? null : cached.byRange.values.first);
        if (entry != null) {
          _latest = entry;
          _loadedOn = DateUtils.dateOnly(entry.loadedAt);
          _lastCompletedAt = entry.loadedAt;
        }
      }
      unawaited(_startLoad());
      _scheduleMidnight();
    }
  }

  void _emitState({
    required bool loading,
    required bool hasError,
    _ActivityResult? latest,
  }) {
    final callback = widget.onStateChanged;
    if (callback == null) return;
    final snapshot = (
      loading: loading,
      hasError: hasError,
      range: _range,
      summaryRange: latest?.range,
      summary: latest?.summary,
    );
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) widget.onStateChanged?.call(snapshot);
    });
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.paused ||
        state == AppLifecycleState.hidden) {
      _wasBackgrounded = true;
      _midnight?.cancel();
      return;
    }
    if (state == AppLifecycleState.resumed && widget.authorized()) {
      final wasBackgrounded = _wasBackgrounded;
      _wasBackgrounded = false;
      final today = DateUtils.dateOnly(DateTime.now());
      final dayChanged = _loadedOn != null && _loadedOn != today;
      final stale =
          _lastCompletedAt == null ||
          DateTime.now().difference(_lastCompletedAt!) >= _focusRefreshCooldown;
      if (wasBackgrounded || dayChanged || stale) {
        unawaited(refresh());
      } else {
        _scheduleMidnight();
      }
    }
  }

  void _scheduleMidnight() {
    _midnight?.cancel();
    final now = DateTime.now();
    final next = DateTime(now.year, now.month, now.day + 1);
    _midnight = Timer(next.difference(now), () => unawaited(refresh()));
  }

  /// Refreshes activity data in place without discarding already-loaded content.
  Future<void> refresh() async {
    if (!mounted || !widget.authorized()) return;
    final today = DateUtils.dateOnly(DateTime.now());
    setState(() {
      if (_loadedOn != null && _loadedOn != today) _resetWindow();
      _loading = true;
      _error = null;
    });
    _scheduleMidnight();
    await _startLoad();
  }

  void _resetWindow() {
    _skippedDays = 0;
    _selected = null;
    _showDay = false;
  }

  Future<void> _startLoad() async {
    final sequence = ++_requestSequence;
    _request?.cancel();
    final request = _request = CancelToken();
    final api = widget.api;
    final range = _range;
    final now = DateTime.now();
    _loadedOn = DateUtils.dateOnly(now);
    _loading = true;
    _error = null;
    _emitState(loading: true, hasError: false, latest: _latest);

    final timeZone = await readDeviceTimeZone() ?? 'UTC';
    if (!mounted ||
        sequence != _requestSequence ||
        request.isCancelled ||
        !widget.authorized()) {
      return;
    }
    try {
      final raw = await api.get(
        '/api/v1/workspace/activity',
        query: {'range': range.query, 'timeZone': timeZone},
        cancelToken: request,
      );
      if (!mounted ||
          sequence != _requestSequence ||
          request.isCancelled ||
          !widget.authorized()) {
        return;
      }
      final summary = WorkspaceActivitySummary.fromJson(raw);
      final completedAt = DateTime.now();
      final result = (
        summary: summary,
        range: range,
        timeZone: timeZone,
        loadedAt: completedAt,
      );
      final accountCache = WorkspaceActivity._ensureAccountCache(
        api,
        widget.cacheScope,
      );
      accountCache.lastRange = range;
      accountCache.byRange[range] = result;
      setState(() {
        final previous = _latest;
        if (previous != null &&
            (previous.range != range ||
                previous.timeZone != timeZone ||
                previous.summary.to != summary.to)) {
          _resetWindow();
        }
        _latest = result;
        _lastCompletedAt = completedAt;
        _loading = false;
        _error = null;
      });
      _emitState(loading: false, hasError: false, latest: result);
    } catch (error) {
      if (!mounted ||
          sequence != _requestSequence ||
          request.isCancelled ||
          !widget.authorized()) {
        return;
      }
      setState(() {
        _loading = false;
        _error = error;
      });
      _emitState(loading: false, hasError: true, latest: _latest);
    }
  }

  void _changeRange(WorkspaceActivityRange range) {
    if (range == _range || !widget.authorized()) return;
    final accountCache = WorkspaceActivity._peekAccountCache(
      widget.api,
      widget.cacheScope,
    );
    final cached = accountCache?.byRange[range];
    if (accountCache != null) {
      accountCache.lastRange = range;
    }
    setState(() {
      _range = range;
      _error = null;
      if (cached != null) {
        _latest = cached;
        _resetWindow();
      }
      unawaited(_startLoad());
    });
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _midnight?.cancel();
    _request?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return LayoutBuilder(
      builder: (context, constraints) {
        final compact = constraints.maxWidth < 640;
        final latest = _latest;
        return KbGlassPanel.clear(
          radius: kb.radiusHeroPanel,
          padding: EdgeInsets.all(compact ? 14 : 16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              WorkspaceActivityHeader(
                range: _range,
                compact: compact,
                refreshing: _loading && latest != null,
                onChange: _changeRange,
              ),
              SizedBox(height: compact ? 8 : 10),
              if (!widget.authorized())
                Text(
                  '重新登录后可查看工作区活动。',
                  style: kb.uiTextStyle(fontSize: 13, color: kb.ink2),
                )
              else if (latest != null) ...[
                if (_error != null && !_loading)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 6),
                    child: WorkspaceActivityRetry(
                      label: '暂时无法刷新工作区活动',
                      onRetry: () => unawaited(refresh()),
                    ),
                  ),
                WorkspaceActivityContent(
                  api: widget.api,
                  summary: latest.summary,
                  timeZone: latest.timeZone,
                  compact: compact,
                  skippedDays: _skippedDays,
                  selectedDay: _selected,
                  showDay: _showDay,
                  authorized: widget.authorized,
                  openItem: widget.openItem,
                  onToggleDetails: () => setState(() => _showDay = !_showDay),
                  onSelectDay: (day, nextSkippedDays) {
                    setState(() {
                      if (nextSkippedDays != null) {
                        _skippedDays = nextSkippedDays;
                      }
                      _selected = day;
                      _showDay = false;
                    });
                  },
                  onChangeWindow: (nextSkippedDays) {
                    setState(() {
                      _skippedDays = nextSkippedDays;
                      _selected = null;
                      _showDay = false;
                    });
                  },
                ),
              ] else if (_error != null)
                WorkspaceActivityRetry(
                  label: '暂时无法加载工作区活动',
                  onRetry: () => unawaited(refresh()),
                )
              else
                WorkspaceActivityLoadingSkeleton(compact: compact),
            ],
          ),
        );
      },
    );
  }
}
