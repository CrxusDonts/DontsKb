import 'dart:async';

import 'package:flutter/foundation.dart' show listEquals;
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
import 'agent_composer_interaction.dart';
import 'agent_composer_model.dart';
import 'agent_composer_requests.dart';
import 'agent_composer_submission.dart';
import 'agent_context_meter.dart';
import 'agent_controller.dart';
import 'agent_conversation_draft.dart';
import 'agent_conversation_navigation.dart';
import 'agent_conversation_list.dart';
import 'agent_conversation_title.dart';
import 'agent_conversation_header.dart';
import 'agent_delegated_tasks.dart';
import 'agent_excerpt.dart';
import 'agent_draft_start.dart';
import 'agent_goal_operation.dart';
import 'agent_home.dart';
import 'agent_input_files.dart';
import 'agent_location.dart';
import 'agent_schedule_library.dart';
import 'agent_input_uploads.dart';
import 'agent_thread_view.dart';
import 'agent_transcript.dart';
import 'agent_waiting_queue.dart';
import 'agent_proposal_flow.dart';
import 'agent_protocol.dart';
import 'agent_queued_goal_editor.dart';
import 'agent_reference_navigation.dart';
import 'agent_submission_store.dart';
import 'agent_settings.dart';
import 'agent_run_turn.dart';
import 'agent_ui_kit.dart';
import 'agent_workflow.dart';
import 'agent_workspace.dart';
import 'agent_workspace_article_flow.dart';
import 'agent_workspace_pane.dart';

class AgentScreen extends StatefulWidget {
  const AgentScreen({
    super.key,
    required this.api,
    this.documentId,
    this.captureId,
    this.captureIds = const [],
    this.location,
    this.onLocationChanged,
    this.draftBook,
    this.onOpenDocument,
    this.onReviewWorkflowDocument,
    this.beforeDocumentWrite,
    this.onBusinessApplied,
    this.onClose,
    this.onOpenFullPage,
    this.onOpenSettings,
    this.onOpenSettingsSection,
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
    this.onAttentionChanged,
  });

  final ApiClient api;
  final String? documentId, captureId;
  final List<String> captureIds;
  final AgentLocation? location;
  final ValueChanged<AgentLocation>? onLocationChanged;
  final AgentDraftBook? draftBook;
  final void Function(String)? onOpenDocument;
  final Future<void> Function(String documentId, String? blockId)?
  onReviewWorkflowDocument;
  final Future<bool> Function(String)? beforeDocumentWrite;
  final VoidCallback? onBusinessApplied;
  final VoidCallback? onClose;
  final VoidCallback? onOpenFullPage;
  final Future<void> Function(String? conversationId)? onOpenSettings;
  final Future<void> Function(String? conversationId, String section)?
  onOpenSettingsSection;
  final Future<bool> Function()? beforeSend;
  final AgentExcerpt? excerpt;
  final AgentWorkflow? workflow;
  final Object? Function()? authenticatedScope;
  final AgentSubmissionStore? submissionStore;
  final SharedPreferencesAsync? workspacePreferences;
  final bool hideSidebar;
  final Widget? sidebarHeader;
  final Widget? sidebarFooter;
  final ValueChanged<bool>? onAttentionChanged;
  final AgentAnswerInsert? onInsertAnswer;

  @override
  State<AgentScreen> createState() => _AgentScreenState();
}

class _AgentScreenState extends State<AgentScreen> {
  late final AgentController vm;
  late AgentLocation _location =
      widget.location ?? agentLocation(AgentView.draft);
  int _transition = 0;
  bool get _composesNew =>
      _location.view == AgentView.home || _location.view == AgentView.draft;
  bool get _overview =>
      _location.view == AgentView.home ||
      _location.view == AgentView.schedules ||
      _location.view == AgentView.runs;
  late final AgentInputUploads uploads;
  final _queueScroll = ScrollController(keepScrollOffset: false);
  late final AgentComposerInteraction _composer;
  late final AgentConversationNavigation _navigation;
  late final AgentReferenceNavigation _references;
  final AgentThreadController _streamController = AgentThreadController();
  late final AgentConversationDraft _draft;
  late final AgentComposerSubmission _submission;
  late final AgentInputFiles _inputFiles;
  late final AgentComposerRequests _composerRequests;
  late final AgentWorkspaceArticleFlow _workspaceArticle;
  late final AgentProposalFlow _proposalFlow;
  late final AgentAnswerActions _answers;
  late bool showHistory = !widget.hideSidebar && widget.onClose == null;
  final Object _sidebarSlotOwner = Object();
  WorkspaceSidebarSlotController? _sidebarSlot;
  int _sidebarRevision = 0;
  int? _lastSidebarFingerprint;
  bool _lastReportedAttention = false;
  final GlobalKey _composerKey = GlobalKey(debugLabel: 'agent-stable-composer');

  bool get _usesShellSidebarSlot =>
      widget.onClose == null && _sidebarSlot != null;

  late final AgentComposerModel _model;

  late final AgentWorkspacePane _workspacePane;
  ({String? conversation, Object? owner}) _workspaceCacheScope = (
    conversation: null,
    owner: null,
  );
  final Map<String, Map<String, dynamic>> _cachedWorkspaces =
      <String, Map<String, dynamic>>{};

