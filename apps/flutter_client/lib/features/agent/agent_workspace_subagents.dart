import 'dart:async';
import 'dart:math' as math;

import 'package:dio/dio.dart';
// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../app/responsive_layout.dart';
import '../../ui/core/ui_core.dart';
import 'agent_controller.dart';
import 'agent_delegated_tasks.dart';
import 'agent_execution_detail_view.dart';
import 'agent_execution_details.dart';
import 'agent_protocol.dart';
import 'agent_ui_kit.dart';

/// Computes the incremental `afterStep` cursor matching Web's `computeAfterStep`:
/// if any step is still `running`, requests from before the earliest running step
/// so its terminal update is fetched; otherwise requests strictly after `maxStepNo`.
int computeDelegatedAfterStep(List<Map<String, dynamic>> steps) {
  if (steps.isEmpty) return 0;
  int? minRunningStepNo;
  var maxStepNo = 0;
  for (final step in steps) {
    final stepNo = step['stepNo'];
    if (stepNo is! int || stepNo <= 0) continue;
    if (stepNo > maxStepNo) maxStepNo = stepNo;
    if (step['status'] == 'running' &&
        (minRunningStepNo == null || stepNo < minRunningStepNo)) {
      minRunningStepNo = stepNo;
    }
  }
  if (minRunningStepNo != null) {
    return math.max(0, minRunningStepNo - 1);
  }
  return maxStepNo;
}

/// Merges incremental steps by `stepNo` (falling back to `id`), sorted ascending.
List<Map<String, dynamic>> mergeDelegatedSteps(
  List<Map<String, dynamic>> existing,
  List<Map<String, dynamic>> incoming,
) {
  if (incoming.isEmpty) return existing;
  final byKey = <Object, Map<String, dynamic>>{};
  for (final step in existing) {
    final key = step['stepNo'] is int ? step['stepNo']! : '${step['id']}';
    byKey[key] = step;
  }
  for (final step in incoming) {
    final key = step['stepNo'] is int ? step['stepNo']! : '${step['id']}';
    byKey[key] = step;
  }
  final merged = byKey.values.toList()
    ..sort((a, b) {
      final sa = a['stepNo'] is int ? a['stepNo'] as int : 0;
      final sb = b['stepNo'] is int ? b['stepNo'] as int : 0;
      return sa.compareTo(sb);
    });
  return merged;
}

/// Merges frozen materials by `id`, preserving order and updating metadata.
List<Map<String, dynamic>> mergeDelegatedMaterials(
  List<Map<String, dynamic>> existing,
  List<Map<String, dynamic>> incoming,
) {
  if (incoming.isEmpty) return existing;
  final byId = <String, Map<String, dynamic>>{};
  for (final item in existing) {
    final id = item['id'];
    if (id is String && id.isNotEmpty) byId[id] = item;
  }
  for (final item in incoming) {
    final id = item['id'];
    if (id is String && id.isNotEmpty) byId[id] = item;
  }
  return byId.values.toList();
}

/// On-demand subagent detail canvas inside [AgentWorkspace].
///
/// Never fetches while unmounted; only requests `GET .../delegated/{childId}`
/// when mounted on the `subagents` tab, and incrementally refreshes via
/// `?afterStep=<n>` when the active child's `traceVersion` or `status` changes.
class AgentWorkspaceSubagents extends StatefulWidget {
  const AgentWorkspaceSubagents({
    super.key,
    required this.controller,
    required this.taskId,
    required this.delegatedTasks,
    required this.selectedDelegatedTaskId,
    required this.onOpenMaterial,
    this.active = true,
    this.onRedelegate,
    this.onAdjustAndRerun,
    this.onFollowUp,
  });

  final AgentController controller;
  final String taskId;
  final List<Map<String, dynamic>> delegatedTasks;
  final String? selectedDelegatedTaskId;
  final ValueChanged<Map<String, dynamic>> onOpenMaterial;
  final bool active;
  final ValueChanged<Map<String, dynamic>>? onRedelegate;
  final ValueChanged<Map<String, dynamic>>? onAdjustAndRerun;
  final ValueChanged<Map<String, dynamic>>? onFollowUp;

  @override
  State<AgentWorkspaceSubagents> createState() =>
      _AgentWorkspaceSubagentsState();
}

typedef _CachedSubagentDetail = ({
  Map<String, dynamic> detail,
  Map<String, dynamic> summary,
  int traceVersion,
  String? status,
});

class _AgentWorkspaceSubagentsState extends State<AgentWorkspaceSubagents> {
  static const int _maxCachedDetails = 16;

  final Map<String, _CachedSubagentDetail> _detailCache =
      <String, _CachedSubagentDetail>{};
  Map<String, dynamic>? _detail;
  String? _detailChildId;
  Map<String, dynamic>? _detailSummary;
  String? _activeChildId;
  int? _loadedTraceVersion;
  String? _loadedStatus;
  bool _loading = false;
  bool _updating = false;
  bool _initialError = false;
  bool _incrementalError = false;
  bool _pendingRefresh = false;
  bool _cancelError = false;

  bool _contextExpanded = false;
  bool _diagnosticExpanded = false;
  bool? _traceManualExpanded;
  bool _copied = false;
  Timer? _copiedTimer;

  CancelToken? _request;
  int _generation = 0;

  void _rememberDetail(
    String childId, {
    required Map<String, dynamic> detail,
    required Map<String, dynamic> summary,
    required int traceVersion,
    required String? status,
  }) {
    _detailCache.remove(childId);
    _detailCache[childId] = (
      detail: detail,
      summary: summary,
      traceVersion: traceVersion,
      status: status,
    );
    while (_detailCache.length > _maxCachedDetails) {
      _detailCache.remove(_detailCache.keys.first);
    }
  }

  Map<String, dynamic>? _resolveSummary(
    List<Map<String, dynamic>> tasks,
    String? requestedId,
  ) {
    if (tasks.isEmpty) return null;
    if (requestedId != null) {
      final matched = tasks
          .where((item) => item['id'] == requestedId)
          .firstOrNull;
      if (matched != null) return matched;
    }
    return tasks.first;
  }

  Map<String, dynamic>? get _summary =>
      _resolveSummary(widget.delegatedTasks, widget.selectedDelegatedTaskId);

  @override
  void initState() {
    super.initState();
    final summary = _summary;
    final childId = summary?['id'] as String?;
    _activeChildId = childId;
    if (childId != null) {
      if (widget.active) {
        unawaited(_fetchDetail(childId, incremental: false));
      } else {
        _pendingRefresh = true;
      }
    }
  }

