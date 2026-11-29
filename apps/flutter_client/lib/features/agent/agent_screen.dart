import 'dart:async';

// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:go_router/go_router.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../../app/responsive_layout.dart';
import '../../app/workspace_shell.dart';
import '../../data/api_client.dart';
import '../../data/asset_service.dart';
import '../../ui/core/ui_core.dart';
import 'agent_answer_actions.dart';
import 'agent_composer_card.dart';
import 'agent_composer_model.dart';
import 'agent_composer_requests.dart';
import 'agent_composer_submission.dart';
import 'agent_context_picker.dart';
import 'agent_controller.dart';
import 'agent_conversation_draft.dart';
import 'agent_conversation_list.dart';
import 'agent_conversation_header.dart';
import 'agent_excerpt.dart';
import 'agent_goal_operation.dart';
import 'agent_hero_empty_state.dart';
import 'agent_input_files.dart';
import 'agent_input_uploads.dart';
import 'agent_material_viewer.dart';
import 'agent_message_stream.dart';
import 'agent_page_reference.dart';
import 'agent_proposal_flow.dart';
import 'agent_protocol.dart';
import 'agent_queued_goal_editor.dart';
import 'agent_quick_menu.dart';
import 'agent_submission_store.dart';
import 'agent_settings.dart';
import 'agent_task_card.dart';
import 'agent_ui_kit.dart';
import 'agent_workflow.dart';
import 'agent_workspace.dart';
import 'agent_workspace_article_flow.dart';
import 'agent_workspace_data.dart';
import 'agent_workspace_pane.dart';

class AgentScreen extends StatefulWidget {
  const AgentScreen({
    super.key,
    required this.api,
    this.documentId,
    this.captureId,
    this.onOpenDocument,
    this.onReviewWorkflowDocument,
    this.beforeDocumentWrite,
    this.onBusinessApplied,
    this.onClose,
    this.onOpenFullPage,
    this.onOpenSettings,
    this.beforeSend,
    this.excerpt,
    this.workflow,
    this.onInsertAnswer,
    this.authenticatedScope,
    this.submissionStore,
    this.workspacePreferences,
    this.hideSidebar = false,
    this.sidebarHeader,
    this.sidebarFooter,
  });

  final ApiClient api;
  final String? documentId, captureId;
  final void Function(String)? onOpenDocument;
  final Future<void> Function(String documentId, String? blockId)?
  onReviewWorkflowDocument;
  final Future<bool> Function(String)? beforeDocumentWrite;
  final VoidCallback? onBusinessApplied;
  final VoidCallback? onClose;
  final VoidCallback? onOpenFullPage;
  final Future<void> Function(String? conversationId)? onOpenSettings;
  final Future<bool> Function()? beforeSend;
  final AgentExcerpt? excerpt;
  final AgentWorkflow? workflow;
  final Object? Function()? authenticatedScope;
  final AgentSubmissionStore? submissionStore;
  final SharedPreferencesAsync? workspacePreferences;
  final bool hideSidebar;
  final Widget? sidebarHeader;
  final Widget? sidebarFooter;
  final AgentAnswerInsert? onInsertAnswer;

  @override
  State<AgentScreen> createState() => _AgentScreenState();
}

class _AgentScreenState extends State<AgentScreen> {
  late AgentController vm;
  late AgentInputUploads uploads;
  late AgentQuickMenu quick;
  late AgentSkillCache skillCache;
  late final FocusNode composerFocus = FocusNode(onKeyEvent: _composerKey);
  final AgentMessageStreamController _streamController =
      AgentMessageStreamController();
  final expandedGroups = <String>{'今天'};
  final collapsedSearchGroups = <String>{};
  late final AgentConversationDraft _draft;
  late final AgentComposerSubmission _submission;
  TextEditingController get input => _draft.input;
  final search = TextEditingController();
  late final AgentInputFiles _inputFiles;
  bool get selectingFiles => _inputFiles.selecting;
  String? _loadingConversationId;
  late final AgentComposerRequests _composerRequests;
  late final AgentWorkspaceArticleFlow _workspaceArticle;
  late final AgentProposalFlow _proposalFlow;
  late final AgentAnswerActions _answers;
  late bool showHistory = !widget.hideSidebar && widget.onClose == null;

  late final AgentComposerModel _model;

  late final AgentWorkspacePane _workspacePane;

