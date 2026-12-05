import 'agent_delegated_tasks.dart';
import 'agent_protocol.dart';
import 'agent_workspace_data.dart';

/// Identifies a specific proposal inside a specific conversation task.
class AgentOverviewProposalTarget {
  const AgentOverviewProposalTarget({
    required this.taskId,
    required this.proposalId,
    required this.proposal,
  });

  final String taskId;
  final String proposalId;
  final Map<String, dynamic> proposal;
}

/// Flattened, cross-task subagent entry shown in the Overview hub.
class AgentOverviewSubagentEntry {
  const AgentOverviewSubagentEntry({
    required this.taskId,
    required this.childId,
    required this.task,
    required this.role,
    required this.goal,
    required this.status,
    this.errorCode,
    this.durationMs,
    this.iterationCount,
    this.maxIterations,
    this.startedAt,
    this.currentActivity,
  });

  final String taskId;
  final String childId;
  final Map<String, dynamic> task;
  final String role;
  final String goal;
  final String status;
  final String? errorCode;
  final int? durationMs;
  final int? iterationCount;
  final int? maxIterations;
  final String? startedAt;
  final String? currentActivity;

  bool get isRunning => status == 'running';
  bool get isSucceeded => status == 'succeeded';
  bool get isFailed => status == 'failed';
  bool get isCancelled => status == 'cancelled';
  bool get isTimeout => status == 'failed' && errorCode == 'timeout';

  String get displayTitle => task.isNotEmpty
      ? agentDelegatedDisplayTitle(task)
      : agentDelegatedDisplayTitle(<String, dynamic>{
          'role': role,
          'goal': goal,
        });

  String get trailingLabel {
    if (isRunning) {
      return agentDelegatedIterationsLabel(task) ??
          agentDelegatedFormatDuration(durationMs) ??
          '运行中';
    }
    if (isSucceeded) {
      return agentDelegatedFormatDuration(durationMs) ?? '已完成';
    }
    if (isTimeout) {
      return '超时';
    }
    if (isFailed) {
      return agentDelegatedShortErrorLabel(errorCode) ?? '失败';
    }
    if (isCancelled) {
      return '已取消';
    }
    return '未知';
  }
}

/// Formats active execution durations compactly for the Overview hub (`42.3s`,
/// `216.3s`, `10m 5s`).
String formatAgentOverviewDuration(int millis) {
  if (millis <= 0) return '';
  if (millis < 1000) return '${millis}ms';
  final seconds = millis / 1000.0;
  if (seconds < 600) {
    return '${seconds.toStringAsFixed(1)}s';
  }
  final totalSeconds = seconds.round();
  final minutes = totalSeconds ~/ 60;
  final rem = totalSeconds % 60;
  return rem == 0 ? '${minutes}m' : '${minutes}m ${rem}s';
}

/// Pure, zero-network cross-task aggregation model powering the top-right
/// 「概览」 (Overview) hub.
///
/// Mirrors Web `buildConversationOverview` 1:1 and strictly avoids fabricating
/// unavailable fields (no fake diff `+/-` counts, no fake `$cost`, and honest
/// `点击查看` for historical sandbox sessions before lazy workspace load).
class AgentOverviewSummary {
  const AgentOverviewSummary({
    required this.activeTaskCount,
    required this.approvalMode,
    required this.schedulesCount,
    required this.pendingDocCount,
    required this.autoAppliedDocCount,
    required this.appliedDocCount,
    required this.totalDocCount,
    required this.pendingOtherCount,
    required this.reviewTarget,
    required this.pendingOtherTarget,
    required this.deliverablesCount,
    required this.otherFilesCount,
    required this.materialsCount,
    required this.hasActiveSandbox,
    required this.latestDeliverableTaskId,
    required this.latestFilesTaskId,
    required this.commandCount,
    required this.runningCommandCount,
    required this.hasSandboxTerminal,
    required this.terminalTargetTaskId,
    required this.totalToolCalls,
    required this.totalActiveMillis,
    required this.hasRunningTask,
    required this.traceTargetTaskId,
    required this.subagents,
    required this.runningSubagentCount,
  });

