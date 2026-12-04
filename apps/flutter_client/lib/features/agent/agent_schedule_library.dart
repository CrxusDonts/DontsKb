import 'dart:async';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/workspace_shell.dart';
import '../../data/api_client.dart';
import '../../platform/window_chrome.dart';
import '../../ui/core/ui_core.dart';
import 'agent_location.dart';
import 'agent_conversation_schedules.dart';
import 'agent_protocol.dart';
import 'agent_schedule_time.dart';

class AgentScheduleLibrary extends StatefulWidget {
  const AgentScheduleLibrary({
    super.key,
    required this.api,
    required this.location,
    required this.reloadToken,
    required this.onNavigate,
  });
  final ApiClient api;
  final AgentLocation location;
  final int reloadToken;
  final ValueChanged<AgentLocation> onNavigate;
  @override
  State<AgentScheduleLibrary> createState() => _AgentScheduleLibraryState();
}

class _AgentScheduleLibraryState extends State<AgentScheduleLibrary>
    with WidgetsBindingObserver {
  static const pageSize = 20;
  int page = 1, total = 0, request = 0;
  List<Map<String, dynamic>> rows = [];
  bool loading = false;
  bool backgroundRefresh = false;
  String? error;
  Timer? timer;
  bool get runs => widget.location.view == AgentView.runs;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _load();
    timer = Timer.periodic(const Duration(seconds: 30), (_) {
      if (WidgetsBinding.instance.lifecycleState == AppLifecycleState.resumed &&
          !loading) {
        _load(background: true);
      }
    });
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) _load(background: true);
  }

  @override
  void didUpdateWidget(AgentScheduleLibrary oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.location != oldWidget.location) {
      page = 1;
      rows = [];
      total = 0;
      _load();
    } else if (oldWidget.reloadToken != widget.reloadToken) {
      _load();
    }
  }

  @override
  void dispose() {
    timer?.cancel();
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  Future<void> _load({int? targetPage, bool background = false}) async {
    final id = ++request, desired = targetPage ?? page;
    setState(() {
      loading = true;
      backgroundRefresh = background;
      error = null;
    });
    try {
      final result = agentMap(
        await widget.api.get(
          '/api/v1/agent/schedules${runs ? '/runs' : ''}',
          query: {
            'page': desired,
            'pageSize': pageSize,
            'scheduleId': ?widget.location.schedule,
          },
        ),
      );
      if (!mounted || request != id) return;
      final count = result['total'] as int;
      final last = (count / pageSize).ceil();
      if (desired > 1 && desired > last) {
        await _load(targetPage: last < 1 ? 1 : last, background: background);
        return;
      }
      setState(() {
        rows = agentList(result['items']);
        total = count;
        page = desired;
      });
    } catch (_) {
      if (mounted && request == id) setState(() => error = '读取定时任务失败，请重试。');
    } finally {
      if (mounted && request == id) setState(() => loading = false);
    }
  }

  String _date(Object? raw) {
    final time = DateTime.tryParse('$raw');
    return time == null ? '—' : localScheduleInstant(time);
  }

  String _runStatus(Object? value) => switch (value) {
    'completed' => '已完成',
    'running' => '运行中',
    'queued' => '排队中',
    'cancelled' => '已取消',
    'failed' => '失败',
    'blocked' => '受阻',
    'waiting_confirmation' => '等待确认',
    'stopping' => '正在停止',
    _ => '${value ?? '—'}',
  };

  void _open(Map<String, dynamic> row, String field) {
    if (row['conversationId'] case final String conversation) {
      widget.onNavigate(
        agentLocation(
          AgentView.conversation,
          conversation: conversation,
          task: row[field] as String?,
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final sidebarCollapsed = WorkspaceSidebarChromeScope.isCollapsedOf(context);
    final drawer = WorkspaceMobileDrawerScope.maybeOf(context);
    final compact = drawer?.isCompact == true;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (compact || sidebarCollapsed)
          WindowDragArea(
            child: Container(
              height: kMacTitlebarHeight,
              padding: const EdgeInsets.symmetric(horizontal: 10),
              decoration: BoxDecoration(
                color: kb.paper,
                border: Border(
                  bottom: BorderSide(color: kb.line.withValues(alpha: 0.6)),
                ),
              ),
              child: Row(
                children: [
                  const WorkspaceMobileDrawerButton(),
                  if (sidebarCollapsed) ...const [
                    MacTrafficLightSpacer(),
                    SizedBox(width: 40),
                  ],
                  if (compact)
                    WorkspaceIconButton(
                      tooltip: '返回 Agent',
                      icon: LucideIcons.arrowLeft,
                      size: 30,
                      iconSize: 16,
                      onPressed: () =>
                          widget.onNavigate(agentLocation(AgentView.home)),
                    ),
                  const SizedBox(width: 4),
                  Text(
                    '定时任务',
                    style: kb.uiTextStyle(
                      fontSize: 14,
                      fontWeight: FontWeight.w600,
                      color: kb.fg,
                    ),
                  ),
                ],
              ),
            ),
          ),
        Expanded(
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 768),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Padding(
                    padding: const EdgeInsets.fromLTRB(20, 18, 12, 8),
                    child: Row(
                      children: [
                        Expanded(
                          child: Text(
                            '定时任务',
                            style: kb.serifTextStyle(
                              fontSize: 24,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ),
                        IconButton(
                          tooltip: '刷新定时任务',
                          icon: loading && !backgroundRefresh && rows.isNotEmpty
                              ? const KbSpinner(label: '正在刷新定时任务')
                              : const Icon(LucideIcons.refreshCw, size: 16),
                          onPressed: loading ? null : _load,
                        ),
                      ],
                    ),
                  ),
                  Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 16),
                    child: Wrap(
                      spacing: 8,
                      children: [
                        SegmentedButton<bool>(
                          showSelectedIcon: false,
                          segments: const [
                            ButtonSegment(
                              value: false,
                              label: Text('所有计划'),
                              icon: Icon(LucideIcons.calendarClock, size: 16),
                            ),
                            ButtonSegment(
                              value: true,
                              label: Text('运行记录'),
                              icon: Icon(LucideIcons.history, size: 16),
                            ),
                          ],
                          selected: {runs},
                          onSelectionChanged: (choice) => widget.onNavigate(
                            agentLocation(
                              choice.single
                                  ? AgentView.runs
                                  : AgentView.schedules,
                            ),
                          ),
                        ),
                        if (widget.location.schedule != null)
                          InputChip(
                            label: const Text('所选计划'),
                            deleteButtonTooltipMessage: '移除计划筛选',
                            onDeleted: () => widget.onNavigate(
                              agentLocation(AgentView.runs),
                            ),
                          ),
                      ],
                    ),
                  ),
                  if (error != null)
                    TextButton(onPressed: _load, child: Text(error!)),
                  Expanded(
                    child: rows.isEmpty
                        ? Center(
                            child: loading
                                ? KbSpinner(
                                    size: 24,
                                    label: runs ? '正在读取运行记录' : '正在读取定时计划',
                                  )
                                : Text(
                                    error != null
                                        ? ''
                                        : runs
                                        ? '暂无运行记录'
                                        : '暂无定时计划',
                                  ),
                          )
                        : ListView.separated(
                            key: PageStorageKey(widget.location),
                            padding: const EdgeInsets.all(16),
                            itemCount: rows.length,
                            separatorBuilder: (_, _) =>
                                const SizedBox(height: 8),
                            itemBuilder: (context, index) {
                              final row = rows[index];
                              final cron = row['cron'] as String?;
                              final occurrence =
                                  row['type'] == 'cron' && cron != null
                                  ? ScheduleCron.parse(cron).describe(cron)
                                  : '单次执行';
                              return Material(
                                color: kb.surface,
                                shape: RoundedRectangleBorder(
                                  side: BorderSide(color: kb.line),
                                  borderRadius: kb.borderRadiusCard,
                                ),
                                child: Padding(
                                  padding: const EdgeInsets.all(14),
                                  child: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        '${row['instruction']}',
                                        style: kb.uiTextStyle(
                                          fontSize: 15,
                                          fontWeight: FontWeight.w600,
                                        ),
                                      ),
                                      Text(
                                        '${runs ? _runStatus(row['status']) : agentScheduleStatusLabel(row['status'] as String)} · ${runs ? _date(row['scheduledFor']) : '$occurrence · ${row['timeZone']}'}',
                                        style: kb.uiTextStyle(
                                          fontSize: 12,
                                          color: kb.fgMuted,
                                        ),
                                      ),
                                      if (!runs && row['nextRunAt'] != null)
                                        Text(
                                          '下次运行 ${_date(row['nextRunAt'])}',
                                          style: kb.uiTextStyle(
                                            fontSize: 12,
                                            color: kb.fgMuted,
                                          ),
                                        ),
                                      if (runs &&
                                          row['resultSummary'] is String)
                                        Text(
                                          row['resultSummary'] as String,
                                          style: kb.uiTextStyle(fontSize: 13),
                                        ),
                                      Wrap(
                                        children: [
                                          TextButton.icon(
                                            icon: const Icon(
                                              LucideIcons.messagesSquare,
                                              size: 14,
                                            ),
                                            onPressed: () =>
                                                _open(row, 'createdByTaskId'),
                                            label: Text(
                                              '${row['conversationTitle'] ?? '原对话'}',
                                            ),
                                          ),
                                          if (runs)
                                            TextButton(
                                              onPressed: () =>
                                                  _open(row, 'taskId'),
                                              child: const Text('查看本次任务'),
                                            )
                                          else
                                            TextButton(
                                              onPressed: () =>
                                                  widget.onNavigate(
                                                    agentLocation(
                                                      AgentView.runs,
                                                      schedule:
                                                          row['id'] as String,
                                                    ),
                                                  ),
                                              child: const Text('查看运行记录'),
                                            ),
                                        ],
                                      ),
                                    ],
                                  ),
                                ),
                              );
                            },
                          ),
                  ),
                  if (total > pageSize)
                    Row(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        IconButton(
                          tooltip: '上一页',
                          onPressed: page > 1 && !loading
                              ? () => _load(targetPage: page - 1)
                              : null,
                          icon: const Icon(LucideIcons.chevronLeft),
                        ),
                        Text('$page / ${(total / pageSize).ceil()}'),
                        IconButton(
                          tooltip: '下一页',
                          onPressed: page * pageSize < total && !loading
                              ? () => _load(targetPage: page + 1)
                              : null,
                          icon: const Icon(LucideIcons.chevronRight),
                        ),
                      ],
                    ),
                ],
              ),
            ),
          ),
        ),
      ],
    );
  }
}
