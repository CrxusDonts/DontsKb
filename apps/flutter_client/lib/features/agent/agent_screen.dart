import 'dart:async';
import 'dart:convert';

import 'package:desktop_drop/desktop_drop.dart';
import 'package:file_selector/file_selector.dart';
// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:go_router/go_router.dart';
import 'package:mime/mime.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:uuid/uuid.dart';

import '../../app/workspace_shell.dart';
import '../../data/api_client.dart';
import '../../data/asset_service.dart';
import '../../platform/pasteboard.dart';
import '../../platform/window_chrome.dart';
import '../../ui/core/ui_core.dart';
import 'agent_composer_card.dart';
import 'agent_controller.dart';
import 'agent_conversation_list.dart';
import 'agent_excerpt.dart';
import 'agent_goal_operation.dart';
import 'agent_input_uploads.dart';
import 'agent_material_viewer.dart';
import 'agent_message_stream.dart';
import 'agent_page_reference.dart';
import 'agent_proposal_review.dart';
import 'agent_protocol.dart';
import 'agent_model_profiles.dart';
import 'agent_queued_goal_editor.dart';
import 'agent_quick_menu.dart';
import 'agent_submission_store.dart';
import 'agent_settings.dart';
import 'agent_task_card.dart';
import 'agent_ui_kit.dart';
import 'agent_user_input_card.dart';
import 'agent_workflow.dart';
import 'agent_workspace.dart';
import 'agent_workspace_data.dart';

typedef _WorkspaceArticleDraft = ({
  AgentWorkspaceArticleSource source,
  AgentDocumentDraft? target,
  String? documentTitle,
  String conversation,
  Object? owner,
});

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
  final Future<AgentInsertResult> Function(
    String,
    AgentInsertMode,
    AgentExcerpt?,
  )?
  onInsertAnswer;

  @override
  State<AgentScreen> createState() => _AgentScreenState();
}

class _AgentScreenState extends State<AgentScreen> {
  static const _topbarHeight = 44.0;
  static const _workspaceWidthKey = 'agent.workspacePaneWidth';
  static const _minWorkspaceWidth = 360.0;
  static const _maxWorkspaceWidth = 780.0;

  late AgentController vm;
  late AgentInputUploads uploads;
  late AgentQuickMenu quick;
  late AgentSkillCache skillCache;
  late final FocusNode composerFocus = FocusNode(onKeyEvent: _composerKey);
  final AgentMessageStreamController _streamController =
      AgentMessageStreamController();
  final ShadPopoverController _modelPopover = ShadPopoverController();
  final ShadPopoverController _usagePopover = ShadPopoverController();
  final ShadPopoverController _companionConversationPopover =
      ShadPopoverController();
  final expandedGroups = <String>{'今天'};
  final collapsedSearchGroups = <String>{};
  final memoryDrafts =
      <
        ({Object? owner, String conversation}),
        (
          TextEditingValue,
          Map<String, String>,
          Map<String, String>,
          Map<String, String>,
          AgentExcerpt?,
          AgentWorkflow?,
          bool,
          ({Map<String, dynamic> ref, String title, String? versionLabel})?,
          _WorkspaceArticleDraft?,
        )
      >{};
  final input = TextEditingController();
  final search = TextEditingController();
  final selectedDocuments = <String, String>{};
  final selectedCaptures = <String, String>{};
  final selectedSkills = <String, String>{};
  bool selectingFiles = false;
  bool _preparingSend = false;
  bool _creatingConversation = false;
  bool _steerMode = false;
  Map<String, dynamic>? _optimisticFirstMessage;
  Object? _optimisticFirstMessageOwner;
  String? _loadingConversationId;
  Object? _draftOwner;
  AgentExcerpt? _attachedExcerpt;
  AgentExcerpt? _pendingExcerpt;
  AgentWorkflow? _workflow;
  ({Map<String, dynamic> ref, String title, String? versionLabel})? _targetRef;
  _WorkspaceArticleDraft? _articleDraft;
  bool _selectingArticleDocument = false;
  ({AgentWorkflow workflow, String? prompt, bool autoSend})? _pendingWorkflow;
  bool _loadingCaptureSource = false;
  final _taskExcerpts = <String, AgentExcerpt>{};
  final _operationExcerpts =
      <
        ({String conversation, Object? owner, String operation}),
        AgentExcerpt
      >{};
  final _pendingAnswerPages = <String, Map<String, dynamic>>{};
  final _createdAnswerPages = <String, String>{};
  bool _insertingAnswer = false;
  late bool showHistory = !widget.hideSidebar && widget.onClose == null;

  // Hero empty-state model catalog (loaded silently before a conversation exists).
  Map<String, dynamic>? _heroCatalog;
  String? _heroModelProfileId;
  bool _loadingHeroCatalog = false;

  AgentWorkspaceSelection? _workspaceSelection;
  String? _workspaceConversation, _workspaceSignature, _seenWorkspaceSignature;
  Object? _workspaceAccount;
  bool _workspaceOpen = false;
  bool _workspaceDocked = false;
  late final _workspacePreferences =
      widget.workspacePreferences ?? SharedPreferencesAsync();
  final _workspaceResizeFocus = FocusNode(debugLabel: '预览面板宽度');
  bool _workspaceWidthChanged = false;
  bool _workspaceDividerHovered = false;
  double? _workspaceWidth;
  double? _workspaceDragWidth;
  ({double x, double width})? _workspaceDragOrigin;

  @override
  void initState() {
    super.initState();
    if (widget.onClose == null) unawaited(_restoreWorkspaceWidth());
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
    )..addListener(_uploadsChanged);
    skillCache = AgentSkillCache(
      widget.api,
      owner: widget.authenticatedScope == null
          ? null
          : () => widget.authenticatedScope?.call(),
    );
    quick = AgentQuickMenu(
      widget.api,
      input,
      canTrigger: () =>
          !_steerMode && (!vm.hasUnresolvedSubmission || vm.canQueueSubmission),
      skillCache: skillCache,
    )..addListener(_quickChanged);
    vm.loadList();
    if (widget.onClose == null) {
      unawaited(_loadHeroCatalogSilently());
    }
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

  Future<void> _loadHeroCatalogSilently() async {
    if (_loadingHeroCatalog || _heroCatalog != null) return;
    _loadingHeroCatalog = true;
    try {
      final models = await readAgentModelCatalog(widget.api);
      if (!mounted || models.items.isEmpty) return;
      setState(() {
        _heroCatalog = models.forPicker();
        _heroModelProfileId ??= models.defaultProfileId;
      });
    } catch (_) {
      // Optional pre-conversation catalog load fails quietly.
    } finally {
      _loadingHeroCatalog = false;
    }
  }