  final int activeTaskCount;
  final String approvalMode;
  final int schedulesCount;

  // 1. Reviews & Changes
  final int pendingDocCount;
  final int autoAppliedDocCount;
  final int appliedDocCount;
  final int totalDocCount;
  final int pendingOtherCount;
  final AgentOverviewProposalTarget? reviewTarget;
  final AgentOverviewProposalTarget? pendingOtherTarget;

  // 2. Outputs & Files
  final int deliverablesCount;
  final int otherFilesCount;
  final int materialsCount;
  final bool hasActiveSandbox;
  final String? latestDeliverableTaskId;
  final String? latestFilesTaskId;

  // 3. Terminal
  final int commandCount;
  final int runningCommandCount;
  final bool hasSandboxTerminal;
  final String? terminalTargetTaskId;

  // 4. Execution Trace
  final int totalToolCalls;
  final int totalActiveMillis;
  final bool hasRunningTask;
  final String? traceTargetTaskId;

  // 6. Subagents
  final List<AgentOverviewSubagentEntry> subagents;
  final int runningSubagentCount;

  bool get isEmpty => activeTaskCount == 0;
  bool get hasReviewTarget => totalDocCount > 0 || pendingOtherCount > 0;
  bool get reviewNeedsAttention => pendingDocCount > 0 || pendingOtherCount > 0;
  int get totalPendingCount => pendingDocCount + pendingOtherCount;
  int get runningActivityCount => runningSubagentCount + runningCommandCount;

  bool get hasOutputsOrFiles =>
      deliverablesCount > 0 || otherFilesCount > 0 || hasActiveSandbox;
  String? get outputsOrFilesTargetTaskId =>
      latestDeliverableTaskId ?? latestFilesTaskId;
  bool get outputsOrFilesOpensOutputs => latestDeliverableTaskId != null;

  bool get hasTerminal =>
      (commandCount > 0 || hasSandboxTerminal) && terminalTargetTaskId != null;

  bool get hasTrace => activeTaskCount > 0 && traceTargetTaskId != null;

  String get outputsTrailingLabel {
    if (deliverablesCount > 0 && otherFilesCount > 0) {
      return '$deliverablesCount 产物 · $otherFilesCount 文件';
    }
    if (deliverablesCount > 0) {
      return '$deliverablesCount 项产物';
    }
    if (otherFilesCount > 0) {
      return '$otherFilesCount 份文件';
    }
    if (hasActiveSandbox) {
      return '工作区就绪';
    }
    return '暂无';
  }

  String get terminalTrailingLabel {
    if (runningCommandCount > 0) {
      return '$runningCommandCount 运行中';
    }
    if (commandCount > 0) {
      return '$commandCount 条命令';
    }
    if (hasSandboxTerminal) {
      return '点击查看';
    }
    return '未使用';
  }

  String get traceTrailingLabel {
    if (activeTaskCount == 0) return '暂无';
    if (hasRunningTask) return '执行中';
    final dur = formatAgentOverviewDuration(totalActiveMillis);
    if (totalToolCalls > 0) {
      return dur.isEmpty ? '$totalToolCalls 次调用' : '$totalToolCalls 次调用 · $dur';
    }
    return dur.isEmpty ? '$activeTaskCount 轮任务' : '$activeTaskCount 轮任务 · $dur';
  }

  String get skillsHintLabel {
    final parts = <String>[
      if (approvalMode == 'bypass') 'Bypass',
      if (schedulesCount > 0) '$schedulesCount 定时',
    ];
    return parts.join(' · ');
  }

  static const _docProposalKinds = <String>{'document_edit', 'document_create'};
  static const _otherProposalKinds = <String>{
    'user_input',
    'mcp_access',
    'mcp_action',
    'capture_note',
  };

