import 'dart:async';
import 'dart:math' as math;

import 'package:dio/dio.dart' show CancelToken;
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../data/api_client.dart';
import '../features/documents/workspace_activity.dart';
import '../features/documents/workspace_activity_data.dart';
import '../features/documents/workspace_activity_heatmap.dart';
import '../platform/device_time.dart';
import '../ui/core/ui_core.dart';

/// Compact Writing Activity summary card inside [WorkspaceMobileAccountSheet]
/// reusing `/api/v1/workspace/activity` with an inline expandable heatmap
/// (strictly WebView-safe, zero `BackdropFilter`).
class WorkspaceMobileActivityCard extends StatefulWidget {
  const WorkspaceMobileActivityCard({
    super.key,
    required this.api,
    required this.authorized,
    this.cacheScope,
  });

  final ApiClient api;
  final bool Function() authorized;
  final Object? cacheScope;

  @override
  State<WorkspaceMobileActivityCard> createState() =>
      _WorkspaceMobileActivityCardState();
}

class _WorkspaceMobileActivityCardState
    extends State<WorkspaceMobileActivityCard> {
  static const int _heatmapWindowDays = 14;

  WorkspaceActivitySummary? _summary;
  bool _loading = false;
  bool _error = false;
  bool _expanded = false;
  int _skippedDays = 0;
  DateTime? _selectedDay;
  CancelToken? _request;

  @override
  void initState() {
    super.initState();
    final cached = WorkspaceActivity.peekCachedState(
      widget.api,
      cacheScope: widget.cacheScope,
    );
    if (cached?.summary != null) {
      _summary = cached!.summary;
      _selectedDay = cached.summary!.to;
    }
    if (widget.authorized()) {
      unawaited(_loadActivity());
    }
  }

  @override
  void dispose() {
    _request?.cancel();
    super.dispose();
  }

  Future<void> _loadActivity() async {
    _request?.cancel();
    final token = _request = CancelToken();
    setState(() {
      _loading = true;
      _error = false;
    });
    final timeZone = await readDeviceTimeZone() ?? 'UTC';
    if (!mounted || token.isCancelled || !widget.authorized()) return;
    try {
      final raw = await widget.api.get(
        '/api/v1/workspace/activity',
        query: {
          'range': WorkspaceActivityRange.month.query,
          'timeZone': timeZone,
        },
        cancelToken: token,
      );
      if (!mounted || token.isCancelled || !widget.authorized()) return;
      final summary = WorkspaceActivitySummary.fromJson(raw);
      setState(() {
        _summary = summary;
        _selectedDay ??= summary.to;
        _loading = false;
        _error = false;
      });
    } catch (_) {
      if (!mounted || token.isCancelled) return;
      setState(() {
        _loading = false;
        _error = true;
      });
    }
  }

  List<DateTime> _windowDays(WorkspaceActivitySummary summary) {
    final totalDays = math.max(
      1,
      summary.to.difference(summary.from).inDays + 1,
    );
    final windowSize = math.min(_heatmapWindowDays, totalDays);
    final maxSkip = math.max(0, totalDays - windowSize);
    final clampedSkip = _skippedDays.clamp(0, maxSkip);
    final end = summary.to.subtract(Duration(days: clampedSkip));
    return <DateTime>[
      for (var i = windowSize - 1; i >= 0; i--)
        end.subtract(Duration(days: i)),
    ];
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final authorized = widget.authorized();
    final summary = _summary;
    final activeDays = summary?.activeDays;
    final editedPages = summary?.counts.editedPages;
    final newCaptures = summary?.counts.newCaptures;

    final String headline;
    final String detail;
    if (!authorized) {
      headline = '写作活跃';
      detail = '重新登录后查看最近 30 天统计';
    } else if (summary != null) {
      headline = activeDays != null ? '近 30 天活跃 $activeDays 天' : '近 30 天写作活跃';
      final parts = <String>[
        if (editedPages != null) '编辑 $editedPages 篇',
        if (newCaptures != null) '收集 $newCaptures 条',
      ];
      detail = parts.isEmpty ? '点击展开写作热图' : parts.join(' · ');
    } else if (_error) {
      headline = '写作活跃暂不可用';
      detail = '点击重试加载';
    } else {
      headline = '正在读取写作活跃…';
      detail = '最近 30 天统计';
    }

    final days = summary != null ? _windowDays(summary) : const <DateTime>[];
    final canGoPrevious =
        summary != null && days.isNotEmpty && days.first.isAfter(summary.from);
    final canGoNext =
        summary != null && days.isNotEmpty && days.last.isBefore(summary.to);
    final selected =
        (days.isNotEmpty && _selectedDay != null && days.contains(_selectedDay))
        ? _selectedDay!
        : (days.isNotEmpty ? days.last : null);

    return DecoratedBox(
      key: const ValueKey('account-sheet-activity-card'),
      decoration: BoxDecoration(
        color: kb.well.withValues(alpha: 0.65),
        borderRadius: kb.borderRadiusTile,
        border: Border.all(color: kb.hairline, width: 0.5),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          GestureDetector(
            key: const ValueKey('account-sheet-activity-toggle'),
            behavior: HitTestBehavior.opaque,
            onTap: () {
              if (!authorized) return;
              if (_error && summary == null) {
                unawaited(_loadActivity());
                return;
              }
              if (summary == null) return;
              setState(() => _expanded = !_expanded);
            },
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
              child: Row(
                children: <Widget>[
                  Icon(LucideIcons.flame, size: 18, color: kb.amber),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: <Widget>[
                        Text(
                          headline,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: kb.tabularTextStyle(
                            fontSize: 14.5,
                            fontWeight: FontWeight.w600,
                            color: kb.ink,
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          detail,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: kb.tabularTextStyle(
                            fontSize: 12.5,
                            color: kb.ink2,
                          ),
                        ),
                      ],
                    ),
                  ),
                  if (_loading && summary == null)
                    SizedBox(
                      width: 16,
                      height: 16,
                      child: KbSpinner(color: kb.ink2),
                    )
                  else if (summary != null)
                    AnimatedRotation(
                      turns: _expanded ? 0.5 : 0.0,
                      duration: KbMotion.fastOf(context),
                      curve: KbMotion.curve,
                      child: Icon(
                        LucideIcons.chevronDown,
                        size: 16,
                        color: kb.ink2,
                      ),
                    ),
                ],
              ),
            ),
          ),
          if (_expanded &&
              summary != null &&
              summary.days != null &&
              selected != null) ...<Widget>[
            Divider(height: 0.5, thickness: 0.5, color: kb.hairline),
            Padding(
              key: const ValueKey('account-sheet-activity-heatmap'),
              padding: const EdgeInsets.fromLTRB(12, 10, 12, 12),
              child: WorkspaceActivityHeatmap(
                compact: true,
                currentYear: DateTime.now().year,
                days: days,
                selected: selected,
                countsOn: summary.on,
                expanded: false,
                onToggleDetails: () {},
                onSelect: (day) => setState(() => _selectedDay = day),
                onPrevious: canGoPrevious
                    ? () => setState(() {
                        _skippedDays += 7;
                        _selectedDay = null;
                      })
                    : null,
                onNext: canGoNext
                    ? () => setState(() {
                        _skippedDays = math.max(0, _skippedDays - 7);
                        _selectedDay = null;
                      })
                    : null,
              ),
            ),
          ],
        ],
      ),
    );
  }
}
