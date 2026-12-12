import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';

import 'agent_protocol.dart';
import 'agent_replace_task_support.dart';
import 'agent_workflow.dart';

export 'agent_submission_errors.dart';

typedef AgentConversationCreated = void Function(
  String conversation,
  String operation,
);

typedef AgentOutboxModelState = ({
  bool modelLoaded,
  bool modelBusy,
  bool hasPendingModel,
  Map<String, dynamic>? conversationModel,
});

const agentFirstSubmissionScope = '__new__';

Map<String, dynamic> buildPendingAgentMessage(
  Map<String, dynamic> body, {
  required String conversation,
  required String? createdAt,
  bool queued = false,
  String localStatus = 'sending',
  String? errorReason,
  String? errorCode,
  String? actionHint,
}) => {
  'id': 'pending:${body['operationId']}',
  'operationId': body['operationId'],
  'conversationId': conversation,
  'role': 'user',
  'kind': 'user_input',
  'content': body['content'],
  'createdAt': ?createdAt,
  'sentReferences': body['_localSentReferences'] ?? const [],
  '_localPending': true,
  '_localQueued': queued,
  '_localStatus': localStatus,
  '_localFailed': localStatus == 'rejected',
  '_localErrorReason': ?errorReason,
  '_localErrorCode': ?errorCode,
  '_localActionHint': ?actionHint,
};

class PendingAgentSubmission {
  PendingAgentSubmission({
    required this.fingerprint,
    required this.body,
    required this.conversation,
    required this.owner,
    this.onAcceptedTask,
    this.onRejected,
    this.onReplaceConflict,
    this.storageScope,
    this.createdAt,
    this.createBody,
    this.defaultModelParent,
    this.localStatus = 'sending',
    this.errorReason,
    this.errorCode,
    this.actionHint,
  });

  final String fingerprint, conversation;
  final Object? owner;
  final Map<String, dynamic> body;
  final Map<String, dynamic>? createBody;
  final ValueChanged<String>? onAcceptedTask;
  final VoidCallback? onRejected;
  final ValueChanged<String>? onReplaceConflict;
  final String? storageScope, createdAt;
  String? defaultModelParent;
  String localStatus;
  String? errorReason;
  String? errorCode;
  String? actionHint;

  String get storedIn => storageScope ?? conversation;

  String get operation => body['operationId'] as String;
}

class FirstAgentSubmission {
  FirstAgentSubmission({
    required this.body,
    required this.createBody,
    required this.createdAt,
    required this.owner,
    this.onConversationCreated,
    this.onAcceptedTask,
    this.onRejected,
    this.localStatus = 'sending',
    this.errorReason,
    this.errorCode,
    this.actionHint,
  });

  final Map<String, dynamic> body, createBody;
  final Object? owner;
  final String? createdAt;
  String? conversation;
  final AgentConversationCreated? onConversationCreated;
  final ValueChanged<String>? onAcceptedTask;
  final VoidCallback? onRejected;
  String localStatus;
  String? errorReason;
  String? errorCode;
  String? actionHint;

  String get operation => body['operationId'] as String;
}

class QueuedAgentSubmission {
  QueuedAgentSubmission(this.pending, this.completer, this.run);

  final PendingAgentSubmission pending;
  final Completer<bool> completer;
  final Future<void> Function() run;
}

typedef AgentValidatedSubmissionInput = ({
  String? error,
  String? fingerprint,
  List<Map<String, dynamic>> refs,
  List<String> skills,
  List<String> assets,
  Map<String, dynamic>? workflowPayload,
  Map<String, Object>? documentDraftPayload,
});

