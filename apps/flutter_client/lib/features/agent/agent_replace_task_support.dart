import 'package:flutter/foundation.dart';

import '../../ui/core/kb_formatters.dart';
import 'agent_conversation_draft.dart';
import 'agent_conversation_schedules.dart';
import 'agent_goal_operation.dart';
import 'agent_protocol.dart';
import 'agent_transcript.dart';

export 'agent_protocol.dart'
    show isAgentTaskHiddenInLineage, isAgentTaskSuperseded;

const agentReplaceSideEffectNotice =
    '上一轮已保存的文档、记忆或定时任务不会自动撤销，发送后将基于当前最新状态重新生成。';

const _editableLatestTaskStatuses = <String>{
  'completed',
  'blocked',
  'cancelled',
  'waiting_confirmation',
};

const _blockingOtherTaskStatuses = <String>{
  'queued',
  'running',
  'stopping',
  'waiting_confirmation',
};

@immutable
class AgentReplaceTaskTarget {
  const AgentReplaceTaskTarget({
    required this.taskId,
    required this.goalRevision,
    required this.hasSideEffects,
  });

  final String taskId;
  final int goalRevision;
  final bool hasSideEffects;

  @override
  bool operator ==(Object other) =>
      other is AgentReplaceTaskTarget &&
      other.taskId == taskId &&
      other.goalRevision == goalRevision &&
      other.hasSideEffects == hasSideEffects;

  @override
  int get hashCode => Object.hash(taskId, goalRevision, hasSideEffects);
}

typedef AgentReplaceRestoredContext = ({
  Map<String, String> documents,
  Map<String, String> captures,
  AgentDraftTarget? target,
});

/// Returns true iff [task] is the strictly latest visible turn in [snapshot]
/// and satisfies all client-side eligibility rules for in-place replacement
/// via `POST /api/v1/agent/conversations/{id}/messages`.
bool canEditLatestAgentTask(
  AgentSnapshot? snapshot,
  Map<String, dynamic> task, {
  required bool hasPendingSubmission,
}) {
  if (snapshot == null || hasPendingSubmission) return false;
  final target = agentGoalTarget(task);
  if (target == null) return false;
  if (isAgentTaskSuperseded(task) || task['queueDisposition'] != null) {
    return false;
  }
  final triggerMessageId = task['triggerMessageId'];
  if (triggerMessageId is! String || triggerMessageId.isEmpty) return false;
  if (task['scheduleId'] != null ||
      task['scheduleTrigger'] != null ||
      agentScheduleTrigger(task) != null) {
    return false;
  }
  if (task['workflow'] != null || task['workflowInput'] != null) {
    return false;
  }
  if (!_editableLatestTaskStatuses.contains(task['status'])) return false;
  for (final proposal in agentList(task['proposals'])) {
    if (const {'executing', 'unknown'}.contains(proposal['status'])) {
      return false;
    }
  }
  for (final delivery in agentList(task['deliveries'])) {
    if (delivery['status'] == 'unknown') return false;
  }
  if (snapshot.messages.any((m) => m['_localPending'] == true)) return false;
  for (final other in snapshot.tasks) {
    if (other['id'] == target.taskId || isAgentTaskHiddenInLineage(other)) {
      continue;
    }
    if (_blockingOtherTaskStatuses.contains(other['status'])) {
      return false;
    }
  }
  final entries = agentTranscript(snapshot);
  if (entries.isEmpty) return false;
  final last = entries.last;
  return last is AgentRunTurn && last.task['id'] == target.taskId;
}

bool agentTaskHasAppliedSideEffects(
  Map<String, dynamic> task, {
  required int createdSchedules,
  required List<AgentMemoryUpdateEvent> memoryUpdates,
}) {
  if (createdSchedules > 0) return true;
  for (final proposal in agentList(task['proposals'])) {
    if (proposal['status'] == 'applied') return true;
  }
  final taskId = task['id'];
  if (taskId is String && taskId.isNotEmpty) {
    for (final event in memoryUpdates) {
      if (event.taskId == taskId &&
          event.items.any((item) => !item.revoked)) {
        return true;
      }
    }
  }
  return false;
}

