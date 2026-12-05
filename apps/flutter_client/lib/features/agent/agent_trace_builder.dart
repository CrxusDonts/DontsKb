import 'dart:math' as math;

import 'package:flutter/widgets.dart' show Characters;

import 'agent_delegated_tasks.dart';
import 'agent_execution_details.dart';
import 'agent_protocol.dart';

enum AgentTraceSpanKind { agent, llm, tool }

sealed class AgentTraceSpanMeta {
  const AgentTraceSpanMeta();
}

final class AgentTraceTaskMeta extends AgentTraceSpanMeta {
  const AgentTraceTaskMeta({required this.taskId});

  final String taskId;
}

final class AgentTraceExecutionItemMeta extends AgentTraceSpanMeta {
  const AgentTraceExecutionItemMeta({
    required this.taskId,
    required this.itemId,
    required this.item,
    this.workspacePath,
  });

  final String taskId;
  final String itemId;
  final Map<String, dynamic> item;
  final String? workspacePath;
}

final class AgentTraceSubagentMeta extends AgentTraceSpanMeta {
  const AgentTraceSubagentMeta({
    required this.taskId,
    required this.childId,
    required this.traceVersion,
    required this.hasLoadedSteps,
    required this.delegatedTask,
  });

  final String taskId;
  final String childId;
  final int traceVersion;
  final bool hasLoadedSteps;
  final Map<String, dynamic> delegatedTask;
}

final class AgentTraceSubagentStepMeta extends AgentTraceSpanMeta {
  const AgentTraceSubagentStepMeta({
    required this.taskId,
    required this.childId,
    required this.stepNo,
    required this.step,
  });

  final String taskId;
  final String childId;
  final int stepNo;
  final Map<String, dynamic> step;
}

/// One node in the 3-level task execution trace tree (Root task → execution
/// items & delegated subagents → lazy subagent steps).
class AgentTraceSpan {
  const AgentTraceSpan({
    required this.id,
    required this.name,
    required this.kind,
    required this.start,
    required this.meta,
    this.subtitle,
    this.end,
    this.error = false,
    this.cancelled = false,
    this.isTimeout = false,
    this.tokens,
    this.tooltip,
    this.children = const <AgentTraceSpan>[],
    this.expandable = false,
  });

  final String id;
  final String name;
  final String? subtitle;
  final AgentTraceSpanKind kind;

  /// Seconds relative to trace `t0` (`>= 0`).
  final double start;

  /// Seconds relative to trace `t0`, or `null` while running.
  final double? end;

  final bool error;
  final bool cancelled;
  final bool isTimeout;
  final int? tokens;
  final String? tooltip;
  final AgentTraceSpanMeta meta;
  final List<AgentTraceSpan> children;
  final bool expandable;

  bool get isRunning => end == null;
  double? get durationSeconds =>
      end == null ? null : math.max(0.0, end! - start);
}

class AgentTraceBuildResult {
  const AgentTraceBuildResult({
    required this.spans,
    required this.originMs,
    required this.modelRequests,
    required this.toolCalls,
    required this.subagentCount,
    required this.totalTokens,
    required this.activeSeconds,
    required this.hasRunning,
  });

  final List<AgentTraceSpan> spans;
  final int originMs;
  final int modelRequests;
  final int toolCalls;
  final int subagentCount;
  final int? totalTokens;
  final double? activeSeconds;
  final bool hasRunning;
}

const _executionFailureStatuses = <String>{
  'failed',
  'needs_correction',
  'rejected',
  'interrupted',
};

int? _parseEpochMs(Object? raw) {
  if (raw is! String || raw.isEmpty) return null;
  return DateTime.tryParse(raw)?.millisecondsSinceEpoch;
}

String _truncateChars(String raw, int limit) {
  final trimmed = raw.trim().replaceAll(RegExp(r'\s+'), ' ');
  final chars = Characters(trimmed);
  if (chars.length <= limit) return trimmed;
  return '${chars.take(limit)}…';
}

bool _taskHasAnswer(Map<String, dynamic> task) =>
    (task['currentText'] as String?)?.trim().isNotEmpty == true ||
    (task['answer'] as String?)?.trim().isNotEmpty == true ||
    agentList(task['closedMessages']).isNotEmpty;

