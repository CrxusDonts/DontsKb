import 'package:flutter/foundation.dart';
import 'package:uuid/uuid.dart';

import 'agent_controller.dart';
import 'agent_conversation_draft.dart';
import 'agent_excerpt.dart';
import 'agent_goal_operation.dart';
import 'agent_input_uploads.dart';
import 'agent_protocol.dart';

typedef _MessageScope = ({String conversation, Object? owner, String id});

/// Coordinates the editable draft with the controller's durable submissions.
class AgentComposerSubmission extends ChangeNotifier {
  AgentComposerSubmission({
    required this.controller,
    required this.draft,
    required this.uploads,
    required this.onNotice,
    required this.onReadyForInput,
  });

  final AgentController controller;
  final AgentConversationDraft draft;
  final AgentInputUploads uploads;
  final ValueChanged<String> onNotice;
  final VoidCallback onReadyForInput;

  bool _disposed = false;
  bool _preparing = false;
  bool get preparing => _preparing;
  Object? get _owner => controller.goalOwner?.call();

  ({Object? owner, Map<String, dynamic> message})? _optimistic;
  bool get hasOptimisticMessage =>
      _optimistic != null && _optimistic!.owner == _owner;
  final _operationExcerpts = <_MessageScope, AgentExcerpt>{};
  final _taskExcerpts = <_MessageScope, AgentExcerpt>{};

  _MessageScope? _taskScope(String id) {
    final conversation = controller.id;
    return conversation == null
        ? null
        : (conversation: conversation, owner: _owner, id: id);
  }

  AgentExcerpt? excerptForTask(String id) => _taskExcerpts[_taskScope(id)];

  void removeTaskExcerpt(String id) => _taskExcerpts.remove(_taskScope(id));

  void _rememberTaskExcerpt(_MessageScope scope, AgentExcerpt excerpt) {
    _taskExcerpts[scope] = excerpt;
    if (_taskExcerpts.length > 32) {
      _taskExcerpts.remove(_taskExcerpts.keys.first);
    }
  }

  void clearOptimisticMessage() => _optimistic = null;

  // AgentController already notifies the screen when the snapshot changes.
  void observeSnapshot() {
    final current = controller.snapshot;
    final conversation = controller.id;
    if (current == null ||
        conversation == null ||
        !controller.hasCurrentConversation) {
      return;
    }
    if (current.messages.isNotEmpty || current.tasks.isNotEmpty) {
      clearOptimisticMessage();
    }
    if (_operationExcerpts.isEmpty) return;
    for (final task in current.tasks) {
      final trigger = task['triggerMessageId'];
      final id = task['id'];
      if (trigger is! String || id is! String) continue;
      final message = current.messages
          .where((m) => m['id'] == trigger)
          .firstOrNull;
      final operation = message?['operationId'];
      if (operation is! String) continue;
      final excerpt = _operationExcerpts.remove((
        conversation: conversation,
        owner: _owner,
        id: operation,
      ));
      if (excerpt != null) {
        _rememberTaskExcerpt((
          conversation: conversation,
          owner: _owner,
          id: id,
        ), excerpt);
      }
    }
  }

  AgentSnapshot? get streamSnapshot {
    final snapshot = controller.hasCurrentConversation
        ? controller.snapshot
        : null;
    final optimistic = hasOptimisticMessage ? _optimistic?.message : null;
    if (optimistic == null) return snapshot;
    if (snapshot == null) {
      return AgentSnapshot(
        {'id': controller.id ?? '__pending__', 'title': '新会话'},
        const [],
        0,
        messages: [optimistic],
      );
    }
    return snapshot.tasks.isEmpty && snapshot.messages.isEmpty
        ? snapshot.withPendingMessage(optimistic)
        : snapshot;
  }

  bool _isCurrent(String? conversation, Object? owner) =>
      !_disposed &&
      controller.id == conversation &&
      (conversation == null || controller.hasCurrentConversation) &&
      _owner == owner &&
      (controller.goalOwner == null || owner != null);

  void _setPreparing(bool value) {
    if (_disposed) return;
    _preparing = value;
    notifyListeners();
  }