  @override
  void didUpdateWidget(covariant AgentWorkspaceSubagents oldWidget) {
    super.didUpdateWidget(oldWidget);
    final summary = _summary;
    final nextChildId = summary?['id'] as String?;
    final taskChanged = oldWidget.taskId != widget.taskId;
    final childChanged = _activeChildId != nextChildId;
    if (taskChanged || childChanged) {
      _cancelInFlight();
      _activeChildId = nextChildId;
      _loading = false;
      _updating = false;
      _initialError = false;
      _incrementalError = false;
      _pendingRefresh = false;
      _cancelError = false;
      _contextExpanded = false;
      _diagnosticExpanded = false;
      _traceManualExpanded = null;
      _copied = false;
      _copiedTimer?.cancel();
      if (taskChanged) {
        _detailCache.clear();
        _detail = null;
        _detailChildId = null;
        _detailSummary = null;
        _loadedTraceVersion = null;
        _loadedStatus = null;
      }
      if (nextChildId == null) {
        _detail = null;
        _detailChildId = null;
        _detailSummary = null;
        _loadedTraceVersion = null;
        _loadedStatus = null;
        return;
      }
      final cached = _detailCache.remove(nextChildId);
      if (cached != null) {
        _detailCache[nextChildId] = cached;
        _detail = cached.detail;
        _detailChildId = nextChildId;
        _detailSummary = summary ?? cached.summary;
        _loadedTraceVersion = cached.traceVersion;
        _loadedStatus = cached.status;
        final traceVersion = summary?['traceVersion'] is int
            ? summary!['traceVersion'] as int
            : 0;
        final status = summary?['status'] as String?;
        final behind =
            traceVersion > cached.traceVersion ||
            (status != null && status != cached.status);
        if (behind) {
          if (widget.active) {
            unawaited(_fetchDetail(nextChildId, incremental: true));
          } else {
            _pendingRefresh = true;
          }
        }
        return;
      }
      _loadedTraceVersion = null;
      _loadedStatus = null;
      if (widget.active) {
        unawaited(_fetchDetail(nextChildId, incremental: false));
      } else {
        _pendingRefresh = true;
      }
      return;
    }

    if (nextChildId == null || summary == null) return;
    if (!oldWidget.active && widget.active && _pendingRefresh) {
      _pendingRefresh = false;
      if (!_loading && !_updating) {
        unawaited(
          _fetchDetail(
            nextChildId,
            incremental: _detail != null && _detailChildId == nextChildId,
          ),
        );
      }
      return;
    }
    final traceVersion = summary['traceVersion'] is int
        ? summary['traceVersion'] as int
        : 0;
    final status = summary['status'] as String?;
    final versionChanged =
        _loadedTraceVersion != null && traceVersion > _loadedTraceVersion!;
    final statusChanged = _loadedStatus != null && status != _loadedStatus;

    if (versionChanged || statusChanged) {
      if (!widget.active || _loading || _updating) {
        _pendingRefresh = true;
      } else {
        unawaited(
          _fetchDetail(
            nextChildId,
            incremental: _detail != null && _detailChildId == nextChildId,
          ),
        );
      }
    }
  }

  @override
  void dispose() {
    _cancelInFlight();
    _copiedTimer?.cancel();
    super.dispose();
  }

  void _cancelInFlight() {
    _generation++;
    _request?.cancel();
    _request = null;
  }

  Future<void> _fetchDetail(String childId, {required bool incremental}) async {
    final gen = ++_generation;
    _request?.cancel();
    final token = CancelToken();
    _request = token;
    final sameChildDetail = _detailChildId == childId ? _detail : null;
    final currentSteps = incremental && sameChildDetail != null
        ? agentList(sameChildDetail['steps'])
        : const <Map<String, dynamic>>[];
    final afterStep = incremental ? computeDelegatedAfterStep(currentSteps) : 0;

    if (mounted) {
      setState(() {
        if (incremental) {
          _updating = true;
          _incrementalError = false;
        } else {
          _loading = true;
          _initialError = false;
        }
      });
    }

    final summaryBefore = _summary;
    final requestedTraceVersion = summaryBefore?['traceVersion'] is int
        ? summaryBefore!['traceVersion'] as int
        : 0;
    final requestedStatus = summaryBefore?['status'] as String?;

    try {
      final incoming = await widget.controller.delegatedTaskDetail(
        widget.taskId,
        childId,
        afterStep: afterStep > 0 ? afterStep : null,
        cancelToken: token,
      );
      if (!mounted ||
          gen != _generation ||
          token.isCancelled ||
          _activeChildId != childId) {
        return;
      }
      final prev = _detailChildId == childId ? _detail : null;
      final incomingTask = agentMap(incoming['task']);
      final prevTask = agentMap(prev?['task']);
      final incomingStatus = incomingTask['status'] as String?;
      final mergedTask = incomingTask.isEmpty
          ? prevTask
          : (incomingStatus == 'running' &&
                prevTask['status'] is String &&
                prevTask['status'] != 'running')
          ? {...incomingTask, ...prevTask}
          : incomingTask;
      final mergedSteps = mergeDelegatedSteps(
        agentList(prev?['steps']),
        agentList(incoming['steps']),
      );
      final mergedMaterials = mergeDelegatedMaterials(
        agentList(prev?['materials']),
        agentList(incoming['materials']),
      );
      final mergedDetail = <String, dynamic>{
        'task': mergedTask,
        'context': incoming['context'] ?? prev?['context'],
        'fullOutput': incoming['fullOutput'] ?? prev?['fullOutput'],
        'outputTruncated': incoming.containsKey('outputTruncated')
            ? incoming['outputTruncated'] == true
            : prev?['outputTruncated'] == true,
        'fullResultRef': incoming['fullResultRef'] ?? prev?['fullResultRef'],
        'errorDiagnostic':
            incoming['errorDiagnostic'] ?? prev?['errorDiagnostic'],
        'steps': mergedSteps,
        'materials': mergedMaterials,
      };
      final incomingTraceVersion = incomingTask['traceVersion'] is int
          ? incomingTask['traceVersion'] as int
          : 0;
      final resolvedTraceVersion = math.max(
        requestedTraceVersion,
        incomingTraceVersion,
      );
      final resolvedStatus = requestedStatus ?? incomingStatus;
      final currentSummary = _summary ?? mergedTask;

      _rememberDetail(
        childId,
        detail: mergedDetail,
        summary: currentSummary,
        traceVersion: resolvedTraceVersion,
        status: resolvedStatus,
      );

      setState(() {
        _detail = mergedDetail;
        _detailChildId = childId;
        _detailSummary = currentSummary;
        _loadedTraceVersion = resolvedTraceVersion;
        _loadedStatus = resolvedStatus;
        _loading = false;
        _updating = false;
        _initialError = false;
        _incrementalError = false;
      });

      final latestSummary = _summary;
      final latestTraceVersion = latestSummary?['traceVersion'] is int
          ? latestSummary!['traceVersion'] as int
          : 0;
      final latestStatus = latestSummary?['status'] as String?;
      final stillBehind =
          _pendingRefresh ||
          latestTraceVersion > resolvedTraceVersion ||
          (latestStatus != null &&
              resolvedStatus != null &&
              latestStatus != resolvedStatus);
      _pendingRefresh = false;
      if (stillBehind && _activeChildId == childId) {
        if (widget.active) {
          unawaited(_fetchDetail(childId, incremental: true));
        } else {
          _pendingRefresh = true;
        }
      }
    } catch (_) {
      if (!mounted ||
          gen != _generation ||
          token.isCancelled ||
          _activeChildId != childId) {
        return;
      }
      _pendingRefresh = false;
      setState(() {
        _loading = false;
        _updating = false;
        if (incremental && _detailChildId == childId && _detail != null) {
          _incrementalError = true;
        } else {
          _detail = null;
          _detailChildId = null;
          _detailSummary = null;
          _initialError = true;
        }
      });
    }
  }

