import 'dart:async';

import 'package:dio/dio.dart' show CancelToken;
// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../../data/api_client.dart';
import '../../platform/device_time.dart';
import '../../ui/core/ui_core.dart';
import 'workspace_activity_controls.dart';
import 'workspace_activity_data.dart';
import 'workspace_activity_day_details.dart';
import 'workspace_activity_heatmap.dart';
import 'workspace_activity_metrics.dart';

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
              _ActivityHeader(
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
                _buildContent(context, latest, compact: compact),
              ] else if (_error != null)
                WorkspaceActivityRetry(
                  label: '暂时无法加载工作区活动',
                  onRetry: () => unawaited(refresh()),
                )
              else
                _ActivityLoadingSkeleton(compact: compact),
            ],
          ),
        );
      },
    );
  }

  Widget _buildContent(
    BuildContext context,
    _ActivityResult result, {
    required bool compact,
  }) {
    final kb = context.kb;
    final summary = result.summary;
    final daysPerWindow = compact ? 7 : 30;
    final maxOffset = summary.to.difference(summary.from).inDays;
    final skippedDays = _skippedDays.clamp(0, maxOffset);
    final end = summary.to.subtract(Duration(days: skippedDays));
    final first = end.subtract(Duration(days: daysPerWindow - 1));
    final start = first.isBefore(summary.from) ? summary.from : first;
    final days = [
      for (int i = 0; i <= end.difference(start).inDays; i++)
        start.add(Duration(days: i)),
    ];
    final selected = days.contains(_selected) ? _selected! : end;
    final dateLabel = activityDateLabel(
      selected,
      includeYear: selected.year != summary.to.year,
    );
    void select(DateTime day) {
      if (selected == day ||
          day.isBefore(summary.from) ||
          day.isAfter(summary.to)) {
        return;
      }
      setState(() {
        if (day.isBefore(start)) _skippedDays = skippedDays + daysPerWindow;
        if (day.isAfter(end)) {
          _skippedDays = (skippedDays - daysPerWindow).clamp(0, maxOffset);
        }
        _selected = day;
        _showDay = false;
      });
    }

    void changeWindow(int offset) {
      setState(() {
        _skippedDays = skippedDays + offset;
        _selected = null;
        _showDay = false;
      });
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (summary.days != null && days.isNotEmpty) ...[
          WorkspaceActivityHeatmap(
            compact: compact,
            currentYear: summary.to.year,
            days: days,
            selected: selected,
            expanded: _showDay,
            onToggleDetails: () => setState(() => _showDay = !_showDay),
            countsOn: summary.on,
            onSelect: select,
            onPrevious: start.isAfter(summary.from)
                ? () => changeWindow(daysPerWindow)
                : null,
            onNext: skippedDays > 0
                ? () => changeWindow(-skippedDays.clamp(0, daysPerWindow))
                : null,
          ),
          KbAnimatedDisclosure(
            expanded: _showDay,
            child: _showDay
                ? WorkspaceActivityDayDetails(
                    key: ValueKey((selected, result.timeZone)),
                    api: widget.api,
                    date: selected,
                    dateLabel: dateLabel,
                    timeZone: result.timeZone,
                    authorized: widget.authorized,
                    openItem: widget.openItem,
                  )
                : null,
          ),
        ],
        if (summary.days?.isEmpty == true && summary.modelRequests == 0)
          Padding(
            padding: const EdgeInsets.only(top: 6, bottom: 2),
            child: Text(
              '该范围内暂无活动。',
              style: kb.uiTextStyle(fontSize: 12.5, color: kb.ink2),
            ),
          ),
        WorkspaceActivityMetrics(summary: summary, compact: compact),
      ],
    );
  }
}

class _ActivityHeader extends StatelessWidget {
  const _ActivityHeader({
    required this.range,
    required this.compact,
    required this.refreshing,
    required this.onChange,
  });

