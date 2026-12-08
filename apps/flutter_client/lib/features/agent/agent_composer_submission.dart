import 'package:flutter/foundation.dart';

import '../../data/api_client.dart';
import '../../platform/device_time.dart';
import 'agent_context_meter.dart';
import 'agent_controller.dart';
import 'agent_conversation_draft.dart';
import 'agent_excerpt.dart';
import 'agent_goal_operation.dart';
import 'agent_input_uploads.dart';
import 'agent_protocol.dart';
import 'agent_replace_task_support.dart';
import 'agent_slash_commands.dart';
import 'agent_workflow.dart';

typedef _MessageScope = ({String conversation, Object? owner, String id});

/// Coordinates the editable draft with the controller's durable submissions.
class AgentComposerSubmission extends ChangeNotifier {
  AgentComposerSubmission({
    required this.controller,
    required this.draft,
    required this.uploads,
    required this.onNotice,
    required this.onReadyForInput,
    this.onSuccessNotice,
    this.onErrorNotice,
  });

  final AgentController controller;
  final AgentConversationDraft draft;
  final AgentInputUploads uploads;
  final ValueChanged<String> onNotice;
  final ValueChanged<String>? onSuccessNotice;
  final ValueChanged<String>? onErrorNotice;
  final VoidCallback onReadyForInput;

  bool _disposed = false;
  bool _preparing = false;
  bool get preparing => _preparing;
  Object? get _owner => controller.goalOwner?.call();

  final _operationExcerpts = <_MessageScope, AgentExcerpt>{};
  final _taskExcerpts = <_MessageScope, AgentExcerpt>{};
  final _localDraftSnapshots =
      <String, ({AgentDraftSnapshot sent, List<AgentInputUpload> uploads})>{};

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

