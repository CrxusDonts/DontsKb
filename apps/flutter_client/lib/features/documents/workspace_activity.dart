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

typedef _ActivityResult = ({WorkspaceActivitySummary summary, String timeZone});

typedef WorkspaceActivityStateSnapshot = ({
  bool loading,
  bool hasError,
  WorkspaceActivityRange range,
  WorkspaceActivitySummary? summary,
});

class WorkspaceActivity extends StatefulWidget {
  const WorkspaceActivity({
    super.key,
    required this.api,
    required this.authorized,
    required this.openItem,
    this.onStateChanged,
  });

  final ApiClient api;
  final bool Function() authorized;
  final VoidCallback? Function(WorkspaceActivityItem item) openItem;
  final ValueChanged<WorkspaceActivityStateSnapshot>? onStateChanged;

  @override
  State<WorkspaceActivity> createState() => _WorkspaceActivityState();
}

class _WorkspaceActivityState extends State<WorkspaceActivity>
    with WidgetsBindingObserver {
  WorkspaceActivityRange _range = WorkspaceActivityRange.month;
  Future<_ActivityResult>? _loading;
  CancelToken? _request;
  Timer? _midnight;
  DateTime? _loadedOn;
  _ActivityResult? _latest;
  int _skippedDays = 0;
  DateTime? _selected;
  bool _showDay = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    if (widget.authorized()) {
      _startLoad();
      _scheduleMidnight();
    }
  }

  void _emitState({
    required bool loading,
    required bool hasError,
    WorkspaceActivitySummary? summary,
  }) {
    final callback = widget.onStateChanged;
    if (callback == null) return;
    final snapshot = (
      loading: loading,
      hasError: hasError,
      range: _range,
      summary: summary,
    );
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) widget.onStateChanged?.call(snapshot);
    });
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed && widget.authorized()) {
      _refresh();
    } else if (state == AppLifecycleState.paused) {
      _midnight?.cancel();
    }
  }

  void _scheduleMidnight() {
    _midnight?.cancel();
    final now = DateTime.now();
    final next = DateTime(now.year, now.month, now.day + 1);
    _midnight = Timer(next.difference(now), _refresh);
  }

  void _refresh() {
    if (!widget.authorized()) return;
    final today = DateUtils.dateOnly(DateTime.now());
    setState(() {
      if (_loadedOn != today) _resetWindow();
      _startLoad();
    });
    _scheduleMidnight();
  }

  void _resetWindow() {
    _skippedDays = 0;
    _selected = null;
    _showDay = false;
  }

  void _startLoad() {
    _emitState(loading: true, hasError: false, summary: _latest?.summary);
    final loading = _load();
    // Two refreshes can replace a future before FutureBuilder subscribes.
    // The current future still delivers its result or error to the widget.
    loading.ignore();
    _loading = loading;
  }

  Future<_ActivityResult> _load() async {
    _request?.cancel();
    final request = _request = CancelToken();
    final api = widget.api;
    final range = _range;
    _loadedOn = DateUtils.dateOnly(DateTime.now());
    final timeZone = await readDeviceTimeZone() ?? 'UTC';
    if (!mounted || request.isCancelled || !widget.authorized()) {
      throw const ApiException(message: '当前工作区不可用。');
    }
    try {
      final raw = await api.get(
        '/api/v1/workspace/activity',
        query: {'range': range.query, 'timeZone': timeZone},
        cancelToken: request,
      );
      final summary = WorkspaceActivitySummary.fromJson(raw);
      final result = (summary: summary, timeZone: timeZone);
      if (mounted && !request.isCancelled && widget.authorized()) {
        final previous = _latest;
        if (previous != null &&
            (previous.timeZone != timeZone ||
                previous.summary.to != summary.to)) {
          setState(_resetWindow);
        }
        _latest = result;
        _emitState(loading: false, hasError: false, summary: summary);
      }
      return result;
    } catch (_) {
      if (mounted && !request.isCancelled && widget.authorized()) {
        _emitState(loading: false, hasError: true, summary: _latest?.summary);
      }
      rethrow;
    }
  }

  void _changeRange(WorkspaceActivityRange range) {
    if (range == _range || !widget.authorized()) return;
    setState(() {
      _range = range;
      _resetWindow();
      _startLoad();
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
        return KbGlassPanel.clear(
          radius: kb.radiusHeroPanel,
          padding: EdgeInsets.all(compact ? 14 : 16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              _ActivityHeader(
                range: _range,
                compact: compact,
                onChange: _changeRange,
              ),
              SizedBox(height: compact ? 8 : 10),
              if (widget.authorized())
                FutureBuilder<_ActivityResult>(
                  future: _loading,
                  builder: (context, snapshot) {
                    if (!widget.authorized()) return const SizedBox.shrink();
                    if (snapshot.connectionState != ConnectionState.done) {
                      return const WorkspaceActivityLoading('正在加载工作区活动');
                    }
                    if (snapshot.hasError) {
                      return WorkspaceActivityRetry(
                        label: '暂时无法加载工作区活动',
                        onRetry: _refresh,
                      );
                    }
                    return _buildContent(
                      context,
                      snapshot.requireData,
                      compact: compact,
                    );
                  },
                )
              else
                Text(
                  '重新登录后可查看工作区活动。',
                  style: kb.uiTextStyle(fontSize: 13, color: kb.ink2),
                ),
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
          if (_showDay)
            WorkspaceActivityDayDetails(
              key: ValueKey((selected, result.timeZone)),
              api: widget.api,
              date: selected,
              dateLabel: dateLabel,
              timeZone: result.timeZone,
              authorized: widget.authorized,
              openItem: widget.openItem,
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
    required this.onChange,
  });

  final WorkspaceActivityRange range;
  final bool compact;
  final ValueChanged<WorkspaceActivityRange> onChange;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final title = Text(
      '工作区活动',
      style: kb.uiTextStyle(
        fontSize: compact ? 15.5 : 17,
        fontWeight: FontWeight.w600,
        height: 1.25,
        color: kb.ink,
      ),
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
