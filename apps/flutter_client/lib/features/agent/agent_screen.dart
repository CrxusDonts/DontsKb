import 'dart:async';

import 'package:flutter/foundation.dart' show listEquals;
// Shares Flutter Material primitives with workspace screens.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../../app/responsive_layout.dart';
import '../../app/workspace_shell.dart';
import '../../data/api_client.dart';
import '../../data/asset_service.dart';
import '../../ui/core/ui_core.dart';
import 'agent_answer_actions.dart';
import 'agent_approval_mode_picker.dart';
import 'agent_composer_interaction.dart';
import 'agent_composer_model.dart';
import 'agent_composer_requests.dart';
import 'agent_composer_submission.dart';
import 'agent_context_meter.dart';
import 'agent_controller.dart';
import 'agent_conversation_draft.dart';
import 'agent_conversation_list.dart';
import 'agent_conversation_navigation.dart';
import 'agent_conversation_title.dart';
import 'agent_delegated_tasks.dart';
import 'agent_draft_start.dart';
import 'agent_effort_options.dart';
import 'agent_excerpt.dart';
import 'agent_goal_operation.dart';
import 'agent_input_files.dart';
import 'agent_input_uploads.dart';
import 'agent_location.dart';
import 'agent_mobile_composer_sheet.dart';
import 'agent_mobile_layout.dart';
import 'agent_overview_rail.dart';
import 'agent_overview_summary.dart';
import 'agent_proposal_flow.dart';
import 'agent_protocol.dart';
import 'agent_queued_goal_editor.dart';
import 'agent_reference_navigation.dart';
import 'agent_replace_task_support.dart';
import 'agent_run_turn.dart';
import 'agent_screen_main_column.dart';
import 'agent_screen_workspace_overlay.dart';
import 'agent_settings.dart';
import 'agent_submission_store.dart';
import 'agent_thread_view.dart';
import 'agent_transcript.dart';
import 'agent_ui_kit.dart';
import 'agent_waiting_queue.dart';
import 'agent_workflow.dart';
import 'agent_workspace.dart';
import 'agent_workspace_article_flow.dart';
import 'agent_workspace_pane.dart';

part 'agent_screen_actions.dart';
part 'agent_screen_build.dart';
part 'agent_screen_run_composer.dart';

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
    this.mobileTopBar,
    this.onOpenQuickCapture,
    this.onOpenCapture,
    this.onCaptureCreated,
    this.isMobile,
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

  /// Optional 48dp mobile top bar slot (e.g. shell 3-segment capsule header)
  /// rendered at the top of compact mobile Agent home.
  final Widget? mobileTopBar;

  /// Optional callback invoked when the user taps「随手记卡片」in the mobile
  /// composer `[+]` Bottom Sheet.
  final VoidCallback? onOpenQuickCapture;

  /// Optional callback invoked when the user taps「查看卡片」after saving an
  /// Agent answer as a capture card.
  final ValueChanged<String>? onOpenCapture;

  /// Optional callback invoked with the delta count (e.g. `1`) after an Agent
  /// answer is saved as a capture card so the shell can refresh badge counts.
  final ValueChanged<int>? onCaptureCreated;

  /// Optional override forcing touch-mobile / foldable viewport detection in
  /// shell wiring or widget tests.
  final bool? isMobile;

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
  bool _overviewRailCollapsed = false;
  bool _overviewRailPreferenceChanged = false;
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

  void _updateState(VoidCallback fn) => setState(fn);

  void _handleBusinessApplied() {
    if (!mounted) return;
    _composer.invalidateSkillCache();
    widget.onBusinessApplied?.call();
  }

  Future<void> _restoreOverviewRailPreference() async {
    try {
      final prefs = widget.workspacePreferences ?? SharedPreferencesAsync();
      final saved = await prefs.getBool(
        kAgentOverviewRailCollapsedPreferenceKey,
      );
      if (mounted &&
          !_overviewRailPreferenceChanged &&
          saved != null &&
          saved != _overviewRailCollapsed) {
        setState(() => _overviewRailCollapsed = saved);
      }
    } catch (_) {
      // Default expanded rail still works when preferences are unavailable.
    }
  }

  void _setOverviewRailCollapsed(bool collapsed) {
    if (_overviewRailCollapsed == collapsed) return;
    _overviewRailPreferenceChanged = true;
    setState(() => _overviewRailCollapsed = collapsed);
    unawaited(_persistOverviewRailCollapsed(collapsed));
  }

  Future<void> _persistOverviewRailCollapsed(bool collapsed) async {
    try {
      final prefs = widget.workspacePreferences ?? SharedPreferencesAsync();
      await prefs.setBool(kAgentOverviewRailCollapsedPreferenceKey, collapsed);
    } catch (_) {
      // The toggled rail state is already applied for the active session.
    }
  }

  void _toggleOverviewRail() =>
      _setOverviewRailCollapsed(!_overviewRailCollapsed);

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
    if (widget.onClose == null) {
      unawaited(_workspacePane.restoreWidth());
      unawaited(_restoreOverviewRailPreference());
    }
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
      onAutoAppliedBusiness: _handleBusinessApplied,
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
        onBusinessApplied: _handleBusinessApplied,
      ),
      onOpenCapture: widget.onOpenCapture,
      onOpenWorkRef: _openWorkRef,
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
    if (_navigation.switching) return false;
    final snapshot = vm.snapshot;
    return snapshot == null ||
        (snapshot.tasks.isEmpty && snapshot.messages.isEmpty);
  }

  @override
  Widget build(BuildContext context) {
    return AgentMobileScope(
      isMobileOverride: widget.isMobile,
      isCompanion: widget.onClose != null,
      child: ensureKbShadTheme(context, child: Builder(builder: _buildWorkspace)),
    );
  }
}