  // AgentController already notifies the screen when the snapshot changes.
  void observeSnapshot() {
    final current = controller.snapshot;
    final conversation = controller.id;
    if (current == null ||
        conversation == null ||
        !controller.hasCurrentConversation) {
      return;
    }
    if (controller.uncreatedMessage != null && draft.matches(null, _owner)) {
      draft.adopt(conversation, _owner);
    }
    if (draft.replaceTask case final replacing?
        when !controller.hasPendingTaskSubmission && !_preparing) {
      final targetTask = current.tasks
          .where((t) => t['id'] == replacing.taskId)
          .firstOrNull;
      final stillValid =
          targetTask != null &&
          targetTask['goalRevision'] == replacing.goalRevision &&
          canEditLatestAgentTask(
            current,
            targetTask,
            hasPendingSubmission: false,
          );
      if (!stillValid) {
        draft.clearReplaceTaskKeepingCurrentDraft();
        onNotice('上一条消息状态已变化，已退出修改模式并保留输入内容');
      }
    }
    if (_localDraftSnapshots.isNotEmpty) {
      for (final message in current.messages) {
        if (message['_localPending'] != true &&
            message['operationId'] is String) {
          _localDraftSnapshots.remove(message['operationId']);
        }
      }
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
    String? overrideText,
    AgentGoalTarget? supplementTarget,
    String? documentId,
    String? captureId,
    Future<bool> Function()? beforeSend,
    Map<String, Object?>? Function()? initialModelSelection,
    String? Function()? initialReasoningEffort,
    VoidCallback? onConversationCreatedClearHeroEffort,
  }) async {
    final owner = _owner;
    final originalConversation = controller.id;
    final isOverride = overrideText != null;
    final article = isOverride
        ? null
        : draft.articleFor(originalConversation, owner);
    final composing = draft.input.value.composing;
    if (!isOverride && composing.isValid && !composing.isCollapsed) {
      return;
    }

    final replaceTask = isOverride ? null : draft.replaceTask;
    // Intercept `/compact [instruction]` before any normal message or steer
    // pipeline so slash commands can NEVER leak into POST /messages.
    final parsedCompact = isOverride || replaceTask != null
        ? null
        : parseAgentSlashCommand(draft.input.text);
    if (parsedCompact != null) {
      if (controller.compacting) return;
      if (originalConversation == null) {
        onNotice('开始对话后可压缩上下文');
        return;
      }
      final eligibility = resolveAgentCompactionEligibility(
        controller.snapshot,
        compacting: controller.compacting,
        switching: blocked,
        hasPendingSubmission: controller.hasUnresolvedSubmission || preparing,
        hasHandler: true,
      );
      if (!eligibility.canCompact) {
        onNotice(eligibility.reason ?? '当前暂无可压缩的对话历史');
        return;
      }
      if (parsedCompact.isTooLong) {
        (onErrorNotice ?? onNotice)(
          '保留重点最多 $agentCompactInstructionMaxCodePoints 字（当前 ${parsedCompact.instructionCodePoints} / $agentCompactInstructionMaxCodePoints）',
        );
        return;
      }
      if (!draft.matches(originalConversation, owner) ||
          !_isCurrent(originalConversation, owner)) {
        return;
      }
      try {
        final result = await controller.compactConversation(
          instruction: parsedCompact.instruction,
        );
        if (!_isCurrent(originalConversation, owner)) return;
        if (result != null) {
          draft.input.clear();
          draft.schedulePersist();
          final turns = result['compactedTurns'];
          (onSuccessNotice ?? onNotice)(
            turns is int && turns > 0 ? '已压缩较早上下文（涵盖 $turns 轮）' : '已压缩较早上下文',
          );
          onReadyForInput();
        }
      } catch (error) {
        if (!_isCurrent(originalConversation, owner)) return;
        final message = switch (error) {
          ApiException(:final message) when message.trim().isNotEmpty =>
            message.trim(),
          StateError(:final message) when message.trim().isNotEmpty =>
            message.trim(),
          _ => '压缩上下文失败，请重试。',
        };
        (onErrorNotice ?? onNotice)(message);
      }
      return;
    }

    if (preparing ||
        blocked ||
        !draft.matches(originalConversation, owner) ||
        !_isCurrent(originalConversation, owner) ||
        (controller.busy && !controller.canQueueSubmission) ||
        (!isOverride && uploads.hasUnfinished) ||
        (!isOverride &&
            draft.input.text.trim().isEmpty &&
            article?.target == null &&
            controller.pendingSteer == null)) {
      return;
    }
    if (!isOverride && supplementTarget != null) {
      if (!controller.hasUnresolvedSubmission) {
        await _steer(originalConversation, owner, supplementTarget);
      }
      return;
    }
    if (controller.hasPendingTaskSubmission && !controller.canQueueSubmission) {
      onNotice('请先在上方未确认消息上点击重试、编辑或删除');
      return;
    }
    if (!isOverride && controller.pendingSteer != null) {
      await _steer(originalConversation, owner, controller.pendingSteer!.target);
      return;
    }

    final sent = isOverride ? null : draft.snapshot(originalConversation, owner);
    final sentUploads = isOverride ? const <AgentInputUpload>[] : uploads.entries;
    final assetIds = isOverride ? const <String>[] : uploads.assetIds;
    final target = article?.target;
    var text = (isOverride ? overrideText : sent!.input.text).trim();
    final parsedVisual = parseAgentVisualSlashCommand(text);
    if (parsedVisual != null) {
      text = parsedVisual.expandedPrompt;
    }
    if (text.isEmpty && target != null) {
      final bypass = controller.approvalMode == 'bypass';
      text = target.documentId == null
          ? (bypass ? '请根据所附产物直接起草并写入一篇新文章。' : '请根据所附产物起草一篇新文章。')
          : (bypass ? '请将所附产物整理后直接插入目标文章。' : '请将所附产物整理后插入目标文章。');
    }
    if (text.isEmpty) return;

    final excerpt = sent?.excerpt;
    final workflow = sent?.workflow;
    final messageText = excerpt?.quoteWith(text) ?? text;
    final creating = originalConversation == null;
    String? submittedConversation = originalConversation;
    var queued = false;
    _setPreparing(true);
    if (creating) onReadyForInput();
    try {
      if (beforeSend != null && !await beforeSend()) return;
      if (!_isCurrent(originalConversation, owner)) return;
      if (controller.hasPendingModel && !controller.modelBusy) return;
      if (controller.modelBusy &&
          (!await controller.waitForModel() ||
              !_isCurrent(originalConversation, owner))) {
        return;
      }

      final timeZone = await readDeviceTimeZone();
      if (!_isCurrent(originalConversation, owner)) return;
      final model = creating ? initialModelSelection?.call() : null;
      if (creating && initialModelSelection != null && model == null) return;
      final reasoningEffort = creating ? initialReasoningEffort?.call() : null;

      final source = article?.source;
      _MessageScope? operationScope;
      String? submittedOperation;
      await controller.submit(
        messageText,
        createConversation: creating,
        replaceTask: replaceTask,
        initialModelSelection: model,
        initialReasoningEffort: reasoningEffort,
        onConversationCreated: (conversation, operation) {
          onConversationCreatedClearHeroEffort?.call();
          if (!_isCurrent(conversation, owner)) return;
          submittedConversation = conversation;
          if (draft.matches(null, owner)) draft.adopt(conversation, owner);
          if (excerpt != null) {
            operationScope = (
              conversation: conversation,
              owner: owner,
              id: operation,
            );
            _operationExcerpts[operationScope!] = excerpt;
          }
        },
        documentId: workflow == null ? documentId : null,
        captureId: workflow == null ? captureId : null,
        workflow: workflow,
        targetRef: workflow == null ? sent?.target?.ref : null,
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
        localSentReferences: [
          if (workflow case ReplaceArticleDiagram(
            :final documentId,
            :final baseRevision,
          ))
            {
              'purpose': 'edit_target',
              'title': '当前文章',
              'ref': {
                'refType': 'document',
                'documentId': documentId,
                'revision': baseRevision,
              },
            },
          if (workflow case OrganizeCapture(
            :final captureId,
            :final captureRevision,
          ))
            {
              'purpose': 'context',
              'title': '当前收集',
              'ref': {
                'refType': 'capture',
                'captureId': captureId,
                'revision': captureRevision,
              },
            },
          if (workflow == null &&
              documentId != null &&
              documentId != target?.documentId &&
              documentId != sent?.target?.ref['documentId'] &&
              !(sent?.documents.containsKey(documentId) ?? false))
            {
              'purpose': 'context',
              'title': '当前文章',
              'ref': {
                'refType': 'document',
                'documentId': documentId,
                'revision': 0,
              },
            },
          if (workflow == null &&
              captureId != null &&
              captureId != sent?.target?.ref['captureId'] &&
              !(sent?.captures.containsKey(captureId) ?? false))
            {
              'purpose': 'context',
              'title': '当前收集',
              'ref': {
                'refType': 'capture',
                'captureId': captureId,
                'revision': 0,
              },
            },
          if (sent != null)
            for (final entry in sent.documents.entries)
              {
                'purpose': 'context',
                'title': entry.value,
                'ref': {
                  'refType': 'document',
                  'documentId': entry.key,
                  'revision': 0,
                },
              },
          if (sent != null)
            for (final entry in sent.captures.entries)
              {
                'purpose': 'context',
                'title': entry.value,
                'ref': {
                  'refType': 'capture',
                  'captureId': entry.key,
                  'revision': 0,
                },
              },
          if (sent?.target case final target?)
            {
              'purpose': 'edit_target',
              'title': target.title,
              'ref': target.ref,
              'versionLabel': target.versionLabel,
            },
          if (source != null)
            {
              'purpose': 'context',
              'title': source.fileName,
              'ref': {
                'refType': 'output',
                'sourceTaskId': source.taskId,
                'outputId': source.outputId,
                'version': source.version,
              },
            },
          if (target?.documentId case final id?)
            {
              'purpose': 'edit_target',
              'title': article?.documentTitle,
              'ref': {
                'refType': 'document',
                'documentId': id,
                'revision': target!.baseRevision,
              },
            },
        ],
        documentIds: sent?.documents.keys.toList() ?? const <String>[],
        captureIds: sent?.captures.keys.toList() ?? const <String>[],
        skillIds: sent?.skills.keys.toList() ?? const <String>[],
        inputAssetIds: assetIds,
        timeZone: timeZone,
        onQueued: (operation) {
          if (!_isCurrent(originalConversation, owner)) return;
          queued = true;
          submittedOperation = operation;
          if (sent != null) {
            _localDraftSnapshots[operation] = (
              sent: sent,
              uploads: sentUploads,
            );
            while (_localDraftSnapshots.length > 20) {
              _localDraftSnapshots.remove(_localDraftSnapshots.keys.first);
            }
          }
          if (excerpt != null && originalConversation != null) {
            operationScope = (
              conversation: originalConversation,
              owner: owner,
              id: operation,
            );
            _operationExcerpts[operationScope!] = excerpt;
          }
          if (sent != null) {
            draft.consume(sent);
            uploads.consume(sentUploads);
          }
          _setPreparing(false);
          onReadyForInput();
        },
        onAcceptedTask: excerpt?.id == null
            ? null
            : (id) {
                final conversation = submittedConversation;
                if (conversation == null || !_isCurrent(conversation, owner)) {
                  return;
                }
                _operationExcerpts.remove(operationScope);
                _rememberTaskExcerpt((
                  conversation: conversation,
                  owner: owner,
                  id: id,
                ), excerpt!);
              },
        onRejected: () {
          if (!_isCurrent(submittedConversation, owner)) return;
          _operationExcerpts.remove(operationScope);
        },
        onReplaceConflict: replaceTask == null
            ? null
            : (reason) {
                if (!_isCurrent(submittedConversation, owner)) return;
                if (submittedOperation != null) {
                  _localDraftSnapshots.remove(submittedOperation);
                }
                _operationExcerpts.remove(operationScope);
                if (sent != null) {
                  draft.restoreForEdit(sent);
                  uploads.restoreCompleted(sentUploads);
                }
                onNotice(reason);
                onReadyForInput();
                notifyListeners();
              },
      );
    } finally {
      if (!queued) {
        _setPreparing(false);
      }
    }
  }