  void _scheduleWorkflow() {
    final workflow = widget.workflow;
    if (workflow == null) return;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && identical(workflow, widget.workflow)) {
        _selectWorkflow(workflow);
      }
    });
  }

  bool get _canSelectWorkflow =>
      !vm.busy &&
      !vm.hasUnresolvedSubmission &&
      !_preparingSend &&
      !selectingFiles &&
      !_selectingArticleDocument &&
      uploads.entries.isEmpty &&
      selectedDocuments.isEmpty &&
      selectedCaptures.isEmpty &&
      selectedSkills.isEmpty &&
      _attachedExcerpt == null &&
      _pendingExcerpt == null &&
      _scopedArticleDraft == null &&
      _targetRef == null;

  void _selectWorkflow(
    AgentWorkflow workflow, {
    String? prompt,
    bool autoSend = false,
  }) {
    if (!_canSelectWorkflow) {
      _workflowNotice('请先完成当前发送，或移除已附加的选区、上下文和文件。');
      return;
    }
    _pendingWorkflow = (workflow: workflow, prompt: prompt, autoSend: autoSend);
    if (vm.id == null) {
      unawaited(_createConversation());
    } else {
      _applyPendingWorkflow();
    }
  }

  void _applyPendingWorkflow() {
    final pending = _pendingWorkflow;
    if (pending == null || vm.id == null) return;
    _pendingWorkflow = null;
    final prompt = pending.prompt;
    final canFill =
        prompt != null && (input.text.trim().isEmpty || input.text == prompt);
    if (canFill) {
      input.value = TextEditingValue(
        text: prompt,
        selection: TextSelection.collapsed(offset: prompt.length),
      );
    }
    setState(() {
      _steerMode = false;
      _workflow = pending.workflow;
    });
    composerFocus.requestFocus();
    if (canFill && pending.autoSend) unawaited(_send());
  }

  void _workflowNotice(String message) =>
      ScaffoldMessenger.maybeOf(context)
          ?.showSnackBar(SnackBar(content: Text(message)));

  Future<void> _organizeCapture(
    String id, {
    Map<String, dynamic>? restart,
    bool supplement = false,
  }) async {
    if (_loadingCaptureSource) return;
    if (!_canSelectWorkflow) {
      _workflowNotice('请先完成当前发送，或移除已附加的选区、上下文和文件。');
      return;
    }
    final conversation = vm.id;
    setState(() => _loadingCaptureSource = true);
    try {
      final capture = agentMap(
        await widget.api.get('/api/v1/captures/${Uri.encodeComponent(id)}'),
      );
      if (!mounted || vm.id != conversation) return;
      final revision = capture['revision'];
      if (capture['id'] != id || revision is! int || revision < 1) {
        throw const FormatException('收集修订不可用');
      }
      String? providedText;
      if (supplement) {
        final readable =
            agentMap(capture['snapshot'])['readableMarkdown'] as String?;
        final raw = (capture['rawText'] as String? ?? '').trim();
        final existing = readable?.trim().isNotEmpty == true
            ? readable!
            : (capture['kind'] == 'link' &&
                      RegExp(
                        r'^https?://\S+$',
                        caseSensitive: false,
                      ).hasMatch(raw)
                  ? ''
                  : raw);
        providedText = await showDialog<String>(
          context: context,
          builder: (context) => _CaptureSourceDialog(initialText: existing),
        );
        if (!mounted || vm.id != conversation || providedText == null) return;
      }
      _selectWorkflow(
        OrganizeCapture(id, revision, providedText: providedText),
        prompt: restart?['goal'] as String? ?? '围绕这张卡片起草一篇文章',
        autoSend: restart != null && _blocker(restart) != 'proposal_rejected',
      );
    } catch (_) {
      if (mounted) _workflowNotice('无法读取当前卡片，请重试。');
    } finally {
      if (mounted) setState(() => _loadingCaptureSource = false);
    }
  }

  void _scheduleExcerpt() {
    final excerpt = widget.excerpt;
    if (excerpt == null) return;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted || !identical(widget.excerpt, excerpt)) return;
      if (_preparingSend ||
          vm.busy ||
          vm.hasUnresolvedSubmission ||
          _workflow != null ||
          _pendingWorkflow != null) {
        ScaffoldMessenger.maybeOf(context)
            ?.showSnackBar(const SnackBar(content: Text('请先完成当前发送，再附加新选区。')));
        return;
      }
      _pendingExcerpt = excerpt;
      if (vm.id == null) {
        unawaited(_createConversation());
      } else {
        _applyPendingExcerpt();
      }
    });
  }

  void _applyPendingExcerpt() {
    final excerpt = _pendingExcerpt;
    if (excerpt == null || vm.id == null) return;
    _pendingExcerpt = null;
    final prompt = excerpt.prompt?.trim() ?? '';
    final canFill =
        prompt.isNotEmpty &&
        (input.text.trim().isEmpty || input.text == prompt);
    if (canFill) {
      input.value = TextEditingValue(
        text: prompt,
        selection: TextSelection.collapsed(offset: prompt.length),
      );
    }
    setState(() {
      if (canFill && excerpt.autoSend) _steerMode = false;
      _attachedExcerpt = excerpt.text.trim().isEmpty ? null : excerpt;
    });
    composerFocus.requestFocus();
    if (canFill && excerpt.autoSend && _scopedArticleDraft == null) {
      unawaited(_send());
    }
  }

  void _quickChanged() {
    if (mounted) setState(() {});
  }

  void _uploadsChanged() {
    if (mounted) setState(() {});
  }

  void _changed() {
    if (!mounted) return;
    final snapshot = vm.snapshot;
    final conversation = vm.id;
    if (snapshot != null &&
        conversation != null &&
        _operationExcerpts.isNotEmpty) {
      for (final task in snapshot.tasks) {
        final trigger = task['triggerMessageId'];
        if (trigger is! String || task['id'] is! String) continue;
        final message = snapshot.messages
            .where((m) => m['id'] == trigger)
            .firstOrNull;
        final operation = message?['operationId'];
        if (operation is! String) continue;
        final excerpt = _operationExcerpts.remove((
          conversation: conversation,
          owner: widget.authenticatedScope?.call(),
          operation: operation,
        ));
        if (excerpt != null) {
          if (_taskExcerpts.length >= 32) {
            _taskExcerpts.remove(_taskExcerpts.keys.first);
          }
          _taskExcerpts[task['id'] as String] = excerpt;
        }
      }
    }
    if (_workspaceConversation != vm.id) {
      _workspaceConversation = vm.id;
      _workspaceOpen = false;
      _workspaceSelection = null;
      _workspaceAccount = null;
      _seenWorkspaceSignature = null;
      _workspaceDragOrigin = null;
      _workspaceDragWidth = null;
    }
    final tasks = vm.snapshot?.tasks ?? const [];
    _workspaceSignature = _attachmentSignature(tasks);
    if (snapshot != null &&
        (snapshot.messages.isNotEmpty || snapshot.tasks.isNotEmpty)) {
      _optimisticFirstMessage = null;
      _optimisticFirstMessageOwner = null;
    }
    if (_steerMode && !_hasActiveSendModeTask && vm.pendingSteer == null) {
      _steerMode = false;
    }
    if (vm.catalog != null) {
      _heroCatalog = vm.catalog;
    }
    setState(() {});
  }

  @override
  void dispose() {
    quick.removeListener(_quickChanged);
    quick.dispose();
    _modelPopover.dispose();
    _usagePopover.dispose();
    _companionConversationPopover.dispose();
    composerFocus.dispose();
    _workspaceResizeFocus.dispose();
    uploads.removeListener(_uploadsChanged);
    uploads.dispose();
    vm.removeListener(_changed);
    vm.dispose();
    input.dispose();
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

  bool get _hasOptimisticFirstMessage {
    if (_optimisticFirstMessage == null) return false;
    return widget.authenticatedScope == null ||
        widget.authenticatedScope?.call() == _optimisticFirstMessageOwner;
  }

  AgentSnapshot? _effectiveStreamSnapshot() {
    final snapshot = vm.snapshot;
    final optimistic = _hasOptimisticFirstMessage
        ? _optimisticFirstMessage
        : null;
    if (snapshot != null) {
      if (optimistic != null &&
          snapshot.tasks.isEmpty &&
          snapshot.messages.isEmpty) {
        return snapshot.withPendingMessage(optimistic);
      }
      return snapshot;
    }
    if (optimistic != null) {
      return AgentSnapshot(
        {'id': vm.id ?? '__pending__', 'title': '新会话'},
        const [],
        0,
        messages: [optimistic],
      );
    }
    return null;
  }

  bool get _isStandaloneHeroEmpty {
    if (widget.onClose != null) return false;
    if (_hasOptimisticFirstMessage) return false;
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
    final sidebarVisible = !widget.hideSidebar && showHistory;
    final unifiedSidebar = widget.sidebarHeader != null;

    return LayoutBuilder(
      builder: (context, constraints) {
        final narrow = constraints.maxWidth < 700;
        final historyWidth = sidebarVisible
            ? (unifiedSidebar
                  ? kWorkspaceSidebarDefaultWidth
                  : (narrow ? 196.0 : 220.0))
            : 0.0;
        final availablePane = constraints.maxWidth - historyWidth - 386;
        final docked =
            availablePane >= _minWorkspaceWidth && widget.onClose == null;
        final collapsing =
            _workspaceDocked &&
            !docked &&
            _workspaceOpen &&
            _workspaceSelection?.proposalId == null;
        _syncWorkspacePresentation(docked, collapsing: collapsing);
        final maxPane = availablePane.clamp(
          _minWorkspaceWidth,
          _maxWorkspaceWidth,
        );
        final paneWidth = docked
            ? (_workspaceDragWidth ??
                      _workspaceWidth ??
                      (constraints.maxWidth * 0.40).clamp(400.0, 480.0))
                  .clamp(_minWorkspaceWidth, maxPane)
                  .toDouble()
            : (constraints.maxWidth - 24).clamp(0.0, 640.0).toDouble();
        final selection = _workspaceOpen && !collapsing
            ? _currentWorkspaceSelection
            : null;
        final taskId = selection?.taskId;
        final modal = taskId != null && !docked;
        final workspaceConversation = _workspaceConversation;
        final workspaceAccount = _workspaceAccount;
        final heroEmpty = _isStandaloneHeroEmpty;
        final streamSnapshot = _effectiveStreamSnapshot();
        final showComposer = heroEmpty || streamSnapshot != null;

        final sidebarWidget = AgentConversationList(
          conversations: vm.conversations,
          selectedId: vm.id,
          searchController: search,
          expandedGroups: expandedGroups,
          collapsedSearchGroups: collapsedSearchGroups,
          onCreateConversation: _createConversation,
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
              _buildTopBar(
                context,
                sidebarVisible: sidebarVisible,
                unifiedSidebar: unifiedSidebar,
                heroEmpty: heroEmpty,
                workspaceOpen: taskId != null,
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
                            onSelectTargetRef: _selectTargetRef,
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
                                  : () => _organizeCapture(widget.captureId!),
                              loadingCaptureSource: _loadingCaptureSource,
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
                    color: modal ? kb.surface : kb.panel,
                    border: modal
                        ? Border(left: BorderSide(color: kb.lineStrong))
                        : null,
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
                        key: ValueKey(_workspaceConversation),
                        api: widget.api,
                        controller: vm,
                        initialTaskId: taskId,
                        selection: selection,
                        onSelectionChanged: (selection) =>
                            setState(() => _workspaceSelection = selection),
                        onReviewProposal: _showProposal,
                        isMaterialScopeCurrent: () => _matchesWorkspaceScope(
                          workspaceConversation,
                          workspaceAccount,
                        ),
                        buildProposalReview: (proposal, close) =>
                            _buildProposalReview(
                              proposal,
                              close,
                              conversationId: _workspaceConversation,
                              account: _workspaceAccount,
                              embedded: true,
                              closeForAdjustment: modal
                                  ? () => _closeWorkspace(restoreComposer: true)
                                  : null,
                            ),
                        onOpenDocument: widget.onOpenDocument,
                        allowArticleActions: _canUseWorkspaceOutput,
                        onClose: () => _closeWorkspace(restoreComposer: modal),
                        onModifyOutput: (task, output) {
                          if (!_matchesWorkspaceScope(
                            _workspaceConversation,
                            _workspaceAccount,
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
                child: _workspaceDivider(paneWidth, maxPane.toDouble()),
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

  ({String label, String kindLabel, IconData icon, bool emphasize})?
  _canvasToggleMeta(List<Map<String, dynamic>> tasks) {
    var pendingReviews = 0;
    var totalReviews = 0;
    var deliverableCount = 0;
    var fileCount = 0;
    var hasSandbox = false;
    for (final task in tasks) {
      for (final proposal in agentList(task['proposals'])) {
        if (proposal['kind'] == 'document_create' ||
            proposal['kind'] == 'document_edit') {
          totalReviews++;
          if (proposal['status'] == 'pending') pendingReviews++;
        }
      }
      deliverableCount += agentList(task['workspaceOutputs'])
          .where(isWorkspaceDeliverable)
          .length;
      fileCount +=
          agentList(task['inputAssets']).length +
          agentList(task['sandboxCommands']).length;
      final sandbox = agentMap(task['sandbox']);
      if (sandbox.isNotEmpty && sandbox['status'] != 'not_started') {
        hasSandbox = true;
      }
    }
    if (pendingReviews > 0) {
      return (
        label: '审阅 · $pendingReviews',
        kindLabel: '变更审阅',
        icon: LucideIcons.fileDiff,
        emphasize: true,
      );
    }
    if (deliverableCount > 0) {
      return (
        label: '产物 · $deliverableCount',
        kindLabel: '产物预览',
        icon: LucideIcons.layers,
        emphasize: false,
      );
    }
    if (totalReviews > 0) {
      return (
        label: '审阅 · $totalReviews',
        kindLabel: '变更审阅',
        icon: LucideIcons.fileDiff,
        emphasize: false,
      );
    }
    if (fileCount > 0 || hasSandbox) {
      return (
        label: fileCount > 0 ? '文件 · $fileCount' : '文件',
        kindLabel: '文件与终端',
        icon: LucideIcons.folderOpen,
        emphasize: false,
      );
    }
    return null;
  }

  Widget _buildCompanionHeader(BuildContext context) {
    final kb = context.kb;
    final currentTitle = '${vm.snapshot?.conversation['title'] ?? 'Agent'}';
    final conversations = List<Map<String, dynamic>>.of(vm.conversations)
      ..sort(
        (a, b) =>
            '${b['updatedAt'] ?? ''}'.compareTo('${a['updatedAt'] ?? ''}'),
      );
    final canExpand = _canExpandToFullPage(context);

    return LayoutBuilder(
      builder: (context, constraints) {
        final popoverMaxWidth = (constraints.maxWidth - 20).clamp(196.0, 280.0);
        return Container(
          height: _topbarHeight,
          color: kb.surface,
          padding: const EdgeInsets.symmetric(horizontal: 10),
          child: Row(
            children: <Widget>[
              Expanded(
                child: Align(
                  alignment: Alignment.centerLeft,
                  child: ShadPopover(
                    controller: _companionConversationPopover,
                    padding: const EdgeInsets.all(4),
                    decoration: ShadDecoration(
                      color: kb.surface,
                      shadows: kb.shadowOverlay,
                      border: ShadBorder.all(
                        radius: kb.borderRadiusCard,
                        color: kb.lineStrong,
                        width: 1,
                      ),
                    ),
                    popover: (_) => ConstrainedBox(
                      constraints: BoxConstraints(
                        minWidth: 196,
                        maxWidth: popoverMaxWidth,
                        maxHeight: 288,
                      ),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: <Widget>[
                          if (conversations.isNotEmpty)
                            Padding(
                              padding: const EdgeInsets.fromLTRB(8, 4, 8, 4),
                              child: Text(
                                '最近会话',
                                style: kb.uiTextStyle(
                                  fontSize: 11,
                                  fontWeight: FontWeight.w600,
                                  color: kb.fgMuted,
                                ),
                              ),
                            ),
                          if (conversations.isEmpty)
                            Padding(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 10,
                                vertical: 8,
                              ),
                              child: Text(
                                '暂无历史会话',
                                style: kb.uiTextStyle(
                                  fontSize: 12,
                                  color: kb.fgFaint,
                                ),
                              ),
                            )
                          else
                            Flexible(
                              child: ListView(
                                shrinkWrap: true,
                                children: <Widget>[
                                  for (final conv in conversations.take(20))
                                    _ModelPickerOption(
                                      label: '${conv['title'] ?? '未命名会话'}',
                                      selected: conv['id'] == vm.id,
                                      onTap: () {
                                        _companionConversationPopover.hide();
                                        final id = conv['id'];
                                        if (id is String) {
                                          _selectConversation(id);
                                        }
                                      },
                                    ),
                                ],
                              ),
                            ),
                          Divider(height: 8, thickness: 1, color: kb.line),
                          _CompanionMenuAction(
                            icon: LucideIcons.plus,
                            label: '新对话',
                            onTap: () {
                              _companionConversationPopover.hide();
                              unawaited(_createConversation());
                            },
                          ),
                          _CompanionMenuAction(
                            icon: LucideIcons.slidersHorizontal,
                            label: 'Agent 设置',
                            onTap: () {
                              _companionConversationPopover.hide();
                              unawaited(_openSettings());
                            },
                          ),
                        ],
                      ),
                    ),
                    child: _CompanionConversationTrigger(
                      key: const ValueKey(
                        'agent-companion-conversation-trigger',
                      ),
                      title: currentTitle,
                      onTap: _companionConversationPopover.toggle,
                    ),
                  ),
                ),
              ),
              const SizedBox(width: 6),
              WorkspaceIconButton(
                tooltip: '展开为完整页',
                icon: LucideIcons.maximize2,
                size: 28,
                iconSize: 14,
                onPressed: canExpand ? () => _expandToFullPage(context) : null,
              ),
              const SizedBox(width: 2),
              WorkspaceIconButton(
                tooltip: '新对话',
                icon: LucideIcons.squarePen,
                size: 28,
                iconSize: 14,
                onPressed: _createConversation,
              ),
              const SizedBox(width: 2),
              WorkspaceIconButton(
                tooltip: '关闭 Agent',
                icon: LucideIcons.x,
                size: 28,
                iconSize: 15,
                onPressed: widget.onClose,
              ),
            ],
          ),
        );
      },
    );
  }

  Widget _buildTopBar(
    BuildContext context, {
    required bool sidebarVisible,
    required bool unifiedSidebar,
    required bool heroEmpty,
    required bool workspaceOpen,
  }) {
    final kb = context.kb;
    if (widget.onClose != null) {
      return _buildCompanionHeader(context);
    }
    final tasks = vm.snapshot?.tasks ?? const <Map<String, dynamic>>[];
    final canvasMeta = _canvasToggleMeta(tasks);

    return Container(
      height: _topbarHeight,
      color: kb.paper,
      padding: const EdgeInsets.symmetric(horizontal: 10),
      child: Row(
        children: <Widget>[
          if (unifiedSidebar && widget.hideSidebar) ...<Widget>[
            const MacTrafficLightSpacer(),
            const SizedBox(width: 40),
          ] else if (!widget.hideSidebar && !unifiedSidebar) ...<Widget>[
            WorkspaceIconButton(
              tooltip: sidebarVisible ? '隐藏会话' : '显示会话',
              icon: sidebarVisible
                  ? LucideIcons.panelLeftClose
                  : LucideIcons.panelLeftOpen,
              size: 28,
              iconSize: 16,
              onPressed: () => setState(() => showHistory = !showHistory),
            ),
            const SizedBox(width: 4),
          ],
          Expanded(
            child: WindowDragArea(
              child: Align(
                alignment: Alignment.centerLeft,
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 4),
                  child: Text(
                    '${vm.snapshot?.conversation['title'] ?? 'Agent'}',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: kb.uiTextStyle(
                      fontSize: 13.5,
                      fontWeight: FontWeight.w600,
                      color: heroEmpty ? kb.fgMuted : kb.fg,
                    ),
                  ),
                ),
              ),
            ),
          ),
          if (tasks.isNotEmpty) ...<Widget>[
            _sessionUsageButton(context, tasks),
            const SizedBox(width: 2),
          ],
          WorkspaceIconButton(
            tooltip: 'Agent 设置',
            icon: LucideIcons.slidersHorizontal,
            size: 28,
            iconSize: 15,
            onPressed: _openSettings,
          ),
          const SizedBox(width: 2),
          WorkspaceIconButton(
            tooltip: '新对话',
            icon: LucideIcons.squarePen,
            size: 28,
            iconSize: 15,
            onPressed: _createConversation,
          ),
          if (canvasMeta != null) ...<Widget>[
            const SizedBox(width: 6),
            _TopbarCanvasTogglePill(
              key: const ValueKey('agent-canvas-toggle'),
              icon: canvasMeta.icon,
              label: canvasMeta.label,
              tooltip: workspaceOpen ? '收起预览' : '打开${canvasMeta.kindLabel}',
              open: workspaceOpen,
              emphasize: canvasMeta.emphasize,
              onTap: workspaceOpen ? _closeWorkspace : _reopenWorkspace,
            ),
          ],
        ],
      ),
    );
  }

  Widget _sessionUsageButton(
    BuildContext context,
    List<Map<String, dynamic>> tasks,
  ) {
    final kb = context.kb;
    var toolCalls = 0;
    var proposals = 0;
    var materials = 0;
    for (final task in tasks) {
      if (task['toolCalls'] case final int count) toolCalls += count;
      proposals += agentList(task['proposals']).length;
      materials += agentList(task['materials']).length;
    }
    return ShadPopover(
      controller: _usagePopover,
      padding: const EdgeInsets.all(12),
      decoration: ShadDecoration(
        color: kb.surface,
        shadows: kb.shadowOverlay,
        border: ShadBorder.all(
          radius: kb.borderRadiusCard,
          color: kb.lineStrong,
          width: 1,
        ),
      ),
      popover: (_) => SizedBox(
        width: 210,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            Text(
              '当前会话统计',
              style: kb.uiTextStyle(
                fontSize: 12,
                fontWeight: FontWeight.w600,
                color: kb.fg,
              ),
            ),
            const SizedBox(height: 8),
            _usageRow(kb, LucideIcons.listChecks, '任务数', '${tasks.length}'),
            _usageRow(kb, LucideIcons.wrench, '工具调用', '$toolCalls'),
            _usageRow(kb, LucideIcons.fileDiff, '提案数', '$proposals'),
            _usageRow(kb, LucideIcons.bookOpen, '参考材料', '$materials'),
          ],
        ),
      ),
      child: WorkspaceIconButton(
        tooltip: '会话用量',
        icon: LucideIcons.info,
        size: 28,
        iconSize: 15,
        onPressed: _usagePopover.toggle,
      ),
    );
  }

  Widget _usageRow(KbTokens kb, IconData icon, String label, String value) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 2),
      child: Row(
        children: <Widget>[
          Icon(icon, size: 13, color: kb.fgMuted),
          const SizedBox(width: 6),
          Expanded(
            child: Text(
              label,
              style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
            ),
          ),
          Text(
            value,
            style: kb.monoTextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w500,
              color: kb.fg,
            ),
          ),
        ],
      ),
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
      description: '新建对话，或从会话列表继续之前的任务。',
      action: ShadButton(
        size: ShadButtonSize.sm,
        onPressed: _createConversation,
        leading: const Icon(LucideIcons.plus, size: 14),
        child: const Text('新对话'),
      ),
      secondaryAction: widget.captureId == null
          ? null
          : ShadButton.outline(
              size: ShadButtonSize.sm,
              onPressed: _loadingCaptureSource
                  ? null
                  : () => _organizeCapture(widget.captureId!),
              child: const Text('按卡片生成文章'),
            ),
    );
  }

  Widget _buildComposer({required AgentComposerMode mode}) {
    final running = _activeRunningTask;
    final article = _scopedArticleDraft;
    final articleTarget = article?.target;
    final canSend =
        !_preparingSend &&
        !_selectingArticleDocument &&
        !vm.recoveringSubmissions &&
        (!vm.busy || vm.canQueueSubmission) &&
        !selectingFiles &&
        !uploads.hasUnfinished &&
        (!_steerMode || _canSendSteer);

    return AgentComposerCard(
      mode: mode,
      inputController: input,
      focusNode: composerFocus,
      quickMenu: quick,
      uploads: uploads,
      selectedDocuments: selectedDocuments,
      selectedCaptures: selectedCaptures,
      selectedSkills: selectedSkills,
      documentId: widget.documentId,
      captureId: widget.captureId,
      attachedExcerpt: _attachedExcerpt,
      workflow: _workflow,
      steerMode: _steerMode,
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
      onDropFiles: _receiveFiles,
      busy: vm.busy,
      preparingSend: _preparingSend,
      selectingFiles: selectingFiles,
      hasUnresolvedSubmission: vm.hasUnresolvedSubmission,
      canSend: canSend,
      sendLabel: _sendLabel,
      onSend: _send,
      activeRunningTask: running != null,
      onStopRunningTask: running == null ? null : () => vm.cancelTask(running),
      onSteerModeChanged: (steer) {
        if (steer) quick.dismiss();
        setState(() => _steerMode = steer);
      },
      targetRefLabel: _targetRef == null
          ? null
          : '修改《${_targetRef!.title}》${_targetRef!.versionLabel ?? ''}',
      onRemoveTargetRef: () => setState(() => _targetRef = null),
      articleSourceLabel: article == null
          ? null
          : '来源 · ${article.source.fileName} · v${article.source.version}',
      articleTargetLabel: articleTarget == null
          ? null
          : articleTarget.documentId == null
          ? '目标 · 新文章草稿'
          : '目标 · ${article!.documentTitle} · r${articleTarget.baseRevision}',
      onRemoveArticleSource: () => setState(() => _articleDraft = null),
      onRemoveArticleTarget: _removeArticleTarget,
      onRemoveWorkflow: () => setState(() => _workflow = null),
      onRemoveExcerpt: () => setState(() => _attachedExcerpt = null),
      onRemoveDocument: (id) => setState(() => selectedDocuments.remove(id)),
      onRemoveCapture: (id) => setState(() => selectedCaptures.remove(id)),
      onRemoveSkill: (id) => setState(() => selectedSkills.remove(id)),
      onPickFiles: _pickFiles,
      onPasteImage: _pasteImage,
      onOrganizeCapture: widget.captureId == null
          ? null
          : () => _organizeCapture(widget.captureId!),
      onPickContext: _pickContext,
      onSelectQuickItem: _selectQuick,
      modelControl: _modelControl(),
    );
  }

  Widget _modelControl() {
    final kb = context.kb;
    final isPreConversation = vm.id == null;

    if (!isPreConversation && !vm.modelLoaded) {
      return ShadButton.ghost(
        size: ShadButtonSize.sm,
        onPressed: vm.loadModels,
        child: Text(
          '加载模型',
          style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
        ),
      );
    }

    final catalog = isPreConversation ? _heroCatalog : vm.catalog;
    final choices = agentList(catalog?['items'])
        .where((p) => p['enabled'] == true && p['archived'] != true)
        .toList();
    final groups = <Object?, List<Map<String, dynamic>>>{};
    for (final choice in choices) {
      groups.putIfAbsent(choice['providerId'], () => []).add(choice);
    }
    for (final group in groups.values) {
      group.sort((a, b) {
        final name = '${a['name'] ?? ''}'.compareTo('${b['name'] ?? ''}');
        if (name != 0) return name;
        final model = '${a['modelName'] ?? ''}'.compareTo(
          '${b['modelName'] ?? ''}',
        );
        return model != 0
            ? model
            : '${a['id'] ?? ''}'.compareTo('${b['id'] ?? ''}');
      });
    }
    final orderedGroups = groups.values.toList()
      ..sort((a, b) {
        final name = '${a.first['providerName'] ?? ''}'.compareTo(
          '${b.first['providerName'] ?? ''}',
        );
        if (name != 0) return name;
        final endpoint = '${a.first['providerBaseUrl'] ?? ''}'.compareTo(
          '${b.first['providerBaseUrl'] ?? ''}',
        );
        return endpoint != 0
            ? endpoint
            : '${a.first['providerId'] ?? ''}'.compareTo(
                '${b.first['providerId'] ?? ''}',
              );
      });
    String shortId(
      Map<String, dynamic> profile,
      Iterable<Map<String, dynamic>> matches,
    ) {
      final id = '${profile['id']}';
      var length = id.length < 6 ? id.length : 6;
      while (length < id.length &&
          matches.any(
            (other) =>
                other['id'] != profile['id'] &&
                '${other['id']}'.startsWith(id.substring(0, length)),
          )) {
        length++;
      }
      return id.substring(0, length);
    }

    String groupLabel(List<Map<String, dynamic>> group) {
      final name = (group.first['providerName'] as String?) ?? '未知服务商';
      final repeated =
          orderedGroups
              .where(
                (other) =>
                    other.first['providerName'] == group.first['providerName'],
              )
              .length >
          1;
      final endpoint = group.first['providerBaseUrl'];
      return repeated && endpoint is String && endpoint.isNotEmpty
          ? '$name · $endpoint'
          : name;
    }

    String optionLabel(
      Map<String, dynamic> profile,
      List<Map<String, dynamic>> group,
    ) {
      final name = '${profile['name'] ?? ''}';
      final sameName = group.where((other) => other['name'] == profile['name']);
      if (sameName.length == 1) return name;
      final modelId = profile['modelName'];
      if (modelId is! String || modelId.isEmpty) {
        return '$name · ${profile['id']}';
      }
      final sameModel = sameName.where(
        (other) => other['modelName'] == modelId,
      );
      return sameModel.length == 1
          ? '$name · $modelId'
          : '$name · $modelId · ${shortId(profile, sameModel)}';
    }

    final selectedId = isPreConversation
        ? (_heroModelProfileId ?? catalog?['defaultProfileId'])
        : agentMap(vm.conversationModel?['selection'])['profileId'];
    final currentChoice = choices
        .where((p) => p['id'] == selectedId)
        .firstOrNull;
    final label = currentChoice != null
        ? '${currentChoice['name']}'
        : (choices.isEmpty ? '默认模型' : '选择模型');
    final disabled =
        !isPreConversation &&
        (vm.modelBusy ||
            vm.hasPendingModel ||
            vm.busy ||
            vm.hasUnresolvedSubmission);

    final canOpenMenu = !disabled && choices.isNotEmpty;

    return Row(
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        Flexible(
          child: ShadPopover(
            controller: _modelPopover,
            padding: const EdgeInsets.all(4),
            decoration: ShadDecoration(
              color: kb.surface,
              shadows: kb.shadowOverlay,
              border: ShadBorder.all(
                radius: kb.borderRadiusCard,
                color: kb.lineStrong,
                width: 1,
              ),
            ),
            popover: (_) => ConstrainedBox(
              constraints: const BoxConstraints(
                minWidth: 168,
                maxWidth: 300,
                maxHeight: 360,
              ),
              child: SingleChildScrollView(
                child: IntrinsicWidth(
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: <Widget>[
                      for (final group in orderedGroups) ...<Widget>[
                        Padding(
                          padding: const EdgeInsets.fromLTRB(8, 8, 8, 4),
                          child: Text(
                            groupLabel(group),
                            style: kb.uiTextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.w600,
                              color: kb.fgMuted,
                            ),
                          ),
                        ),
                        for (final p in group)
                          _ModelPickerOption(
                            label: optionLabel(p, group),
                            selected: p['id'] == selectedId,
                            onTap: () {
                              _modelPopover.hide();
                              final value = p['id'] as String;
                              if (isPreConversation) {
                                setState(() => _heroModelProfileId = value);
                              } else {
                                vm.chooseModel(value);
                              }
                            },
                          ),
                      ],
                    ],
                  ),
                ),
              ),
            ),
            child: Tooltip(
              message: '切换模型',
              child: MouseRegion(
                cursor: canOpenMenu
                    ? SystemMouseCursors.click
                    : SystemMouseCursors.basic,
                child: GestureDetector(
                  key: const ValueKey('agent-model-picker'),
                  behavior: HitTestBehavior.opaque,
                  onTap: canOpenMenu ? _modelPopover.toggle : null,
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 190),
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 9,
                        vertical: 5,
                      ),
                      decoration: BoxDecoration(
                        color: kb.hover,
                        borderRadius: BorderRadius.circular(999),
                        border: Border.all(color: kb.line),
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: <Widget>[
                          if (vm.modelBusy) ...<Widget>[
                            SizedBox(
                              width: 11,
                              height: 11,
                              child: KbMotion.shouldAnimateAmbient(context)
                                  ? CircularProgressIndicator(
                                      strokeWidth: 1.6,
                                      color: kb.primary,
                                    )
                                  : KbBreathingDot(color: kb.primary, size: 7),
                            ),
                            const SizedBox(width: 6),
                          ],
                          Flexible(
                            child: Text(
                              label,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: kb.uiTextStyle(
                                fontSize: 12,
                                fontWeight: FontWeight.w500,
                                color: disabled ? kb.fgFaint : kb.fgMuted,
                              ),
                            ),
                          ),
                          const SizedBox(width: 4),
                          Icon(
                            LucideIcons.chevronDown,
                            size: 13,
                            color: disabled ? kb.fgFaint : kb.fgMuted,
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
        if (vm.hasPendingModel) ...<Widget>[
          const SizedBox(width: 6),
          Text('切换失败', style: kb.uiTextStyle(fontSize: 11.5, color: kb.danger)),
          ShadButton.ghost(
            size: ShadButtonSize.sm,
            onPressed: vm.modelBusy
                ? null
                : () => vm.chooseModel('', retry: true),
            child: const Text('重试切换'),
          ),
        ],
      ],
    );
  }

  AgentWorkspaceSelection? get _currentWorkspaceSelection {
    final tasks = vm.snapshot?.tasks;
    if (tasks == null || tasks.isEmpty) return null;
    if (_workspaceSelection case final selected?) {
      if (tasks.any((task) => task['id'] == selected.taskId)) return selected;
    }
    final task = tasks.lastWhere(
      _hasWorkspaceContent,
      orElse: () => tasks.last,
    );
    final id = task['id'];
    if (id is! String) return null;
    final deliverables = agentList(task['workspaceOutputs'])
        .where(isWorkspaceDeliverable);
    final docProposals = agentList(task['proposals'])
        .where(
          (item) =>
              item['kind'] == 'document_create' ||
              item['kind'] == 'document_edit',
        )
        .toList();
    final hasInputsOrSandbox =
        agentList(task['inputAssets']).isNotEmpty ||
        (agentMap(task['sandbox']).isNotEmpty &&
            agentMap(task['sandbox'])['status'] != 'not_started');
    final hasCommands = agentList(task['sandboxCommands']).isNotEmpty;

    final AgentWorkspaceTab defaultTab;
    String? defaultProposalId;
    if (deliverables.isNotEmpty || docProposals.isNotEmpty) {
      defaultTab = AgentWorkspaceTab.outputs;
      if (deliverables.isEmpty && docProposals.isNotEmpty) {
        final preferred =
            docProposals
                .where((item) => item['status'] == 'pending')
                .firstOrNull ??
            docProposals.first;
        defaultProposalId = preferred['id'] as String?;
      }
    } else if (hasInputsOrSandbox) {
      defaultTab = AgentWorkspaceTab.files;
    } else if (hasCommands) {
      defaultTab = AgentWorkspaceTab.terminal;
    } else {
      defaultTab = AgentWorkspaceTab.outputs;
    }

    return (
      taskId: id,
      tab: defaultTab,
      outputId: null,
      filePath: null,
      proposalId: defaultProposalId,
    );
  }

  bool _hasWorkspaceContent(Map<String, dynamic> task) {
    final sandbox = agentMap(task['sandbox']);
    return agentList(task['workspaceOutputs']).any(isWorkspaceDeliverable) ||
        agentList(task['inputAssets']).isNotEmpty ||
        agentList(task['sandboxCommands']).isNotEmpty ||
        agentList(task['proposals']).any(
          (item) =>
              item['kind'] == 'document_create' ||
              item['kind'] == 'document_edit',
        ) ||
        (sandbox.isNotEmpty && sandbox['status'] != 'not_started');
  }

  String? _attachmentSignature(List<Map<String, dynamic>> tasks) {
    final attachments = <List<Object?>>[];
    for (final task in tasks) {
      final outputs = agentList(task['workspaceOutputs'])
          .where(isWorkspaceDeliverable);
      final inputs = agentList(task['inputAssets']);
      if (outputs.isEmpty && inputs.isEmpty) continue;
      attachments.add([
        task['id'],
        [
          for (final item in outputs)
            [item['id'], item['sha256'], item['assetId']],
        ],
        [for (final item in inputs) item['assetId']],
      ]);
    }
    return attachments.isEmpty ? null : jsonEncode(attachments);
  }

  void _syncWorkspacePresentation(bool docked, {required bool collapsing}) {
    _workspaceDocked = docked;
    final signature = _workspaceSignature;
    final conversation = vm.id;
    if (!collapsing &&
        (!docked ||
            signature == null ||
            signature == _seenWorkspaceSignature)) {
      return;
    }
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted || conversation != vm.id) return;
      if (collapsing && !_workspaceDocked) {
        if (_workspaceOpen) _closeWorkspace();
      } else if (_workspaceDocked &&
          signature != null &&
          signature == _workspaceSignature &&
          signature != _seenWorkspaceSignature) {
        _seenWorkspaceSignature = signature;
        if (!_workspaceOpen) _reopenWorkspace();
      }
    });
  }

  Future<void> _restoreWorkspaceWidth() async {
    try {
      final width = await _workspacePreferences.getDouble(_workspaceWidthKey);
      if (mounted &&
          !_workspaceWidthChanged &&
          width != null &&
          width >= _minWorkspaceWidth &&
          width <= _maxWorkspaceWidth) {
        setState(() => _workspaceWidth = width);
      }
    } catch (_) {
      // The default width still works when local preferences are unavailable.
    }
  }

  Future<void> _saveWorkspaceWidth(double? value) async {
    _workspaceWidthChanged = true;
    setState(() {
      _workspaceWidth = value;
      _workspaceDragWidth = null;
      _workspaceDragOrigin = null;
    });
    try {
      if (value == null) {
        await _workspacePreferences.remove(_workspaceWidthKey);
      } else {
        await _workspacePreferences.setDouble(_workspaceWidthKey, value);
      }
    } catch (_) {
      // The requested width is already in effect for the current window.
    }
  }

  void _cancelWorkspaceResize() {
    if (_workspaceDragOrigin == null) return;
    setState(() {
      _workspaceDragWidth = null;
      _workspaceDragOrigin = null;
    });
  }

  void _reopenWorkspace() {
    if (_currentWorkspaceSelection == null) return;
    setState(() {
      _workspaceOpen = true;
      _workspaceAccount = widget.authenticatedScope?.call();
    });
  }

  Widget _workspaceDivider(double width, double maxWidth) {
    final kb = context.kb;
    double clamp(double value) => value.clamp(_minWorkspaceWidth, maxWidth);
    void resize(double value) => unawaited(_saveWorkspaceWidth(clamp(value)));

    return Semantics(
      label: '调整预览面板宽度',
      value: '${width.round()} 像素',
      increasedValue: width < maxWidth
          ? '${clamp(width + 16).round()} 像素'
          : null,
      decreasedValue: width > _minWorkspaceWidth
          ? '${clamp(width - 16).round()} 像素'
          : null,
      onIncrease: width < maxWidth ? () => resize(width + 16) : null,
      onDecrease: width > _minWorkspaceWidth ? () => resize(width - 16) : null,
      child: Focus(
        focusNode: _workspaceResizeFocus,
        onKeyEvent: (_, event) {
          if (event is! KeyDownEvent && event is! KeyRepeatEvent) {
            return KeyEventResult.ignored;
          }
          if (_workspaceDragOrigin != null) {
            if (event.logicalKey != LogicalKeyboardKey.escape) {
              return KeyEventResult.ignored;
            }
            _cancelWorkspaceResize();
            return KeyEventResult.handled;
          }
          final next = switch (event.logicalKey) {
            LogicalKeyboardKey.arrowLeft => width + 16,
            LogicalKeyboardKey.arrowRight => width - 16,
            LogicalKeyboardKey.home => maxWidth,
            LogicalKeyboardKey.end => _minWorkspaceWidth,
            _ => null,
          };
          if (next == null) return KeyEventResult.ignored;
          resize(next);
          return KeyEventResult.handled;
        },
        child: MouseRegion(
          cursor: SystemMouseCursors.resizeColumn,
          onEnter: (_) => setState(() => _workspaceDividerHovered = true),
          onExit: (_) => setState(() => _workspaceDividerHovered = false),
          child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            onDoubleTap: () => unawaited(_saveWorkspaceWidth(null)),
            onHorizontalDragStart: (event) {
              _workspaceDragOrigin = (x: event.globalPosition.dx, width: width);
              _workspaceResizeFocus.requestFocus();
            },
            onHorizontalDragUpdate: (event) {
              if (_workspaceDragOrigin case final origin?) {
                setState(
                  () => _workspaceDragWidth = clamp(
                    origin.width + origin.x - event.globalPosition.dx,
                  ),
                );
              }
            },
            onHorizontalDragEnd: (_) {
              if (_workspaceDragWidth case final value?) {
                resize(value);
              } else {
                _cancelWorkspaceResize();
              }
            },
            onHorizontalDragCancel: _cancelWorkspaceResize,
            child: Stack(
              alignment: Alignment.center,
              children: <Widget>[
                Container(
                  width: _workspaceDragOrigin != null
                      ? 2
                      : _workspaceDividerHovered
                      ? 1.5
                      : 1,
                  color: _workspaceDragOrigin != null
                      ? kb.primary
                      : _workspaceDividerHovered
                      ? kb.primary.withValues(alpha: 0.55)
                      : kb.line,
                ),
                if (_workspaceDividerHovered || _workspaceDragOrigin != null)
                  Container(
                    width: 4,
                    height: 28,
                    decoration: BoxDecoration(
                      color: _workspaceDragOrigin != null
                          ? kb.primary
                          : kb.lineStrong,
                      borderRadius: BorderRadius.circular(999),
                    ),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  void _closeWorkspace({bool restoreComposer = false}) {
    setState(() {
      _workspaceOpen = false;
      if (_workspaceSelection case final selection?
          when selection.proposalId != null) {
        _workspaceSelection = (
          taskId: selection.taskId,
          tab: selection.tab,
          outputId: selection.outputId,
          filePath: selection.filePath,
          proposalId: null,
        );
      }
      _seenWorkspaceSignature = _workspaceSignature;
      _workspaceDragOrigin = null;
      _workspaceDragWidth = null;
    });
    if (restoreComposer) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted && !_workspaceOpen) composerFocus.requestFocus();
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
      (vm.snapshot != null || widget.onClose == null) &&
      _workflow == null &&
      !_preparingSend &&
      (!vm.busy || vm.canQueueSubmission) &&
      (!vm.hasUnresolvedSubmission || vm.canQueueSubmission) &&
      !_selectingArticleDocument &&
      !selectingFiles;

  bool get _canAttachContext => !_steerMode && _canRemoveContext;

  bool _acceptsPageReference(AgentPageReference page) =>
      _canAttachContext &&
      page.id.isNotEmpty &&
      page.origin == widget.api.origin &&
      page.account == widget.authenticatedScope?.call();

  void _dropPageReference(AgentPageReference page) {
    if (!_acceptsPageReference(page)) return;
    if (selectedDocuments.containsKey(page.id) ||
        _addContext('document', {'id': page.id, 'title': page.title})) {
      composerFocus.requestFocus();
    }
  }

  bool get _hasSteerAttachments =>
      selectedDocuments.isNotEmpty ||
      selectedCaptures.isNotEmpty ||
      selectedSkills.isNotEmpty ||
      uploads.entries.isNotEmpty ||
      _attachedExcerpt != null ||
      _workflow != null ||
      _scopedArticleDraft != null ||
      _targetRef != null;

  bool get _canChooseSendMode =>
      !_preparingSend &&
      !_selectingArticleDocument &&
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
      : _steerMode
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
    if (_workflow == null && !_steerMode && quick.trigger != null) {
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

  Future<void> _send() async {
    final composing = input.value.composing;
    final article = _scopedArticleDraft;
    if (_preparingSend ||
        _selectingArticleDocument ||
        (vm.busy && !vm.canQueueSubmission) ||
        selectingFiles ||
        uploads.hasUnfinished ||
        (input.text.trim().isEmpty &&
            article?.target == null &&
            !vm.hasPendingTaskSubmission) ||
        (composing.isValid && !composing.isCollapsed)) {
      return;
    }
    if (vm.hasPendingTaskSubmission && !vm.canQueueSubmission) {
      await vm.retryPendingSubmission();
      return;
    }
    if (_steerMode || vm.pendingSteer != null) {
      final target = vm.pendingSteer?.target ?? vm.steerableGoal;
      if (!_canSendSteer || target == null) return;
      final text = input.text.trim();
      if (text.length > agentGoalLimit) {
        _workflowNotice('引导内容最多 18000 个字符。');
        return;
      }
      final conversationId = vm.id;
      final account = widget.authenticatedScope?.call();
      final result = await vm.changeGoal(AgentGoalKind.steer, target, text);
      if (result == AgentGoalOutcome.acknowledged &&
          _matchesWorkspaceScope(conversationId, account) &&
          input.text.trim() == text) {
        input.clear();
        if (vm.steerableGoal == null) setState(() => _steerMode = false);
      }
      return;
    }
    final originalInput = input.text;
    final originalConversation = vm.id;
    final originalOwner = widget.authenticatedScope?.call();
    final documentDraft = article?.target;
    var text = originalInput.trim();
    if (text.isEmpty && documentDraft != null) {
      text = documentDraft.documentId == null
          ? '请根据所附产物起草一篇新文章。'
          : '请将所附产物整理后插入目标文章。';
    }
    final source = article?.source,
        excerpt = _attachedExcerpt,
        workflow = _workflow,
        targetRefEntry = _targetRef,
        docs = Map<String, String>.of(selectedDocuments),
        captures = Map<String, String>.of(selectedCaptures),
        skills = Map<String, String>.of(selectedSkills),
        assetIds = List<String>.of(uploads.assetIds),
        sentUploads = List<AgentInputUpload>.of(uploads.entries);
    if (text.isEmpty) return;
    if (widget.beforeSend case final beforeSend?) {
      setState(() => _preparingSend = true);
      try {
        if (!await beforeSend()) return;
      } finally {
        if (mounted) setState(() => _preparingSend = false);
      }
    }
    if (!mounted ||
        vm.id != originalConversation ||
        (widget.authenticatedScope != null &&
            widget.authenticatedScope?.call() != originalOwner)) {
      return;
    }
    if (vm.hasPendingModel && !vm.modelBusy) return;
    if (vm.modelBusy) {
      final conversation = vm.id;
      final owner = widget.authenticatedScope?.call();
      setState(() => _preparingSend = true);
      try {
        if (!await vm.waitForModel() ||
            !_matchesWorkspaceScope(conversation, owner)) {
          return;
        }
      } finally {
        if (mounted) setState(() => _preparingSend = false);
      }
    }

    final optimisticText = excerpt?.quoteWith(text) ?? text;
    final needsOptimisticStream =
        vm.snapshot == null ||
        (vm.snapshot!.tasks.isEmpty && vm.snapshot!.messages.isEmpty);
    if (needsOptimisticStream) {
      setState(() {
        _optimisticFirstMessageOwner = originalOwner;
        _optimisticFirstMessage = {
          'id': 'optimistic:${const Uuid().v4()}',
          'conversationId': vm.id ?? '__pending__',
          'role': 'user',
          'kind': 'user_input',
          'content': optimisticText,
          'createdAt': DateTime.now().toUtc().toIso8601String(),
          '_localPending': true,
          '_localQueued': false,
        };
      });
    }

    // Hero empty state: auto-create conversation on first send without losing draft!
    if (vm.id == null) {
      final preferredModel = _heroModelProfileId;
      setState(() => _preparingSend = true);
      try {
        Map<String, Object?>? initialSelection;
        if (preferredModel != null && preferredModel.isNotEmpty) {
          final profile = agentList(_heroCatalog?['items'])
              .where(
                (p) =>
                    p['id'] == preferredModel &&
                    p['enabled'] == true &&
                    p['archived'] != true,
              )
              .firstOrNull;
          if (profile == null || _heroCatalog?['revision'] == null) {
            setState(() {
              _optimisticFirstMessage = null;
              _optimisticFirstMessageOwner = null;
            });
            return;
          }
          initialSelection = {
            'source': 'personal',
            'profileId': profile['id'],
            'expectedModelVersion': profile['configurationVersionId'],
            'expectedRevision': profile['revision'],
            'catalogRevision': _heroCatalog!['revision'],
          };
        }
        await vm.create(initialModelSelection: initialSelection);
        if (!mounted || vm.id == null) {
          if (mounted) {
            setState(() {
              _optimisticFirstMessage = null;
              _optimisticFirstMessageOwner = null;
            });
          }
          return;
        }
        _draftOwner = widget.authenticatedScope?.call();
      } finally {
        if (mounted) setState(() => _preparingSend = false);
      }
      if (!mounted || vm.id == null) return;
    }

    final conversation = vm.id;
    final owner = widget.authenticatedScope?.call();
    var queued = false;
    setState(() => _preparingSend = true);
    final accepted = await vm.submit(
      optimisticText,
      documentId: workflow == null ? widget.documentId : null,
      captureId: workflow == null ? widget.captureId : null,
      workflow: workflow,
      targetRef: workflow == null ? targetRefEntry?.ref : null,
      documentDraft: documentDraft,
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
      documentIds: docs.keys.toList(),
      captureIds: captures.keys.toList(),
      skillIds: skills.keys.toList(),
      inputAssetIds: assetIds,
      onQueued: (operation) {
        queued = true;
        if (excerpt != null && conversation != null) {
          _operationExcerpts[(
                conversation: conversation,
                owner: owner,
                operation: operation,
              )] =
              excerpt;
        }
        if (mounted) setState(() => _preparingSend = false);
        if (!mounted || !_matchesWorkspaceScope(conversation, owner)) return;
        if (input.text == originalInput) input.clear();
        uploads.clear();
        setState(() {
          _optimisticFirstMessage = null;
          _optimisticFirstMessageOwner = null;
          if (identical(_attachedExcerpt, excerpt)) _attachedExcerpt = null;
          if (identical(_workflow, workflow)) _workflow = null;
          if (identical(_targetRef, targetRefEntry)) _targetRef = null;
          if (identical(_articleDraft, article)) _articleDraft = null;
          for (final e in docs.entries) {
            if (selectedDocuments[e.key] == e.value) {
              selectedDocuments.remove(e.key);
            }
          }
          for (final e in captures.entries) {
            if (selectedCaptures[e.key] == e.value) {
              selectedCaptures.remove(e.key);
            }
          }
          for (final e in skills.entries) {
            if (selectedSkills[e.key] == e.value) selectedSkills.remove(e.key);
          }
        });
        composerFocus.requestFocus();
      },
      onAcceptedTask: excerpt?.id == null
          ? null
          : (id) {
              if (_taskExcerpts.length >= 32) {
                _taskExcerpts.remove(_taskExcerpts.keys.first);
              }
              _taskExcerpts[id] = excerpt!;
            },
    );
    if (mounted && !queued) {
      setState(() {
        _preparingSend = false;
        _optimisticFirstMessage = null;
        _optimisticFirstMessageOwner = null;
      });
    }
    if (queued &&
        !accepted &&
        !vm.hasPendingTaskSubmission &&
        mounted &&
        _matchesWorkspaceScope(conversation, owner)) {
      final emptyInput = input.text.isEmpty;
      if (emptyInput) input.text = originalInput;
      uploads.restoreCompleted(sentUploads);
      setState(() {
        selectedDocuments.addAll(docs);
        selectedCaptures.addAll(captures);
        selectedSkills.addAll(skills);
        _attachedExcerpt ??= excerpt;
        _workflow ??= workflow;
        _targetRef ??= targetRefEntry;
        if (emptyInput && _workflow == null && _targetRef == null) {
          _articleDraft ??= article;
        }
      });
    }
  }

  bool _canSwitchConversation() {
    if (_creatingConversation ||
        _preparingSend ||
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

  void _rememberDraft() {
    final id = vm.id;
    final owner = widget.authenticatedScope?.call();
    if (id == null ||
        (widget.authenticatedScope != null &&
            (owner == null || owner != _draftOwner))) {
      return;
    }
    memoryDrafts[(owner: owner, conversation: id)] = (
      input.value,
      Map.of(selectedDocuments),
      Map.of(selectedCaptures),
      Map.of(selectedSkills),
      _attachedExcerpt,
      _workflow,
      _steerMode,
      _targetRef,
      _scopedArticleDraft,
    );
  }

  void _restoreDraft(String id) {
    final owner = widget.authenticatedScope?.call();
    _draftOwner = owner;
    final draft = memoryDrafts[(owner: owner, conversation: id)];
    final pending = vm.pendingSteer;
    _steerMode = pending != null || draft?.$7 == true;
    input.value = pending == null
        ? draft?.$1.copyWith(composing: TextRange.empty) ??
              const TextEditingValue()
        : TextEditingValue(
            text: pending.instruction,
            selection: TextSelection.collapsed(
              offset: pending.instruction.length,
            ),
          );
    selectedDocuments
      ..clear()
      ..addAll(draft?.$2 ?? {});
    selectedCaptures
      ..clear()
      ..addAll(draft?.$3 ?? {});
    selectedSkills
      ..clear()
      ..addAll(draft?.$4 ?? {});
    _attachedExcerpt = draft?.$5;
    _workflow = draft?.$6;
    _targetRef = draft?.$8;
    _articleDraft = draft?.$9;
    setState(() {});
  }

  Future<bool> _switchConversation(String id) async {
    if (id == vm.id) return true;
    if (!_canSwitchConversation()) return false;
    _rememberDraft();
    setState(() {
      _loadingConversationId = id;
      _optimisticFirstMessage = null;
      _optimisticFirstMessageOwner = null;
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
      if (!mounted || vm.id != id) return false;
      _restoreDraft(id);
      return true;
    } finally {
      if (mounted && _loadingConversationId == id) {
        setState(() => _loadingConversationId = null);
      }
    }
  }

  void _selectConversation(String id) {
    _switchConversation(id);
  }

  Future<void> _createConversation() async {
    if (!_canSwitchConversation()) return;
    final old = vm.id;
    _rememberDraft();
    _optimisticFirstMessage = null;
    _optimisticFirstMessageOwner = null;
    final beforeValue = input.value;
    _creatingConversation = true;
    try {
      await vm.create();
      if (mounted && vm.id != null && vm.id != old) {
        final typedDuringCreate = input.value != beforeValue;
        final keepHeroDraft = old == null && input.text.isNotEmpty;
        if (typedDuringCreate || keepHeroDraft) {
          _draftOwner = widget.authenticatedScope?.call();
          _steerMode = false;
          setState(() {});
        } else {
          _restoreDraft(vm.id!);
        }
        _applyPendingExcerpt();
        _applyPendingWorkflow();
      }
    } finally {
      _creatingConversation = false;
    }
  }

  Future<void> _pickFiles() async {
    if (!_canAttachContext) return;
    setState(() => selectingFiles = true);
    try {
      final files = await openFiles();
      if (mounted) await _readFiles(files, vm.id);
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text('无法选择文件：$e')));
      }
    } finally {
      if (mounted) setState(() => selectingFiles = false);
    }
  }

  Future<void> _receiveFiles(List<DropItem> files) async {
    if (!_canAttachContext) return;
    final conversationId = vm.id;
    setState(() => selectingFiles = true);
    try {
      await _readFiles(files, conversationId);
    } finally {
      if (mounted) setState(() => selectingFiles = false);
    }
  }

  Future<void> _readFiles(List<XFile> files, String? conversationId) async {
    for (final file in files) {
      if (!mounted ||
          (vm.busy && !vm.canQueueSubmission) ||
          (vm.hasUnresolvedSubmission && !vm.canQueueSubmission) ||
          vm.id != conversationId) {
        return;
      }
      if (uploads.entries.length >= 5) {
        ScaffoldMessenger.of(context)
            .showSnackBar(const SnackBar(content: Text('单次任务最多附加 5 个本地文件。')));
        break;
      }
      if (file is DropItemDirectory) {
        ScaffoldMessenger.of(context)
            .showSnackBar(const SnackBar(content: Text('请选择文件，暂不支持文件夹。')));
        continue;
      }
      final bookmark = file is DropItem ? file.extraAppleBookmark : null;
      var accessed = false;
      try {
        if (bookmark != null && bookmark.isNotEmpty) {
          accessed = await DesktopDrop.instance
              .startAccessingSecurityScopedResource(bookmark: bookmark);
          if (!accessed) throw StateError('无法获得文件访问权限');
        }
        final length = await file.length();
        if (length == 0 || length > 6 * 1024 * 1024) {
          throw ArgumentError('文件为空或超过 6 MiB');
        }
        final bytes = await file.readAsBytes();
        if (!mounted ||
            vm.busy ||
            vm.hasUnresolvedSubmission ||
            vm.id != conversationId) {
          return;
        }
        final id = uploads.add(
          file.name,
          lookupMimeType(file.name, headerBytes: bytes) ??
              'application/octet-stream',
          bytes,
        );
        uploads.start(id);
      } catch (e) {
        if (mounted) {
          ScaffoldMessenger.of(context)
              .showSnackBar(SnackBar(content: Text('无法读取「${file.name}」：$e')));
        }
      } finally {
        if (accessed && bookmark != null) {
          await DesktopDrop.instance.stopAccessingSecurityScopedResource(
            bookmark: bookmark,
          );
        }
      }
    }
  }

  Future<void> _pasteImage() async {
    if (!_canAttachContext) return;
    if (uploads.entries.length >= 5) {
      ScaffoldMessenger.of(context)
          .showSnackBar(const SnackBar(content: Text('单次任务最多附加 5 个本地文件。')));
      return;
    }
    final conversationId = vm.id;
    setState(() => selectingFiles = true);
    try {
      final bytes = await readClipboardImage();
      if (!mounted || vm.id != conversationId) return;
      if (bytes == null) {
        ScaffoldMessenger.of(context)
            .showSnackBar(const SnackBar(content: Text('剪贴板中没有图片。')));
        return;
      }
      final id = uploads.add('剪贴板图片.png', 'image/png', bytes);
      uploads.start(id);
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text('无法粘贴图片：$e')));
      }
    } finally {
      if (mounted) setState(() => selectingFiles = false);
    }
  }

  Future<Map<String, dynamic>?> _chooseContext(String type, {String? title}) =>
      showDialog<Map<String, dynamic>>(
        context: context,
        builder: (_) => _ContextPicker(
          api: widget.api,
          type: type,
          skillCache: skillCache,
          title: title,
        ),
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
        ? selectedDocuments
        : type == 'capture'
        ? selectedCaptures
        : selectedSkills;
    final count =
        selectedDocuments.length +
        selectedCaptures.length +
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

  String? _blocker(Map<String, dynamic> task) =>
      task['blocker'] is String && (task['blocker'] as String).trim().isNotEmpty
      ? (task['blocker'] as String).trim()
      : null;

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
    final blocker = _blocker(task);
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
          onPressed: _loadingCaptureSource
              ? null
              : () => _organizeCapture(capture, restart: task),
          child: const Text('重新读取并生成'),
        ),
        if (blocker != 'proposal_rejected')
          ShadButton.ghost(
            size: ShadButtonSize.sm,
            onPressed: _loadingCaptureSource
                ? null
                : () => _organizeCapture(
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

  Widget _answerActions(String taskId, String markdown) {
    final kb = context.kb;
    return Wrap(
      spacing: 4,
      runSpacing: 4,
      children: <Widget>[
        ShadButton.ghost(
          size: ShadButtonSize.sm,
          leading: Icon(LucideIcons.copy, size: 13, color: kb.fgMuted),
          onPressed: () async {
            var message = '已复制回答。';
            try {
              await Clipboard.setData(ClipboardData(text: markdown));
            } on PlatformException {
              message = '无法复制回答。';
            }
            if (mounted) {
              ScaffoldMessenger.of(context)
                  .showSnackBar(SnackBar(content: Text(message)));
            }
          },
          child: const Text('复制回答'),
        ),
        for (final (mode, label) in const [
          (AgentInsertMode.cursor, '插入光标'),
          (AgentInsertMode.append, '追加文末'),
          (AgentInsertMode.replace, '替换选区'),
        ])
          if (widget.onInsertAnswer != null &&
              (mode != AgentInsertMode.replace ||
                  _taskExcerpts.containsKey(taskId)))
            ShadButton.ghost(
              size: ShadButtonSize.sm,
              onPressed: _insertingAnswer
                  ? null
                  : () => _insertAnswer(taskId, markdown, mode),
              child: Text(label),
            ),
        if (widget.onOpenDocument != null)
          ShadButton.ghost(
            size: ShadButtonSize.sm,
            leading: Icon(
              _createdAnswerPages.containsKey(taskId)
                  ? LucideIcons.externalLink
                  : LucideIcons.filePlus2,
              size: 13,
              color: kb.fgMuted,
            ),
            onPressed: _insertingAnswer
                ? null
                : () => _createPageFromAnswer(taskId, markdown),
            child: Text(
              _createdAnswerPages.containsKey(taskId) ? '打开新页' : '存为新页',
            ),
          ),
      ],
    );
  }

  Future<void> _insertAnswer(
    String taskId,
    String markdown,
    AgentInsertMode mode,
  ) async {
    final insert = widget.onInsertAnswer;
    if (insert == null || _insertingAnswer) return;
    setState(() => _insertingAnswer = true);
    try {
      final result = await insert(markdown, mode, _taskExcerpts[taskId]);
      if (!mounted) return;
      if (mode == AgentInsertMode.replace &&
          (result == AgentInsertResult.staleSelection ||
              result == AgentInsertResult.inserted)) {
        _taskExcerpts.remove(taskId);
      }
      final message = switch (result) {
        AgentInsertResult.inserted => '已插入正文。',
        AgentInsertResult.staleSelection => '原选区已更改或失效。可将回答插入光标或追加文末。',
        AgentInsertResult.unavailable => '请等待当前正文编辑或附件操作完成。',
        AgentInsertResult.invalid => '无法将这段回答插入正文。',
        AgentInsertResult.unknown => '未收到插入确认，请先检查正文。',
      };
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(message)));
    } finally {
      if (mounted) setState(() => _insertingAnswer = false);
    }
  }

  Future<void> _createPageFromAnswer(String taskId, String markdown) async {
    final open = widget.onOpenDocument;
    if (open == null || _insertingAnswer) return;
    if (_createdAnswerPages[taskId] case final pageId?) {
      open(pageId);
      return;
    }
    setState(() => _insertingAnswer = true);
    try {
      if (widget.beforeSend case final save?) {
        if (!await save() || !mounted) return;
      }
      var body = _pendingAnswerPages[taskId];
      if (body == null) {
        final preview = agentMap(
          await widget.api.post(
            '/api/v1/documents/markdown/preview',
            data: {'markdown': markdown.trim()},
          ),
        );
        if (!mounted) return;
        final content = preview['content'];
        if (content is! Map) throw const FormatException('无法转换回答的正文');
        final heading = RegExp(
          r'^\s*#{1,6}\s+(.+)$',
          multiLine: true,
        ).firstMatch(markdown)?.group(1);
        final firstLine =
            heading ?? markdown.trimLeft().split(RegExp(r'\r?\n')).first;
        final title = firstLine
            .replaceFirst(RegExp(r'^[-*+>\s]+'), '')
            .replaceAll(RegExp(r'[`*_~\[\]]'), '')
            .trim();
        body = {
          'operationId': const Uuid().v4(),
          'title': title.isEmpty
              ? 'AI 生成页面'
              : String.fromCharCodes(title.runes.take(48)),
          'content': content,
        };
        _pendingAnswerPages[taskId] = body;
      }
      final created = agentMap(
        await widget.api.post('/api/v1/documents', data: body),
      );
      if (!mounted) return;
      final id = created['id'];
      if (id is! String || id.isEmpty) {
        throw const FormatException('创建确认缺少新页标识');
      }
      _pendingAnswerPages.remove(taskId);
      _createdAnswerPages[taskId] = id;
      open(id);
    } catch (_) {
      if (mounted) {
        final message = _pendingAnswerPages.containsKey(taskId)
            ? '新页创建未确认，可再次点击存为新页以重试。'
            : '无法从回答创建页面，请重试。';
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(message)));
      }
    } finally {
      if (mounted) setState(() => _insertingAnswer = false);
    }
  }

  bool get _canUseWorkspaceOutput =>
      _workflow == null &&
      !_preparingSend &&
      !_selectingArticleDocument &&
      !vm.busy &&
      !vm.hasUnresolvedSubmission &&
      !selectingFiles;

  Future<void> _openTaskWorkspace(
    String taskId, {
    String? outputId,
    String? filePath,
    String? proposalId,
  }) async {
    final conversationId = vm.id;
    if (conversationId == null) return;
    final account = widget.authenticatedScope?.call();
    final task = vm.snapshot?.tasks
        .where((item) => item['id'] == taskId)
        .firstOrNull;
    if (task == null) return;
    var activeTab = AgentWorkspaceTab.outputs;
    var preferredOutput = outputId;
    final previous = _workspaceSelection;
    final sameTask = previous?.taskId == taskId;
    if (filePath != null) {
      final output = findWorkspaceFile(
        agentList(task['workspaceOutputs']).where(isWorkspaceDeliverable),
        filePath,
      );
      if (output?['id'] case final String matched) {
        preferredOutput = matched;
      } else {
        activeTab = AgentWorkspaceTab.files;
      }
    }
    var selection = (
      taskId: taskId,
      tab: activeTab,
      outputId: preferredOutput ?? (sameTask ? previous?.outputId : null),
      filePath: filePath ?? (sameTask ? previous?.filePath : null),
      proposalId: proposalId,
    );
    if (widget.onClose == null) {
      setState(() {
        _workspaceSelection = selection;
        _workspaceAccount = account;
        _workspaceOpen = true;
      });
      return;
    }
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
          buildProposalReview: (proposal, close) => _buildProposalReview(
            proposal,
            close,
            conversationId: conversationId,
            account: account,
            embedded: true,
            closeForAdjustment: () => Navigator.pop(context),
          ),
          onOpenDocument: widget.onOpenDocument,
          allowArticleActions: _canUseWorkspaceOutput,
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
      vm.id == conversationId &&
      (widget.authenticatedScope == null ||
          (account != null && widget.authenticatedScope?.call() == account));

  _WorkspaceArticleDraft? get _scopedArticleDraft {
    final draft = _articleDraft;
    if (draft == null ||
        !_matchesWorkspaceScope(draft.conversation, draft.owner)) {
      return null;
    }
    return draft;
  }

  void _removeArticleTarget() {
    final draft = _scopedArticleDraft;
    if (draft == null) return;
    setState(() {
      _articleDraft = (
        source: draft.source,
        target: null,
        documentTitle: null,
        conversation: draft.conversation,
        owner: draft.owner,
      );
    });
  }

  Future<bool> _stageWorkspaceArticle(
    AgentWorkspaceArticleRequest request,
    String? conversation,
    Object? owner,
  ) async {
    if (conversation == null || !_matchesWorkspaceScope(conversation, owner)) {
      return false;
    }
    if (!_canUseWorkspaceOutput) {
      _workflowNotice('请先完成当前输入或发送，再将产物用于文章。');
      return false;
    }
    if (_targetRef != null) {
      _workflowNotice('请先移除修改目标，再将产物用于文章。');
      return false;
    }
    var target = const AgentDocumentDraft.create();
    String? title;
    if (request.action == AgentWorkspaceArticleAction.insert) {
      final document = await _chooseArticleDocument(conversation, owner);
      if (document == null || !_matchesWorkspaceScope(conversation, owner)) {
        return false;
      }
      target = AgentDocumentDraft.insert(document.id, document.revision);
      title = document.title;
    }
    setState(() {
      _steerMode = false;
      _articleDraft = (
        source: request.source,
        target: target,
        documentTitle: title,
        conversation: conversation,
        owner: owner,
      );
    });
    composerFocus.requestFocus();
    return true;
  }

  Future<({String id, String title, int revision})?> _chooseArticleDocument(
    String conversation,
    Object? owner,
  ) async {
    bool current() => _matchesWorkspaceScope(conversation, owner);
    setState(() => _selectingArticleDocument = true);
    try {
      final chosen = await _chooseContext('document', title: '选择目标文章');
      final id = chosen?['id'];
      if (id is! String || id.isEmpty || !current()) return null;
      final save = widget.beforeSend;
      if (id == widget.documentId && save != null) {
        if (!await save() || !current()) return null;
      }
      final detail = agentMap(
        await widget.api.get('/api/v1/documents/${Uri.encodeComponent(id)}'),
      );
      if (!current()) return null;
      if (detail
          case {
            'id': final String actualId,
            'title': final String title,
            'revision': final int revision,
          }
          when actualId == id && revision > 0) {
        return (
          id: id,
          title: title.trim().isEmpty ? '未命名' : title,
          revision: revision,
        );
      }
      _workflowNotice('未能读取目标文章的当前版本，请重新选择。');
    } catch (error) {
      if (current()) _workflowNotice('无法读取目标文章：$error');
    } finally {
      if (mounted) setState(() => _selectingArticleDocument = false);
    }
    return null;
  }

  bool _appendComposerInstruction(
    String prompt, {
    required String busyMessage,
    required String tooLongMessage,
  }) {
    final value = input.value;
    if (!_canUseWorkspaceOutput ||
        (value.composing.isValid && !value.composing.isCollapsed)) {
      _workflowNotice(busyMessage);
      return false;
    }
    final text = value.text.isEmpty ? prompt : '${value.text}\n\n$prompt';
    if ((_attachedExcerpt?.quoteWith(text) ?? text).trim().length > 18000) {
      _workflowNotice(tooLongMessage);
      return false;
    }
    input.value = TextEditingValue(
      text: text,
      selection: TextSelection.collapsed(offset: text.length),
    );
    composerFocus.requestFocus();
    return true;
  }

  Widget _buildTaskCard(Map<String, dynamic> task) {
    final taskId = '${task['id']}';
    final completed = _completedAnswer(task);
    return AgentTaskCard(
      api: widget.api,
      controller: vm,
      task: task,
      canEditQueuedGoal: vm.canEditGoal(task) || vm.pendingEdit(taskId) != null,
      canChooseSendMode: _canChooseSendMode,
      standaloneMode: widget.onClose == null,
      workflowProgress: _workflowProgress(task),
      workflowRecovery: _workflowRecovery(task),
      completedAnswerActions: completed == null
          ? null
          : _answerActions(taskId, completed),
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
      onModifyOutput: _canUseWorkspaceOutput
          ? (output) => _selectOutputAsTargetRef(task, output)
          : null,
    );
  }

  String? _completedAnswer(Map<String, dynamic> task) {
    final status = task['status'];
    final deliveries = agentList(task['deliveries']);
    final hasDeliveredAnswer = deliveries.any(
      (item) => item['kind'] == 'answer' && item['status'] == 'delivered',
    );
    if (status != 'completed' && !hasDeliveredAnswer) return null;
    final answer = task['answer'];
    return answer is String && answer.trim().isNotEmpty ? answer : null;
  }

  void _selectTargetRef(
    Map<String, dynamic> ref,
    String title,
    String? versionLabel,
  ) {
    if (!_canUseWorkspaceOutput) {
      _workflowNotice('请先完成当前输入或发送，再选择修改目标。');
      return;
    }
    if (_scopedArticleDraft?.target != null) {
      _workflowNotice('请先移除文章目标，再选择修改目标。');
      return;
    }
    setState(() {
      _steerMode = false;
      _workflow = null;
      _targetRef = (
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

  String _resolveMaterialSourceTaskId(
    String fallbackTaskId,
    Map<String, dynamic> material,
  ) {
    final direct = material['sourceTaskId'];
    if (direct is String && direct.isNotEmpty) return direct;
    final materialId = material['id'];
    if (materialId is String) {
      for (final summary
          in vm.snapshot?.visibleRefs ?? const <Map<String, dynamic>>[]) {
        final ref = agentMap(summary['ref']);
        if (ref['refType'] == 'material' &&
            ref['materialId'] == materialId &&
            ref['sourceTaskId'] is String &&
            (ref['sourceTaskId'] as String).isNotEmpty) {
          return ref['sourceTaskId'] as String;
        }
      }
    }
    return fallbackTaskId;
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
    final sourceTaskId = _resolveMaterialSourceTaskId(taskId, material);
    return showAgentMaterial(
      context,
      repository: AgentWorkspaceRepository(widget.api),
      taskId: sourceTaskId,
      material: material,
      isScopeCurrent: () => _matchesWorkspaceScope(conversation, account),
      onOpenDocument: widget.onOpenDocument,
    );
  }

  Future<void> _showProposal(Map<String, dynamic> proposal) async {
    final id = proposal['id'];
    final conversationId = vm.id;
    final account = widget.authenticatedScope?.call();
    if (id is! String || !_matchesWorkspaceScope(conversationId, account)) {
      return;
    }
    final owner = vm.snapshot?.tasks
        .where(
          (task) => agentList(task['proposals']).any(
            (item) =>
                item['id'] == id &&
                (item['kind'] == 'document_edit' ||
                    item['kind'] == 'document_create'),
          ),
        )
        .firstOrNull;
    if (owner?['id'] case final String taskId) {
      await _openTaskWorkspace(taskId, proposalId: id);
      return;
    }
    try {
      final detail = await vm.proposal(id);
      if (!mounted || !_matchesWorkspaceScope(conversationId, account)) return;
      final current = agentMap(detail['proposal']);
      if (current['id'] != id) throw StateError('提案已变更');
      if (current['kind'] == 'user_input') {
        await showKbDialog<void>(
          context: context,
          builder: (context) => ensureAgentShadTheme(
            context,
            child: AlertDialog(
              scrollable: true,
              content: SizedBox(
                width: 600,
                child: AgentUserInputCard(
                  controller: vm,
                  proposal: current,
                  initialDetail: detail,
                ),
              ),
              actions: <Widget>[
                ShadButton.ghost(
                  onPressed: () => Navigator.pop(context),
                  child: const Text('关闭'),
                ),
              ],
            ),
          ),
        );
        return;
      }
      await showKbDialog<void>(
        context: context,
        builder: (context) {
          final viewport = MediaQuery.sizeOf(context);
          return Dialog(
            child: ConstrainedBox(
              constraints: BoxConstraints(
                maxWidth: (viewport.width - 48).clamp(360.0, 680.0),
                maxHeight: (viewport.height * 0.86).clamp(400.0, 680.0),
              ),
              child: _buildProposalReview(
                current,
                () => Navigator.pop(context),
                conversationId: conversationId,
                account: account,
                initial: detail,
              ),
            ),
          );
        },
      );
    } catch (e) {
      if (mounted) {
        showKbToast(context, '无法加载提案：$e', tone: KbStatusTone.danger);
      }
    }
  }

  Widget _buildProposalReview(
    Map<String, dynamic> proposal,
    VoidCallback close, {
    required String? conversationId,
    required Object? account,
    Map<String, dynamic>? initial,
    bool embedded = false,
    VoidCallback? closeForAdjustment,
  }) {
    Map<String, dynamic>? owner() => vm.snapshot?.tasks
        .where(
          (task) =>
              task['id'] == proposal['taskId'] &&
              task['goalRevision'] == proposal['goalRevision'],
        )
        .firstOrNull;
    bool current() => _matchesWorkspaceScope(conversationId, account);
    final task = owner();
    final workflow = agentMap(task?['workflow']);
    final blockId = workflow['blockId'];
    return AgentProposalReview(
      controller: vm,
      proposal: proposal,
      initialDetail: initial,
      isScopeCurrent: current,
      beforeDocumentWrite: widget.beforeDocumentWrite,
      onOpenDocument: widget.onOpenDocument,
      onBusinessApplied: widget.onBusinessApplied,
      onClose: close,
      embedded: embedded,
      diagramBlockId:
          workflow['type'] == 'replace_article_diagram' && blockId is String
          ? blockId
          : null,
      onAdjust: task != null && task['workflow'] == null
          ? () {
              final latest = owner();
              if (!current() || latest == null || latest['workflow'] != null) {
                return;
              }
              if (!_appendComposerInstruction(
                '请调整：',
                busyMessage: '请先完成当前输入或发送，再调整要求。',
                tooLongMessage: '调整要求会超过 18,000 字符上限，请缩短草稿。原稿已保留。',
              )) {
                return;
              }
              (closeForAdjustment ?? close)();
              WidgetsBinding.instance.addPostFrameCallback((_) {
                if (current()) composerFocus.requestFocus();
              });
            }
          : null,
    );
  }
}

class _CaptureSourceDialog extends StatefulWidget {
  const _CaptureSourceDialog({required this.initialText});
  final String initialText;

  @override
  State<_CaptureSourceDialog> createState() => _CaptureSourceDialogState();
}

class _CaptureSourceDialogState extends State<_CaptureSourceDialog> {
  late final controller = TextEditingController(text: widget.initialText);

  @override
  void dispose() {
    controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return ensureAgentShadTheme(
      context,
      child: AlertDialog(
        title: const Text('补充正文'),
        content: SizedBox(
          width: 520,
          child: TextField(
            controller: controller,
            autofocus: true,
            minLines: 5,
            maxLines: 12,
            maxLength: 20000,
            decoration: const InputDecoration(labelText: '补充正文'),
            onChanged: (_) => setState(() {}),
          ),
        ),
        actions: <Widget>[
          ShadButton.ghost(
            onPressed: () => Navigator.pop(context),
            child: const Text('取消'),
          ),
          ShadButton(
            onPressed:
                controller.text.trim().isEmpty ||
                    controller.text.runes.length > 20000
                ? null
                : () => Navigator.pop(context, controller.text.trim()),
            child: const Text('用这段正文生成'),
          ),
        ],
      ),
    );
  }
}

class _ContextPicker extends StatefulWidget {
  const _ContextPicker({
    required this.api,
    required this.type,
    required this.skillCache,
    this.title,
  });
  final ApiClient api;
  final String type;
  final AgentSkillCache skillCache;
  final String? title;

  @override
  State<_ContextPicker> createState() => _ContextPickerState();
}

class _ContextPickerState extends State<_ContextPicker> {
  final query = TextEditingController();
  List<Map<String, dynamic>> items = [];
  String? cursor, error;
  bool loading = false;
  int generation = 0;

  @override
  void initState() {
    super.initState();
    if (widget.type != 'document') _search();
  }

  @override
  void dispose() {
    generation++;
    query.dispose();
    super.dispose();
  }

  Future<void> _search({bool more = false}) async {
    final value = query.text.trim();
    if (widget.type == 'document' && value.isEmpty) {
      setState(() {
        items = [];
        error = null;
      });
      return;
    }
    final request = ++generation;
    setState(() {
      loading = true;
      error = null;
    });
    try {
      final result = switch (widget.type) {
        'document' => await widget.api.get(
          '/api/v1/agent/context-documents',
          query: {'q': value},
        ),
        'capture' => await widget.api.get(
          '/api/v1/captures',
          query: {
            'view': 'all',
            'limit': 24,
            if (value.isNotEmpty) 'q': value,
            if (more && cursor != null) 'cursor': cursor,
          },
        ),
        _ => (await widget.skillCache.list()).where((item) {
          final q = value.toLowerCase();
          return q.isEmpty ||
              '${item['name'] ?? ''}'.toLowerCase().contains(q) ||
              '${item['description'] ?? ''}'.toLowerCase().contains(q);
        }).toList(),
      };
      if (!mounted || request != generation) return;
      final page = agentMap(result);
      final found = widget.type == 'capture'
          ? agentList(page['items'])
          : agentList(result);
      setState(() {
        items = more ? [...items, ...found] : found;
        cursor = widget.type == 'capture'
            ? page['nextCursor'] as String?
            : null;
        loading = false;
      });
    } catch (e) {
      if (mounted && request == generation) {
        setState(() {
          error = '$e';
          loading = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final isSkill = widget.type == 'skill';
    final builtinSkills = isSkill
        ? items.where((item) => item['builtin'] == true).toList()
        : const <Map<String, dynamic>>[];
    final personalSkills = isSkill
        ? items.where((item) => item['builtin'] != true).toList()
        : const <Map<String, dynamic>>[];

    Widget row(Map<String, dynamic> item) {
      final title =
          '${item['title'] ?? item['displayTitle'] ?? item['name'] ?? '未命名'}';
      final desc = '${item['snippet'] ?? item['description'] ?? ''}'.trim();
      final tempEnable = isSkill && item['enabled'] == false;
      return InkWell(
        borderRadius: kb.borderRadiusMenuItem,
        onTap: () => Navigator.pop(context, item),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
          child: Row(
            children: <Widget>[
              Icon(
                isSkill
                    ? LucideIcons.sparkles
                    : widget.type == 'capture'
                    ? LucideIcons.inbox
                    : LucideIcons.fileText,
                size: 15,
                color: isSkill ? kb.primary : kb.fgMuted,
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      title,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: kb.uiTextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w500,
                        color: kb.fg,
                      ),
                    ),
                    if (desc.isNotEmpty)
                      Text(
                        desc,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: kb.uiTextStyle(fontSize: 12, color: kb.fgMuted),
                      ),
                  ],
                ),
              ),
              if (tempEnable) ...<Widget>[
                const SizedBox(width: 8),
                const KbStatusPill(label: '本次临时启用', tone: KbStatusTone.warning),
              ],
            ],
          ),
        ),
      );
    }

    final viewport = MediaQuery.sizeOf(context);
    return ensureAgentShadTheme(
      context,
      child: AlertDialog(
        title: Text(
          widget.title ??
              switch (widget.type) {
                'document' => '添加页面',
                'capture' => '添加收集卡片',
                _ => '使用技能',
              },
        ),
        content: SizedBox(
          width: (viewport.width - 48).clamp(320.0, 480.0),
          height: (viewport.height * 0.72).clamp(280.0, 420.0),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              TextField(
                controller: query,
                autofocus: true,
                onSubmitted: (_) => _search(),
                decoration: InputDecoration(
                  hintText: widget.type == 'document' ? '搜索页面标题或内容' : '搜索',
                  prefixIcon: Icon(
                    LucideIcons.search,
                    size: 15,
                    color: kb.fgFaint,
                  ),
                  suffixIcon: IconButton(
                    tooltip: '搜索',
                    icon: Icon(
                      LucideIcons.cornerDownLeft,
                      size: 15,
                      color: kb.fgMuted,
                    ),
                    onPressed: _search,
                  ),
                ),
              ),
              const SizedBox(height: 10),
              if (loading) const AgentLoadingPlaceholder(lines: 3),
              if (error != null)
                AgentStatusBanner(
                  message: error!,
                  tone: KbStatusTone.danger,
                  margin: const EdgeInsets.only(bottom: 8),
                ),
              Expanded(
                child: ListView(
                  children: <Widget>[
                    if (isSkill) ...<Widget>[
                      if (builtinSkills.isNotEmpty) ...<Widget>[
                        _sectionLabel(kb, '内置技能'),
                        for (final item in builtinSkills) row(item),
                      ],
                      if (personalSkills.isNotEmpty) ...<Widget>[
                        _sectionLabel(kb, '我的技能'),
                        for (final item in personalSkills) row(item),
                      ],
                    ] else
                      for (final item in items) row(item),
                    if (cursor != null)
                      Center(
                        child: ShadButton.ghost(
                          size: ShadButtonSize.sm,
                          onPressed: loading ? null : () => _search(more: true),
                          child: const Text('加载更多'),
                        ),
                      ),
                    if (items.isEmpty && !loading && error == null)
                      KbEmptyState(
                        icon: LucideIcons.search,
                        title: widget.type == 'document' && query.text.isEmpty
                            ? '输入关键词搜索页面'
                            : '没有找到结果',
                      ),
                  ],
                ),
              ),
            ],
          ),
        ),
        actions: <Widget>[
          ShadButton.ghost(
            onPressed: () => Navigator.pop(context),
            child: const Text('关闭'),
          ),
        ],
      ),
    );
  }

  Widget _sectionLabel(KbTokens kb, String label) => Padding(
    padding: const EdgeInsets.fromLTRB(10, 8, 10, 4),
    child: Text(
      label,
      style: kb.uiTextStyle(
        fontSize: 11.5,
        fontWeight: FontWeight.w600,
        color: kb.fgMuted,
      ),
    ),
  );
}

class _ModelPickerOption extends StatefulWidget {
  const _ModelPickerOption({
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  State<_ModelPickerOption> createState() => _ModelPickerOptionState();
}

class _ModelPickerOptionState extends State<_ModelPickerOption> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final bg = widget.selected
        ? kb.tint
        : _hovered
        ? kb.hover
        : Colors.transparent;

    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: widget.onTap,
        child: Container(
          constraints: const BoxConstraints(minHeight: 30),
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 5),
          decoration: BoxDecoration(
            color: bg,
            borderRadius: kb.borderRadiusMenuItem,
          ),
          child: Row(
            children: <Widget>[
              SizedBox(
                width: 18,
                child: widget.selected
                    ? Icon(LucideIcons.check, size: 14, color: kb.primary)
                    : null,
              ),
              Expanded(
                child: Text(
                  widget.label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: kb.uiTextStyle(
                    fontSize: 13,
                    fontWeight: widget.selected
                        ? FontWeight.w600
                        : FontWeight.w400,
                    color: widget.selected ? kb.tintFg : kb.fg,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _TopbarCanvasTogglePill extends StatefulWidget {
  const _TopbarCanvasTogglePill({
    super.key,
    required this.icon,
    required this.label,
    required this.tooltip,
    required this.open,
    required this.emphasize,
    required this.onTap,
  });

  final IconData icon;
  final String label;
  final String tooltip;
  final bool open;
  final bool emphasize;
  final VoidCallback onTap;

  @override
  State<_TopbarCanvasTogglePill> createState() =>
      _TopbarCanvasTogglePillState();
}

class _TopbarCanvasTogglePillState extends State<_TopbarCanvasTogglePill> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final active = widget.open || widget.emphasize;
    final bg = widget.open
        ? kb.tint
        : widget.emphasize
        ? kb.tint.withValues(alpha: _hovered ? 0.95 : 0.72)
        : _hovered
        ? kb.hover
        : kb.surface;
    final borderColor = active
        ? kb.primary.withValues(alpha: widget.open ? 0.42 : 0.3)
        : _hovered
        ? kb.lineStrong
        : kb.line;
    final iconColor = active ? kb.primary : kb.fgMuted;
    final textColor = active ? kb.tintFg : kb.fg;

    return Tooltip(
      message: widget.tooltip,
      child: Semantics(
        button: true,
        selected: widget.open,
        label: widget.tooltip,
        child: MouseRegion(
          cursor: SystemMouseCursors.click,
          onEnter: (_) => setState(() => _hovered = true),
          onExit: (_) => setState(() => _hovered = false),
          child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTap: widget.onTap,
            child: AnimatedContainer(
              duration: KbMotion.fastOf(context),
              curve: KbMotion.curve,
              height: 28,
              padding: const EdgeInsets.symmetric(horizontal: 10),
              decoration: BoxDecoration(
                color: bg,
                borderRadius: BorderRadius.circular(999),
                border: Border.all(color: borderColor),
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  if (widget.emphasize && !widget.open) ...<Widget>[
                    KbBreathingDot(color: kb.primary, size: 6),
                    const SizedBox(width: 6),
                  ] else ...<Widget>[
                    Icon(widget.icon, size: 13.5, color: iconColor),
                    const SizedBox(width: 5),
                  ],
                  Text(
                    widget.label,
                    style: kb.uiTextStyle(
                      fontSize: 12,
                      fontWeight: active ? FontWeight.w600 : FontWeight.w500,
                      color: textColor,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _CompanionConversationTrigger extends StatefulWidget {
  const _CompanionConversationTrigger({
    super.key,
    required this.title,
    required this.onTap,
  });

  final String title;
  final VoidCallback onTap;

  @override
  State<_CompanionConversationTrigger> createState() =>
      _CompanionConversationTriggerState();
}

class _CompanionConversationTriggerState
    extends State<_CompanionConversationTrigger> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Tooltip(
      message: '切换会话',
      child: MouseRegion(
        cursor: SystemMouseCursors.click,
        onEnter: (_) => setState(() => _hovered = true),
        onExit: (_) => setState(() => _hovered = false),
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: widget.onTap,
          child: AnimatedContainer(
            duration: KbMotion.fastOf(context),
            curve: KbMotion.curve,
            padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 5),
            decoration: BoxDecoration(
              color: _hovered ? kb.hover : Colors.transparent,
              borderRadius: kb.borderRadiusMenuItem,
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                Icon(LucideIcons.sparkles, size: 13.5, color: kb.primary),
                const SizedBox(width: 6),
                Flexible(
                  child: Text(
                    widget.title,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: kb.uiTextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w600,
                      color: kb.fg,
                    ),
                  ),
                ),
                const SizedBox(width: 4),
                Icon(LucideIcons.chevronDown, size: 13, color: kb.fgMuted),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _CompanionMenuAction extends StatefulWidget {
  const _CompanionMenuAction({
    required this.icon,
    required this.label,
    required this.onTap,
  });

  final IconData icon;
  final String label;
  final VoidCallback onTap;

  @override
  State<_CompanionMenuAction> createState() => _CompanionMenuActionState();
}

class _CompanionMenuActionState extends State<_CompanionMenuAction> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: widget.onTap,
        child: Container(
          constraints: const BoxConstraints(minHeight: 30),
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 5),
          decoration: BoxDecoration(
            color: _hovered ? kb.hover : Colors.transparent,
            borderRadius: kb.borderRadiusMenuItem,
          ),
          child: Row(
            children: <Widget>[
              Icon(widget.icon, size: 13.5, color: kb.fgMuted),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  widget.label,
                  style: kb.uiTextStyle(fontSize: 12.5, color: kb.fg),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