  factory AgentOverviewSummary.fromTasks(
    List<Map<String, dynamic>> tasks, {
    Map<String, Map<String, dynamic>> cachedWorkspaces = const {},
    String? approvalMode,
    int schedulesCount = 0,
  }) {
    final activeTasks = <Map<String, dynamic>>[
      for (final task in tasks)
        if (task['queueDisposition'] != 'removed' &&
            task['queueDisposition'] != 'applied')
          task,
    ];

    var pendingDocCount = 0;
    var autoAppliedDocCount = 0;
    var appliedDocCount = 0;
    var totalDocCount = 0;
    var pendingOtherCount = 0;

    AgentOverviewProposalTarget? latestPendingDoc;
    AgentOverviewProposalTarget? latestAutoAppliedDoc;
    AgentOverviewProposalTarget? latestAnyDoc;
    AgentOverviewProposalTarget? latestPendingOther;

    var deliverablesCount = 0;
    var nonDeliverableFilesCount = 0;
    final seenMaterialIds = <String>{};
    var unnamedMaterials = 0;
    var hasActiveSandbox = false;
    String? latestDeliverableTaskId;
    String? latestFilesTaskId;

    var commandCount = 0;
    var runningCommandCount = 0;
    var hasSandboxTerminal = false;
    String? latestRunningTerminalTaskId;
    String? latestCommandTerminalTaskId;
    String? latestSandboxTerminalTaskId;

    var totalToolCalls = 0;
    var totalActiveMillis = 0;
    var hasRunningTask = false;
    String? latestRunningTaskId;
    String? latestTaskId;

    final indexedSubagents =
        <({int taskIndex, int childIndex, AgentOverviewSubagentEntry entry})>[];
    var runningSubagentCount = 0;

    for (var taskIndex = 0; taskIndex < activeTasks.length; taskIndex++) {
      final task = activeTasks[taskIndex];
      final rawTaskId = task['id'];
      final taskId = rawTaskId is String ? rawTaskId : '';
      if (taskId.isNotEmpty) {
        latestTaskId = taskId;
      }
      final detail = taskId.isNotEmpty
          ? (cachedWorkspaces[taskId] ?? const <String, dynamic>{})
          : const <String, dynamic>{};

      // 1. Proposals
      for (final proposal in agentList(task['proposals'])) {
        final kind = proposal['kind'];
        final status = proposal['status'];
        final proposalId = proposal['id'] is String
            ? proposal['id'] as String
            : '';
        if (_docProposalKinds.contains(kind)) {
          totalDocCount++;
          final target = taskId.isNotEmpty && proposalId.isNotEmpty
              ? AgentOverviewProposalTarget(
                  taskId: taskId,
                  proposalId: proposalId,
                  proposal: proposal,
                )
              : null;
          if (target != null) latestAnyDoc = target;
          if (status == 'pending') {
            pendingDocCount++;
            if (target != null) latestPendingDoc = target;
          } else if (status == 'applied') {
            if (proposal['autoApproved'] == true) {
              autoAppliedDocCount++;
              if (target != null) latestAutoAppliedDoc = target;
            } else {
              appliedDocCount++;
            }
          }
        } else if (_otherProposalKinds.contains(kind) && status == 'pending') {
          pendingOtherCount++;
          if (taskId.isNotEmpty && proposalId.isNotEmpty) {
            latestPendingOther = AgentOverviewProposalTarget(
              taskId: taskId,
              proposalId: proposalId,
              proposal: proposal,
            );
          }
        }
      }

      // 2. Outputs & Files
      final outputMap = <String, Map<String, dynamic>>{};
      for (final item in [
        ...agentList(detail['outputs']),
        ...agentList(task['workspaceOutputs']),
      ]) {
        final key = workspaceFilePath(item).isNotEmpty
            ? workspaceFilePath(item)
            : '${item['id'] ?? ''}';
        if (key.isEmpty) continue;
        final prev = outputMap[key];
        if (prev != null &&
            prev['id'] == item['id'] &&
            prev['version'] is int &&
            item['version'] is int &&
            (prev['version'] as int) > (item['version'] as int)) {
          continue;
        }
        outputMap[key] = item;
      }
      final deliverableKeys = <String>{};
      var taskDeliverables = 0;
      for (final entry in outputMap.entries) {
        if (isWorkspaceDeliverable(entry.value)) {
          taskDeliverables++;
          deliverableKeys.add(entry.key);
        }
      }
      deliverablesCount += taskDeliverables;
      if (taskDeliverables > 0 && taskId.isNotEmpty) {
        latestDeliverableTaskId = taskId;
      }

      final taskNonDeliverablePaths = <String>{};
      final inputIds = <String>{};
      for (final input in [
        ...agentList(detail['inputAssets']),
        ...agentList(task['inputAssets']),
      ]) {
        final assetId = input['assetId'] as String?;
        if (assetId != null && !inputIds.add(assetId)) continue;
        final path =
            '${input['sandboxPath'] ?? 'inputs/files/${input['fileName'] ?? assetId ?? ''}'}';
        if (path.isNotEmpty && !deliverableKeys.contains(path)) {
          taskNonDeliverablePaths.add(path);
        }
      }
      for (final file in agentList(detail['files'])) {
        final path = workspaceFilePath(file);
        if (path.isNotEmpty && !deliverableKeys.contains(path)) {
          taskNonDeliverablePaths.add(path);
        }
      }
      for (final entry in outputMap.entries) {
        if (!deliverableKeys.contains(entry.key)) {
          taskNonDeliverablePaths.add(entry.key);
        }
      }
      nonDeliverableFilesCount += taskNonDeliverablePaths.length;

      final taskMaterials = agentList(task['materials']);
      for (final material in taskMaterials) {
        final matId = material['id'];
        if (matId is String && matId.isNotEmpty) {
          seenMaterialIds.add(matId);
        } else {
          unnamedMaterials++;
        }
      }

      final sandbox = agentMap(detail['sandbox'] ?? task['sandbox']);
      final taskHasActiveSandbox =
          sandbox.isNotEmpty && sandbox['status'] != 'not_started';
      if (taskHasActiveSandbox) {
        hasActiveSandbox = true;
      }
      if (taskId.isNotEmpty &&
          (taskNonDeliverablePaths.isNotEmpty ||
              taskMaterials.isNotEmpty ||
              taskHasActiveSandbox)) {
        latestFilesTaskId = taskId;
      }

      // 3. Terminal commands & historical sandbox detection
      final mergedCommands = <String, Map<String, dynamic>>{};
      for (final cmd in [
        ...agentList(detail['commands']),
        ...agentList(task['sandboxCommands']),
      ]) {
        final callId = cmd['callId'];
        if (callId is! String || callId.isEmpty) continue;
        final prev = mergedCommands[callId];
        if (prev != null &&
            prev['state'] != 'dispatched' &&
            cmd['state'] == 'dispatched') {
          continue;
        }
        mergedCommands[callId] = {...?prev, ...cmd};
      }
      var taskRunningCommands = 0;
      for (final cmd in mergedCommands.values) {
        if (cmd['state'] == 'dispatched' &&
            cmd['finishedAt'] == null &&
            cmd['exitCode'] == null) {
          taskRunningCommands++;
        }
      }
      commandCount += mergedCommands.length;
      runningCommandCount += taskRunningCommands;

      final taskHasSandboxTerminal =
          sandbox.isNotEmpty &&
          sandbox['status'] != 'not_started' &&
          sandbox['executionStatus'] != 'not_run';
      if (taskHasSandboxTerminal) {
        hasSandboxTerminal = true;
      }
      if (taskId.isNotEmpty) {
        if (taskRunningCommands > 0) {
          latestRunningTerminalTaskId = taskId;
        }
        if (mergedCommands.isNotEmpty) {
          latestCommandTerminalTaskId = taskId;
        }
        if (taskHasSandboxTerminal) {
          latestSandboxTerminalTaskId = taskId;
        }
      }

      // 4. Execution Trace metrics
      final usage = agentMap(task['executionUsage']);
      final rawToolAttempts = usage['toolAttempts'] ?? task['toolCalls'];
      if (rawToolAttempts is num && rawToolAttempts > 0) {
        totalToolCalls += rawToolAttempts.toInt();
      }
      final rawActiveMillis = task['activeMillis'];
      if (rawActiveMillis is num && rawActiveMillis > 0) {
        totalActiveMillis += rawActiveMillis.toInt();
      }
      final taskStatus = task['status'];
      if (taskStatus == 'running' || taskStatus == 'stopping') {
        hasRunningTask = true;
        if (taskId.isNotEmpty) {
          latestRunningTaskId = taskId;
        }
      }

      // 6. Subagents
      final delegated = agentList(task['delegatedTasks']);
      for (var childIndex = 0; childIndex < delegated.length; childIndex++) {
        final child = delegated[childIndex];
        final childId = child['id'];
        if (childId is! String || childId.isEmpty) continue;
        final status = '${child['status'] ?? 'unknown'}';
        if (status == 'running') runningSubagentCount++;
        indexedSubagents.add((
          taskIndex: taskIndex,
          childIndex: childIndex,
          entry: AgentOverviewSubagentEntry(
            taskId: taskId,
            childId: childId,
            task: child,
            role: agentDelegatedRoleLabel(child),
            goal: '${child['goal'] ?? ''}'.trim(),
            status: status,
            errorCode: child['errorCode'] as String?,
            durationMs: child['durationMs'] is num
                ? (child['durationMs'] as num).round()
                : null,
            iterationCount: child['iterationCount'] is num
                ? (child['iterationCount'] as num).toInt()
                : null,
            maxIterations: child['maxIterations'] is num
                ? (child['maxIterations'] as num).toInt()
                : null,
            startedAt: child['startedAt'] as String?,
            currentActivity: child['currentActivity'] as String?,
          ),
        ));
      }
    }

    indexedSubagents.sort((a, b) {
      final aRunning = a.entry.isRunning ? 0 : 1;
      final bRunning = b.entry.isRunning ? 0 : 1;
      if (aRunning != bRunning) return aRunning.compareTo(bRunning);
      if (a.taskIndex != b.taskIndex) return b.taskIndex.compareTo(a.taskIndex);
      return a.childIndex.compareTo(b.childIndex);
    });

    final materialsCount = seenMaterialIds.length + unnamedMaterials;
    final otherFilesCount = nonDeliverableFilesCount + materialsCount;

    return AgentOverviewSummary(
      activeTaskCount: activeTasks.length,
      approvalMode: approvalMode == 'bypass' ? 'bypass' : 'default',
      schedulesCount: schedulesCount,
      pendingDocCount: pendingDocCount,
      autoAppliedDocCount: autoAppliedDocCount,
      appliedDocCount: appliedDocCount,
      totalDocCount: totalDocCount,
      pendingOtherCount: pendingOtherCount,
      reviewTarget: latestPendingDoc ?? latestAutoAppliedDoc ?? latestAnyDoc,
      pendingOtherTarget: latestPendingOther,
      deliverablesCount: deliverablesCount,
      otherFilesCount: otherFilesCount,
      materialsCount: materialsCount,
      hasActiveSandbox: hasActiveSandbox,
      latestDeliverableTaskId: latestDeliverableTaskId,
      latestFilesTaskId: latestFilesTaskId,
      commandCount: commandCount,
      runningCommandCount: runningCommandCount,
      hasSandboxTerminal: hasSandboxTerminal,
      terminalTargetTaskId:
          latestRunningTerminalTaskId ??
          latestCommandTerminalTaskId ??
          latestSandboxTerminalTaskId,
      totalToolCalls: totalToolCalls,
      totalActiveMillis: totalActiveMillis,
      hasRunningTask: hasRunningTask,
      traceTargetTaskId: latestRunningTaskId ?? latestTaskId,
      subagents: List<AgentOverviewSubagentEntry>.unmodifiable(
        indexedSubagents.map((item) => item.entry),
      ),
      runningSubagentCount: runningSubagentCount,
    );
  }
}