  Future<void> _steer(
    String? conversation,
    Object? owner,
    AgentGoalTarget target,
  ) async {
    final rawText = draft.input.text.trim();
    final text =
        parseAgentVisualSlashCommand(rawText)?.expandedPrompt ?? rawText;
    if (text.length > agentGoalLimit) {
      onNotice('补充内容最多 18000 个字符。');
      return;
    }
    final result = await controller.changeGoal(
      AgentGoalKind.steer,
      target,
      text,
    );
    if (result == AgentGoalOutcome.acknowledged &&
        _isCurrent(conversation, owner) &&
        draft.input.text.trim() == rawText) {
      draft.adjustmentTarget = null;
      draft.input.clear();
      notifyListeners();
    }
  }

  void cancelReplaceTask() {
    final restored = draft.cancelReplaceTask();
    if (restored == null) return;
    uploads.selectDraft(restored);
    onReadyForInput();
    notifyListeners();
  }

  Future<void> discardLocalSubmission(String operationId) async {
    final status = await controller.discardLocalSubmission(operationId);
    if (_disposed || status == null) return;
    _localDraftSnapshots.remove(operationId);
    _operationExcerpts.removeWhere((scope, _) => scope.id == operationId);
    if (status == 'unconfirmed') {
      onNotice('已移除本地未确认消息；若服务端已受理，刷新后会同步显示');
    }
    notifyListeners();
  }