  Future<void> _stopChild(String childId) async {
    if (widget.controller.isCancellingDelegatedTask(widget.taskId, childId)) {
      return;
    }
    setState(() => _cancelError = false);
    final updated = await widget.controller.cancelDelegatedTask(
      widget.taskId,
      childId,
    );
    if (!mounted || _activeChildId != childId) return;
    if (updated == null) {
      setState(() => _cancelError = true);
      return;
    }
    if (_detail case final existing? when _detailChildId == childId) {
      final updatedDetail = <String, dynamic>{...existing, 'task': updated};
      _rememberDetail(
        childId,
        detail: updatedDetail,
        summary: _summary ?? updated,
        traceVersion: _loadedTraceVersion ?? 0,
        status: updated['status'] as String? ?? _loadedStatus,
      );
      setState(() {
        _detail = updatedDetail;
        _detailSummary = _summary ?? updated;
        _loadedStatus = updated['status'] as String? ?? _loadedStatus;
      });
    }
  }

  Future<void> _copyOutput(String text) async {
    if (text.isEmpty) return;
    try {
      await Clipboard.setData(ClipboardData(text: text));
      if (!mounted) return;
      _copiedTimer?.cancel();
      setState(() => _copied = true);
      _copiedTimer = Timer(const Duration(seconds: 2), () {
        if (mounted) setState(() => _copied = false);
      });
    } on PlatformException {
      if (mounted) {
        showKbToast(context, '无法复制到剪贴板', tone: KbStatusTone.danger);
      }
    }
  }

  Map<String, dynamic> _effectiveTask(
    Map<String, dynamic> summary,
    Map<String, dynamic>? detail,
  ) {
    final detailTask = agentMap(detail?['task']);
    if (detailTask.isEmpty) return summary;
    return <String, dynamic>{
      ...detailTask,
      ...summary,
      'startedAt': summary['startedAt'] ?? detailTask['startedAt'],
      'finishedAt': summary['finishedAt'] ?? detailTask['finishedAt'],
      'durationMs': summary['durationMs'] ?? detailTask['durationMs'],
      'errorCode': summary['errorCode'] ?? detailTask['errorCode'],
      'errorMessage': summary['errorMessage'] ?? detailTask['errorMessage'],
      'summary': summary['summary'] ?? detailTask['summary'],
      'fullResultChars':
          summary['fullResultChars'] ?? detailTask['fullResultChars'],
      'iterationCount':
          summary['iterationCount'] ?? detailTask['iterationCount'],
      'maxIterations': summary['maxIterations'] ?? detailTask['maxIterations'],
      'toolCallCount': summary['toolCallCount'] ?? detailTask['toolCallCount'],
    };
  }

  @override
  Widget build(BuildContext context) {
    return ensureKbShadTheme(context, child: Builder(builder: _buildBody));
  }

