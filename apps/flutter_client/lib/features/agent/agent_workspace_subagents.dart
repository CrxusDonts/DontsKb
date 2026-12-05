import 'dart:async';
import 'dart:math' as math;

import 'package:dio/dio.dart';
// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import '../../ui/core/ui_core.dart';
import 'agent_controller.dart';
import 'agent_protocol.dart';
import 'agent_ui_kit.dart';
import 'agent_workspace_subagents_body.dart';
import 'agent_workspace_subagents_helpers.dart';

export 'agent_workspace_subagents_helpers.dart'
    show
        computeDelegatedAfterStep,
        mergeDelegatedMaterials,
        mergeDelegatedSteps;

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
      final merged = mergeDelegatedDetailPayload(
        previous: prev,
        incoming: incoming,
      );
      final resolvedTraceVersion = math.max(
        requestedTraceVersion,
        merged.incomingTraceVersion,
      );
      final resolvedStatus = requestedStatus ?? merged.incomingStatus;
      final currentSummary = _summary ?? merged.mergedTask;

      _rememberDetail(
        childId,
        detail: merged.detail,
        summary: currentSummary,
        traceVersion: resolvedTraceVersion,
        status: resolvedStatus,
      );

      setState(() {
        _detail = merged.detail;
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

  @override
  Widget build(BuildContext context) {
    return ensureKbShadTheme(
      context,
      child: Builder(
        builder: (context) {
          final summary = _summary;
          if (summary == null) {
            return const KbEmptyState(
              icon: LucideIcons.gitBranch,
              title: '暂无子任务记录',
            );
          }

          final switchingChild =
              _loading &&
              _detail != null &&
              _detailChildId != null &&
              _detailChildId != _activeChildId;
          final displaySummary = switchingChild
              ? (_detailSummary ?? summary)
              : summary;
          final displayDetail =
              switchingChild || _detailChildId == _activeChildId
              ? _detail
              : null;
          final task = resolveEffectiveDelegatedTask(
            displaySummary,
            displayDetail,
          );
          final childId = '${task['id'] ?? ''}';
          final isCancelling = widget.controller.isCancellingDelegatedTask(
            widget.taskId,
            childId,
          );

          return AgentWorkspaceSubagentsBody(
            displaySummary: displaySummary,
            displayDetail: displayDetail,
            switchingChild: switchingChild,
            loading: _loading,
            updating: _updating,
            initialError: _initialError,
            incrementalError: _incrementalError,
            cancelError: _cancelError,
            isCancelling: isCancelling,
            contextExpanded: _contextExpanded,
            diagnosticExpanded: _diagnosticExpanded,
            traceManualExpanded: _traceManualExpanded,
            copied: _copied,
            onStopChild: (id) => unawaited(_stopChild(id)),
            onCopyOutput: (text) => unawaited(_copyOutput(text)),
            onToggleContext: () =>
                setState(() => _contextExpanded = !_contextExpanded),
            onToggleDiagnostic: () =>
                setState(() => _diagnosticExpanded = !_diagnosticExpanded),
            onToggleTrace: (next) =>
                setState(() => _traceManualExpanded = next),
            onRetryInitial: () => unawaited(
              _fetchDetail(_activeChildId ?? childId, incremental: false),
            ),
            onRetryIncremental: () => unawaited(
              _fetchDetail(_activeChildId ?? childId, incremental: true),
            ),
            onOpenMaterial: widget.onOpenMaterial,
            onRedelegate: widget.onRedelegate,
            onAdjustAndRerun: widget.onAdjustAndRerun,
            onFollowUp: widget.onFollowUp,
          );
        },
      ),
    );
  }
}
