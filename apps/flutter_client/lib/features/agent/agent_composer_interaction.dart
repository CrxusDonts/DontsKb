import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import '../../data/api_client.dart';
import 'agent_composer_card.dart';
import 'agent_composer_model.dart';
import 'agent_composer_submission.dart';
import 'agent_context_picker.dart';
import 'agent_controller.dart';
import 'agent_conversation_draft.dart';
import 'agent_conversation_navigation.dart';
import 'agent_input_files.dart';
import 'agent_page_reference.dart';
import 'agent_quick_menu.dart';
import 'agent_workspace_article_flow.dart';

/// Composer availability, keyboard handling and draft attachment actions.
class AgentComposerInteraction {
  AgentComposerInteraction({
    required this._api,
    required this._submission,
    required this._navigation,
    required this._inputFiles,
    required this._workspaceArticle,
    required this._model,
    required this._contextIds,
    required this._beforeSend,
    required this._onChanged,
    required this._onNotice,
  }) {
    final api = _api();
    _skillCache = AgentSkillCache(
      api,
      owner: _draft.accountScoped ? _navigation.account : null,
    );
    _quick = AgentQuickMenu(
      api,
      _draft.input,
      canTrigger: () =>
          !_draft.steerMode &&
          (!_controller.hasUnresolvedSubmission ||
              _controller.canQueueSubmission),
      skillCache: _skillCache,
    );
  }

  final ApiClient Function() _api;
  final AgentComposerSubmission _submission;
  final AgentConversationNavigation _navigation;
  final AgentInputFiles _inputFiles;
  final AgentWorkspaceArticleFlow _workspaceArticle;
  final AgentComposerModel _model;
  late final AgentQuickMenu _quick;
  late final AgentSkillCache _skillCache;
  final ({String? documentId, String? captureId}) Function() _contextIds;
  final Future<bool> Function()? Function() _beforeSend;
  final VoidCallback _onChanged;
  final ValueChanged<String> _onNotice;

  AgentController get _controller => _submission.controller;
  AgentConversationDraft get _draft => _submission.draft;
  late final focus = FocusNode(onKeyEvent: _composerKey);

  AgentArticleDraft? get articleDraft =>
      _draft.articleFor(_controller.id, _navigation.account());

  void dismissQuickMenu() => _quick.dismiss();

  void invalidateSkillCache() => _skillCache.invalidate();

  bool get workspaceOutputBlocked =>
      _submission.preparing ||
      _controller.busy ||
      _controller.hasUnresolvedSubmission ||
      _inputFiles.selecting;

  bool get hasOtherContext =>
      _inputFiles.selecting ||
      _workspaceArticle.selectingDocument ||
      _submission.uploads.entries.isNotEmpty;

  void observeSnapshot() {
    _submission.observeSnapshot();
    if (_draft.steerMode &&
        !_hasActiveSendModeTask &&
        _controller.pendingSteer == null) {
      _draft.steerMode = false;
    }
  }

  Future<Map<String, dynamic>?> chooseContext(
    BuildContext context,
    String type, {
    String? title,
  }) => showAgentContextPicker(context, api: _api(), type: type, title: title);

  Future<void> pickContext(BuildContext context, String type) async {
    final conversation = _controller.id;
    final owner = _navigation.account();
    final chosen = await chooseContext(context, type);
    if (!context.mounted ||
        chosen == null ||
        _controller.id != conversation ||
        _navigation.account() != owner) {
      return;
    }
    _addContext(type, chosen);
  }

  void fillPrompt(String prompt) {
    _draft.input.value = TextEditingValue(
      text: prompt,
      selection: TextSelection.collapsed(offset: prompt.length),
    );
    focus.requestFocus();
  }

  void _change(VoidCallback update) {
    update();
    _onChanged();
  }

  Map<String, dynamic>? get _activeRunningTask {
    final tasks = _controller.snapshot?.tasks;
    if (tasks == null) return null;
    for (final task in tasks.reversed) {
      if (['running', 'queued'].contains(task['status'])) {
        return task;
      }
    }
    return null;
  }

  bool get _hasActiveSendModeTask {
    final tasks = _controller.snapshot?.tasks;
    if (tasks == null) return false;
    return tasks.any(
      (task) =>
          task['workflow'] == null &&
          const {'running', 'stopping'}.contains(task['status']),
    );
  }