  Widget _buildBody(BuildContext context) {
    final kb = context.kb;
    final compact = isCompactViewport(context);
    final summary = _summary;
    if (summary == null) {
      return const KbEmptyState(icon: LucideIcons.gitBranch, title: '暂无子任务记录');
    }

    final switchingChild =
        _loading &&
        _detail != null &&
        _detailChildId != null &&
        _detailChildId != _activeChildId;
    final displaySummary = switchingChild
        ? (_detailSummary ?? summary)
        : summary;
    final displayDetail = switchingChild || _detailChildId == _activeChildId
        ? _detail
        : null;

    final task = _effectiveTask(displaySummary, displayDetail);
    final childId = '${task['id'] ?? ''}';
    final status = task['status'];
    final isRunning = status == 'running';
    final isFailed = status == 'failed';
    final isCancelled = status == 'cancelled';
    final isSucceeded = status == 'succeeded';
    final isCancelling = widget.controller.isCancellingDelegatedTask(
      widget.taskId,
      childId,
    );

    final role = agentDelegatedDisplayTitle(task);
    final goal = '${task['goal'] ?? ''}'.trim();
    final contextText = displayDetail?['context'] is String
        ? (displayDetail!['context'] as String).trim()
        : '';
    final fullOutputRaw = displayDetail?['fullOutput'] is String
        ? (displayDetail!['fullOutput'] as String).trim()
        : '';
    final fallbackSummary = task['summary'] is String
        ? (task['summary'] as String).trim()
        : '';
    final outputText = fullOutputRaw.isNotEmpty
        ? fullOutputRaw
        : (isSucceeded ? fallbackSummary : '');
    final outputTruncated = displayDetail?['outputTruncated'] == true;
    final summaryTruncated = task['truncated'] == true;
    final outputChars = task['fullResultChars'] is int
        ? task['fullResultChars'] as int
        : (outputText.isNotEmpty ? outputText.characters.length : null);
    final steps = agentList(displayDetail?['steps']);
    final materials = agentList(displayDetail?['materials']);
    final errorDiagnostic = displayDetail?['errorDiagnostic'] is String
        ? (displayDetail!['errorDiagnostic'] as String).trim()
        : '';

    final defaultTraceExpanded = !(isSucceeded && outputText.isNotEmpty);
    final traceExpanded = _traceManualExpanded ?? defaultTraceExpanded;

    final iterations = agentDelegatedIterationsLabel(task);
    final duration = agentDelegatedFormatDuration(task['durationMs']);
    final toolCalls = task['toolCallCount'];
    final toolCallsLabel = toolCalls is int && toolCalls > 0
        ? '$toolCalls 次工具调用'
        : null;
    final metaParts = <String>[
      if (isRunning)
        '运行中'
      else if (isSucceeded)
        '已完成'
      else if (isCancelled)
        '已取消'
      else
        '${agentDelegatedShortErrorLabel(task['errorCode']) ?? '执行'}失败',
      ?iterations,
      if (duration != null) isRunning ? '已用 $duration' : duration,
      if (isSucceeded && outputChars != null)
        '${agentDelegatedFormatCount(outputChars)} 字'
      else
        ?toolCallsLabel,
    ];

    final showCompactBottomBar =
        compact && isSucceeded && outputText.isNotEmpty;

    return ColoredBox(
      color: Colors.transparent,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Expanded(
            child: SelectionArea(
              child: ListView(
                padding: const EdgeInsets.fromLTRB(16, 14, 16, 24),
                children: [
                  if (switchingChild) ...[
                    Padding(
                      padding: const EdgeInsets.only(bottom: 10),
                      child: KbLoadingStatus(
                        '正在加载子任务详情…',
                        style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
                      ),
                    ),
                  ],
                  _buildMetaHeader(
                    context,
                    compact: compact,
                    role: role,
                    metaText: metaParts.join(' · '),
                    isRunning: isRunning,
                    isFailed: isFailed,
                    isCancelled: isCancelled,
                    isSucceeded: isSucceeded,
                    isCancelling: isCancelling,
                    outputText: outputText,
                    task: task,
                    childId: childId,
                  ),
                  if (_cancelError) ...[
                    const SizedBox(height: 10),
                    const KbBanner(
                      message: '停止请求尚未确认，请稍后重试。',
                      tone: KbStatusTone.danger,
                      rounded: true,
                      margin: EdgeInsets.zero,
                    ),
                  ],
                  const SizedBox(height: 12),
                  _buildGoalBlock(context, goal: goal, compact: compact),
                  if (contextText.isNotEmpty) ...[
                    const SizedBox(height: 10),
                    _buildContextDisclosure(context, contextText),
                  ],
                  if (isFailed || isCancelled) ...[
                    const SizedBox(height: 14),
                    _buildDiagnosticBanner(
                      context,
                      task: task,
                      isFailed: isFailed,
                      materialsCount: materials.length,
                      errorDiagnostic: errorDiagnostic,
                    ),
                  ],
                  if (_loading && displayDetail == null) ...[
                    const SizedBox(height: 14),
                    const AgentLoadingPlaceholder(lines: 4),
                  ] else if (_initialError && displayDetail == null) ...[
                    const SizedBox(height: 14),
                    KbBanner(
                      message: '无法读取子任务详情与执行轨迹。',
                      tone: KbStatusTone.danger,
                      rounded: true,
                      margin: EdgeInsets.zero,
                      trailing: ShadButton.outline(
                        size: ShadButtonSize.sm,
                        onPressed: () => unawaited(
                          _fetchDetail(
                            _activeChildId ?? childId,
                            incremental: false,
                          ),
                        ),
                        child: const Text('重试'),
                      ),
                    ),
                  ],
                  if (_incrementalError && displayDetail != null) ...[
                    const SizedBox(height: 12),
                    KbBanner(
                      message: '最新轨迹步骤尚未同步，请重试。',
                      tone: KbStatusTone.warning,
                      rounded: true,
                      margin: EdgeInsets.zero,
                      trailing: ShadButton.outline(
                        size: ShadButtonSize.sm,
                        onPressed: () => unawaited(
                          _fetchDetail(
                            _activeChildId ?? childId,
                            incremental: true,
                          ),
                        ),
                        child: const Text('重新同步'),
                      ),
                    ),
                  ],
                  if (displayDetail != null) ...[
                    const SizedBox(height: 16),
                    _buildTraceSection(
                      context,
                      steps: steps,
                      materials: materials,
                      expanded: traceExpanded,
                      collapsedCompactStyle:
                          isSucceeded && outputText.isNotEmpty,
                      updating: _updating || switchingChild,
                    ),
                  ],
                  if (outputText.isNotEmpty) ...[
                    const SizedBox(height: 18),
                    _buildOutputSection(
                      context,
                      outputText: outputText,
                      outputChars: outputChars,
                      summaryTruncated: summaryTruncated,
                      outputTruncated: outputTruncated,
                      compact: compact,
                    ),
                  ],
                  if (materials.isNotEmpty) ...[
                    const SizedBox(height: 18),
                    Divider(height: 0.5, thickness: 0.5, color: kb.hairline),
                    const SizedBox(height: 14),
                    _buildMaterialsSection(
                      context,
                      materials: materials,
                      preserved: isFailed || isCancelled,
                    ),
                  ],
                ],
              ),
            ),
          ),
          if (showCompactBottomBar) ...[
            Divider(height: 0.5, thickness: 0.5, color: kb.hairline),
            SafeArea(
              top: false,
              child: Container(
                color: kb.readingSurfaceSolid,
                padding: const EdgeInsets.fromLTRB(16, 10, 16, 10),
                child: Row(
                  children: [
                    if (widget.onFollowUp != null) ...[
                      Expanded(
                        child: ShadButton(
                          key: const ValueKey(
                            'agent-subagent-mobile-followup-button',
                          ),
                          onPressed: () => widget.onFollowUp!(task),
                          child: const Text('基于此结果追问'),
                        ),
                      ),
                      const SizedBox(width: 10),
                    ],
                    ShadButton.outline(
                      key: const ValueKey('agent-subagent-mobile-copy-button'),
                      onPressed: () => unawaited(_copyOutput(outputText)),
                      child: Text(_copied ? '已复制' : '复制 Markdown'),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }

  Widget _buildMetaHeader(
    BuildContext context, {
    required bool compact,
    required String role,
    required String metaText,
    required bool isRunning,
    required bool isFailed,
    required bool isCancelled,
    required bool isSucceeded,
    required bool isCancelling,
    required String outputText,
    required Map<String, dynamic> task,
    required String childId,
  }) {
    final kb = context.kb;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: [
        if (!compact) ...[
          Semantics(
            header: true,
            child: Text(
              role,
              key: const ValueKey('agent-subagent-role-heading'),
              style: kb.uiTextStyle(
                fontSize: 15,
                fontWeight: FontWeight.w600,
                height: 1.35,
                color: kb.ink,
              ),
            ),
          ),
          const SizedBox(height: 8),
        ],
        Wrap(
          spacing: 8,
          runSpacing: 8,
          alignment: WrapAlignment.spaceBetween,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            Wrap(
              spacing: 8,
              runSpacing: 6,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                if (isFailed)
                  KbStatusPill(
                    label: metaText,
                    tone: KbStatusTone.danger,
                    padding: const EdgeInsets.symmetric(
                      horizontal: 8,
                      vertical: 3,
                    ),
                  )
                else if (isCancelled)
                  KbStatusPill(
                    label: metaText,
                    tone: KbStatusTone.neutral,
                    padding: const EdgeInsets.symmetric(
                      horizontal: 8,
                      vertical: 3,
                    ),
                  )
                else
                  Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      if (isSucceeded) ...[
                        Icon(LucideIcons.check, size: 13, color: kb.success),
                        const SizedBox(width: 5),
                      ],
                      Flexible(
                        child: Text(
                          metaText,
                          style: kb.tabularTextStyle(
                            fontSize: 12,
                            color: kb.fgMuted,
                          ),
                        ),
                      ),
                    ],
                  ),
              ],
            ),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                if (isRunning)
                  ShadButton.outline(
                    key: const ValueKey('agent-subagent-stop-button'),
                    size: ShadButtonSize.sm,
                    onPressed: isCancelling
                        ? null
                        : () => unawaited(_stopChild(childId)),
                    leading: isCancelling
                        ? KbSpinner(size: 12, color: kb.fgMuted)
                        : null,
                    child: Text(isCancelling ? '正在停止…' : '停止此子任务'),
                  ),
                if (isSucceeded && outputText.isNotEmpty) ...[
                  ShadButton.ghost(
                    key: const ValueKey('agent-subagent-copy-button'),
                    size: ShadButtonSize.sm,
                    onPressed: () => unawaited(_copyOutput(outputText)),
                    leading: Icon(
                      _copied ? LucideIcons.check : LucideIcons.copy,
                      size: 13,
                      color: _copied ? kb.success : kb.fgMuted,
                    ),
                    child: Text(
                      _copied ? '已复制' : '复制全文',
                      style: kb.uiTextStyle(
                        fontSize: 12,
                        color: _copied ? kb.success : kb.fgMuted,
                      ),
                    ),
                  ),
                  if (!compact && widget.onFollowUp != null)
                    ShadButton.outline(
                      key: const ValueKey('agent-subagent-followup-button'),
                      size: ShadButtonSize.sm,
                      onPressed: () => widget.onFollowUp!(task),
                      child: const Text('基于此结果追问'),
                    ),
                ],
              ],
            ),
          ],
        ),
      ],
    );
  }