  @override
  void initState() {
    super.initState();
    _draft = AgentConversationDraft(
      accountScoped: widget.authenticatedScope != null,
      owner: widget.authenticatedScope?.call(),
    );
    _workspacePane = AgentWorkspacePane(widget.workspacePreferences)
      ..addListener(_refresh);
    if (widget.onClose == null) unawaited(_workspacePane.restoreWidth());
    vm = AgentController(
      widget.api,
      submissionStore:
          widget.submissionStore ??
          (widget.authenticatedScope == null
              ? null
              : const KeychainAgentSubmissionStore()),
      goalOwner: widget.authenticatedScope == null
          ? null
          : () => widget.authenticatedScope?.call(),
    )..addListener(_changed);
    _model = AgentComposerModel(vm)..addListener(_refresh);
    final service = AssetService(widget.api);
    uploads = AgentInputUploads(
      upload:
          ({
            required filename,
            required mimeType,
            required bytes,
            required operationId,
          }) => service.upload(
            filename: filename,
            mimeType: mimeType,
            bytes: bytes,
            kind: mimeType.startsWith('image/') ? 'image' : 'attachment',
            operationId: operationId,
          ),
    )..addListener(_refresh);
    _inputFiles = AgentInputFiles(
      controller: vm,
      uploads: uploads,
      account: () => widget.authenticatedScope?.call(),
      canAttach: () => _canAttachContext,
      onNotice: _workflowNotice,
    )..addListener(_refresh);
    _submission = AgentComposerSubmission(
      controller: vm,
      draft: _draft,
      uploads: uploads,
      onNotice: _workflowNotice,
      onReadyForInput: composerFocus.requestFocus,
    )..addListener(_refresh);
    _answers = AgentAnswerActions(widget.api, _submission)
      ..addListener(_refresh);
    skillCache = AgentSkillCache(
      widget.api,
      owner: widget.authenticatedScope == null
          ? null
          : () => widget.authenticatedScope?.call(),
    );
    _workspaceArticle = AgentWorkspaceArticleFlow(
      api: widget.api,
      draft: _draft,
      composerBlocked: () =>
          _submission.preparing ||
          vm.busy ||
          vm.hasUnresolvedSubmission ||
          selectingFiles,
      isScopeCurrent: _matchesWorkspaceScope,
      chooseDocument: () => _chooseContext('document', title: '选择目标文章'),
      onNotice: _workflowNotice,
      onStaged: composerFocus.requestFocus,
    )..addListener(_refresh);
    _proposalFlow = AgentProposalFlow(
      controller: vm,
      draft: _draft,
      isScopeCurrent: _matchesWorkspaceScope,
      openInWorkspace: (taskId, proposalId) =>
          _openTaskWorkspace(taskId, proposalId: proposalId),
      reviewActions: () => (
        beforeDocumentWrite: widget.beforeDocumentWrite,
        onOpenDocument: widget.onOpenDocument,
        onBusinessApplied: widget.onBusinessApplied,
      ),
      canAdjust: () => _workspaceArticle.canUseOutput,
      onNotice: _workflowNotice,
      focusComposer: composerFocus.requestFocus,
    );
    _composerRequests = AgentComposerRequests(
      controller: vm,
      draft: _draft,
      account: () => widget.authenticatedScope?.call(),
      isPreparingSend: () => _submission.preparing,
      hasOtherContext: () =>
          selectingFiles ||
          _workspaceArticle.selectingDocument ||
          uploads.entries.isNotEmpty,
      hasArticleDraft: () => _scopedArticleDraft != null,
      canStage: () =>
          _loadingConversationId == null &&
          _draft.matches(vm.id, widget.authenticatedScope?.call()),
      send: _send,
      focusComposer: composerFocus.requestFocus,
      onNotice: _workflowNotice,
    )..addListener(_refresh);
    quick = AgentQuickMenu(
      widget.api,
      input,
      canTrigger: () =>
          !_draft.steerMode &&
          (!vm.hasUnresolvedSubmission || vm.canQueueSubmission),
      skillCache: skillCache,
    );
    vm.loadList();
    unawaited(_model.loadHeroCatalog());
    _scheduleExcerpt();
    _scheduleWorkflow();
  }