String agentReplaceInitialText(
  Map<String, dynamic> task,
  Map<String, dynamic>? triggerMessage,
) {
  final revision = task['goalRevision'];
  final goal = '${task['goal'] ?? ''}'.trim();
  final triggerContent = '${triggerMessage?['content'] ?? ''}'.trim();
  if (revision is int && revision > 1) {
    return goal.isNotEmpty ? goal : triggerContent;
  }
  return triggerContent.isNotEmpty ? triggerContent : goal;
}

Map<String, dynamic>? findAgentTaskTriggerMessage(
  AgentSnapshot snapshot,
  Map<String, dynamic> task,
) {
  final triggerId = task['triggerMessageId'];
  if (triggerId is String && triggerId.isNotEmpty) {
    final direct = snapshot.messages
        .where((m) => m['id'] == triggerId)
        .firstOrNull;
    if (direct != null) return direct;
  }
  final taskId = task['id'];
  if (taskId is String && taskId.isNotEmpty) {
    return snapshot.messages
        .where((m) => m['role'] == 'user' && m['linkedTaskId'] == taskId)
        .firstOrNull;
  }
  return null;
}

/// Restores editable `@` document/capture chips and any `output` source target
/// from the replaced turn's trigger message and task metadata.
AgentReplaceRestoredContext extractAgentReplaceContextRefs(
  Map<String, dynamic> task,
  Map<String, dynamic>? triggerMessage, {
  String? currentDocumentId,
  String? currentCaptureId,
}) {
  final documents = <String, String>{};
  final captures = <String, String>{};
  AgentDraftTarget? target;

  bool canAddMoreContext() =>
      documents.length +
          captures.length +
          (currentDocumentId == null ? 0 : 1) +
          (currentCaptureId == null ? 0 : 1) <
      5;

  for (final item in agentList(triggerMessage?['sentReferences'])) {
    final ref = agentMap(item['ref']);
    if (ref.isEmpty) continue;
    final refType = ref['refType'];
    final title = kbNonEmptyString(item['title']);
    final versionLabel = kbNonEmptyString(item['versionLabel']);
    if (refType == 'document') {
      final docId = kbNonEmptyString(ref['documentId']);
      if (docId != null &&
          docId != currentDocumentId &&
          !documents.containsKey(docId) &&
          canAddMoreContext()) {
        documents[docId] = title ?? '知识库文章';
      }
    } else if (refType == 'capture') {
      final capId = kbNonEmptyString(ref['captureId']);
      if (capId != null &&
          capId != currentCaptureId &&
          !captures.containsKey(capId) &&
          canAddMoreContext()) {
        captures[capId] = title ?? '收集卡片';
      }
    } else if (refType == 'output' &&
        item['purpose'] == 'edit_target' &&
        target == null) {
      target = (
        ref: Map<String, dynamic>.from(ref),
        title: title ?? '产物',
        versionLabel: versionLabel,
      );
    }
  }

  if (target == null) {
    final sourceRef = agentMap(task['sourceRef']);
    final ref = agentMap(sourceRef['ref']);
    if (ref['refType'] == 'output') {
      target = (
        ref: Map<String, dynamic>.from(ref),
        title: kbNonEmptyString(sourceRef['title']) ?? '产物',
        versionLabel: kbNonEmptyString(sourceRef['versionLabel']),
      );
    }
  }

  return (documents: documents, captures: captures, target: target);
}

List<AgentMemoryUpdateEvent> agentVisibleMemoryUpdates(
  AgentSnapshot snapshot,
) {
  final hiddenTaskIds = <String>{
    for (final task in snapshot.tasks)
      if (isAgentTaskHiddenInLineage(task) &&
          task['id'] is String &&
          (task['id'] as String).isNotEmpty)
        task['id'] as String,
  };
  if (hiddenTaskIds.isEmpty) return snapshot.memoryUpdates;
  return snapshot.memoryUpdates
      .where(
        (update) =>
            update.taskId == null || !hiddenTaskIds.contains(update.taskId),
      )
      .toList();
}
