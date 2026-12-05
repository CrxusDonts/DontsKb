import 'dart:math' as math;

import 'agent_protocol.dart';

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

/// Merges an incoming delegated task detail payload into a previously cached
/// payload, protecting terminal statuses from stale running snapshots.
({
  Map<String, dynamic> detail,
  Map<String, dynamic> mergedTask,
  String? incomingStatus,
  int incomingTraceVersion,
})
mergeDelegatedDetailPayload({
  required Map<String, dynamic>? previous,
  required Map<String, dynamic> incoming,
}) {
  final incomingTask = agentMap(incoming['task']);
  final prevTask = agentMap(previous?['task']);
  final incomingStatus = incomingTask['status'] as String?;
  final mergedTask = incomingTask.isEmpty
      ? prevTask
      : (incomingStatus == 'running' &&
            prevTask['status'] is String &&
            prevTask['status'] != 'running')
      ? {...incomingTask, ...prevTask}
      : incomingTask;
  final mergedSteps = mergeDelegatedSteps(
    agentList(previous?['steps']),
    agentList(incoming['steps']),
  );
  final mergedMaterials = mergeDelegatedMaterials(
    agentList(previous?['materials']),
    agentList(incoming['materials']),
  );
  final detail = <String, dynamic>{
    'task': mergedTask,
    'context': incoming['context'] ?? previous?['context'],
    'fullOutput': incoming['fullOutput'] ?? previous?['fullOutput'],
    'outputTruncated': incoming.containsKey('outputTruncated')
        ? incoming['outputTruncated'] == true
        : previous?['outputTruncated'] == true,
    'fullResultRef': incoming['fullResultRef'] ?? previous?['fullResultRef'],
    'errorDiagnostic':
        incoming['errorDiagnostic'] ?? previous?['errorDiagnostic'],
    'steps': mergedSteps,
    'materials': mergedMaterials,
  };
  final incomingTraceVersion = incomingTask['traceVersion'] is int
      ? incomingTask['traceVersion'] as int
      : 0;
  return (
    detail: detail,
    mergedTask: mergedTask,
    incomingStatus: incomingStatus,
    incomingTraceVersion: incomingTraceVersion,
  );
}

/// Combines live summary fields with loaded detail fields for rendering.
Map<String, dynamic> resolveEffectiveDelegatedTask(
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
    'iterationCount': summary['iterationCount'] ?? detailTask['iterationCount'],
    'maxIterations': summary['maxIterations'] ?? detailTask['maxIterations'],
    'toolCallCount': summary['toolCallCount'] ?? detailTask['toolCallCount'],
  };
}