AgentValidatedSubmissionInput validateAgentSubmissionInput({
  required String? conversationId,
  required String trimmed,
  required String action,
  required String? documentId,
  required String? captureId,
  required List<String> documentIds,
  required List<String> captureIds,
  required List<Map<String, dynamic>> contextRefs,
  required Map<String, dynamic>? targetRef,
  required AgentDocumentDraft? documentDraft,
  required bool rework,
  required List<String> skillIds,
  required List<String> inputAssetIds,
  bool readOnly = false,
  required AgentWorkflow? workflow,
  AgentReplaceTaskTarget? replaceTask,
}) {
  if (replaceTask != null) {
    if (conversationId == null ||
        replaceTask.taskId.isEmpty ||
        replaceTask.goalRevision < 1 ||
        workflow != null ||
        !const {'auto', 'new_task'}.contains(action)) {
      return (
        error: '修改上一条消息参数无效，请取消后重试。',
        fingerprint: null,
        refs: const [],
        skills: const [],
        assets: const [],
        workflowPayload: null,
        documentDraftPayload: null,
      );
    }
  }
  if (trimmed.length > 18000) {
    return (
      error: '发送内容最多 18000 个字符（含选区）。请缩短问题或移除选区。',
      fingerprint: null,
      refs: const [],
      skills: const [],
      assets: const [],
      workflowPayload: null,
      documentDraftPayload: null,
    );
  }
  final implicitDocument =
      targetRef?['documentId'] == documentId ||
          documentDraft?.documentId == documentId
      ? null
      : documentId;
  final implicitCapture = targetRef?['captureId'] == captureId
      ? null
      : captureId;
  final docs = <String>{?implicitDocument, ...documentIds};
  final captures = <String>{?implicitCapture, ...captureIds};
  final refs = <Map<String, dynamic>>[];
  final seenRefKeys = <String>{};
  void addRef(Map<String, dynamic> ref) {
    final key = agentWorkRefKey(ref);
    if (key == null || seenRefKeys.add(key)) {
      refs.add(ref);
    }
  }

  for (final ref in contextRefs) {
    addRef(Map<String, dynamic>.from(ref));
  }
  for (final ref in refs) {
    switch (ref['refType']) {
      case 'document':
        docs.remove(ref['documentId']);
      case 'capture':
        captures.remove(ref['captureId']);
    }
  }
  for (final docId in docs) {
    addRef({'refType': 'document', 'documentId': docId, 'revision': 0});
  }
  for (final capId in captures) {
    addRef({'refType': 'capture', 'captureId': capId, 'revision': 0});
  }
  final skills = skillIds.toSet().toList();
  final assets = inputAssetIds.toSet().toList();
  if (readOnly && (workflow != null || documentDraft != null || rework)) {
    return (
      error: '只读任务不能执行写入流程。请先移除写入目标或取消本次只读。',
      fingerprint: null,
      refs: const [],
      skills: const [],
      assets: const [],
      workflowPayload: null,
      documentDraftPayload: null,
    );
  }
  if (workflow != null &&
      (refs.isNotEmpty ||
          targetRef != null ||
          documentDraft != null ||
          skills.isNotEmpty ||
          assets.isNotEmpty)) {
    return (
      error: '专用流程仅使用选定的卡片或图表。请先移除其他上下文、技能和附件。',
      fingerprint: null,
      refs: const [],
      skills: const [],
      assets: const [],
      workflowPayload: null,
      documentDraftPayload: null,
    );
  }
  final workflowPayload = workflow?.toJson();
  final documentDraftPayload = documentDraft?.toJson();
  if (docs.length + captures.length > 5 ||
      refs.length > 10 ||
      skills.length > 5 ||
      assets.length > 5) {
    return (
      error: '最多添加 5 个页面或收集，以及 5 个技能。',
      fingerprint: null,
      refs: const [],
      skills: const [],
      assets: const [],
      workflowPayload: null,
      documentDraftPayload: null,
    );
  }
  final fingerprint = jsonEncode([
    conversationId,
    action,
    trimmed,
    refs,
    targetRef,
    rework,
    skills,
    assets,
    readOnly,
    workflowPayload,
    documentDraftPayload,
    if (replaceTask != null) [replaceTask.taskId, replaceTask.goalRevision],
  ]);
  return (
    error: null,
    fingerprint: fingerprint,
    refs: refs,
    skills: skills,
    assets: assets,
    workflowPayload: workflowPayload,
    documentDraftPayload: documentDraftPayload,
  );
}

Map<String, dynamic> buildAgentSubmissionBody({
  required String operationId,
  required String trimmed,
  required List<Map<String, dynamic>> localSentReferences,
  required String action,
  required String selectedApprovalMode,
  required AgentOutboxModelState modelState,
  required Map<String, dynamic>? workflowPayload,
  required List<Map<String, dynamic>> refs,
  required Map<String, dynamic>? targetRef,
  required Map<String, Object>? documentDraftPayload,
  required bool rework,
  required List<String> skills,
  required List<String> assets,
  required String? timeZone,
  bool readOnly = false,
  AgentReplaceTaskTarget? replaceTask,
}) => <String, dynamic>{
  'operationId': operationId,
  'content': trimmed,
  if (replaceTask != null) ...{
    'replaceTaskId': replaceTask.taskId,
    'replaceTaskRevision': replaceTask.goalRevision,
  },
  if (localSentReferences.isNotEmpty)
    '_localSentReferences': localSentReferences,
  'action': action,
  'expectedApprovalMode': selectedApprovalMode,
  if (modelState.modelLoaded)
    'expectedSelectionRevision': modelState.conversationModel?['revision'] ?? 0,
  if (workflowPayload != null)
    'workflow': workflowPayload
  else ...{
    if (refs.isNotEmpty) 'contextRefs': refs,
    'targetRef': ?targetRef,
    'documentDraft': ?documentDraftPayload,
    if (rework) 'rework': true,
  },
  if (skills.isNotEmpty) 'skillIds': skills,
  if (assets.isNotEmpty || timeZone != null || readOnly)
    'executionInputs': {
      if (readOnly) 'readOnly': true,
      if (assets.isNotEmpty) 'inputAssetIds': assets,
      'timeZone': ?timeZone,
    },
};