  Widget build({
    required AgentComposerMode mode,
    required BuildContext context,
    required VoidCallback? onOrganizeCapture,
  }) {
    final ids = _contextIds();
    final running = _activeRunningTask;
    final article = articleDraft;
    final articleTarget = article?.target;
    final canSend =
        _navigation.editingCurrentDraft &&
        !_submission.preparing &&
        !_workspaceArticle.selectingDocument &&
        !_controller.recoveringSubmissions &&
        (!_controller.busy || _controller.canQueueSubmission) &&
        !_inputFiles.selecting &&
        !_submission.uploads.hasUnfinished &&
        (!_draft.steerMode || _canSendSteer);

    return AgentComposerCard(
      mode: mode,
      inputController: _draft.input,
      focusNode: focus,
      quickMenu: _quick,
      uploads: _submission.uploads,
      selectedDocuments: _draft.documents,
      selectedCaptures: _draft.captures,
      selectedSkills: _draft.skills,
      documentId: ids.documentId,
      captureId: ids.captureId,
      attachedExcerpt: _draft.excerpt,
      workflow: _draft.workflow,
      steerMode: _draft.steerMode,
      showSendModeControl: _hasActiveSendModeTask,
      steerableGoalAvailable:
          _hasActiveSendModeTask && _controller.steerableGoal != null,
      hasPendingSteer: _controller.pendingSteer != null,
      hasSteerAttachments: _hasSteerAttachments,
      canChooseSendMode: canChooseSendMode,
      canAttachContext: canAttachContext,
      canRemoveContext: _canRemoveContext,
      acceptsPageReference: _acceptsPageReference,
      onDropPageReference: _dropPageReference,
      onDropFiles: _inputFiles.receive,
      busy: _controller.busy,
      preparingSend: _submission.preparing,
      selectingFiles: _inputFiles.selecting,
      hasUnresolvedSubmission: _controller.hasUnresolvedSubmission,
      canSend: canSend,
      sendLabel: _sendLabel,
      onSend: send,
      activeRunningTask: running != null,
      onStopRunningTask: running == null
          ? null
          : () => _controller.cancelTask(running),
      onSteerModeChanged: (steer) {
        if (steer) _quick.dismiss();
        _change(() => _draft.steerMode = steer);
      },
      targetRefLabel: _draft.target == null
          ? null
          : '修改《${_draft.target!.title}》${_draft.target!.versionLabel ?? ''}',
      onRemoveTargetRef: () => _change(() => _draft.target = null),
      articleSourceLabel: article == null
          ? null
          : '来源 · ${article.source.fileName} · v${article.source.version}',
      articleTargetLabel: articleTarget == null
          ? null
          : articleTarget.documentId == null
          ? '目标 · 新文章草稿'
          : '目标 · ${article!.documentTitle} · r${articleTarget.baseRevision}',
      onRemoveArticleSource: _workspaceArticle.removeSource,
      onRemoveArticleTarget: () =>
          _workspaceArticle.removeTarget(_controller.id, _navigation.account()),
      onRemoveWorkflow: () => _change(() => _draft.workflow = null),
      onRemoveExcerpt: () => _change(() => _draft.excerpt = null),
      onRemoveDocument: (id) => _change(() => _draft.documents.remove(id)),
      onRemoveCapture: (id) => _change(() => _draft.captures.remove(id)),
      onRemoveSkill: (id) => _change(() => _draft.skills.remove(id)),
      onPickFiles: _inputFiles.pick,
      onPasteImage: _inputFiles.pasteImage,
      onOrganizeCapture: onOrganizeCapture,
      onPickContext: (type) => pickContext(context, type),
      onSelectQuickItem: _selectQuick,
      modelControl: AgentModelPicker(model: _model),
    );
  }

  bool get _canRemoveContext =>
      _navigation.editingCurrentDraft &&
      _draft.workflow == null &&
      !_submission.preparing &&
      (!_controller.busy || _controller.canQueueSubmission) &&
      (!_controller.hasUnresolvedSubmission ||
          _controller.canQueueSubmission) &&
      !_workspaceArticle.selectingDocument &&
      !_inputFiles.selecting;

  bool get canAttachContext => !_draft.steerMode && _canRemoveContext;

  bool _acceptsPageReference(AgentPageReference page) =>
      canAttachContext &&
      page.id.isNotEmpty &&
      page.origin == _api().origin &&
      page.account == _navigation.account();

  void _dropPageReference(AgentPageReference page) {
    if (!_acceptsPageReference(page)) return;
    if (_draft.documents.containsKey(page.id) ||
        _addContext('document', {'id': page.id, 'title': page.title})) {
      focus.requestFocus();
    }
  }

  bool get _hasSteerAttachments =>
      _draft.documents.isNotEmpty ||
      _draft.captures.isNotEmpty ||
      _draft.skills.isNotEmpty ||
      _submission.uploads.entries.isNotEmpty ||
      _draft.excerpt != null ||
      _draft.workflow != null ||
      articleDraft != null ||
      _draft.target != null;

  bool get canChooseSendMode =>
      !_submission.preparing &&
      !_workspaceArticle.selectingDocument &&
      !_controller.busy &&
      !_controller.hasUnresolvedSubmission &&
      !_inputFiles.selecting;

  bool get _canSendSteer =>
      _controller.pendingSteer != null ||
      (_hasActiveSendModeTask &&
          _controller.steerableGoal != null &&
          !_hasSteerAttachments);

  String get _sendLabel => _controller.canQueueSubmission
      ? '排队发送'
      : _controller.hasPendingTaskSubmission && !_controller.busy
      ? '核实并重试'
      : _controller.pendingSteer != null
      ? '核实并重试'
      : _draft.steerMode
      ? '发送引导'
      : _hasActiveSendModeTask
      ? '排队发送'
      : '发送';

