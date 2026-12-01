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

class WorkspaceActivity extends StatefulWidget {
  const WorkspaceActivity({
    super.key,
    required this.api,
    required this.authorized,
    required this.openItem,
  });

  final ApiClient api;
  final bool Function() authorized;
  final VoidCallback? Function(WorkspaceActivityItem item) openItem;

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
    }
    return result;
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
        return Material(
          color: kb.surface,
          shape: RoundedRectangleBorder(
            side: BorderSide(color: kb.line),
            borderRadius: kb.borderRadiusCard,
          ),
          clipBehavior: Clip.antiAlias,
          child: Padding(
            padding: EdgeInsets.all(compact ? 13 : 20),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                _ActivityHeader(range: _range, onChange: _changeRange),
                const SizedBox(height: 12),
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
                  const Text('重新登录后可查看工作区活动。'),
              ],
            ),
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
    final selectedCounts = summary.on(selected);
    final dateLabel = activityDateLabel(
      selected,
      includeYear: selected.year != summary.to.year,
    );
    final detail =
        '$dateLabel · 编辑 ${selectedCounts.editedPages} 篇 · '
        '收集 ${selectedCounts.newCaptures} 条 · 会话 ${selectedCounts.activeConversations} 个';
    void select(DateTime day) {
      if (selected == day) return;
      setState(() {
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
        WorkspaceActivityMetrics(summary: summary, compact: compact),
        const SizedBox(height: 12),
        Divider(color: kb.line, height: 1),
        if (days.isNotEmpty) ...[
          WorkspaceActivityHeatmap(
            compact: compact,
            currentYear: summary.to.year,
            days: days,
            selected: selected,
            countsOn: summary.on,
            onSelect: select,
            onPrevious: start.isAfter(summary.from)
                ? () => changeWindow(daysPerWindow)
                : null,
            onNext: skippedDays > 0
                ? () => changeWindow(-skippedDays.clamp(0, daysPerWindow))
                : null,
          ),
          const SizedBox(height: 10),
          Divider(color: kb.line, height: 1),
          const SizedBox(height: 2),
          Row(
            children: [
              Expanded(
                child: Text(detail, style: kb.uiTextStyle(fontSize: 11)),
              ),
              TextButton(
                style: TextButton.styleFrom(
                  foregroundColor: kb.fg,
                  padding: const EdgeInsets.symmetric(horizontal: 7),
                  minimumSize: const Size(0, 36),
                  tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                ),
                onPressed: () => setState(() => _showDay = !_showDay),
                child: Text(
                  _showDay ? '收起当天' : '查看当天',
                  style: kb.uiTextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
            ],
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
        if (summary.days.isEmpty)
          Padding(
            padding: const EdgeInsets.only(top: 6, bottom: 2),
            child: Text(
              '该范围内暂无活动。',
              style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
            ),
          ),
      ],
    );
  }
}

class _ActivityHeader extends StatelessWidget {
  const _ActivityHeader({required this.range, required this.onChange});

  final WorkspaceActivityRange range;
  final ValueChanged<WorkspaceActivityRange> onChange;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final title = Text(
      '工作区活动',
      style: kb.serifTextStyle(fontSize: 17, fontWeight: FontWeight.w600),
    );
    final ranges = DecoratedBox(
      decoration: BoxDecoration(
        color: kb.subtle,
        borderRadius: kb.borderRadiusControl,
      ),
      child: Padding(
        padding: const EdgeInsets.all(2),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            for (final choice in WorkspaceActivityRange.values)
              Semantics(
                selected: choice == range,
                child: TextButton(
                  key: ValueKey('workspace-activity-range-${choice.query}'),
                  style: TextButton.styleFrom(
                    backgroundColor: choice == range ? kb.surface : null,
                    foregroundColor: choice == range ? kb.fg : kb.fgMuted,
                    minimumSize: const Size(42, 32),
                    tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                    padding: const EdgeInsets.symmetric(horizontal: 7),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(6),
                    ),
                  ),
                  onPressed: () => onChange(choice),
                  child: Text(
                    choice.label,
                    style: kb.uiTextStyle(
                      fontSize: 12,
                      fontWeight: choice == range ? FontWeight.w600 : null,
                    ),
                  ),
                ),
              ),
          ],
        ),
      ),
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