/// Pure 3-level span builder matching Web `buildTaskTraceSpans` 1:1.
///
/// - Level 0: Root task `agent` span (with real tokens if reported and honest
///   wall-clock vs `activeMillis` tooltip when approval pauses create a gap).
/// - Level 1: `executionItems` (`tool` / `llm` / `compaction`) + `delegatedTasks`
///   nested automatically under any matching `delegate_tasks` tool span whose
///   window `[start - 2s, end + 2s]` covers the subagent's `startedAt`.
/// - Level 2: Lazily loaded `delegatedDetails[childId]['steps']`.
AgentTraceBuildResult buildAgentTraceSpans({
  required Map<String, dynamic> task,
  List<Map<String, dynamic>> executionItems = const <Map<String, dynamic>>[],
  List<Map<String, dynamic>> delegatedTasks = const <Map<String, dynamic>>[],
  Map<String, Map<String, dynamic>> delegatedDetails =
      const <String, Map<String, dynamic>>{},
}) {
  final taskId = '${task['id'] ?? ''}';
  final hasAnswer = _taskHasAnswer(task);
  final filteredItems = executionItems
      .where((item) => !hasAnswer || item['status'] != 'final_candidate')
      .toList();
  final effectiveDelegated = delegatedTasks.isNotEmpty
      ? delegatedTasks
      : agentList(task['delegatedTasks']);

  final usage = agentMap(task['executionUsage']);
  final rawInputTokens = usage['inputTokens'];
  final rawOutputTokens = usage['outputTokensUsed'];
  final int? totalTokens = (rawInputTokens is num || rawOutputTokens is num)
      ? (rawInputTokens is num ? rawInputTokens.toInt() : 0) +
            (rawOutputTokens is num ? rawOutputTokens.toInt() : 0)
      : null;

  final rawModelRequests = usage['modelAttempts'] ?? task['modelRequests'];
  final modelRequests = rawModelRequests is num ? rawModelRequests.toInt() : 0;
  final rawToolCalls = usage['toolAttempts'] ?? task['toolCalls'];
  final toolCalls = rawToolCalls is num
      ? rawToolCalls.toInt()
      : filteredItems.where((e) => e['kind'] == 'tool').length;
  final rawActiveMillis = task['activeMillis'];
  final double? activeSeconds = rawActiveMillis is num && rawActiveMillis > 0
      ? rawActiveMillis / 1000.0
      : null;

  if (filteredItems.isEmpty && effectiveDelegated.isEmpty) {
    return AgentTraceBuildResult(
      spans: const <AgentTraceSpan>[],
      originMs: _parseEpochMs(task['createdAt']) ?? 0,
      modelRequests: modelRequests,
      toolCalls: toolCalls,
      subagentCount: 0,
      totalTokens: totalTokens,
      activeSeconds: activeSeconds,
      hasRunning: false,
    );
  }

  // Compute t0: earliest valid timestamp across task, execution items, and subagents.
  int? earliestMs = _parseEpochMs(task['createdAt']);
  void consider(Object? raw) {
    final ms = _parseEpochMs(raw);
    if (ms == null) return;
    if (earliestMs == null || ms < earliestMs!) {
      earliestMs = ms;
    }
  }

  for (final item in filteredItems) {
    consider(item['startedAt']);
  }
  for (final child in effectiveDelegated) {
    consider(child['startedAt']);
  }
  final t0 = earliestMs ?? 0;

  var anyRunning = task['status'] == 'running' || task['status'] == 'stopping';
  var maxChildEnd = 0.0;

  // Build execution item spans (keeping mutable children lists for delegate_tasks nesting).
  final itemBuilders =
      <
        ({
          Map<String, dynamic> item,
          String id,
          String name,
          AgentTraceSpanKind kind,
          double start,
          double? end,
          bool error,
          String? workspacePath,
          bool isDelegateTool,
          List<AgentTraceSpan> children,
        })
      >[];

  final orderedItems =
      [
        for (final (index, item) in filteredItems.indexed)
          (
            index: index,
            item: item,
            ms: _parseEpochMs(item['startedAt']) ?? t0,
          ),
      ]..sort(
        (a, b) =>
            a.ms == b.ms ? a.index.compareTo(b.index) : a.ms.compareTo(b.ms),
      );

  for (var i = 0; i < orderedItems.length; i++) {
    final item = orderedItems[i].item;
    final itemId = '${item['id'] ?? 'idx-$i'}';
    final rawKind = item['kind'];
    final status = item['status'];
    final startedMs = _parseEpochMs(item['startedAt']) ?? t0;
    final start = math.max(0.0, (startedMs - t0) / 1000.0);

    final double? end;
    if (status == 'running') {
      end = null;
      anyRunning = true;
    } else {
      final finishedMs = _parseEpochMs(item['finishedAt']);
      if (finishedMs != null && finishedMs >= startedMs) {
        final rawEnd = (finishedMs - t0) / 1000.0;
        end = math.max(start + 0.05, rawEnd);
      } else {
        final durMs = item['durationMillis'];
        final durSec = durMs is num && durMs > 0 ? durMs / 1000.0 : 0.05;
        end = start + math.max(0.05, durSec);
      }
      if (end > maxChildEnd) maxChildEnd = end;
    }

    final AgentTraceSpanKind spanKind;
    final String spanName;
    if (rawKind == 'message') {
      spanKind = AgentTraceSpanKind.llm;
      spanName = '模型输出';
    } else if (rawKind == 'compaction') {
      spanKind = AgentTraceSpanKind.tool;
      spanName = '自动压缩上下文';
    } else {
      spanKind = AgentTraceSpanKind.tool;
      spanName = agentExecutionItemLabel(item);
    }

    itemBuilders.add((
      item: item,
      id: 'item:$itemId',
      name: spanName,
      kind: spanKind,
      start: start,
      end: end,
      error: _executionFailureStatuses.contains(status),
      workspacePath: rawKind == 'tool' ? agentExecutionFilePath(item) : null,
      isDelegateTool: rawKind == 'tool' && item['name'] == 'delegate_tasks',
      children: <AgentTraceSpan>[],
    ));
  }

  // Build subagent spans + level-2 loaded steps, nesting under matching delegate_tasks.
  final topLevelSubagents = <AgentTraceSpan>[];
  for (final child in effectiveDelegated) {
    final childId = '${child['id'] ?? ''}';
    if (childId.isEmpty) continue;
    final status = '${child['status'] ?? 'unknown'}';
    final startedMs = _parseEpochMs(child['startedAt']) ?? t0;
    final start = math.max(0.0, (startedMs - t0) / 1000.0);

    final double? end;
    if (status == 'running') {
      end = null;
      anyRunning = true;
    } else {
      final finishedMs = _parseEpochMs(child['finishedAt']);
      if (finishedMs != null && finishedMs >= startedMs) {
        end = math.max(start + 0.1, (finishedMs - t0) / 1000.0);
      } else {
        final durMs = child['durationMs'];
        final durSec = durMs is num && durMs > 0 ? durMs / 1000.0 : 0.1;
        end = start + math.max(0.1, durSec);
      }
      if (end > maxChildEnd) maxChildEnd = end;
    }

    final detail = delegatedDetails[childId];
    final hasLoadedSteps = detail != null;
    final rawSteps = agentList(detail?['steps']);
    final stepSpans = <AgentTraceSpan>[];
    var cursorSec = start;
    for (final step in rawSteps) {
      final stepNo = step['stepNo'] is int
          ? step['stepNo'] as int
          : stepSpans.length + 1;
      final stepKindRaw = step['kind'];
      final stepStatus = step['status'];
      final stepStartedMs = _parseEpochMs(step['startedAt']);
      final stepStart = stepStartedMs != null
          ? math.max(start, (stepStartedMs - t0) / 1000.0)
          : cursorSec;

      final double? stepEnd;
      if (stepStatus == 'running') {
        stepEnd = null;
        anyRunning = true;
      } else {
        final stepFinishedMs = _parseEpochMs(step['finishedAt']);
        if (stepFinishedMs != null &&
            stepStartedMs != null &&
            stepFinishedMs >= stepStartedMs) {
          stepEnd = math.max(stepStart + 0.05, (stepFinishedMs - t0) / 1000.0);
        } else {
          final durMs = step['durationMs'];
          final durSec = durMs is num && durMs > 0 ? durMs / 1000.0 : 0.05;
          stepEnd = stepStart + math.max(0.05, durSec);
        }
        cursorSec = stepEnd;
        if (stepEnd > maxChildEnd) maxChildEnd = stepEnd;
      }

      final AgentTraceSpanKind kind;
      final bool stepError;
      if (stepKindRaw == 'thinking') {
        kind = AgentTraceSpanKind.llm;
        stepError = stepStatus == 'failed';
      } else if (stepKindRaw == 'error') {
        kind = AgentTraceSpanKind.tool;
        stepError = true;
      } else {
        kind = AgentTraceSpanKind.tool;
        stepError = stepStatus == 'failed';
      }

      final rawTitle = '${step['title'] ?? ''}'.trim();
      final title = rawTitle.isEmpty
          ? (stepKindRaw == 'thinking' ? '思考推理' : '步骤 #$stepNo')
          : rawTitle;
      final summary = '${step['detailSummary'] ?? ''}'.trim();

      stepSpans.add(
        AgentTraceSpan(
          id: 'subagent:$childId:step:$stepNo',
          name: title,
          subtitle: summary.isEmpty ? null : summary,
          kind: kind,
          start: stepStart,
          end: stepEnd,
          error: stepError,
          cancelled: stepStatus == 'cancelled',
          meta: AgentTraceSubagentStepMeta(
            taskId: taskId,
            childId: childId,
            stepNo: stepNo,
            step: step,
          ),
        ),
      );
    }

    final traceVersion = child['traceVersion'] is int
        ? child['traceVersion'] as int
        : 0;
    final role = agentDelegatedRoleLabel(child);
    final goal = '${child['goal'] ?? ''}'.trim();
    final isFailed = status == 'failed';
    final isTimeout = isFailed && child['errorCode'] == 'timeout';

    final subagentSpan = AgentTraceSpan(
      id: 'subagent:$childId',
      name: role,
      subtitle: goal.isEmpty ? null : goal,
      kind: AgentTraceSpanKind.agent,
      start: start,
      end: end,
      error: isFailed,
      cancelled: status == 'cancelled',
      isTimeout: isTimeout,
      tooltip: goal.isEmpty ? role : '$role · $goal',
      expandable: stepSpans.isNotEmpty || (traceVersion > 0 && !hasLoadedSteps),
      children: List<AgentTraceSpan>.unmodifiable(stepSpans),
      meta: AgentTraceSubagentMeta(
        taskId: taskId,
        childId: childId,
        traceVersion: traceVersion,
        hasLoadedSteps: hasLoadedSteps,
        delegatedTask: child,
      ),
    );

    // Nest under matching delegate_tasks tool window [start - 2s, end + 2s].
    var nested = false;
    for (final candidate in itemBuilders) {
      if (!candidate.isDelegateTool) continue;
      final windowStart = candidate.start - 2.0;
      final windowEnd = candidate.end == null
          ? double.infinity
          : candidate.end! + 2.0;
      if (start >= windowStart && start <= windowEnd) {
        candidate.children.add(subagentSpan);
        nested = true;
        break;
      }
    }
    if (!nested) {
      topLevelSubagents.add(subagentSpan);
    }
  }

  final rootChildren = <AgentTraceSpan>[
    for (final b in itemBuilders)
      AgentTraceSpan(
        id: b.id,
        name: b.name,
        kind: b.kind,
        start: b.start,
        end: b.end,
        error: b.error,
        expandable: b.children.isNotEmpty,
        children: List<AgentTraceSpan>.unmodifiable(b.children),
        meta: AgentTraceExecutionItemMeta(
          taskId: taskId,
          itemId: '${b.item['id'] ?? ''}',
          item: b.item,
          workspacePath: b.workspacePath,
        ),
      ),
    ...topLevelSubagents,
  ]..sort((a, b) => a.start.compareTo(b.start));

  final isTaskRunning =
      task['status'] == 'running' || task['status'] == 'stopping';
  final double? rootEnd = isTaskRunning
      ? null
      : math.max(0.1, math.max(maxChildEnd, activeSeconds ?? 0.0));

  String? rootTooltip;
  if (!isTaskRunning &&
      rootEnd != null &&
      activeSeconds != null &&
      rootEnd > activeSeconds * 1.35 &&
      (rootEnd - activeSeconds) >= 5.0) {
    rootTooltip =
        '墙钟 ${rootEnd.toStringAsFixed(1)}s · 主动执行 ${activeSeconds.toStringAsFixed(1)}s';
  }

  final rawGoal = '${task['goal'] ?? ''}'.trim();
  final rootName = rawGoal.isEmpty ? '主任务' : _truncateChars(rawGoal, 28);

  final rootSpan = AgentTraceSpan(
    id: 'task:$taskId',
    name: rootName,
    kind: AgentTraceSpanKind.agent,
    start: 0.0,
    end: rootEnd,
    error: task['status'] == 'blocked',
    cancelled: task['status'] == 'cancelled',
    tokens: totalTokens,
    tooltip: rootTooltip,
    expandable: rootChildren.isNotEmpty,
    children: List<AgentTraceSpan>.unmodifiable(rootChildren),
    meta: AgentTraceTaskMeta(taskId: taskId),
  );

  return AgentTraceBuildResult(
    spans: <AgentTraceSpan>[rootSpan],
    originMs: t0,
    modelRequests: modelRequests,
    toolCalls: toolCalls,
    subagentCount: effectiveDelegated.length,
    totalTokens: totalTokens,
    activeSeconds: activeSeconds,
    hasRunning: anyRunning,
  );
}