  @override
  void didUpdateWidget(covariant AgentScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.hideSidebar != widget.hideSidebar) {
      showHistory = !widget.hideSidebar && widget.onClose == null;
    }
    if (!identical(oldWidget.excerpt, widget.excerpt)) _scheduleExcerpt();
    if (!identical(oldWidget.workflow, widget.workflow)) _scheduleWorkflow();
  }

  void _scheduleWorkflow() {
    final workflow = widget.workflow;
    if (workflow == null) return;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && identical(workflow, widget.workflow)) {
        _composerRequests.selectWorkflow(workflow);
      }
    });
  }

  void _workflowNotice(String message) =>
      ScaffoldMessenger.maybeOf(context)
          ?.showSnackBar(SnackBar(content: Text(message)));

  void _scheduleExcerpt() {
    final excerpt = widget.excerpt;
    if (excerpt == null) return;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && identical(widget.excerpt, excerpt)) {
        _composerRequests.attachExcerpt(excerpt);
      }
    });
  }

  void _refresh() {
    if (mounted) setState(() {});
  }

  void _changed() {
    if (!mounted) return;
    _submission.observeSnapshot();
    final workspaceCurrent = vm.hasCurrentConversation;
    _workspacePane.updateConversation(
      workspaceCurrent ? vm.id : null,
      widget.authenticatedScope?.call(),
      workspaceCurrent ? vm.snapshot!.tasks : const [],
    );
    if (_draft.steerMode &&
        !_hasActiveSendModeTask &&
        vm.pendingSteer == null) {
      _draft.steerMode = false;
    }
    _model.rememberCatalog();
    setState(() {});
  }

  @override
  void dispose() {
    quick.dispose();
    _model
      ..removeListener(_refresh)
      ..dispose();
    composerFocus.dispose();
    _workspacePane
      ..removeListener(_refresh)
      ..dispose();
    _answers
      ..removeListener(_refresh)
      ..dispose();
    _submission
      ..removeListener(_refresh)
      ..dispose();
    _workspaceArticle
      ..removeListener(_refresh)
      ..dispose();
    _composerRequests.dispose();
    _inputFiles.dispose();
    uploads.removeListener(_refresh);
    uploads.dispose();
    vm.removeListener(_changed);
    vm.dispose();
    _draft.dispose();
    search.dispose();
    super.dispose();
  }

  Map<String, dynamic>? get _activeRunningTask {
    final tasks = vm.snapshot?.tasks;
    if (tasks == null) return null;
    for (final task in tasks.reversed) {
      if (['running', 'queued'].contains(task['status'])) {
        return task;
      }
    }
    return null;
  }

  bool get _hasActiveSendModeTask {
    final tasks = vm.snapshot?.tasks;
    if (tasks == null) return false;
    return tasks.any(
      (task) =>
          task['workflow'] == null &&
          const {'running', 'stopping'}.contains(task['status']),
    );
  }

  bool get _isStandaloneHeroEmpty {
    if (widget.onClose != null) return false;
    if (_submission.hasOptimisticMessage) return false;
    if (_loadingConversationId != null && vm.snapshot == null) return false;
    final snapshot = vm.snapshot;
    return snapshot == null ||
        (snapshot.tasks.isEmpty && snapshot.messages.isEmpty);
  }

  @override
  Widget build(BuildContext context) {
    return ensureAgentShadTheme(
      context,
      child: Builder(builder: _buildWorkspace),
    );
  }

  Widget _buildWorkspace(BuildContext context) {
    final kb = context.kb;
    final compact = isCompactViewport(context);
    final sidebarVisible = !compact && !widget.hideSidebar && showHistory;
    final unifiedSidebar = !compact && widget.sidebarHeader != null;

    return LayoutBuilder(
      builder: (context, constraints) {
        final narrow = constraints.maxWidth < 700;
        final historyWidth = sidebarVisible
            ? (unifiedSidebar
                  ? kWorkspaceSidebarDefaultWidth
                  : (narrow ? 196.0 : 220.0))
            : 0.0;
        final pane = _workspacePane.layout(
          constraints.maxWidth,
          historyWidth,
          standalone: widget.onClose == null,
        );
        final docked = pane.docked;
        final paneWidth = pane.width;
        final scope = _workspacePane.scope;
        final selection =
            _matchesWorkspaceScope(scope.conversation, scope.owner)
            ? pane.selection
            : null;
        final taskId = selection?.taskId;
        final modal = taskId != null && !docked;
        final workspaceConversation = scope.conversation;
        final workspaceAccount = scope.owner;
        final heroEmpty = _isStandaloneHeroEmpty;
        final streamSnapshot = _submission.streamSnapshot;
        final showComposer =
            _loadingConversationId == null || streamSnapshot != null;

        final sidebarWidget = AgentConversationList(
          conversations: vm.conversations,
          selectedId: vm.id,
          searchController: search,
          expandedGroups: expandedGroups,
          collapsedSearchGroups: collapsedSearchGroups,
          onCreateConversation: _startNewConversation,
          onSelectConversation: _selectConversation,
          onLocateAttention: _locateAttention,
          onSearchChanged: (_) => setState(() => collapsedSearchGroups.clear()),
          onToggleGroup: (label) => setState(() {
            final groups = search.text.isNotEmpty
                ? collapsedSearchGroups
                : expandedGroups;
            if (groups.contains(label)) {
              groups.remove(label);
            } else {
              groups.add(label);
            }
          }),
          header: widget.sidebarHeader,
          footer: widget.sidebarFooter,
        );

        final mainColumn = ColoredBox(
          color: kb.paper,
          child: Column(
            children: <Widget>[
              AgentConversationHeader(
                snapshot: vm.snapshot,
                conversations: vm.conversations,
                hideSidebar: widget.hideSidebar,
                sidebarVisible: sidebarVisible,
                unifiedSidebar: unifiedSidebar,
                heroEmpty: heroEmpty,
                workspaceOpen: taskId != null,
                onOpenHistory: compact ? _openHistory : null,
                onToggleSidebar: () =>
                    setState(() => showHistory = !showHistory),
                onToggleWorkspace: taskId != null
                    ? _closeWorkspace
                    : _workspacePane.reopen,
                onSelectConversation: _selectConversation,
                onCreateConversation: _startNewConversation,
                onSettings: _openSettings,
                onExpand:
                    widget.onClose != null && _canExpandToFullPage(context)
                    ? () => _expandToFullPage(context)
                    : null,
                onClose: widget.onClose,
              ),
              if (!heroEmpty || widget.onClose != null)
                Divider(height: 1, thickness: 1, color: kb.line),
              if (vm.error != null)
                AgentStatusBanner(
                  message: vm.error!,
                  tone: KbStatusTone.danger,
                  action: ShadButton.ghost(
                    size: ShadButtonSize.sm,
                    onPressed: () =>
                        vm.id == null ? vm.loadList() : vm.select(vm.id!),
                    child: const Text('重试'),
                  ),
                ),
              Expanded(
                child: AnimatedSwitcher(
                  duration: KbMotion.crossFadeOf(context),
                  switchInCurve: KbMotion.curve,
                  switchOutCurve: KbMotion.curve,
                  transitionBuilder: (child, animation) {
                    final slide = Tween<Offset>(
                      begin: const Offset(0, 0.025),
                      end: Offset.zero,
                    ).animate(animation);
                    return FadeTransition(
                      opacity: animation,
                      child: SlideTransition(position: slide, child: child),
                    );
                  },
                  child: heroEmpty
                      ? KeyedSubtree(
                          key: const ValueKey('agent-hero-stage'),
                          child: LayoutBuilder(
                            builder: (context, constraints) {
                              return SingleChildScrollView(
                                padding: const EdgeInsets.fromLTRB(
                                  20,
                                  20,
                                  20,
                                  22,
                                ),
                                child: ConstrainedBox(
                                  constraints: BoxConstraints(
                                    minHeight: (constraints.maxHeight - 42)
                                        .clamp(0.0, double.infinity),
                                  ),
                                  child: const Align(
                                    alignment: Alignment.bottomCenter,
                                    child: AgentHeroEmptyState(),
                                  ),
                                ),
                              );
                            },
                          ),
                        )
                      : streamSnapshot == null
                      ? KeyedSubtree(
                          key: ValueKey(
                            _loadingConversationId != null
                                ? 'agent-loading-stage'
                                : 'agent-panel-empty-stage',
                          ),
                          child: _loadingConversationId != null
                              ? const Center(
                                  child: Padding(
                                    padding: EdgeInsets.all(24),
                                    child: AgentLoadingPlaceholder(lines: 3),
                                  ),
                                )
                              : _panelEmptyState(context),
                        )
                      : KeyedSubtree(
                          key: const ValueKey('agent-stream-stage'),
                          child: AgentMessageStream(
                            snapshot: streamSnapshot,
                            controller: _streamController,
                            compact: widget.onClose != null,
                            onOpenWorkRef: _openWorkRef,
                            taskCardBuilder: (context, task) =>
                                _buildTaskCard(task),
                          ),
                        ),
                ),
              ),
              if (showComposer)
                _buildComposer(
                  mode: heroEmpty
                      ? AgentComposerMode.hero
                      : AgentComposerMode.docked,
                ),
              if (heroEmpty)
                Expanded(
                  child: LayoutBuilder(
                    builder: (context, constraints) {
                      return SingleChildScrollView(
                        padding: const EdgeInsets.fromLTRB(20, 14, 20, 20),
                        child: ConstrainedBox(
                          constraints: BoxConstraints(
                            minHeight: (constraints.maxHeight - 34).clamp(
                              0.0,
                              double.infinity,
                            ),
                          ),
                          child: Align(
                            alignment: Alignment.topCenter,
                            child: AgentHeroStarterPills(
                              onFillSuggestion: _fillDraftPrompt,
                              onOrganizeCapture: widget.captureId == null
                                  ? null
                                  : () => _composerRequests.organizeCapture(
                                      context,
                                      widget.captureId!,
                                    ),
                              loadingCaptureSource:
                                  _composerRequests.loadingCaptureSource,
                            ),
                          ),
                        ),
                      );
                    },
                  ),
                ),
            ],
          ),
        );

        final Widget conversation = unifiedSidebar
            ? WorkspaceSidebarFrame(
                hidden: !sidebarVisible,
                sidebar: sidebarWidget,
                preferences: widget.workspacePreferences,
                content: mainColumn,
              )
            : ColoredBox(
                color: kb.paper,
                child: Row(
                  children: <Widget>[
                    if (sidebarVisible)
                      SizedBox(width: narrow ? 196 : 220, child: sidebarWidget),
                    if (sidebarVisible)
                      VerticalDivider(width: 1, thickness: 1, color: kb.line),
                    Expanded(child: mainColumn),
                  ],
                ),
              );

        return Stack(
          children: <Widget>[
            Positioned.fill(
              right: taskId != null && docked ? paneWidth + 1 : 0,
              child: ExcludeSemantics(
                excluding: modal,
                child: ExcludeFocus(excluding: modal, child: conversation),
              ),
            ),
            if (modal)
              Positioned.fill(
                child: ModalBarrier(
                  color: kb.scrim,
                  onDismiss: () => _closeWorkspace(restoreComposer: true),
                  semanticsLabel: '关闭预览',
                ),
              ),
            if (taskId != null)
              Positioned(
                key: const ValueKey('agent-workspace-pane'),
                top: 0,
                bottom: 0,
                right: 0,
                width: paneWidth,
                child: DecoratedBox(
                  decoration: BoxDecoration(
                    color: modal ? kb.surface : kb.paper,
                    boxShadow: modal ? kb.shadowOverlay : null,
                  ),
                  child: Material(
                    color: Colors.transparent,
                    child: FocusScope(
                      autofocus: modal,
                      onKeyEvent: (_, event) {
                        if (modal &&
                            event is KeyDownEvent &&
                            event.logicalKey == LogicalKeyboardKey.escape) {
                          _closeWorkspace(restoreComposer: true);
                          return KeyEventResult.handled;
                        }
                        return KeyEventResult.ignored;
                      },
                      child: AgentWorkspace(
                        key: ValueKey(scope),
                        api: widget.api,
                        controller: vm,
                        initialTaskId: taskId,
                        selection: selection,
                        onSelectionChanged: (selection) {
                          if (_matchesWorkspaceScope(
                            workspaceConversation,
                            workspaceAccount,
                          )) {
                            _workspacePane.select(selection);
                          }
                        },
                        onReviewProposal: _showProposal,
                        isMaterialScopeCurrent: () => _matchesWorkspaceScope(
                          workspaceConversation,
                          workspaceAccount,
                        ),
                        buildProposalReview: (proposal, close) =>
                            _proposalFlow.buildReview(
                              proposal,
                              close,
                              conversationId: workspaceConversation,
                              account: workspaceAccount,
                              embedded: true,
                              closeForAdjustment: modal
                                  ? () => _closeWorkspace(restoreComposer: true)
                                  : null,
                            ),
                        onOpenDocument: widget.onOpenDocument,
                        allowArticleActions: _workspaceArticle.canUseOutput,
                        onClose: () => _closeWorkspace(restoreComposer: modal),
                        onModifyOutput: (task, output) {
                          if (!_matchesWorkspaceScope(
                            workspaceConversation,
                            workspaceAccount,
                          )) {
                            return;
                          }
                          _selectOutputAsTargetRef(task, output);
                          if (modal) _closeWorkspace(restoreComposer: true);
                        },
                        onArticleRequest: (request) async {
                          final staged = await _stageWorkspaceArticle(
                            request,
                            workspaceConversation,
                            workspaceAccount,
                          );
                          if (staged &&
                              modal &&
                              _matchesWorkspaceScope(
                                workspaceConversation,
                                workspaceAccount,
                              )) {
                            _closeWorkspace(restoreComposer: true);
                          }
                        },
                      ),
                    ),
                  ),
                ),
              ),
            if (taskId != null && docked)
              Positioned(
                right: paneWidth - 3,
                top: 0,
                bottom: 0,
                width: 8,
                child: AgentWorkspaceDivider(
                  pane: _workspacePane,
                  width: paneWidth,
                  maxWidth: pane.maxWidth,
                ),
              ),
          ],
        );
      },
    );
  }

  bool _canExpandToFullPage(BuildContext context) =>
      widget.onOpenFullPage != null || GoRouter.maybeOf(context) != null;

  void _expandToFullPage(BuildContext context) {
    if (widget.onOpenFullPage case final open?) {
      open();
      return;
    }
    final router = GoRouter.maybeOf(context);
    if (router == null) return;
    final query = <String, String>{
      if (widget.documentId != null) 'document': widget.documentId!,
      if (widget.captureId != null) 'capture': widget.captureId!,
    };
    widget.onClose?.call();
    router.go(
      Uri(
        path: '/agent',
        queryParameters: query.isEmpty ? null : query,
      ).toString(),
    );
  }

  Future<void> _openSettings() async {
    if (widget.onOpenSettings case final open?) {
      await open(vm.id);
    } else {
      await showDialog<void>(
        context: context,
        builder: (_) => AgentSettings(api: widget.api, conversationId: vm.id),
      );
    }
    skillCache.invalidate();
    if (mounted && vm.id != null) vm.loadModels();
  }

  void _fillDraftPrompt(String prompt) {
    input.value = TextEditingValue(
      text: prompt,
      selection: TextSelection.collapsed(offset: prompt.length),
    );
    composerFocus.requestFocus();
  }

  Widget _panelEmptyState(BuildContext context) {
    final kb = context.kb;
    return KbEmptyState(
      iconWidget: Icon(LucideIcons.sparkles, size: 18, color: kb.primary),
      title: '今天想完成什么？',
      description: '输入消息开始新对话，或从历史会话继续。',
      action: widget.captureId == null
          ? null
          : ShadButton.outline(
              size: ShadButtonSize.sm,
              onPressed: _composerRequests.loadingCaptureSource
                  ? null
                  : () => _composerRequests.organizeCapture(
                      context,
                      widget.captureId!,
                    ),
              child: const Text('按卡片生成文章'),
            ),
    );
  }

  Widget _buildComposer({required AgentComposerMode mode}) {
    final running = _activeRunningTask;
    final article = _scopedArticleDraft;
    final articleTarget = article?.target;
    final canSend =
        _loadingConversationId == null &&
        _draft.matches(vm.id, widget.authenticatedScope?.call()) &&
        !_submission.preparing &&
        !_workspaceArticle.selectingDocument &&
        !vm.recoveringSubmissions &&
        (!vm.busy || vm.canQueueSubmission) &&
        !selectingFiles &&
        !uploads.hasUnfinished &&
        (!_draft.steerMode || _canSendSteer);

    return AgentComposerCard(
      mode: mode,
      inputController: input,
      focusNode: composerFocus,
      quickMenu: quick,
      uploads: uploads,
      selectedDocuments: _draft.documents,
      selectedCaptures: _draft.captures,
      selectedSkills: _draft.skills,
      documentId: widget.documentId,
      captureId: widget.captureId,
      attachedExcerpt: _draft.excerpt,
      workflow: _draft.workflow,
      steerMode: _draft.steerMode,
      showSendModeControl: _hasActiveSendModeTask,
      steerableGoalAvailable:
          _hasActiveSendModeTask && vm.steerableGoal != null,
      hasPendingSteer: vm.pendingSteer != null,
      hasSteerAttachments: _hasSteerAttachments,
      canChooseSendMode: _canChooseSendMode,
      canAttachContext: _canAttachContext,
      canRemoveContext: _canRemoveContext,
      acceptsPageReference: _acceptsPageReference,
      onDropPageReference: _dropPageReference,
      onDropFiles: _inputFiles.receive,
      busy: vm.busy,
      preparingSend: _submission.preparing,
      selectingFiles: selectingFiles,
      hasUnresolvedSubmission: vm.hasUnresolvedSubmission,
      canSend: canSend,
      sendLabel: _sendLabel,
      onSend: _send,
      activeRunningTask: running != null,
      onStopRunningTask: running == null ? null : () => vm.cancelTask(running),
      onSteerModeChanged: (steer) {
        if (steer) quick.dismiss();
        setState(() => _draft.steerMode = steer);
      },
      targetRefLabel: _draft.target == null
          ? null
          : '修改《${_draft.target!.title}》${_draft.target!.versionLabel ?? ''}',
      onRemoveTargetRef: () => setState(() => _draft.target = null),
      articleSourceLabel: article == null
          ? null
          : '来源 · ${article.source.fileName} · v${article.source.version}',
      articleTargetLabel: articleTarget == null
          ? null
          : articleTarget.documentId == null
          ? '目标 · 新文章草稿'
          : '目标 · ${article!.documentTitle} · r${articleTarget.baseRevision}',
      onRemoveArticleSource: _workspaceArticle.removeSource,
      onRemoveArticleTarget: () => _workspaceArticle.removeTarget(
        vm.id,
        widget.authenticatedScope?.call(),
      ),
      onRemoveWorkflow: () => setState(() => _draft.workflow = null),
      onRemoveExcerpt: () => setState(() => _draft.excerpt = null),
      onRemoveDocument: (id) => setState(() => _draft.documents.remove(id)),
      onRemoveCapture: (id) => setState(() => _draft.captures.remove(id)),
      onRemoveSkill: (id) => setState(() => _draft.skills.remove(id)),
      onPickFiles: _inputFiles.pick,
      onPasteImage: _inputFiles.pasteImage,
      onOrganizeCapture: widget.captureId == null
          ? null
          : () => _composerRequests.organizeCapture(context, widget.captureId!),
      onPickContext: _pickContext,
      onSelectQuickItem: _selectQuick,
      modelControl: AgentModelPicker(model: _model),
    );
  }

  void _closeWorkspace({bool restoreComposer = false}) {
    _workspacePane.close();
    if (restoreComposer) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted && !_workspacePane.isOpen) composerFocus.requestFocus();
      });
    }
  }

  Future<void> _locateAttention(
    String conversationId,
    Map<String, dynamic> target,
  ) async {
    if (vm.id != conversationId) {
      if (!await _switchConversation(conversationId)) return;
    }
    if (!mounted || vm.id != conversationId) return;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted || vm.id != conversationId) return;
      if (target['taskId'] case final String taskId) {
        _streamController.scrollToTask(taskId);
      }
      if (target['kind'] == 'approval' && target['proposalId'] is String) {
        _showProposal({'id': target['proposalId']});
      }
    });
  }

  bool get _canRemoveContext =>
      _loadingConversationId == null &&
      _draft.matches(vm.id, widget.authenticatedScope?.call()) &&
      _draft.workflow == null &&
      !_submission.preparing &&
      (!vm.busy || vm.canQueueSubmission) &&
      (!vm.hasUnresolvedSubmission || vm.canQueueSubmission) &&
      !_workspaceArticle.selectingDocument &&
      !selectingFiles;

  bool get _canAttachContext => !_draft.steerMode && _canRemoveContext;

  bool _acceptsPageReference(AgentPageReference page) =>
      _canAttachContext &&
      page.id.isNotEmpty &&
      page.origin == widget.api.origin &&
      page.account == widget.authenticatedScope?.call();

  void _dropPageReference(AgentPageReference page) {
    if (!_acceptsPageReference(page)) return;
    if (_draft.documents.containsKey(page.id) ||
        _addContext('document', {'id': page.id, 'title': page.title})) {
      composerFocus.requestFocus();
    }
  }

  bool get _hasSteerAttachments =>
      _draft.documents.isNotEmpty ||
      _draft.captures.isNotEmpty ||
      _draft.skills.isNotEmpty ||
      uploads.entries.isNotEmpty ||
      _draft.excerpt != null ||
      _draft.workflow != null ||
      _scopedArticleDraft != null ||
      _draft.target != null;

  bool get _canChooseSendMode =>
      !_submission.preparing &&
      !_workspaceArticle.selectingDocument &&
      !vm.busy &&
      !vm.hasUnresolvedSubmission &&
      !selectingFiles;

  bool get _canSendSteer =>
      vm.pendingSteer != null ||
      (_hasActiveSendModeTask &&
          vm.steerableGoal != null &&
          !_hasSteerAttachments);

  String get _sendLabel => vm.canQueueSubmission
      ? '排队发送'
      : vm.hasPendingTaskSubmission && !vm.busy
      ? '核实并重试'
      : vm.pendingSteer != null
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
    final composing = input.value.composing;
    if (composing.isValid && !composing.isCollapsed) {
      return KeyEventResult.ignored;
    }
    if ((vm.busy && !vm.canQueueSubmission) || selectingFiles) {
      return KeyEventResult.ignored;
    }
    if (vm.hasUnresolvedSubmission) {
      if (event.logicalKey == LogicalKeyboardKey.enter &&
          !HardwareKeyboard.instance.isShiftPressed) {
        _send();
        return KeyEventResult.handled;
      }
      return KeyEventResult.ignored;
    }
    if (_draft.workflow == null && !_draft.steerMode && quick.trigger != null) {
      if (event.logicalKey == LogicalKeyboardKey.arrowDown) {
        quick.move(1);
        return KeyEventResult.handled;
      }
      if (event.logicalKey == LogicalKeyboardKey.arrowUp) {
        quick.move(-1);
        return KeyEventResult.handled;
      }
      if (event.logicalKey == LogicalKeyboardKey.escape) {
        quick.dismiss();
        return KeyEventResult.handled;
      }
      if ((event.logicalKey == LogicalKeyboardKey.enter &&
                  !HardwareKeyboard.instance.isShiftPressed ||
              event.logicalKey == LogicalKeyboardKey.tab) &&
          quick.items.isNotEmpty) {
        _selectQuick(quick.items[quick.active]);
        return KeyEventResult.handled;
      }
    }
    if (event.logicalKey == LogicalKeyboardKey.enter &&
        !HardwareKeyboard.instance.isShiftPressed) {
      _send();
      return KeyEventResult.handled;
    }
    return KeyEventResult.ignored;
  }

  void _selectQuick(QuickItem item) {
    if (!_canAttachContext || quick.trigger == null) return;
    if (!_addContext(item.kind, {'id': item.id, 'title': item.title})) return;
    quick.consume();
    composerFocus.requestFocus();
  }

  Future<void> _send() => _submission.send(
    blocked:
        _loadingConversationId != null ||
        _workspaceArticle.selectingDocument ||
        selectingFiles,
    canSendSteer: _canSendSteer,
    documentId: widget.documentId,
    captureId: widget.captureId,
    beforeSend: widget.beforeSend,
    initialModelSelection: _model.initialSelection,
  );

  bool _canSwitchConversation() {
    if (_submission.preparing ||
        vm.recoveringSubmissions ||
        selectingFiles ||
        uploads.entries.isNotEmpty ||
        vm.hasPendingTaskSubmission ||
        vm.busy) {
      ScaffoldMessenger.of(context)
          .showSnackBar(const SnackBar(content: Text('请先发送或移除附件，并完成待确认的发送。')));
      return false;
    }
    return true;
  }

  void _restoreDraft(String id) {
    _draft.restore(
      id,
      widget.authenticatedScope?.call(),
      pendingSteer: vm.pendingSteer?.instruction,
    );
    _refresh();
  }

  Future<bool> _switchConversation(String id) async {
    final owner = widget.authenticatedScope?.call();
    if (id == vm.id && _draft.matches(id, owner)) return true;
    if (!_canSwitchConversation()) return false;
    _draft.remember(vm.id, owner);
    setState(() {
      _loadingConversationId = id;
      _submission.clearOptimisticMessage();
    });
    for (final group in groupAgentConversations(
      vm.conversations,
      DateTime.now(),
    )) {
      if (group.items.any((c) => c['id'] == id)) {
        expandedGroups.add(group.label);
      }
    }
    try {
      await vm.select(id);
      if (!mounted ||
          vm.id != id ||
          widget.authenticatedScope?.call() != owner) {
        return false;
      }
      _restoreDraft(id);
      return true;
    } finally {
      if (mounted && _loadingConversationId == id) {
        setState(() => _loadingConversationId = null);
      }
    }
  }

  void _selectConversation(String id) => unawaited(_switchConversation(id));

  void _startNewConversation() {
    final owner = widget.authenticatedScope?.call();
    if (vm.id == null &&
        _loadingConversationId == null &&
        _draft.matches(null, owner)) {
      return;
    }
    if (!_canSwitchConversation()) return;
    quick.dismiss();
    _draft.remember(vm.id, owner);
    _loadingConversationId = null;
    _submission.clearOptimisticMessage();
    _draft.restore(null, owner);
    vm.clearSelection();
    unawaited(_model.loadHeroCatalog());
  }

  Future<void> _openHistory() async {
    final owner = widget.authenticatedScope?.call();
    FocusManager.instance.primaryFocus?.unfocus();
    final selection = await showAgentConversationHistory(context, vm);
    if (!mounted ||
        selection == null ||
        widget.authenticatedScope?.call() != owner) {
      return;
    }
    final id = selection.id;
    final attention = selection.attention;
    if (id == null) {
      _startNewConversation();
    } else if (attention != null) {
      await _locateAttention(id, attention);
    } else {
      await _switchConversation(id);
    }
  }

  Future<Map<String, dynamic>?> _chooseContext(String type, {String? title}) =>
      showAgentContextPicker(
        context,
        api: widget.api,
        type: type,
        skillCache: skillCache,
        title: title,
      );

  Future<void> _pickContext(String type) async {
    final chosen = await _chooseContext(type);
    if (!mounted || chosen == null) return;
    _addContext(type, chosen);
  }

  bool _addContext(String type, Map<String, dynamic> chosen) {
    if (!_canAttachContext || chosen['id'] is! String) return false;
    final id = chosen['id'] as String;
    if ((type == 'document' && id == widget.documentId) ||
        (type == 'capture' && id == widget.captureId)) {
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
        (widget.documentId == null ? 0 : 1) +
        (widget.captureId == null ? 0 : 1);
    if (!target.containsKey(id) &&
        ((type == 'skill' && target.length >= 5) ||
            (type != 'skill' && count >= 5))) {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(const SnackBar(content: Text('最多添加 5 个页面或收集，以及 5 个技能。')));
      return false;
    }
    setState(
      () => target[id] =
          '${chosen['title'] ?? chosen['displayTitle'] ?? chosen['name'] ?? '未命名'}',
    );
    return true;
  }

  String? _workflowProgress(Map<String, dynamic> task) {
    if (!['queued', 'running'].contains(task['status'])) return null;
    final workflow = agentMap(task['workflow']);
    return switch (workflow['step']) {
      'read_source' => '正在读取来源',
      'draft' => workflow['type'] == 'organize_capture' ? '正在起草内容' : '正在生成新图',
      'render' => '正在渲染新图',
      'visual_review' => '正在检查图表预览',
      'prepare_review' => '正在准备待确认的修改',
      _ => null,
    };
  }

  List<Widget> _workflowRecovery(Map<String, dynamic> task) {
    if (task['status'] != 'blocked') return const [];
    final workflow = agentMap(task['workflow']);
    final blocker = agentTaskBlockerCode(task);
    final capture = workflow['captureId'];
    final document = workflow['documentId'];
    if (workflow['type'] == 'organize_capture' &&
        capture is String &&
        [
          'capture_source_unavailable',
          'tavily_not_configured',
          'scope_required',
          'proposal_rejected',
        ].contains(blocker)) {
      return [
        ShadButton.outline(
          size: ShadButtonSize.sm,
          onPressed: _composerRequests.loadingCaptureSource
              ? null
              : () => _composerRequests.organizeCapture(
                  context,
                  capture,
                  restart: task,
                ),
          child: const Text('重新读取并生成'),
        ),
        if (blocker != 'proposal_rejected')
          ShadButton.ghost(
            size: ShadButtonSize.sm,
            onPressed: _composerRequests.loadingCaptureSource
                ? null
                : () => _composerRequests.organizeCapture(
                    context,
                    capture,
                    restart: task,
                    supplement: true,
                  ),
            child: const Text('补充正文'),
          ),
      ];
    }
    if (workflow['type'] == 'replace_article_diagram' &&
        document is String &&
        (widget.onReviewWorkflowDocument != null ||
            widget.onOpenDocument != null) &&
        ['revision_conflict', 'proposal_rejected'].contains(blocker)) {
      return [
        ShadButton.outline(
          size: ShadButtonSize.sm,
          onPressed: () {
            final blockId = workflow['blockId'];
            if (widget.onReviewWorkflowDocument case final review?) {
              unawaited(
                review(
                  document,
                  blocker == 'proposal_rejected' && blockId is String
                      ? blockId
                      : null,
                ),
              );
            } else {
              widget.onOpenDocument?.call(document);
            }
          },
          child: Text(blocker == 'revision_conflict' ? '查看最新版本' : '回到文章重新选图'),
        ),
      ];
    }
    return const [];
  }

  Future<void> _openTaskWorkspace(
    String taskId, {
    String? outputId,
    String? filePath,
    String? proposalId,
  }) async {
    final conversationId = vm.id;
    if (conversationId == null) return;
    final account = widget.authenticatedScope?.call();
    final initial = _workspacePane.selectTask(
      taskId,
      outputId: outputId,
      filePath: filePath,
      proposalId: proposalId,
    );
    if (initial == null) return;
    if (widget.onClose == null) {
      _workspacePane.show(initial);
      return;
    }
    var selection = initial;
    final request = await showDialog<AgentWorkspaceArticleRequest>(
      context: context,
      builder: (_) => StatefulBuilder(
        builder: (context, setDialogState) => AgentWorkspace(
          api: widget.api,
          controller: vm,
          initialTaskId: taskId,
          selection: selection,
          onSelectionChanged: (next) => setDialogState(() => selection = next),
          onReviewProposal: _showProposal,
          isMaterialScopeCurrent: () =>
              _matchesWorkspaceScope(conversationId, account),
          buildProposalReview: (proposal, close) => _proposalFlow.buildReview(
            proposal,
            close,
            conversationId: conversationId,
            account: account,
            embedded: true,
            closeForAdjustment: () => Navigator.pop(context),
          ),
          onOpenDocument: widget.onOpenDocument,
          allowArticleActions: _workspaceArticle.canUseOutput,
          onModifyOutput: (task, output) {
            if (_matchesWorkspaceScope(conversationId, account)) {
              Navigator.pop(context);
              _selectOutputAsTargetRef(task, output);
            }
          },
        ),
      ),
    );
    if (request != null && _matchesWorkspaceScope(conversationId, account)) {
      await _stageWorkspaceArticle(request, conversationId, account);
    }
  }

  bool _matchesWorkspaceScope(String? conversationId, Object? account) =>
      mounted &&
      conversationId != null &&
      vm.hasCurrentConversation &&
      vm.id == conversationId &&
      (widget.authenticatedScope == null ||
          (account != null && widget.authenticatedScope?.call() == account));

  AgentArticleDraft? get _scopedArticleDraft =>
      _draft.articleFor(vm.id, widget.authenticatedScope?.call());

  Future<bool> _stageWorkspaceArticle(
    AgentWorkspaceArticleRequest request,
    String? conversation,
    Object? owner,
  ) => _workspaceArticle.stage(
    request,
    conversation: conversation,
    owner: owner,
    openDocumentId: widget.documentId,
    saveOpenDocument: widget.beforeSend,
  );

  Widget _buildTaskCard(Map<String, dynamic> task) {
    final taskId = '${task['id']}';
    return AgentTaskCard(
      api: widget.api,
      controller: vm,
      task: task,
      canEditQueuedGoal: vm.canEditGoal(task) || vm.pendingEdit(taskId) != null,
      canChooseSendMode: _canChooseSendMode,
      standaloneMode: widget.onClose == null,
      workflowProgress: _workflowProgress(task),
      workflowRecovery: _workflowRecovery(task),
      completedAnswerActions: _answers.build(
        context,
        task,
        insert: widget.onInsertAnswer,
        open: widget.onOpenDocument,
        beforeSend: widget.beforeSend,
      ),
      onOpenWorkspace: () => _openTaskWorkspace(taskId),
      onOpenWorkspaceFile: (path) => _openTaskWorkspace(taskId, filePath: path),
      onOpenWorkspaceOutput: (outputId) =>
          _openTaskWorkspace(taskId, outputId: outputId),
      onLoadHistory: () => vm.loadHistory(task),
      onEditQueuedGoal: () => _editQueuedGoal(task),
      onCancelTask: () => vm.cancelTask(task),
      onResumeTask: () => vm.resumeTask(task),
      onShowProposal: _showProposal,
      onShowMaterial: (material) => _showMaterial(taskId, material),
      onOpenWorkRef: _openWorkRef,
      onModifyOutput: _workspaceArticle.canUseOutput
          ? (output) => _selectOutputAsTargetRef(task, output)
          : null,
    );
  }

  void _selectTargetRef(
    Map<String, dynamic> ref,
    String title,
    String? versionLabel,
  ) {
    if (!_workspaceArticle.canUseOutput) {
      _workflowNotice('请先完成当前输入或发送，再选择修改目标。');
      return;
    }
    if (_scopedArticleDraft?.target != null) {
      _workflowNotice('请先移除文章目标，再选择修改目标。');
      return;
    }
    setState(() {
      _draft.steerMode = false;
      _draft.workflow = null;
      _draft.target = (
        ref: Map<String, dynamic>.from(ref),
        title: title,
        versionLabel: versionLabel,
      );
    });
    composerFocus.requestFocus();
  }

  void _selectOutputAsTargetRef(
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

  void _openWorkRef(Map<String, dynamic> ref) {
    final type = ref['refType'];
    switch (type) {
      case 'output':
        final sourceTaskId = ref['sourceTaskId'];
        final outputId = ref['outputId'];
        if (sourceTaskId is String && sourceTaskId.isNotEmpty) {
          unawaited(
            _openTaskWorkspace(
              sourceTaskId,
              outputId: outputId is String ? outputId : null,
              filePath: outputId == null && ref['relativePath'] is String
                  ? ref['relativePath'] as String
                  : null,
            ),
          );
        }
      case 'document':
        final documentId = ref['documentId'];
        if (documentId is String && documentId.isNotEmpty) {
          widget.onOpenDocument?.call(documentId);
        }
      case 'material':
        final sourceTaskId = ref['sourceTaskId'];
        final materialId = ref['materialId'];
        if (sourceTaskId is String &&
            sourceTaskId.isNotEmpty &&
            materialId is String &&
            materialId.isNotEmpty) {
          Map<String, dynamic>? matched;
          for (final task
              in vm.snapshot?.tasks ?? const <Map<String, dynamic>>[]) {
            for (final item in agentList(task['materials'])) {
              if (item['id'] == materialId) {
                matched = item;
                break;
              }
            }
            if (matched != null) break;
          }
          unawaited(
            _showMaterial(
              sourceTaskId,
              matched ?? {'id': materialId, 'title': '参考材料'},
            ),
          );
        }
      case 'proposal':
        final proposalId = ref['proposalId'];
        if (proposalId is String && proposalId.isNotEmpty) {
          unawaited(_showProposal({'id': proposalId}));
        }
      case 'task':
        final taskId = ref['taskId'];
        if (taskId is String && taskId.isNotEmpty) {
          _streamController.scrollToTask(taskId);
        }
      default:
        break;
    }
  }

  Future<void> _editQueuedGoal(Map<String, dynamic> task) async {
    final pending = vm.pendingEdit('${task['id']}');
    final target = pending?.target ?? agentGoalTarget(task);
    final conversation = vm.id;
    final account = widget.authenticatedScope?.call();
    bool current() => _matchesWorkspaceScope(conversation, account);
    if (target == null ||
        !current() ||
        !_canChooseSendMode ||
        (pending == null && !vm.canEditGoal(task))) {
      return;
    }
    await showDialog<void>(
      context: context,
      builder: (_) => AgentQueuedGoalEditor(
        goal: pending?.instruction ?? '${task['goal'] ?? ''}',
        pending: pending != null,
        save: (text) => current()
            ? vm.changeGoal(AgentGoalKind.edit, target, text)
            : Future.value(AgentGoalOutcome.rejected),
      ),
    );
  }

  Future<void> _showMaterial(String taskId, Map<String, dynamic> material) {
    final conversation = vm.id;
    final account = widget.authenticatedScope?.call();
    final sourceTaskId = agentMaterialSourceTaskId(
      taskId,
      material,
      vm.snapshot?.visibleRefs ?? const [],
    );
    return showAgentMaterial(
      context,
      repository: AgentWorkspaceRepository(widget.api),
      taskId: sourceTaskId,
      material: material,
      isScopeCurrent: () => _matchesWorkspaceScope(conversation, account),
      onOpenDocument: widget.onOpenDocument,
    );
  }

  Future<void> _showProposal(Map<String, dynamic> proposal) =>
      _proposalFlow.open(
        context,
        proposal,
        conversationId: vm.id,
        account: widget.authenticatedScope?.call(),
      );
}