  @override
  void initState() {
    super.initState();
    _draft = AgentConversationDraft(
      book: widget.draftBook,
      accountScoped: widget.authenticatedScope != null,
      owner: widget.authenticatedScope?.call(),
      preferences: widget.workspacePreferences,
      persistToDevice: widget.authenticatedScope != null,
      origin: widget.api.origin.toString(),
      onRestored: _refresh,
    );
    _draft.restore(null, widget.authenticatedScope?.call());
    _workspacePane = AgentWorkspacePane(widget.workspacePreferences)
      ..addListener(_refresh);
    if (widget.onClose == null) unawaited(_workspacePane.restoreWidth());
    vm = AgentController(
      widget.api,
      submissionStore:
          widget.submissionStore ??
          (widget.authenticatedScope == null
              ? null
              : const LocalAgentSubmissionStore()),
      goalOwner: widget.authenticatedScope == null
          ? null
          : () => widget.authenticatedScope?.call(),
      onAutoAppliedBusiness: widget.onBusinessApplied,
    );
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
    uploads.selectDraft(_draft.files);
    _inputFiles = AgentInputFiles(
      controller: vm,
      uploads: uploads,
      account: () => widget.authenticatedScope?.call(),
      canAttach: () => _composer.canAttachContext,
      onNotice: _showNotice,
    )..addListener(_refresh);
    _submission = AgentComposerSubmission(
      controller: vm,
      draft: _draft,
      uploads: uploads,
      onNotice: _showNotice,
      onSuccessNotice: (message) =>
          showKbToast(context, message, tone: KbStatusTone.success),
      onErrorNotice: (message) =>
          showKbToast(context, message, tone: KbStatusTone.danger),
      onReadyForInput: () => _composer.focus.requestFocus(),
    )..addListener(_refresh);
    _answers = AgentAnswerActions(widget.api, _submission)
      ..addListener(_refresh);
    _navigation = AgentConversationNavigation(
      controller: vm,
      draft: _draft,
      submission: _submission,
      files: _inputFiles,
      model: _model,
      account: () => widget.authenticatedScope?.call(),
      dismissQuickMenu: () => _composer.dismissQuickMenu(),
      onNotice: _showNotice,
    )..addListener(_refresh);
    _workspaceArticle = AgentWorkspaceArticleFlow(
      api: widget.api,
      draft: _draft,
      composerBlocked: () => _composer.workspaceOutputBlocked,
      isScopeCurrent: _navigation.matchesScope,
      chooseDocument: () =>
          _composer.chooseContext(context, 'document', title: '选择目标文章'),
      onNotice: _showNotice,
      onStaged: () => _composer.focus.requestFocus(),
    )..addListener(_refresh);
    _composer = AgentComposerInteraction(
      api: () => widget.api,
      submission: _submission,
      navigation: _navigation,
      inputFiles: _inputFiles,
      workspaceArticle: _workspaceArticle,
      model: _model,
      contextIds: () =>
          (documentId: widget.documentId, captureId: _singleCaptureId),
      beforeSend: () => widget.beforeSend,
      onChanged: _refresh,
      onNotice: _showNotice,
      onOpenDocument: (id) => _references.openSent(context, {
        'refType': 'document',
        'documentId': id,
      }),
    );
    _proposalFlow = AgentProposalFlow(
      controller: vm,
      draft: _draft,
      isScopeCurrent: _navigation.matchesScope,
      openInWorkspace: (taskId, proposalId) =>
          _openTaskWorkspace(taskId, proposalId: proposalId),
      reviewActions: () => (
        beforeDocumentWrite: widget.beforeDocumentWrite,
        onOpenDocument: widget.onOpenDocument,
        onBusinessApplied: widget.onBusinessApplied,
      ),
      canAdjust: () => _workspaceArticle.canUseOutput,
      onNotice: _showNotice,
      focusComposer: () {
        _composer.focus.requestFocus();
        _refresh();
      },
    );
    _references = AgentReferenceNavigation(
      api: () => widget.api,
      controller: vm,
      navigation: _navigation,
      proposals: _proposalFlow,
      openWorkspace: _openTaskWorkspace,
      openDocument: () => widget.onOpenDocument,
      scrollToTask: _scrollToTask,
    );
    _composerRequests = AgentComposerRequests(
      controller: vm,
      draft: _draft,
      account: _navigation.account,
      isPreparingSend: () => _submission.preparing,
      hasOtherContext: () => _composer.hasOtherContext,
      hasArticleDraft: () => _composer.articleDraft != null,
      canStage: () => _navigation.editingCurrentDraft,
      send: _composer.send,
      focusComposer: _composer.focus.requestFocus,
      onNotice: _showNotice,
    )..addListener(_refresh);
    vm.addListener(_changed);
    vm.loadList();
    unawaited(vm.loadApprovalSettings());
    if (_location.conversation case final id? when id.isNotEmpty) {
      unawaited(_openInitialConversation(id));
    } else if (_composesNew) {
      _navigation.activateDraft();
      _seedInitialCaptures();
      _focusNewComposer();
    }
    _scheduleExcerpt();
    _scheduleWorkflow();
  }

  Future<void> _openInitialConversation(String id) async {
    if (!await _navigation.select(id) && mounted && vm.id == null) {
      _navigation.activateDraft();
    }
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final slot = widget.onClose == null
        ? WorkspaceSidebarSlotScope.maybeOf(context)
        : null;
    if (!identical(_sidebarSlot, slot)) {
      _sidebarSlot?.unbind('/agent', _sidebarSlotOwner);
      _sidebarSlot = slot;
      if (slot != null) {
        _syncSidebarSlot(force: true);
      }
    }
  }