  Widget _buildGoalBlock(
    BuildContext context, {
    required String goal,
    required bool compact,
  }) {
    if (goal.isEmpty) return const SizedBox.shrink();
    final kb = context.kb;
    return Container(
      key: const ValueKey('agent-subagent-goal-block'),
      padding: EdgeInsets.symmetric(
        horizontal: compact ? 14 : 12,
        vertical: compact ? 12 : 10,
      ),
      decoration: BoxDecoration(
        color: compact ? kb.glassSolid : kb.well.withValues(alpha: 0.45),
        borderRadius: kb.borderRadiusTile,
        border: Border.all(
          color: compact ? kb.rimFlat : kb.hairline,
          width: 0.5,
        ),
        boxShadow: compact ? kb.shadowGlass : null,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(
            '委派指令',
            style: kb.uiTextStyle(
              fontSize: 11.5,
              fontWeight: FontWeight.w600,
              height: 1.3,
              color: kb.ink2,
            ),
          ),
          const SizedBox(height: 4),
          Text(
            goal,
            style: kb.uiTextStyle(
              fontSize: 13,
              fontWeight: FontWeight.w400,
              height: 1.55,
              color: kb.ink2,
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildContextDisclosure(BuildContext context, String contextText) {
    final kb = context.kb;
    final chars = agentDelegatedFormatCount(contextText.characters.length);
    return Container(
      decoration: BoxDecoration(
        color: kb.well.withValues(alpha: 0.45),
        borderRadius: kb.borderRadiusTile,
        border: Border.all(color: kb.hairline, width: 0.5),
      ),
      clipBehavior: Clip.antiAlias,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Semantics(
            button: true,
            expanded: _contextExpanded,
            child: InkWell(
              key: const ValueKey('agent-subagent-context-toggle'),
              onTap: () => setState(() => _contextExpanded = !_contextExpanded),
              child: Padding(
                padding: const EdgeInsets.symmetric(
                  horizontal: 12,
                  vertical: 9,
                ),
                child: Row(
                  children: [
                    AnimatedRotation(
                      turns: _contextExpanded ? 0.25 : 0,
                      duration: KbMotion.viewOf(context),
                      curve: KbMotion.easeOut,
                      child: Icon(
                        LucideIcons.chevronRight,
                        size: 14,
                        color: kb.fgMuted,
                      ),
                    ),
                    const SizedBox(width: 6),
                    Expanded(
                      child: Text(
                        '传入背景（context · $chars 字）',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: kb.uiTextStyle(
                          fontSize: 12.5,
                          color: kb.fgMuted,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
          KbAnimatedDisclosure(
            expanded: _contextExpanded,
            child: _contextExpanded
                ? Container(
                    decoration: BoxDecoration(
                      color: kb.readingSurfaceSolid,
                      border: Border(
                        top: BorderSide(color: kb.hairline, width: 0.5),
                      ),
                    ),
                    constraints: const BoxConstraints(maxHeight: 220),
                    child: SingleChildScrollView(
                      padding: const EdgeInsets.all(12),
                      child: Text(
                        contextText,
                        style: kb.uiTextStyle(
                          fontSize: 12.5,
                          height: 1.6,
                          color: kb.fgMuted,
                        ),
                      ),
                    ),
                  )
                : null,
          ),
        ],
      ),
    );
  }

  Widget _buildDiagnosticBanner(
    BuildContext context, {
    required Map<String, dynamic> task,
    required bool isFailed,
    required int materialsCount,
    required String errorDiagnostic,
  }) {
    final kb = context.kb;
    final errorCode = task['errorCode'] is String
        ? (task['errorCode'] as String).trim()
        : '';
    final errorMessage = task['errorMessage'] is String
        ? (task['errorMessage'] as String).trim()
        : '';
    final fallbackBody = isFailed
        ? '子任务执行未完成，可查看下方执行轨迹后重新委派。'
        : '已停止该子任务，其余并行子任务与主任务不受影响。';
    final preservedNote = materialsCount > 0
        ? ' 前期读取的 $materialsCount 份材料已冻结保留，重跑可直接复用。'
        : '';
    final headline = agentDelegatedFailureHeadline(task);
    final hasTechDiag = errorDiagnostic.isNotEmpty || errorCode.isNotEmpty;

    return Container(
      key: const ValueKey('agent-subagent-diagnostic-banner'),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: isFailed ? kb.dangerTint : kb.well.withValues(alpha: 0.65),
        borderRadius: kb.borderRadiusTile,
        border: Border.all(
          color: isFailed ? kb.danger.withValues(alpha: 0.28) : kb.hairline,
          width: 0.5,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Padding(
                padding: const EdgeInsets.only(top: 1),
                child: Icon(
                  isFailed
                      ? (errorCode == 'timeout'
                            ? LucideIcons.clock
                            : LucideIcons.circleAlert)
                      : LucideIcons.ban,
                  size: 16,
                  color: isFailed ? kb.danger : kb.fgMuted,
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      headline,
                      style: kb.uiTextStyle(
                        fontSize: 13.5,
                        fontWeight: FontWeight.w600,
                        color: isFailed ? kb.danger : kb.fg,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      '${errorMessage.isNotEmpty ? errorMessage : fallbackBody}$preservedNote',
                      style: kb.uiTextStyle(
                        fontSize: 12.5,
                        height: 1.55,
                        color: kb.fgMuted,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
          if (widget.onRedelegate != null ||
              widget.onAdjustAndRerun != null) ...[
            const SizedBox(height: 12),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                if (widget.onRedelegate != null)
                  ShadButton(
                    key: const ValueKey('agent-subagent-redelegate-button'),
                    size: ShadButtonSize.sm,
                    onPressed: () => widget.onRedelegate!(task),
                    child: const Text('带此目标重新委派'),
                  ),
                if (widget.onAdjustAndRerun != null)
                  ShadButton.outline(
                    key: const ValueKey('agent-subagent-adjust-button'),
                    size: ShadButtonSize.sm,
                    onPressed: () => widget.onAdjustAndRerun!(task),
                    child: const Text('调整要求后重跑'),
                  ),
              ],
            ),
          ],
          if (hasTechDiag) ...[
            const SizedBox(height: 10),
            Divider(
              height: 0.5,
              thickness: 0.5,
              color: isFailed ? kb.danger.withValues(alpha: 0.16) : kb.hairline,
            ),
            const SizedBox(height: 8),
            Semantics(
              button: true,
              expanded: _diagnosticExpanded,
              child: InkWell(
                key: const ValueKey('agent-subagent-diagnostic-toggle'),
                borderRadius: BorderRadius.circular(6),
                onTap: () =>
                    setState(() => _diagnosticExpanded = !_diagnosticExpanded),
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 2),
                  child: Row(
                    children: [
                      AnimatedRotation(
                        turns: _diagnosticExpanded ? 0.25 : 0,
                        duration: KbMotion.viewOf(context),
                        curve: KbMotion.easeOut,
                        child: Icon(
                          LucideIcons.chevronRight,
                          size: 13,
                          color: isFailed
                              ? kb.danger.withValues(alpha: 0.85)
                              : kb.fgMuted,
                        ),
                      ),
                      const SizedBox(width: 4),
                      Expanded(
                        child: Text(
                          '技术诊断${errorCode.isNotEmpty ? ' · errorCode: $errorCode' : ''}',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: kb.monoTextStyle(
                            fontSize: 11.5,
                            color: isFailed
                                ? kb.danger.withValues(alpha: 0.85)
                                : kb.fgMuted,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
            KbAnimatedDisclosure(
              expanded: _diagnosticExpanded,
              child: _diagnosticExpanded
                  ? Padding(
                      padding: const EdgeInsets.only(top: 8),
                      child: Container(
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(
                          color: kb.readingSurfaceSolid,
                          borderRadius: kb.borderRadiusRibbon,
                          border: Border.all(color: kb.hairline, width: 0.5),
                        ),
                        child: Text(
                          errorDiagnostic.isNotEmpty
                              ? errorDiagnostic
                              : 'errorCode=$errorCode',
                          style: kb.monoTextStyle(
                            fontSize: 11.5,
                            height: 1.5,
                            color: kb.fgMuted,
                          ),
                        ),
                      ),
                    )
                  : null,
            ),
          ],
        ],
      ),
    );
  }

  Widget _buildTraceSection(
    BuildContext context, {
    required List<Map<String, dynamic>> steps,
    required List<Map<String, dynamic>> materials,
    required bool expanded,
    required bool collapsedCompactStyle,
    required bool updating,
  }) {
    final kb = context.kb;
    final header = collapsedCompactStyle
        ? Container(
            decoration: BoxDecoration(
              color: kb.well.withValues(alpha: 0.45),
              borderRadius: kb.borderRadiusFull,
              border: Border.all(color: kb.hairline, width: 0.5),
            ),
            child: Semantics(
              button: true,
              expanded: expanded,
              child: InkWell(
                key: const ValueKey('agent-subagent-trace-toggle'),
                borderRadius: kb.borderRadiusFull,
                onTap: () => setState(() => _traceManualExpanded = !expanded),
                child: Padding(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 12,
                    vertical: 9,
                  ),
                  child: Row(
                    children: [
                      AnimatedRotation(
                        turns: expanded ? 0.25 : 0,
                        duration: KbMotion.viewOf(context),
                        curve: KbMotion.easeOut,
                        child: Icon(
                          LucideIcons.chevronRight,
                          size: 14,
                          color: kb.fgMuted,
                        ),
                      ),
                      const SizedBox(width: 6),
                      Expanded(
                        child: Text(
                          '查看执行轨迹（${steps.length} 步）',
                          style: kb.uiTextStyle(
                            fontSize: 12.5,
                            color: kb.fgMuted,
                          ),
                        ),
                      ),
                      if (updating) KbSpinner(size: 12, color: kb.fgFaint),
                    ],
                  ),
                ),
              ),
            ),
          )
        : Semantics(
            button: true,
            expanded: expanded,
            child: InkWell(
              key: const ValueKey('agent-subagent-trace-toggle'),
              borderRadius: kb.borderRadiusMenuItem,
              onTap: () => setState(() => _traceManualExpanded = !expanded),
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 4),
                child: Row(
                  children: [
                    Text(
                      '执行轨迹',
                      style: kb.uiTextStyle(
                        fontSize: 12.5,
                        fontWeight: FontWeight.w600,
                        color: kb.fgMuted,
                      ),
                    ),
                    const SizedBox(width: 6),
                    if (updating) KbSpinner(size: 11, color: kb.fgFaint),
                    const Spacer(),
                    Text(
                      '${steps.length} 个步骤',
                      style: kb.monoTextStyle(
                        fontSize: 11.5,
                        color: kb.fgFaint,
                      ),
                    ),
                    const SizedBox(width: 4),
                    AnimatedRotation(
                      turns: expanded ? 0.5 : 0,
                      duration: KbMotion.viewOf(context),
                      curve: KbMotion.easeOut,
                      child: Icon(
                        LucideIcons.chevronDown,
                        size: 14,
                        color: kb.fgFaint,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          );

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        header,
        KbAnimatedDisclosure(
          expanded: expanded,
          child: expanded
              ? Padding(
                  padding: const EdgeInsets.only(top: 8),
                  child: steps.isEmpty
                      ? Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 12,
                            vertical: 10,
                          ),
                          decoration: BoxDecoration(
                            color: kb.well.withValues(alpha: 0.45),
                            borderRadius: kb.borderRadiusRibbon,
                            border: Border.all(color: kb.hairline, width: 0.5),
                          ),
                          child: Text(
                            '暂无已记录的执行步骤。',
                            style: kb.uiTextStyle(
                              fontSize: 12,
                              color: kb.fgMuted,
                            ),
                          ),
                        )
                      : Container(
                          margin: const EdgeInsets.only(left: 4),
                          padding: const EdgeInsets.only(left: 12),
                          decoration: BoxDecoration(
                            border: Border(
                              left: BorderSide(color: kb.hairline, width: 0.5),
                            ),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              for (var i = 0; i < steps.length; i++) ...[
                                if (i > 0) const SizedBox(height: 8),
                                _DelegatedStepCard(
                                  key: ValueKey(
                                    'agent-subagent-step-${steps[i]['id'] ?? steps[i]['stepNo']}',
                                  ),
                                  step: steps[i],
                                  materials: materials,
                                  onOpenMaterial: widget.onOpenMaterial,
                                ),
                              ],
                            ],
                          ),
                        ),
                )
              : null,
        ),
      ],
    );
  }

  Widget _buildOutputSection(
    BuildContext context, {
    required String outputText,
    required int? outputChars,
    required bool summaryTruncated,
    required bool outputTruncated,
    required bool compact,
  }) {
    final badgeLabel = [
      '完整正文${outputChars != null ? '（${agentDelegatedFormatCount(outputChars)} 字）' : ''}',
      if (summaryTruncated) '摘要已回传主对话',
    ].join(' · ');

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Align(
          alignment: Alignment.centerLeft,
          child: KbStatusPill(
            label: badgeLabel,
            tone: KbStatusTone.neutral,
            padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3.5),
          ),
        ),
        if (outputTruncated) ...[
          const SizedBox(height: 8),
          const KbBanner(
            message: '完整产出超过 64KiB 展示上限，已按边界截断。',
            tone: KbStatusTone.warning,
            rounded: true,
            margin: EdgeInsets.zero,
          ),
        ],
        const SizedBox(height: 12),
        AgentMarkdownView(data: outputText, compact: compact),
      ],
    );
  }

  Widget _buildMaterialsSection(
    BuildContext context, {
    required List<Map<String, dynamic>> materials,
    required bool preserved,
  }) {
    final kb = context.kb;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          '${preserved ? '已保留的冻结材料' : '已冻结材料'} (${materials.length})',
          style: kb.uiTextStyle(
            fontSize: 12.5,
            fontWeight: FontWeight.w600,
            color: kb.fgMuted,
          ),
        ),
        const SizedBox(height: 8),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            for (final material in materials)
              _FrozenMaterialChip(
                key: ValueKey('agent-subagent-material-${material['id']}'),
                material: material,
                onTap: () => widget.onOpenMaterial(material),
              ),
          ],
        ),
        const SizedBox(height: 6),
        Text(
          '点击跳转至「文件」预览原文',
          style: kb.uiTextStyle(fontSize: 11.5, color: kb.fgFaint),
        ),
      ],
    );
  }
}

class _DelegatedStepCard extends StatefulWidget {
  const _DelegatedStepCard({
    super.key,
    required this.step,
    required this.materials,
    required this.onOpenMaterial,
  });

  final Map<String, dynamic> step;
  final List<Map<String, dynamic>> materials;
  final ValueChanged<Map<String, dynamic>> onOpenMaterial;

  @override
  State<_DelegatedStepCard> createState() => _DelegatedStepCardState();
}

class _DelegatedStepCardState extends State<_DelegatedStepCard> {
  late bool _expanded = _defaultExpanded(widget.step);

  static bool _defaultExpanded(Map<String, dynamic> step) {
    final kind = step['kind'];
    final status = step['status'];
    if (kind == 'error') return true;
    if (kind == 'thinking') return status == 'running';
    return status == 'failed' || status == 'cancelled' || status == 'running';
  }

  @override
  void didUpdateWidget(covariant _DelegatedStepCard oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.step['status'] != widget.step['status'] &&
        (widget.step['status'] == 'failed' || widget.step['kind'] == 'error')) {
      _expanded = true;
    }
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final step = widget.step;
    final kind = '${step['kind'] ?? 'tool_call'}';
    final status = '${step['status'] ?? 'completed'}';
    final title = '${step['title'] ?? '执行步骤'}'.trim();
    final detailSummary = step['detailSummary'] is String
        ? (step['detailSummary'] as String).trim()
        : '';
    final inputJson = step['inputJson'] is String
        ? (step['inputJson'] as String).trim()
        : '';
    final outputPreview = step['outputPreview'] is String
        ? (step['outputPreview'] as String).trim()
        : '';
    final materialId = step['materialId'] is String
        ? (step['materialId'] as String).trim()
        : '';
    final durationMs = step['durationMs'];
    final durationLabel = durationMs is int && durationMs >= 0
        ? agentStepDuration(durationMs)
        : null;

    if (kind == 'thinking') {
      final body = detailSummary.isNotEmpty
          ? detailSummary
          : (outputPreview.isNotEmpty ? outputPreview : title);
      final hasBody = body.isNotEmpty && body != title;
      return Container(
        decoration: BoxDecoration(
          color: kb.well.withValues(alpha: 0.45),
          borderRadius: kb.borderRadiusTile,
          border: Border.all(color: kb.hairline, width: 0.5),
        ),
        clipBehavior: Clip.antiAlias,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            InkWell(
              onTap: hasBody
                  ? () => setState(() => _expanded = !_expanded)
                  : null,
              child: Padding(
                padding: const EdgeInsets.symmetric(
                  horizontal: 12,
                  vertical: 9,
                ),
                child: Row(
                  children: [
                    if (status == 'running') ...[
                      KbSpinner(size: 12, color: kb.amber),
                      const SizedBox(width: 6),
                    ] else ...[
                      AnimatedRotation(
                        turns: _expanded ? 0.25 : 0,
                        duration: KbMotion.viewOf(context),
                        curve: KbMotion.easeOut,
                        child: Icon(
                          LucideIcons.chevronRight,
                          size: 13,
                          color: kb.fgFaint,
                        ),
                      ),
                      const SizedBox(width: 4),
                    ],
                    Expanded(
                      child: Text(
                        title.isEmpty ? '思考摘要' : title,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: kb.uiTextStyle(
                          fontSize: 12.5,
                          color: kb.fgMuted,
                        ),
                      ),
                    ),
                    if (durationLabel != null) ...[
                      const SizedBox(width: 8),
                      Text(
                        durationLabel,
                        style: kb.monoTextStyle(
                          fontSize: 11.5,
                          color: kb.fgFaint,
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ),
            KbAnimatedDisclosure(
              expanded: _expanded && hasBody,
              child: _expanded && hasBody
                  ? Container(
                      decoration: BoxDecoration(
                        color: kb.readingSurfaceSolid,
                        border: Border(
                          top: BorderSide(color: kb.hairline, width: 0.5),
                        ),
                      ),
                      padding: const EdgeInsets.all(10),
                      child: Text(
                        body,
                        style: kb.uiTextStyle(
                          fontSize: 12,
                          height: 1.55,
                          color: kb.fgMuted,
                        ),
                      ),
                    )
                  : null,
            ),
          ],
        ),
      );
    }

    if (kind == 'error') {
      return Container(
        decoration: BoxDecoration(
          color: kb.readingSurfaceSolid,
          borderRadius: kb.borderRadiusTile,
          border: Border.all(
            color: kb.danger.withValues(alpha: 0.35),
            width: 0.5,
          ),
        ),
        padding: const EdgeInsets.all(11),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Icon(LucideIcons.x, size: 14, color: kb.danger),
                const SizedBox(width: 6),
                Expanded(
                  child: Text(
                    title.isEmpty ? '执行异常' : title,
                    style: kb.uiTextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w600,
                      color: kb.fg,
                    ),
                  ),
                ),
                if (durationLabel != null) ...[
                  const SizedBox(width: 8),
                  Text(
                    durationLabel,
                    style: kb.monoTextStyle(fontSize: 11.5, color: kb.danger),
                  ),
                ],
              ],
            ),
            if (detailSummary.isNotEmpty || outputPreview.isNotEmpty) ...[
              const SizedBox(height: 6),
              Container(
                padding: const EdgeInsets.only(left: 10),
                decoration: BoxDecoration(
                  border: Border(
                    left: BorderSide(
                      color: kb.danger.withValues(alpha: 0.35),
                      width: 1.5,
                    ),
                  ),
                ),
                child: Text(
                  detailSummary.isNotEmpty ? detailSummary : outputPreview,
                  style: kb.uiTextStyle(
                    fontSize: 12,
                    height: 1.5,
                    color: kb.fgMuted,
                  ),
                ),
              ),
            ],
          ],
        ),
      );
    }

    final isFailed = status == 'failed';
    final isRunning = status == 'running';
    final matchedMaterial = materialId.isNotEmpty
        ? widget.materials
                  .where((item) => item['id'] == materialId)
                  .firstOrNull ??
              <String, dynamic>{
                'id': materialId,
                'title': detailSummary.isNotEmpty ? detailSummary : '冻结材料',
                'revision': 1,
              }
        : null;
    final hasDetails =
        inputJson.isNotEmpty ||
        outputPreview.isNotEmpty ||
        matchedMaterial != null;

    return Material(
      color: kb.glassSolid,
      shape: RoundedRectangleBorder(
        borderRadius: kb.borderRadiusTile,
        side: BorderSide(
          color: isFailed ? kb.danger.withValues(alpha: 0.35) : kb.rimFlat,
          width: 0.5,
        ),
      ),
      clipBehavior: Clip.antiAlias,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          InkWell(
            onTap: hasDetails
                ? () => setState(() => _expanded = !_expanded)
                : null,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
              child: Row(
                children: [
                  SizedBox.square(
                    dimension: 15,
                    child: Center(
                      child: isRunning
                          ? KbSpinner(size: 12, color: kb.amber)
                          : isFailed
                          ? Icon(LucideIcons.x, size: 14, color: kb.danger)
                          : status == 'cancelled'
                          ? Icon(LucideIcons.ban, size: 13, color: kb.fgFaint)
                          : Icon(
                              LucideIcons.check,
                              size: 14,
                              color: kb.success,
                            ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text.rich(
                      TextSpan(
                        children: [
                          TextSpan(
                            text: title,
                            style: kb.monoTextStyle(
                              fontSize: 12.5,
                              fontWeight: FontWeight.w500,
                              color: kb.fg,
                            ),
                          ),
                          if (detailSummary.isNotEmpty) ...[
                            TextSpan(
                              text: '  $detailSummary',
                              style: kb.uiTextStyle(
                                fontSize: 12.5,
                                color: kb.fgMuted,
                              ),
                            ),
                          ],
                        ],
                      ),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                  if (durationLabel != null) ...[
                    const SizedBox(width: 8),
                    Text(
                      durationLabel,
                      style: kb.monoTextStyle(
                        fontSize: 11.5,
                        color: isFailed ? kb.danger : kb.fgMuted,
                      ),
                    ),
                  ],
                  if (hasDetails) ...[
                    const SizedBox(width: 6),
                    AnimatedRotation(
                      turns: _expanded ? 0.5 : 0,
                      duration: KbMotion.viewOf(context),
                      curve: KbMotion.easeOut,
                      child: Icon(
                        LucideIcons.chevronDown,
                        size: 14,
                        color: kb.fgFaint,
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
          KbAnimatedDisclosure(
            expanded: _expanded && hasDetails,
            child: _expanded && hasDetails
                ? Container(
                    decoration: BoxDecoration(
                      color: kb.well.withValues(alpha: 0.35),
                      border: Border(
                        top: BorderSide(color: kb.hairline, width: 0.5),
                      ),
                    ),
                    padding: const EdgeInsets.all(11),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        if (inputJson.isNotEmpty || outputPreview.isNotEmpty)
                          AgentExecutionDetailView(
                            tool: title,
                            failed: isFailed,
                            detail: <String, dynamic>{
                              'input': inputJson,
                              'output': outputPreview,
                            },
                            workspacePath: null,
                            onOpenFile: (_) {},
                          ),
                        if (matchedMaterial != null) ...[
                          if (inputJson.isNotEmpty || outputPreview.isNotEmpty)
                            const SizedBox(height: 8),
                          Align(
                            alignment: Alignment.centerRight,
                            child: ShadButton.ghost(
                              size: ShadButtonSize.sm,
                              onPressed: () =>
                                  widget.onOpenMaterial(matchedMaterial),
                              leading: Icon(
                                LucideIcons.fileText,
                                size: 13,
                                color: kb.amber,
                              ),
                              trailing: Icon(
                                LucideIcons.arrowUpRight,
                                size: 12,
                                color: kb.fgMuted,
                              ),
                              child: const Text('预览冻结材料'),
                            ),
                          ),
                        ],
                      ],
                    ),
                  )
                : null,
          ),
        ],
      ),
    );
  }
}

class _FrozenMaterialChip extends StatefulWidget {
  const _FrozenMaterialChip({
    super.key,
    required this.material,
    required this.onTap,
  });

  final Map<String, dynamic> material;
  final VoidCallback onTap;

  @override
  State<_FrozenMaterialChip> createState() => _FrozenMaterialChipState();
}

class _FrozenMaterialChipState extends State<_FrozenMaterialChip> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final title = '${widget.material['title'] ?? '冻结材料'}'.trim();
    final revision = widget.material['revision'];
    final label = revision is int ? '$title r$revision' : title;

    return Semantics(
      button: true,
      child: MouseRegion(
        cursor: SystemMouseCursors.click,
        onEnter: (_) => setState(() => _hovered = true),
        onExit: (_) => setState(() => _hovered = false),
        child: Material(
          color: _hovered ? kb.hover : kb.glassSolid,
          shape: RoundedRectangleBorder(
            borderRadius: kb.borderRadiusFull,
            side: BorderSide(
              color: _hovered ? kb.hairline : kb.rimFlat,
              width: 0.5,
            ),
          ),
          clipBehavior: Clip.antiAlias,
          child: InkWell(
            onTap: widget.onTap,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(LucideIcons.fileText, size: 13.5, color: kb.fgMuted),
                  const SizedBox(width: 6),
                  ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 200),
                    child: Text(
                      label,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: kb.uiTextStyle(
                        fontSize: 12.5,
                        fontWeight: FontWeight.w500,
                        color: kb.fg,
                      ),
                    ),
                  ),
                  const SizedBox(width: 5),
                  Icon(LucideIcons.arrowUpRight, size: 12, color: kb.fgFaint),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