  Future<bool> editLocalSubmission(String operationId) async {
    final remembered = _localDraftSnapshots[operationId];
    final taken = await controller.takeLocalSubmissionForEdit(operationId);
    if (_disposed || taken == null) return false;
    _localDraftSnapshots.remove(operationId);
    _operationExcerpts.removeWhere((scope, _) => scope.id == operationId);
    if (remembered != null) {
      draft.restoreForEdit(remembered.sent);
      uploads.restoreCompleted(remembered.uploads);
    } else {
      final docs = <String, String>{};
      final caps = <String, String>{};
      for (final item in agentList(taken.body['_localSentReferences'])) {
        if (item['purpose'] != 'context') continue;
        final ref = agentMap(item['ref']);
        final title = '${item['title'] ?? '未命名'}';
        if (ref['refType'] == 'document' && ref['documentId'] is String) {
          docs[ref['documentId'] as String] = title;
        } else if (ref['refType'] == 'capture' && ref['captureId'] is String) {
          caps[ref['captureId'] as String] = title;
        }
      }
      draft.restoreTextForEdit(
        '${taken.body['content'] ?? ''}',
        documents: docs,
        captures: caps,
      );
    }
    onReadyForInput();
    notifyListeners();
    return true;
  }

  @override
  void dispose() {
    _disposed = true;
    _operationExcerpts.clear();
    _taskExcerpts.clear();
    _localDraftSnapshots.clear();
    super.dispose();
  }
}
