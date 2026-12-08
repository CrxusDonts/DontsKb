import 'dart:async';

import 'package:flutter/foundation.dart';

import '../../data/api_client.dart';
import 'agent_outbox_payload.dart';
import 'agent_protocol.dart';
import 'agent_submission_store.dart';

Future<void> removeStoredAgentSubmission({
  required AgentSubmissionStore? submissionStore,
  required String origin,
  required String conversation,
  required Object? owner,
  required String operation,
}) async {
  if (submissionStore == null || owner is! String) return;
  try {
    await submissionStore.remove(origin, owner, conversation, operation);
  } catch (_) {
    /* The server receipt makes a later replay safe. */
  }
}

Future<void> persistUnconfirmedAgentSubmissionError({
  required AgentSubmissionStore? submissionStore,
  required String origin,
  required String conversation,
  required Object? owner,
  required Map<String, dynamic> body,
  required String? createdAt,
  required String? errorReason,
  required String? errorCode,
  required String? actionHint,
  Map<String, dynamic>? createBody,
  String? defaultModelParent,
}) async {
  if (submissionStore == null || owner is! String || owner.isEmpty) return;
  try {
    await submissionStore.write(origin, owner, conversation, {
      ...body,
      '_localCreate': ?createBody,
      '_localCreatedAt': ?createdAt,
      '_localDefaultModelParent': ?defaultModelParent,
      '_localErrorReason': ?errorReason,
      '_localErrorCode': ?errorCode,
      '_localActionHint': ?actionHint,
    });
  } catch (_) {
    // Best-effort metadata persistence; original outbox record remains intact.
  }
}

Future<FirstAgentSubmission?> loadFirstStoredAgentSubmission({
  required AgentSubmissionStore submissionStore,
  required String origin,
  required String owner,
}) async {
  final records = await submissionStore.list(
    origin,
    owner,
    agentFirstSubmissionScope,
  );
  if (records.isEmpty) return null;
  final raw = records.first;
  final body = Map<String, dynamic>.from(raw)
    ..remove('_localCreatedAt')
    ..remove('_localErrorReason')
    ..remove('_localErrorCode')
    ..remove('_localActionHint');
  final createBody = agentMap(body.remove('_localCreate'));
  if (createBody['operationId'] is! String) {
    throw const FormatException('缺少首次发送会话操作标识');
  }
  final storedReason = raw['_localErrorReason'] as String?;
  return FirstAgentSubmission(
    owner: owner,
    body: body,
    createBody: createBody,
    createdAt: raw['_localCreatedAt'] as String?,
    localStatus: 'unconfirmed',
    errorReason: storedReason != null && storedReason.trim().isNotEmpty
        ? storedReason.trim()
        : agentRestoredUnconfirmedReason,
    errorCode: raw['_localErrorCode'] as String?,
    actionHint: raw['_localActionHint'] as String?,
  );
}

Future<void> confirmQueuedSubmissionModel({
  required PendingAgentSubmission pending,
  required ApiClient api,
  required AgentSubmissionStore? submissionStore,
  required bool Function(PendingAgentSubmission pending) isCurrentSubmission,
  required AgentSnapshot? Function() readSnapshot,
  required AgentOutboxModelState Function() readModelState,
  required VoidCallback invalidateModels,
  required Future<void> Function() loadModels,
}) async {
  final parent = pending.defaultModelParent;
  if (parent == null) return;
  if (readModelState().conversationModel == null) {
    invalidateModels();
    await loadModels();
  }
  if (!isCurrentSubmission(pending)) return;
  final confirmedParent = readSnapshot()!.messages.any(
    (message) =>
        message['operationId'] == parent &&
        message['_localPending'] != true &&
        message['linkedTaskId'] is String,
  );
  final modelState = readModelState();
  final revision = modelState.conversationModel?['revision'];
  if (!modelState.modelLoaded || (confirmedParent && revision == null)) {
    throw StateError('未能读取会话模型，请重试原消息');
  }
  if (modelState.modelBusy ||
      modelState.hasPendingModel ||
      (confirmedParent ? revision != 1 : revision != null)) {
    throw const ApiException(
      message: '发送前无法确认会话的首次模型选择',
      statusCode: 409,
      code: 'revision_conflict',
    );
  }
  final frozen = {
    ...pending.body,
    'expectedSelectionRevision': confirmedParent ? 1 : 0,
  };
  // The queued intent has not been sent. Persist its final body before giving
  // the operation ID to the server, and retry exactly that body afterwards.
  if (submissionStore != null && pending.owner is String) {
    await submissionStore.write(
      api.origin,
      pending.owner as String,
      pending.storedIn,
      {...frozen, '_localCreatedAt': ?pending.createdAt},
    );
  }
  pending.body['expectedSelectionRevision'] =
      frozen['expectedSelectionRevision'];
  pending.defaultModelParent = null;
}

Future<({bool mismatch, bool aborted})> checkApprovalModeMismatchOnConflict({
  required Object error,
  required Map<String, dynamic> body,
  required String conversationId,
  required Future<AgentSnapshot> Function(String conversationId)
  readSnapshotFromServer,
  required bool Function() isCurrent,
  required AgentSnapshot? Function() readSnapshot,
  required void Function(AgentSnapshot? next) writeSnapshot,
}) async {
  if (error is! ApiException ||
      error.statusCode != 409 ||
      error.code != 'operation_conflict' ||
      body['expectedApprovalMode'] == null) {
    return (mismatch: false, aborted: false);
  }
  try {
    final fresh = await readSnapshotFromServer(conversationId);
    if (!isCurrent()) return (mismatch: false, aborted: true);
    final serverMode = fresh.conversation['approvalMode'] == 'bypass'
        ? 'bypass'
        : 'default';
    if (serverMode != body['expectedApprovalMode']) {
      if (readSnapshot() case final previous?) {
        writeSnapshot(fresh.retainingActivityFrom(previous));
      } else {
        writeSnapshot(fresh);
      }
      return (mismatch: true, aborted: false);
    }
    if (body['replaceTaskId'] is String) {
      if (readSnapshot() case final previous?) {
        writeSnapshot(fresh.retainingActivityFrom(previous));
      } else {
        writeSnapshot(fresh);
      }
    }
  } catch (_) {
    // Keep original operation_conflict handling if snapshot read fails.
  }
  return (mismatch: false, aborted: false);
}