  @override
  void didUpdateWidget(covariant AgentScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.location != oldWidget.location &&
        widget.location != null &&
        widget.location != _location) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted && widget.location != _location) {
          unawaited(_go(widget.location!));
        }
      });
    }
    if (oldWidget.hideSidebar != widget.hideSidebar) {
      showHistory = !widget.hideSidebar && widget.onClose == null;
    }
    if (!identical(oldWidget.excerpt, widget.excerpt)) _scheduleExcerpt();
    if (!identical(oldWidget.workflow, widget.workflow)) _scheduleWorkflow();
    if (!listEquals(oldWidget.captureIds, widget.captureIds) &&
        _composesNew &&
        vm.id == null) {
      _seedInitialCaptures();
    }
  }

  List<String> get _effectiveCaptureIds {
    final seen = <String>{};
    return [
      if (widget.captureId case final id? when id.isNotEmpty)
        if (seen.add(id)) id,
      for (final id in widget.captureIds)
        if (id.isNotEmpty && seen.add(id)) id,
    ];
  }

  String? get _singleCaptureId {
    final ids = _effectiveCaptureIds;
    return ids.length == 1 ? ids.single : null;
  }

  void _seedInitialCaptures() {
    final ids = _effectiveCaptureIds;
    if (ids.length <= 1) return;
    final owner = _navigation.account();
    for (final id in ids.take(5)) {
      _draft.captures.putIfAbsent(id, () => '收集卡片');
      unawaited(_loadInitialCaptureTitle(id, owner));
    }
  }

  Future<void> _loadInitialCaptureTitle(String id, Object? owner) async {
    try {
      final raw = await widget.api.get(
        '/api/v1/captures/${Uri.encodeComponent(id)}',
      );
      if (!mounted ||
          _navigation.account() != owner ||
          vm.id != null ||
          !_draft.captures.containsKey(id)) {
        return;
      }
      final card = agentMap(raw);
      if (card.isEmpty) return;
      final title =
          '${card['displayTitle'] ?? card['title'] ?? card['rawText'] ?? ''}'
              .trim();
      if (title.isEmpty || _draft.captures[id] == title) return;
      setState(() => _draft.captures[id] = title);
    } catch (_) {
      // Keep fallback label when capture metadata fetch fails.
    }
  }

  void _setLocation(AgentLocation location) {
    if (!mounted) return;
    setState(() => _location = location);
    _syncSidebarSlot();
    if (widget.location != location) widget.onLocationChanged?.call(location);
  }

  Future<void> _go(AgentLocation location) async {
    final transition = ++_transition;
    bool accepted = true;
    if (location.view == AgentView.conversation &&
        location.conversation != null) {
      accepted = await _navigation.select(location.conversation!);
    } else if (location.view == AgentView.draft ||
        location.view == AgentView.home) {
      accepted = _navigation.startNew();
    }
    if (!mounted || transition != _transition) return;
    if (!accepted) {
      if (widget.location != _location) {
        widget.onLocationChanged?.call(_location);
      }
      return;
    }
    _composer.dismissQuickMenu();
    FocusManager.instance.primaryFocus?.unfocus();
    _setLocation(location);
    if (_composesNew) _focusNewComposer();
  }

  void _focusNewComposer() {
    if (widget.onClose != null) return;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted || !_composesNew) return;
      if (_desktopInput) {
        _composer.focus.requestFocus();
      }
    });
  }

  bool get _desktopInput => const {
    TargetPlatform.macOS,
    TargetPlatform.windows,
    TargetPlatform.linux,
  }.contains(Theme.of(context).platform);

  void _openScheduledTask(String id) {
    if (vm.id case final conversation?) {
      unawaited(
        _go(
          agentLocation(
            AgentView.conversation,
            conversation: conversation,
            task: id,
          ),
        ),
      );
    }
  }

  void _selectConversation(String id) =>
      unawaited(_go(agentLocation(AgentView.conversation, conversation: id)));
  void _newDraft() => unawaited(_go(agentLocation(AgentView.draft)));

  void _scheduleWorkflow() {
    final workflow = widget.workflow;
    if (workflow == null) return;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && identical(workflow, widget.workflow)) {
        _composerRequests.selectWorkflow(workflow);
      }
    });
  }

  void _showNotice(String message) => showKbToast(context, message);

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
    if (!mounted) return;
    setState(() {});
    _syncSidebarSlot();
  }

  void _changed() {
    if (!mounted) return;
    _composer.observeSnapshot();
    final workspaceCurrent = vm.hasCurrentConversation;
    final nextCacheScope = (
      conversation: workspaceCurrent ? vm.id : null,
      owner: widget.authenticatedScope?.call(),
    );
    if (_workspaceCacheScope != nextCacheScope) {
      _workspaceCacheScope = nextCacheScope;
      _cachedWorkspaces.clear();
    }
    _workspacePane.updateConversation(
      workspaceCurrent ? vm.id : null,
      widget.authenticatedScope?.call(),
      workspaceCurrent ? vm.snapshot!.tasks : const [],
    );
    if (_composesNew && vm.uncreatedMessage != null && vm.id != null) {
      final created = vm.id!;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted && _composesNew && vm.id == created) {
          _setLocation(
            agentLocation(AgentView.conversation, conversation: created),
          );
        }
      });
    }
    _model.rememberCatalog();
    final hasAttention = vm.conversations.any(
      (c) => agentList(c['attention']).isNotEmpty,
    );
    if (hasAttention != _lastReportedAttention) {
      _lastReportedAttention = hasAttention;
      widget.onAttentionChanged?.call(hasAttention);
    }
    setState(() {});
    _syncSidebarSlot();
  }

  @override
  void dispose() {
    _sidebarSlot?.unbind('/agent', _sidebarSlotOwner);
    _draft.files = uploads.entries;
    _draft.remember(vm.id, _navigation.account());
    _model
      ..removeListener(_refresh)
      ..dispose();
    _composer.dispose();
    _queueScroll.dispose();
    _navigation
      ..removeListener(_refresh)
      ..dispose();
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
    super.dispose();
  }

  bool get _isStandaloneHeroEmpty {
    if (widget.onClose != null) return false;
    if (vm.uncreatedMessage != null) return false;
    if (_navigation.switching && vm.snapshot == null) return false;
    final snapshot = vm.snapshot;
    return snapshot == null ||
        (snapshot.tasks.isEmpty && snapshot.messages.isEmpty);
  }

  Future<void> _renameConversation(BuildContext context) async {
    final id = vm.id;
    final owner = widget.authenticatedScope?.call();
    if (id == null || !_navigation.matchesScope(id, owner)) return;
    await showAgentConversationTitleDialog(
      context,
      title: '${vm.snapshot?.conversation['title'] ?? ''}',
      save: (title) async {
        if (!_navigation.matchesScope(id, owner)) {
          throw StateError('会话已切换');
        }
        await vm.renameConversation(id, title);
      },
    );
  }

  Future<Map<String, dynamic>?> _compactConversation({String? instruction}) {
    final id = vm.id;
    final owner = widget.authenticatedScope?.call();
    if (id == null || !_navigation.matchesScope(id, owner)) {
      throw StateError('会话已切换');
    }
    return vm.compactConversation(instruction: instruction);
  }

  @override
  Widget build(BuildContext context) {
    return ensureKbShadTheme(context, child: Builder(builder: _buildWorkspace));
  }

  Widget _buildSidebarWidget({Widget? header, Widget? footer}) =>
      AgentConversationList(
        key: const ValueKey('agent-sidebar-context'),
        conversations: vm.conversations,
        loading: vm.loadingConversations,
        selectedId: _overview ? null : vm.id,
        searchController: _navigation.search,
        expandedGroups: _navigation.expandedGroups,
        collapsedSearchGroups: _navigation.collapsedSearchGroups,
        onCreateConversation: _newDraft,
        onSelectConversation: _selectConversation,
        onSchedules: () => _go(agentLocation(AgentView.schedules)),
        schedulesSelected:
            _location.view == AgentView.schedules ||
            _location.view == AgentView.runs,
        onLocateAttention: _locateAttention,
        onSearchChanged: _navigation.searchChanged,
        onToggleGroup: _navigation.toggleGroup,
        header: header,
        footer: footer,
      );

  int _computeSidebarFingerprint() => Object.hash(
    vm.conversations.length,
    Object.hashAll([
      for (final c in vm.conversations)
        Object.hash(
          c['id'],
          c['title'],
          c['updatedAt'],
          Object.hashAll([
            for (final a in agentList(c['attention']))
              Object.hash(
                a['kind'],
                a['taskId'],
                a['proposalId'],
                a['status'],
                a['title'],
              ),
          ]),
        ),
    ]),
    vm.loadingConversations,
    _overview ? null : vm.id,
    _location.view,
    _navigation.search.text,
    Object.hashAllUnordered(_navigation.expandedGroups),
    Object.hashAllUnordered(_navigation.collapsedSearchGroups),
  );

  void _syncSidebarSlot({bool force = false}) {
    final slot = _sidebarSlot;
    if (slot == null || widget.onClose != null) return;
    final fingerprint = _computeSidebarFingerprint();
    if (!force && fingerprint == _lastSidebarFingerprint) return;
    _lastSidebarFingerprint = fingerprint;
    _sidebarRevision++;
    slot.bind(
      '/agent',
      _sidebarSlotOwner,
      builder: (_) => _buildSidebarWidget(),
      signature: _sidebarRevision,
    );
  }

  Widget _buildWorkspace(BuildContext context) {
    final kb = context.kb;
    final compact = isCompactViewport(context);
    final usesShellSidebar = _usesShellSidebarSlot;
    final outerCollapsed = WorkspaceSidebarChromeScope.isCollapsedOf(context);
    final sidebarVisible =
        !compact && !usesShellSidebar && !widget.hideSidebar && showHistory;
    final unifiedSidebar =
        usesShellSidebar || (!compact && widget.sidebarHeader != null);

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
        final fullScreen = _workspacePane.fullScreen;
        final docked = pane.docked && !fullScreen;
        final paneWidth = fullScreen ? constraints.maxWidth : pane.width;
        final scope = _workspacePane.scope;
        final selection =
            _navigation.matchesScope(scope.conversation, scope.owner)
            ? pane.selection
            : null;
        final taskId = _overview ? null : selection?.taskId;
        final modal = taskId != null && !docked;
        final workspaceConversation = scope.conversation;
        final workspaceAccount = scope.owner;
        final heroEmpty = _isStandaloneHeroEmpty;
        final snapshot = vm.streamSnapshot;
        final focusTask = _location.task;
        final selectedTask = snapshot?.tasks
            .where((task) => task['id'] == focusTask)
            .firstOrNull;
        final streamSnapshot = snapshot == null || selectedTask == null
            ? snapshot
            : AgentSnapshot(
                snapshot.conversation,
                [selectedTask],
                snapshot.sequence,
                messages: snapshot.messages
                    .where(
                      (message) =>
                          message['id'] == selectedTask['triggerMessageId'] ||
                          message['linkedTaskId'] == focusTask,
                    )
                    .toList(),
                visibleRefs: snapshot.visibleRefs,
                contextUsage: snapshot.contextUsage,
              );
        final streamConversation = vm.id;
        final streamOwner = _navigation.account();
        final queue = vm.hasCurrentConversation && !_navigation.switching
            ? agentWaitingQueue(vm.snapshot!.tasks)
            : const <Map<String, dynamic>>[];
        final showComposer =
            focusTask == null &&
            (!_navigation.switching || streamSnapshot != null);

        final home =
            _location.view == AgentView.home &&
            vm.uncreatedMessage == null &&
            vm.id == null;
        final desktopHomeComposer = home && !compact && showComposer;
        final mainColumn =
            _location.view == AgentView.schedules ||
                _location.view == AgentView.runs
            ? _buildScheduleLibrary(context)
            : ColoredBox(
                color: Colors.transparent,
                child: Column(
                  children: <Widget>[
                    if (!home)
                      AgentConversationHeader(
                        snapshot: vm.snapshot,
                        conversations: vm.conversations,
                        hideSidebar: usesShellSidebar
                            ? outerCollapsed
                            : widget.hideSidebar,
                        sidebarVisible: usesShellSidebar
                            ? (!compact && !outerCollapsed)
                            : sidebarVisible,
                        unifiedSidebar: unifiedSidebar,
                        heroEmpty: heroEmpty,
                        workspaceOpen: taskId != null,
                        cachedWorkspaces: _cachedWorkspaces,
                        approvalMode: vm.approvalMode,
                        schedulesCount: vm.schedules?.count ?? 0,
                        activeSubagent:
                            selection != null &&
                                selection.tab == AgentWorkspaceTab.subagents &&
                                selection.delegatedTaskId != null
                            ? (
                                taskId: selection.taskId,
                                childId: selection.delegatedTaskId!,
                              )
                            : null,
                        onOpenHistory: compact ? _openHistory : null,
                        onToggleSidebar: () =>
                            setState(() => showHistory = !showHistory),
                        onOpenReview: (targetTaskId, proposalId) => unawaited(
                          _openTaskWorkspace(
                            targetTaskId,
                            tab: AgentWorkspaceTab.outputs,
                            proposalId: proposalId,
                          ),
                        ),
                        onLocatePendingOther: (targetTaskId, _) =>
                            _scrollToTask(targetTaskId),
                        onOpenOutputsOrFiles:
                            (targetTaskId, {required openOutputs}) => unawaited(
                              _openTaskWorkspace(
                                targetTaskId,
                                tab: openOutputs
                                    ? AgentWorkspaceTab.outputs
                                    : AgentWorkspaceTab.files,
                              ),
                            ),
                        onOpenTerminal: (targetTaskId) => unawaited(
                          _openTaskWorkspace(
                            targetTaskId,
                            tab: AgentWorkspaceTab.terminal,
                          ),
                        ),
                        onOpenTrace: (targetTaskId) => unawaited(
                          _openTaskWorkspace(
                            targetTaskId,
                            tab: AgentWorkspaceTab.trace,
                          ),
                        ),
                        onOpenSubagent: (targetTaskId, childId) => unawaited(
                          _openDelegatedTask(targetTaskId, childId),
                        ),
                        onOpenSkills: () => unawaited(
                          _openSettings(initialTab: AgentSettingsTab.skills),
                        ),
                        onOpenConnections: () => unawaited(
                          _openSettings(
                            initialTab: AgentSettingsTab.connections,
                          ),
                        ),
                        onOpenSchedules: _openSchedulesFromOverview,
                        onCloseWorkspace: _closeWorkspace,
                        onSelectConversation: _selectConversation,
                        onRenameConversation:
                            vm.hasCurrentConversation && !_navigation.switching
                            ? () => _renameConversation(context)
                            : null,
                        compacting: vm.compacting,
                        switching: _navigation.switching,
                        hasPendingSubmission:
                            vm.hasUnresolvedSubmission || _submission.preparing,
                        onCompactConversation:
                            vm.hasCurrentConversation && !_navigation.switching
                            ? _compactConversation
                            : null,
                        onCreateConversation: _newDraft,
                        onSettings: _openSettings,
                        onExpand:
                            widget.onClose != null &&
                                _canExpandToFullPage(context)
                            ? () => _expandToFullPage(context)
                            : null,
                        onClose: widget.onClose,
                      ),
                    if (focusTask != null)
                      Wrap(
                        alignment: WrapAlignment.center,
                        children: [
                          TextButton.icon(
                            icon: const Icon(
                              LucideIcons.messagesSquare,
                              size: 14,
                            ),
                            onPressed: () =>
                                _selectConversation(_location.conversation!),
                            label: Text(
                              selectedTask == null
                                  ? '任务记录不可用 · 查看完整对话'
                                  : '当前任务 · 查看完整对话',
                            ),
                          ),
                        ],
                      ),
                    if (widget.onClose != null)
                      Divider(height: 0.5, thickness: 0.5, color: kb.hairline),
                    for (final notice in vm.feedback.notices)
                      KbBanner(
                        message: notice.message,
                        tone: KbStatusTone.danger,
                        trailing: notice.retry == null
                            ? null
                            : ShadButton.ghost(
                                size: ShadButtonSize.sm,
                                onPressed: notice.retry,
                                child: const Text('重试'),
                              ),
                        rounded: true,
                        margin: const EdgeInsets.fromLTRB(16, 8, 16, 4),
                        padding: const EdgeInsets.symmetric(
                          horizontal: 12,
                          vertical: 9,
                        ),
                      ),
                    if (desktopHomeComposer)
                      Expanded(
                        child: AgentHome(
                          conversations: vm.conversations,
                          loading: vm.loadingConversations,
                          onSchedules: () =>
                              _go(agentLocation(AgentView.schedules)),
                          onSettings: _openSettings,
                          onConversation: _selectConversation,
                          onHistory: _openHistory,
                          onNewConversation: _newDraft,
                          onFillPrompt: _composer.fillPrompt,
                          starterPills: _draftStart(
                            showHeading: false,
                            centered: true,
                            padding: const EdgeInsets.symmetric(horizontal: 16),
                          ),
                          composer: KeyedSubtree(
                            key: _composerKey,
                            child: _buildComposer(),
                          ),
                        ),
                      )
                    else ...<Widget>[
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
                              child: SlideTransition(
                                position: slide,
                                child: child,
                              ),
                            );
                          },
                          child: home
                              ? AgentHome(
                                  conversations: vm.conversations,
                                  loading: vm.loadingConversations,
                                  onSchedules: () =>
                                      _go(agentLocation(AgentView.schedules)),
                                  onSettings: _openSettings,
                                  onConversation: _selectConversation,
                                  onHistory: _openHistory,
                                  onNewConversation: _newDraft,
                                  onFillPrompt: _composer.fillPrompt,
                                  starterPills: _draftStart(
                                    showHeading: false,
                                    centered: false,
                                    padding: EdgeInsets.zero,
                                  ),
                                  composer: null,
                                )
                              : focusTask != null && selectedTask == null
                              ? const Center(child: Text('未找到该次任务记录'))
                              : heroEmpty
                              ? KeyedSubtree(
                                  key: const ValueKey('agent-hero-stage'),
                                  child: _draftStart(),
                                )
                              : streamSnapshot == null
                              ? KeyedSubtree(
                                  key: ValueKey(
                                    _navigation.switching
                                        ? 'agent-loading-stage'
                                        : 'agent-panel-empty-stage',
                                  ),
                                  child: _navigation.switching
                                      ? const Center(
                                          child: Padding(
                                            padding: EdgeInsets.all(24),
                                            child: AgentLoadingPlaceholder(
                                              lines: 3,
                                            ),
                                          ),
                                        )
                                      : _draftStart(),
                                )
                              : KeyedSubtree(
                                  key: const ValueKey('agent-stream-stage'),
                                  child: AgentThreadView(
                                    snapshot: streamSnapshot,
                                    controller: _streamController,
                                    taskStreamFor: vm.taskStreamListenable,
                                    compact: compact || widget.onClose != null,
                                    forkEnabled: !_navigation.forking,
                                    onFork:
                                        streamConversation == null ||
                                            !_navigation.matchesScope(
                                              streamConversation,
                                              streamOwner,
                                            )
                                        ? null
                                        : (anchor) async {
                                            final before = _transition;
                                            await _navigation.fork(
                                              streamConversation,
                                              streamOwner,
                                              anchor,
                                            );
                                            if (mounted &&
                                                before == _transition &&
                                                vm.id != null &&
                                                vm.id != streamConversation) {
                                              _setLocation(
                                                agentLocation(
                                                  AgentView.conversation,
                                                  conversation: vm.id,
                                                ),
                                              );
                                            }
                                          },
                                    onScheduledTask: focusTask == null
                                        ? _openScheduledTask
                                        : null,
                                    onOpenWorkRef: _openWorkRef,
                                    onOpenSentReference: (ref) =>
                                        _references.openSent(context, ref),
                                    onShowMaterial: _showMaterial,
                                    runBuilder: (_, task, answer, menu) =>
                                        _buildRun(task, answer, menu),
                                  ),
                                ),
                        ),
                      ),
                      if (showComposer && queue.isNotEmpty)
                        AgentWaitingQueue(
                          tasks: queue,
                          scrollController: _queueScroll,
                          maxHeight: (constraints.maxHeight * 0.18).clamp(
                            32.0,
                            128.0,
                          ),
                          enabled: _composer.canChooseSendMode,
                          runningTarget: vm.runningQueueTarget,
                          pendingAction: vm.pendingQueueAction,
                          onScheduledTask: _openScheduledTask,
                          onEdit: _editQueuedGoal,
                          onAction: (source, action, target) => vm
                              .changeQueuedTask(source, action, target: target),
                        ),
                      if (showComposer)
                        KeyedSubtree(
                          key: _composerKey,
                          child: _buildComposer(),
                        ),
                    ],
                  ],
                ),
              );

        final content = ExcludeSemantics(
          excluding: modal,
          child: ExcludeFocus(excluding: modal, child: mainColumn),
        );
        final Widget conversation = usesShellSidebar
            ? content
            : unifiedSidebar
            ? WorkspaceSidebarFrame(
                hidden: !sidebarVisible,
                sidebar: _buildSidebarWidget(
                  header: widget.sidebarHeader,
                  footer: widget.sidebarFooter,
                ),
                preferences: widget.workspacePreferences,
                content: content,
              )
            : ColoredBox(
                color: Colors.transparent,
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: <Widget>[
                    if (sidebarVisible)
                      WorkspaceFloatingSidebarShell(
                        width: narrow ? 196 : 220,
                        applyMacTopClearance: widget.onClose == null,
                        child: _buildSidebarWidget(
                          header: widget.sidebarHeader,
                          footer: widget.sidebarFooter,
                        ),
                      ),
                    Expanded(child: content),
                  ],
                ),
              );

        final workspaceStack = Stack(
          children: <Widget>[
            Positioned.fill(
              right: taskId != null && docked ? paneWidth + 1 : 0,
              child: conversation,
            ),
            if (modal)
              Positioned.fill(
                left: fullScreen ? 0 : historyWidth,
                child: ModalBarrier(
                  color: kb.scrim,
                  onDismiss: () =>
                      _closeWorkspace(restoreComposer: _desktopInput),
                  semanticsLabel: '关闭预览',
                ),
              ),
            if (taskId != null)
              Positioned(
                key: const ValueKey('agent-workspace-pane'),
                top: docked ? kWorkspaceFloatingMargin : 0,
                bottom: docked ? kWorkspaceFloatingMargin : 0,
                right: docked ? kWorkspaceFloatingMargin : 0,
                width: docked
                    ? (paneWidth - kWorkspaceFloatingMargin).clamp(
                        180.0,
                        paneWidth,
                      )
                    : paneWidth,
                child: KbGlassPanel.reading(
                  borderRadius: fullScreen
                      ? BorderRadius.zero
                      : modal
                      ? BorderRadius.horizontal(
                          left: Radius.circular(kb.radiusHeroPanel),
                        )
                      : kb.borderRadiusPanel,
                  solid: fullScreen,
                  showShadow: !fullScreen,
                  shadows: modal ? kb.shadowOverlay : kb.shadowGlass,
                  child: Material(
                    color: Colors.transparent,
                    child: FocusScope(
                      autofocus: modal,
                      onKeyEvent: (_, event) {
                        if (modal &&
                            event is KeyDownEvent &&
                            event.logicalKey == LogicalKeyboardKey.escape) {
                          if (fullScreen) {
                            _workspacePane.toggleFullScreen();
                          } else {
                            _closeWorkspace(restoreComposer: true);
                          }
                          return KeyEventResult.handled;
                        }
                        return KeyEventResult.ignored;
                      },
                      child: AgentWorkspace(
                        key: ValueKey(scope),
                        api: widget.api,
                        controller: vm,
                        initialTaskId: taskId,
                        fullScreen: fullScreen,
                        onToggleFullScreen: (pane.docked || fullScreen)
                            ? _workspacePane.toggleFullScreen
                            : null,
                        selection: selection,
                        onSelectionChanged: (selection) {
                          if (_navigation.matchesScope(
                            workspaceConversation,
                            workspaceAccount,
                          )) {
                            _workspacePane.select(selection);
                          }
                        },
                        onReviewProposal: _showProposal,
                        isMaterialScopeCurrent: () => _navigation.matchesScope(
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
                        onClose: () => _closeWorkspace(
                          restoreComposer: modal && _desktopInput,
                        ),
                        onModifyOutput: (task, output) {
                          if (!_navigation.matchesScope(
                            workspaceConversation,
                            workspaceAccount,
                          )) {
                            return;
                          }
                          _composer.selectOutputAsTarget(task, output);
                          if (modal) _closeWorkspace(restoreComposer: true);
                        },
                        onLocateTask: (id) {
                          if (!_navigation.matchesScope(
                            workspaceConversation,
                            workspaceAccount,
                          )) {
                            return;
                          }
                          _scrollToTask(id);
                          if (modal) _closeWorkspace();
                        },
                        onDelegatedRedelegate: (child) {
                          if (!_navigation.matchesScope(
                            workspaceConversation,
                            workspaceAccount,
                          )) {
                            return;
                          }
                          _prefillDelegatedPrompt(
                            agentDelegatedRedelegatePrompt(child),
                            closeModal: modal,
                          );
                        },
                        onDelegatedAdjust: (child) {
                          if (!_navigation.matchesScope(
                            workspaceConversation,
                            workspaceAccount,
                          )) {
                            return;
                          }
                          _prefillDelegatedPrompt(
                            agentDelegatedAdjustPrompt(child),
                            closeModal: modal,
                          );
                        },
                        onDelegatedFollowUp: (child) {
                          if (!_navigation.matchesScope(
                            workspaceConversation,
                            workspaceAccount,
                          )) {
                            return;
                          }
                          _prefillDelegatedPrompt(
                            agentDelegatedFollowUpPrompt(child),
                            closeModal: modal,
                          );
                        },
                        onWorkspaceLoaded: (loadedTaskId, detail) {
                          if (_navigation.matchesScope(
                            workspaceConversation,
                            workspaceAccount,
                          )) {
                            setState(
                              () => _cachedWorkspaces[loadedTaskId] = detail,
                            );
                          }
                        },
                        onArticleRequest: (request) async {
                          final staged = await _stageWorkspaceArticle(
                            request,
                            workspaceConversation,
                            workspaceAccount,
                          );
                          if (staged &&
                              modal &&
                              _navigation.matchesScope(
                                workspaceConversation,
                                workspaceAccount,
                              )) {
                            _closeWorkspace(restoreComposer: true);
                          }
                        },
                        articleActionBusy:
                            _workspaceArticle.selectingDocument ||
                            _workspaceArticle.submitting ||
                            _submission.preparing,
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

        final drawer = WorkspaceMobileDrawerScope.maybeOf(context);
        final drawerOpen = drawer?.isDrawerOpen == true;
        return ListenableBuilder(
          listenable: _composer.quickListenable,
          child: workspaceStack,
          builder: (context, child) {
            final quickOpen = _composer.isQuickMenuOpen;
            final hasOverlay = quickOpen || modal || drawerOpen;
            return PopScope(
              canPop: !hasOverlay,
              onPopInvokedWithResult: (didPop, _) {
                if (didPop) return;
                if (quickOpen) {
                  _composer.dismissQuickMenu();
                } else if (modal) {
                  if (fullScreen) {
                    _workspacePane.toggleFullScreen();
                  } else {
                    _closeWorkspace(restoreComposer: _desktopInput);
                  }
                } else if (drawerOpen) {
                  drawer!.closeDrawer();
                }
              },
              child: child!,
            );
          },
        );
      },
    );
  }

  Widget _buildScheduleLibrary(BuildContext context) => ColoredBox(
    color: Colors.transparent,
    child: AgentScheduleLibrary(
      api: widget.api,
      location: _location,
      onNavigate: _go,
      reloadToken: vm.scheduleRevision,
    ),
  );

  bool _canExpandToFullPage(BuildContext context) =>
      widget.onOpenFullPage != null || GoRouter.maybeOf(context) != null;

  void _expandToFullPage(BuildContext context) {
    if (widget.onOpenFullPage case final open?) {
      open();
      return;
    }
    final router = GoRouter.maybeOf(context);
    if (router == null) return;
    final query = <String, dynamic>{
      if (vm.id != null) 'conversation': vm.id! else 'view': 'new',
      if (widget.documentId != null) 'document': widget.documentId!,
      if (_effectiveCaptureIds.isNotEmpty) 'capture': _effectiveCaptureIds,
    };
    widget.onClose?.call();
    router.go(
      Uri(
        path: '/agent',
        queryParameters: query.isEmpty ? null : query,
      ).toString(),
    );
  }

  void _openSchedulesFromOverview() {
    if (widget.onClose != null) {
      final router = GoRouter.maybeOf(context);
      if (router != null) {
        widget.onClose?.call();
        router.go(agentLocationPath(agentLocation(AgentView.schedules)));
        return;
      }
    }
    unawaited(_go(agentLocation(AgentView.schedules)));
  }

  Future<void> _openSettings({AgentSettingsTab? initialTab}) async {
    if (initialTab == AgentSettingsTab.connections) {
      if (widget.onOpenSettingsSection case final openSection?) {
        await openSection(vm.id, 'connections');
      } else {
        await showKbDialog<void>(
          context: context,
          builder: (_) => AgentSettings(
            api: widget.api,
            conversationId: vm.id,
            initialTab: AgentSettingsTab.connections,
          ),
        );
      }
    } else if (initialTab == AgentSettingsTab.skills) {
      if (widget.onOpenSettingsSection case final openSection?) {
        await openSection(vm.id, 'agent');
      } else if (widget.onOpenSettings case final open?) {
        await open(vm.id);
      } else {
        await showKbDialog<void>(
          context: context,
          builder: (_) => AgentSettings(
            api: widget.api,
            conversationId: vm.id,
            initialTab: AgentSettingsTab.skills,
          ),
        );
      }
    } else if (widget.onOpenSettings case final open?) {
      await open(vm.id);
    } else {
      await showKbDialog<void>(
        context: context,
        builder: (_) => AgentSettings(api: widget.api, conversationId: vm.id),
      );
    }
    _composer.invalidateSkillCache();
    unawaited(vm.loadApprovalSettings());
    if (mounted && vm.id != null) vm.loadModels();
  }

  Widget _draftStart({
    bool showHeading = true,
    bool centered = true,
    EdgeInsetsGeometry padding = const EdgeInsets.symmetric(horizontal: 16),
  }) => AgentDraftStart(
    showHeading: showHeading,
    centered: centered,
    padding: padding,
    fill: _composer.fillPrompt,
    document: widget.documentId != null,
    capture: _singleCaptureId != null,
    organize: _singleCaptureId == null
        ? null
        : () => _composerRequests.organizeCapture(context, _singleCaptureId!),
    organizing: _composerRequests.loadingCaptureSource,
  );

  Widget _buildComposer() {
    final snapshot = vm.snapshot;
    final hasRunningTask =
        snapshot?.tasks.any(
          (task) => const {'running', 'stopping'}.contains(task['status']),
        ) ??
        false;
    final ultraCramped =
        isCompactViewport(context) && hasRunningTask && widget.onClose != null;
    return _composer.build(
      context: context,
      onOrganizeCapture: _singleCaptureId == null
          ? null
          : () => _composerRequests.organizeCapture(context, _singleCaptureId!),
      contextMeterControl: snapshot == null
          ? null
          : AgentContextMeter(
              snapshot: snapshot,
              compacting: vm.compacting,
              switching: _navigation.switching,
              hasPendingSubmission:
                  vm.hasUnresolvedSubmission || _submission.preparing,
              onPrefillCompact:
                  vm.hasCurrentConversation && !_navigation.switching
                  ? _composer.prefillCompactCommand
                  : null,
              tight: true,
              showPercent: !ultraCramped,
            ),
    );
  }

  void _closeWorkspace({bool restoreComposer = false}) {
    _workspacePane.close();
    if (restoreComposer) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted && !_workspacePane.isOpen) _composer.focus.requestFocus();
      });
    }
  }

  void _scrollToTask(String taskId) {
    final queued = agentWaitingQueue(vm.snapshot?.tasks ?? const []);
    final index = queued.indexWhere((task) => task['id'] == taskId);
    if (index < 0 || !_queueScroll.hasClients) {
      _streamController.scrollToTask(taskId);
      return;
    }
    final max = _queueScroll.position.maxScrollExtent;
    _queueScroll.jumpTo(
      (index * AgentWaitingQueue.rowHeight(context)).clamp(0.0, max),
    );
  }

  Future<void> _locateAttention(
    String conversationId,
    Map<String, dynamic> target,
  ) async {
    await _go(
      agentLocation(AgentView.conversation, conversation: conversationId),
    );
    if (mounted && vm.id == conversationId) {
      await _references.locateAttention(context, conversationId, target);
    }
  }

  Future<void> _openHistory() async {
    final owner = _navigation.account();
    final selection = await showAgentConversationHistory(context, vm);
    if (!mounted || selection == null || owner != _navigation.account()) return;
    if (selection.id == null) {
      _newDraft();
    } else if (selection.attention case final target?) {
      await _locateAttention(selection.id!, target);
    } else {
      _selectConversation(selection.id!);
    }
  }

  Future<void> _openDelegatedTask(String taskId, String childId) async {
    if (vm.id == null) return;
    if (widget.onClose == null) {
      _workspacePane.openDelegatedTask(taskId, childId);
      return;
    }
    await _openTaskWorkspace(
      taskId,
      tab: AgentWorkspaceTab.subagents,
      delegatedTaskId: childId,
    );
  }

  void _prefillDelegatedPrompt(String prompt, {bool closeModal = false}) {
    final value = _draft.input.value;
    if (!_navigation.editingCurrentDraft ||
        (value.composing.isValid && !value.composing.isCollapsed)) {
      _showNotice('请先完成当前输入，再填入草稿。');
      return;
    }
    final existing = value.text.trim();
    final text = existing.isEmpty || existing == prompt
        ? prompt
        : '${value.text}\n\n$prompt';
    if ((_draft.excerpt?.quoteWith(text) ?? text).trim().length >
        agentGoalLimit) {
      _showNotice('填入内容会超过 18,000 字符上限，请缩短草稿。原稿已保留。');
      return;
    }
    _draft.input.value = TextEditingValue(
      text: text,
      selection: TextSelection.collapsed(offset: text.length),
    );
    if (closeModal) {
      _closeWorkspace(restoreComposer: true);
    } else {
      _composer.focus.requestFocus();
    }
    _refresh();
  }

  Future<void> _openTaskWorkspace(
    String taskId, {
    AgentWorkspaceTab? tab,
    String? outputId,
    AgentOutputVersion? outputVersion,
    String? filePath,
    String? proposalId,
    String? delegatedTaskId,
  }) async {
    final conversationId = vm.id;
    if (conversationId == null) return;
    final account = widget.authenticatedScope?.call();
    final initial = _workspacePane.selectTask(
      taskId,
      tab: tab,
      outputId: outputId,
      outputVersion: outputVersion,
      filePath: filePath,
      proposalId: proposalId,
      delegatedTaskId: delegatedTaskId,
    );
    if (initial == null) return;
    if (widget.onClose == null) {
      _workspacePane.show(initial);
      return;
    }
    var selection = initial;
    final request = await showKbDialog<AgentWorkspaceArticleRequest>(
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
              _navigation.matchesScope(conversationId, account),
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
          articleActionBusy:
              _workspaceArticle.selectingDocument ||
              _workspaceArticle.submitting ||
              _submission.preparing,
          onModifyOutput: (task, output) {
            if (_navigation.matchesScope(conversationId, account)) {
              Navigator.pop(context);
              _composer.selectOutputAsTarget(task, output);
            }
          },
          onLocateTask: (id) {
            if (_navigation.matchesScope(conversationId, account)) {
              Navigator.pop(context);
              _scrollToTask(id);
            }
          },
          onDelegatedRedelegate: (child) {
            if (_navigation.matchesScope(conversationId, account)) {
              Navigator.pop(context);
              _prefillDelegatedPrompt(agentDelegatedRedelegatePrompt(child));
            }
          },
          onDelegatedAdjust: (child) {
            if (_navigation.matchesScope(conversationId, account)) {
              Navigator.pop(context);
              _prefillDelegatedPrompt(agentDelegatedAdjustPrompt(child));
            }
          },
          onDelegatedFollowUp: (child) {
            if (_navigation.matchesScope(conversationId, account)) {
              Navigator.pop(context);
              _prefillDelegatedPrompt(agentDelegatedFollowUpPrompt(child));
            }
          },
          onWorkspaceLoaded: (loadedTaskId, detail) {
            if (mounted && _navigation.matchesScope(conversationId, account)) {
              setState(() => _cachedWorkspaces[loadedTaskId] = detail);
            }
          },
        ),
      ),
    );
    if (request != null && _navigation.matchesScope(conversationId, account)) {
      await _stageWorkspaceArticle(request, conversationId, account);
    }
  }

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
    autoSubmitIfEmpty: true,
    bypassApproval: vm.approvalMode == 'bypass',
    onAutoSubmit: _composer.send,
  );

  Widget _buildRun(Map<String, dynamic> task, Widget? answer, Widget? menu) {
    final taskId = '${task['id']}';
    final currentPaneSelection = _workspacePane.isOpen
        ? _workspacePane.currentSelection
        : null;
    final selectedDelegatedTaskId =
        currentPaneSelection != null &&
            currentPaneSelection.taskId == taskId &&
            currentPaneSelection.tab == AgentWorkspaceTab.subagents
        ? (currentPaneSelection.delegatedTaskId ??
              agentList(task['delegatedTasks']).firstOrNull?['id'] as String?)
        : null;
    return AgentRunView(
      answer: answer,
      selectedDelegatedTaskId: selectedDelegatedTaskId,
      onOpenDelegatedTask: (childId) =>
          unawaited(_openDelegatedTask(taskId, childId)),
      onCancelDelegatedTask: (childId) =>
          unawaited(vm.cancelDelegatedTask(taskId, childId)),
      onRetryDelegatedTask: (child) =>
          _prefillDelegatedPrompt(agentDelegatedRedelegatePrompt(child)),
      api: widget.api,
      controller: vm,
      task: task,
      canEditQueuedGoal: vm.canEditGoal(task) || vm.pendingEdit(taskId) != null,
      canChooseSendMode: _composer.canChooseSendMode,
      standaloneMode: widget.onClose == null,
      workflowProgress: agentWorkflowTaskProgress(task),
      workflowRecovery: agentWorkflowTaskRecovery(
        task,
        loadingCaptureSource: _composerRequests.loadingCaptureSource,
        onReadCapture: (captureId, {required supplement}) =>
            _composerRequests.organizeCapture(
              context,
              captureId,
              restart: task,
              supplement: supplement,
            ),
        onReviewDocument:
            widget.onReviewWorkflowDocument == null &&
                widget.onOpenDocument == null
            ? null
            : _reviewWorkflowDocument,
      ),
      completedAnswerActions: _answers.build(
        context,
        task,
        messageMenu: menu,
        insert: widget.onInsertAnswer,
        open: widget.onOpenDocument,
        beforeSend: widget.beforeSend,
      ),
      onOpenWorkspace: () => _openTaskWorkspace(taskId),
      onOpenWorkspaceFile: (path) => _openTaskWorkspace(taskId, filePath: path),
      onOpenWorkspaceOutput: (output) => _openTaskWorkspace(
        taskId,
        outputId: output['id'] as String,
        outputVersion: workspaceOutputVersion(output),
      ),
      onLoadHistory: () => vm.loadHistory(task),
      onEditQueuedGoal: () => _editQueuedGoal(task),
      onCancelTask: () => vm.cancelTask(task),
      onResumeTask: () => vm.resumeTask(task),
      onShowProposal: _showProposal,
      onScheduleRuns: (schedule) =>
          _go(agentLocation(AgentView.runs, schedule: schedule)),
      onShowMaterial: _showMaterial,
      onOpenWorkRef: _openWorkRef,
      onOpenDocument: widget.onOpenDocument,
      onBusinessApplied: widget.onBusinessApplied,
      onModifyOutput: _workspaceArticle.canUseOutput
          ? (output) => _composer.selectOutputAsTarget(task, output)
          : null,
      onOpenTrace: () =>
          unawaited(_openTaskWorkspace(taskId, tab: AgentWorkspaceTab.trace)),
    );
  }

  void _showMaterial(Map<String, dynamic> source) => _references.openMaterial(
    context,
    source['sourceTaskId'] as String,
    agentMap(source['material']),
    exactSource: true,
  );

  void _reviewWorkflowDocument(String document, String? blockId) {
    if (widget.onReviewWorkflowDocument case final review?) {
      unawaited(review(document, blockId));
    } else {
      widget.onOpenDocument?.call(document);
    }
  }

  void _openWorkRef(Map<String, dynamic> ref) => _references.open(context, ref);

  Future<void> _editQueuedGoal(Map<String, dynamic> task) =>
      showAgentQueuedGoalEditor(
        context,
        controller: vm,
        task: task,
        account: _navigation.account(),
        isCurrent: _navigation.matchesScope,
        canChooseSendMode: _composer.canChooseSendMode,
      );

  Future<void> _showProposal(Map<String, dynamic> proposal) =>
      _references.openProposal(context, proposal);
}