  KeyEventResult _composerKey(FocusNode node, KeyEvent event) {
    if (event is! KeyDownEvent && event is! KeyRepeatEvent) {
      return KeyEventResult.ignored;
    }
    final composing = _draft.input.value.composing;
    if (composing.isValid && !composing.isCollapsed) {
      return KeyEventResult.ignored;
    }
    if ((_controller.busy && !_controller.canQueueSubmission) ||
        _inputFiles.selecting) {
      return KeyEventResult.ignored;
    }
    if (_controller.hasUnresolvedSubmission) {
      if (event.logicalKey == LogicalKeyboardKey.enter &&
          !HardwareKeyboard.instance.isShiftPressed) {
        unawaited(send());
        return KeyEventResult.handled;
      }
      return KeyEventResult.ignored;
    }
    if (_draft.workflow == null &&
        !_draft.steerMode &&
        _quick.trigger != null) {
      if (event.logicalKey == LogicalKeyboardKey.arrowDown) {
        _quick.move(1);
        return KeyEventResult.handled;
      }
      if (event.logicalKey == LogicalKeyboardKey.arrowUp) {
        _quick.move(-1);
        return KeyEventResult.handled;
      }
      if (event.logicalKey == LogicalKeyboardKey.escape) {
        _quick.dismiss();
        return KeyEventResult.handled;
      }
      if ((event.logicalKey == LogicalKeyboardKey.enter &&
                  !HardwareKeyboard.instance.isShiftPressed ||
              event.logicalKey == LogicalKeyboardKey.tab) &&
          _quick.items.isNotEmpty) {
        _selectQuick(_quick.items[_quick.active]);
        return KeyEventResult.handled;
      }
    }
    if (event.logicalKey == LogicalKeyboardKey.enter &&
        !HardwareKeyboard.instance.isShiftPressed) {
      unawaited(send());
      return KeyEventResult.handled;
    }
    return KeyEventResult.ignored;
  }

  void _selectQuick(QuickItem item) {
    if (!canAttachContext || _quick.trigger == null) return;
    if (!_addContext(item.kind, {'id': item.id, 'title': item.title})) return;
    _quick.consume();
    focus.requestFocus();
  }

  Future<void> send() {
    final ids = _contextIds();
    return _submission.send(
      blocked:
          _navigation.switching ||
          _workspaceArticle.selectingDocument ||
          _inputFiles.selecting,
      canSendSteer: _canSendSteer,
      documentId: ids.documentId,
      captureId: ids.captureId,
      beforeSend: _beforeSend(),
      initialModelSelection: _model.initialSelection,
    );
  }

  bool _addContext(String type, Map<String, dynamic> chosen) {
    if (!canAttachContext || chosen['id'] is! String) return false;
    final id = chosen['id'] as String;
    final ids = _contextIds();
    if ((type == 'document' && id == ids.documentId) ||
        (type == 'capture' && id == ids.captureId)) {
      return true;
    }
    final target = type == 'document'
        ? _draft.documents
        : type == 'capture'
        ? _draft.captures
        : _draft.skills;
    final count =
        _draft.documents.length +
        _draft.captures.length +
        (ids.documentId == null ? 0 : 1) +
        (ids.captureId == null ? 0 : 1);
    if (!target.containsKey(id) &&
        ((type == 'skill' && target.length >= 5) ||
            (type != 'skill' && count >= 5))) {
      _onNotice('最多添加 5 个页面或收集，以及 5 个技能。');
      return false;
    }
    _change(
      () => target[id] =
          '${chosen['title'] ?? chosen['displayTitle'] ?? chosen['name'] ?? '未命名'}',
    );
    return true;
  }

  void _selectTargetRef(
    Map<String, dynamic> ref,
    String title,
    String? versionLabel,
  ) {
    if (!_workspaceArticle.canUseOutput) {
      _onNotice('请先完成当前输入或发送，再选择修改目标。');
      return;
    }
    if (articleDraft?.target != null) {
      _onNotice('请先移除文章目标，再选择修改目标。');
      return;
    }
    _change(() {
      _draft.steerMode = false;
      _draft.workflow = null;
      _draft.target = (
        ref: Map<String, dynamic>.from(ref),
        title: title,
        versionLabel: versionLabel,
      );
    });
    focus.requestFocus();
  }

  void selectOutputAsTarget(
    Map<String, dynamic> task,
    Map<String, dynamic> output,
  ) {
    final taskId = task['id'];
    final outputId = output['id'];
    if (taskId is! String ||
        taskId.isEmpty ||
        outputId is! String ||
        outputId.isEmpty) {
      return;
    }
    final version = output['version'] is int && (output['version'] as int) >= 1
        ? output['version'] as int
        : 1;
    final fileName = '${output['fileName'] ?? output['relativePath'] ?? '产物'}';
    final ref = <String, dynamic>{
      'refType': 'output',
      'sourceTaskId': taskId,
      'outputId': outputId,
      'version': version,
      if (output['sha256'] is String) 'sha256': output['sha256'],
      if (output['relativePath'] is String)
        'relativePath': output['relativePath'],
    };
    _selectTargetRef(ref, fileName, 'v$version');
  }

  void dispose() {
    _quick.dispose();
    focus.dispose();
  }
}