  Future<void> send({
    required bool blocked,
    required bool canSendSteer,
    String? documentId,
    String? captureId,
    Future<bool> Function()? beforeSend,
    Map<String, Object?>? Function()? initialModelSelection,
  }) async {
    final owner = _owner;
    final originalConversation = controller.id;
    final article = draft.articleFor(originalConversation, owner);
    final composing = draft.input.value.composing;
    if (preparing ||
        blocked ||
        !draft.matches(originalConversation, owner) ||
        !_isCurrent(originalConversation, owner) ||
        (controller.busy && !controller.canQueueSubmission) ||
        uploads.hasUnfinished ||
        (draft.input.text.trim().isEmpty &&
            article?.target == null &&
            !controller.hasPendingTaskSubmission) ||
        (composing.isValid && !composing.isCollapsed)) {
      return;
    }
    if (controller.hasPendingTaskSubmission && !controller.canQueueSubmission) {
      await controller.retryPendingSubmission();
      return;
    }
    if (draft.steerMode || controller.pendingSteer != null) {
      if (canSendSteer) await _steer(originalConversation, owner);
      return;
    }

    final sent = draft.snapshot(originalConversation, owner);
    final sentUploads = uploads.entries;
    final assetIds = uploads.assetIds;
    final target = article?.target;
    var text = sent.input.text.trim();
    if (text.isEmpty && target != null) {
      text = target.documentId == null ? '请根据所附产物起草一篇新文章。' : '请将所附产物整理后插入目标文章。';
    }
    if (text.isEmpty) return;

    final excerpt = sent.excerpt;
    final workflow = sent.workflow;
    final optimisticText = excerpt?.quoteWith(text) ?? text;
    var queued = false;
    _setPreparing(true);
    try {
      if (beforeSend != null && !await beforeSend()) return;
      if (!_isCurrent(originalConversation, owner)) return;
      if (controller.hasPendingModel && !controller.modelBusy) return;
      if (controller.modelBusy &&
          (!await controller.waitForModel() ||
              !_isCurrent(originalConversation, owner))) {
        return;
      }

      final snapshot = controller.snapshot;
      if (snapshot == null ||
          (snapshot.tasks.isEmpty && snapshot.messages.isEmpty)) {
        _optimistic = (
          owner: owner,
          message: {
            'id': 'optimistic:${const Uuid().v4()}',
            'conversationId': originalConversation ?? '__pending__',
            'role': 'user',
            'kind': 'user_input',
            'content': optimisticText,
            'createdAt': DateTime.now().toUtc().toIso8601String(),
            '_localPending': true,
            '_localQueued': false,
          },
        );
        notifyListeners();
      }

      if (originalConversation == null) {
        final model = initialModelSelection?.call();
        if (initialModelSelection != null && model == null) return;
        await controller.create(initialModelSelection: model);
      }
      final conversation = controller.id;
      if (conversation == null ||
          (originalConversation != null &&
              conversation != originalConversation) ||
          !_isCurrent(conversation, owner)) {
        return;
      }
      if (originalConversation == null) draft.adopt(conversation, owner);

      final source = article?.source;
      _MessageScope? operationScope;
      await controller.submit(
        optimisticText,
        documentId: workflow == null ? documentId : null,
        captureId: workflow == null ? captureId : null,
        workflow: workflow,
        targetRef: workflow == null ? sent.target?.ref : null,
        documentDraft: target,
        contextRefs: [
          if (source != null)
            {
              'refType': 'output',
              'sourceTaskId': source.taskId,
              'outputId': source.outputId,
              'version': source.version,
              'sha256': source.sha256,
              'relativePath': source.relativePath,
            },
        ],
        documentIds: sent.documents.keys.toList(),
        captureIds: sent.captures.keys.toList(),
        skillIds: sent.skills.keys.toList(),
        inputAssetIds: assetIds,
        onQueued: (operation) {
          if (!_isCurrent(conversation, owner)) return;
          queued = true;
          if (excerpt != null) {
            operationScope = (
              conversation: conversation,
              owner: owner,
              id: operation,
            );
            _operationExcerpts[operationScope!] = excerpt;
          }
          clearOptimisticMessage();
          draft.consume(sent);
          uploads.clear();
          _setPreparing(false);
          onReadyForInput();
        },
        onAcceptedTask: excerpt?.id == null
            ? null
            : (id) {
                if (!_isCurrent(conversation, owner)) return;
                _operationExcerpts.remove(operationScope);
                _rememberTaskExcerpt((
                  conversation: conversation,
                  owner: owner,
                  id: id,
                ), excerpt!);
              },
        onRejected: () {
          if (!_isCurrent(conversation, owner)) return;
          _operationExcerpts.remove(operationScope);
          draft.restoreRejected(sent);
          uploads.restoreCompleted(sentUploads);
        },
      );
    } finally {
      if (!queued) {
        clearOptimisticMessage();
        _setPreparing(false);
      }
    }
  }

  Future<void> _steer(String? conversation, Object? owner) async {
    final target = controller.pendingSteer?.target ?? controller.steerableGoal;
    if (target == null) return;
    final text = draft.input.text.trim();
    if (text.length > agentGoalLimit) {
      onNotice('引导内容最多 18000 个字符。');
      return;
    }
    final result = await controller.changeGoal(
      AgentGoalKind.steer,
      target,
      text,
    );
    if (result == AgentGoalOutcome.acknowledged &&
        _isCurrent(conversation, owner) &&
        draft.input.text.trim() == text) {
      draft.input.clear();
      if (controller.steerableGoal == null) draft.steerMode = false;
      notifyListeners();
    }
  }

  @override
  void dispose() {
    _disposed = true;
    _operationExcerpts.clear();
    _taskExcerpts.clear();
    super.dispose();
  }
}