  final WorkspaceActivityRange range;
  final bool compact;
  final bool refreshing;
  final ValueChanged<WorkspaceActivityRange> onChange;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final title = Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Flexible(
          child: Text(
            '工作区活动',
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: kb.uiTextStyle(
              fontSize: compact ? 15.5 : 17,
              fontWeight: FontWeight.w600,
              height: 1.25,
              color: kb.ink,
            ),
          ),
        ),
        if (refreshing) ...[
          const SizedBox(width: 8),
          KbSpinner(
            key: const ValueKey('workspace-activity-refreshing-spinner'),
            size: 13,
            color: kb.ink2,
            label: '正在刷新工作区活动',
          ),
        ],
      ],
    );
    final ranges = KbSegmentedControl<WorkspaceActivityRange>(
      value: range,
      compact: true,
      semanticLabel: '活动范围',
      options: [
        for (final choice in WorkspaceActivityRange.values)
          KbSegmentedOption<WorkspaceActivityRange>(
            key: ValueKey('workspace-activity-range-${choice.query}'),
            value: choice,
            label: choice.label,
          ),
      ],
      onChanged: onChange,
    );
    return LayoutBuilder(
      builder: (context, constraints) {
        if (constraints.maxWidth < 260 ||
            MediaQuery.textScalerOf(context).scale(12) > 16) {
          return Wrap(
            spacing: 10,
            runSpacing: 6,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [title, ranges],
          );
        }
        return Row(
          children: [
            Expanded(child: title),
            ranges,
          ],
        );
      },
    );
  }
}

class _ActivityLoadingSkeleton extends StatelessWidget {
  const _ActivityLoadingSkeleton({required this.compact});

  final bool compact;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    Widget metricSkeleton() => Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Container(
          width: 72,
          height: 13,
          decoration: BoxDecoration(
            color: kb.well,
            borderRadius: kb.borderRadiusRibbon,
          ),
        ),
        const SizedBox(height: 10),
        Row(
          children: [
            for (var i = 0; i < 3; i++)
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Container(
                      width: 44,
                      height: 11,
                      decoration: BoxDecoration(
                        color: kb.well,
                        borderRadius: kb.borderRadiusRibbon,
                      ),
                    ),
                    const SizedBox(height: 6),
                    Container(
                      width: 34,
                      height: compact ? 18 : 22,
                      decoration: BoxDecoration(
                        color: kb.well,
                        borderRadius: kb.borderRadiusRibbon,
                      ),
                    ),
                  ],
                ),
              ),
          ],
        ),
      ],
    );

    return Semantics(
      key: const ValueKey('workspace-activity-loading-skeleton'),
      label: '正在加载工作区活动',
      liveRegion: true,
      excludeSemantics: true,
      child: KbSkeleton(
        enabled: true,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Align(
              alignment: Alignment.centerLeft,
              child: Container(
                width: 112,
                height: 14,
                margin: const EdgeInsets.symmetric(vertical: 8),
                decoration: BoxDecoration(
                  color: kb.well,
                  borderRadius: kb.borderRadiusRibbon,
                ),
              ),
            ),
            const SizedBox(height: 6),
            Container(
              height: 36,
              decoration: BoxDecoration(
                color: kb.well,
                borderRadius: kb.borderRadiusFull,
              ),
            ),
            const SizedBox(height: 8),
            Container(
              height: compact ? 92 : 98,
              decoration: BoxDecoration(
                color: kb.well,
                borderRadius: kb.borderRadiusTile,
              ),
            ),
            const SizedBox(height: 10),
            Divider(color: kb.hairline, height: 0.5, thickness: 0.5),
            const SizedBox(height: 10),
            if (compact)
              metricSkeleton()
            else
              IntrinsicHeight(
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Expanded(child: metricSkeleton()),
                    VerticalDivider(
                      color: kb.hairline,
                      width: 36,
                      thickness: 0.5,
                    ),
                    Expanded(child: metricSkeleton()),
                  ],
                ),
              ),
          ],
        ),
      ),
    );
  }
}
