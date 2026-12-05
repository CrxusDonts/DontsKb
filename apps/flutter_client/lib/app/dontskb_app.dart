import 'dart:async';
import 'dart:io';
import 'dart:math' as math;

import 'package:dio/dio.dart' show CancelToken;
import 'package:flutter/foundation.dart' show listEquals;
// Shares Flutter Material types with MaterialApp.router and existing features.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/scheduler.dart';
import 'package:flutter/services.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../data/account_preferences.dart';
import '../data/asset_service.dart';
import '../data/session.dart';
import '../features/agent/agent_excerpt.dart';
import '../features/agent/agent_conversation_draft.dart';
import '../features/agent/agent_location.dart';
import '../features/agent/agent_screen.dart';
import '../features/agent/agent_workflow.dart';
import '../features/blog/blog_screen.dart';
import '../features/captures/android_share_inbox.dart';
import '../features/captures/captures_screen.dart';
import '../features/documents/document_reference.dart';
import '../features/documents/document_reference_dialog.dart';
import '../features/documents/documents_screen.dart';
import '../features/documents/workspace_home.dart';
import '../features/settings/android_update_notice.dart';
import '../features/settings/settings_screen.dart';
import '../features/settings/shortcuts_settings.dart';
import '../features/tool/tool_workspace.dart';
import '../platform/android_share_bridge.dart';
import '../platform/android_updater_bridge.dart';
import '../platform/editor_view.dart';
import '../platform/window_chrome.dart';
import '../ui/core/ui_core.dart';
import 'document_search.dart';
import 'login_screen.dart';
import 'responsive_layout.dart';
import 'workspace_navigation.dart';
import 'workspace_shell.dart';
import 'workspace_theme.dart';

class DontsKbApp extends StatefulWidget {
  const DontsKbApp({
    super.key,
    required this.session,
    this.androidShareBridge,
    this.androidUpdaterBridge,
    this.isMobile,
  });

  final SessionController session;
  final AndroidShareBridge? androidShareBridge;
  final AndroidUpdaterBridge? androidUpdaterBridge;
  final bool? isMobile;

  @override
  State<DontsKbApp> createState() => _DontsKbAppState();
}

class _DontsKbAppState extends State<DontsKbApp> {
  static const _lifecycle = MethodChannel('dontskb/lifecycle');
  final _documents = GlobalKey<DocumentsScreenState>();
  final _captures = GlobalKey<CapturesScreenState>();
  final _blog = GlobalKey<BlogScreenState>();
  final _tool = GlobalKey<ToolWorkspaceState>();
  final _settings = GlobalKey<SettingsScreenState>();
  late final GoRouter _router;
  final _navigator = GlobalKey<NavigatorState>();
  late final _assets = AssetService(widget.session.api);
  final _agentContext =
      ValueNotifier<
        ({
          String path,
          String id,
          List<String> captureIds,
          AgentExcerpt? excerpt,
          AgentWorkflow? workflow,
        })?
      >(null);
  final _sidebarHidden = ValueNotifier(false);
  final _sidebarSlot = WorkspaceSidebarSlotController();
  final _mobileNavSlot = WorkspaceMobileNavSlotController();
  final _captureCount = ValueNotifier<int>(0);
  final _agentHasAttention = ValueNotifier<bool>(false);
  final _themePreference = ValueNotifier<String>('system');
  late final _sidebarVisibilityListenable = Listenable.merge([
    _sidebarHidden,
    _sidebarSlot.visibilityListenable,
  ]);
  late final _mobileNavListenable = Listenable.merge([
    _mobileNavSlot,
    _captureCount,
    _agentHasAttention,
  ]);
  late final _sidebarFooterListenable = Listenable.merge([
    _themePreference,
    widget.session,
  ]);
  late final _lightTheme = workspaceTheme(Brightness.light);
  late final _darkTheme = workspaceTheme(Brightness.dark);
  late final _localSettings = SharedPreferencesAsync();
  bool _sidebarChanged = false;
  bool _navLock = false;
  bool _searchOpen = false;
  late final _preferences = AccountPreferences(
    widget.session.api,
    canRequest: () =>
        widget.session.account != null &&
        !widget.session.reauthenticationRequired,
  );

  bool get _isMobile => widget.isMobile ?? Platform.isAndroid;
  String get _defaultHomePath => '/documents';

  AgentDraftBook _agentDrafts = {};
  String? _draftOwner;
  bool _captureOnOpen = false;
  ({DocumentWorkspaceCommand command, String title, Account owner})?
  _documentCommandOnOpen;

  @override
  void initState() {
    super.initState();
    unawaited(_restoreSidebar());
    _router = GoRouter(
      navigatorKey: _navigator,
      initialLocation: _defaultHomePath,
      refreshListenable: widget.session,
      redirect: (context, state) {
        final login = state.matchedLocation == '/login';
        return widget.session.account == null
            ? (login ? null : '/login')
            : (login ? _defaultHomePath : null);
      },
      routes: [
        GoRoute(
          path: '/login',
          builder: (context, state) => LoginScreen(session: widget.session),
        ),
        GoRoute(
          path: '/tool',
          builder: (context, state) => _toolWorkspace(state.uri),
        ),
        ShellRoute(
          builder: (context, state, content) => _workspace(state.uri, content),
          routes: [
            _workspaceRoute(
              path: '/documents',
              builder: (context, state) {
                if (_documentCommandOnOpen case final pending?) {
                  _documentCommandOnOpen = null;
                  WidgetsBinding.instance.addPostFrameCallback((_) {
                    if (mounted &&
                        identical(widget.session.account, pending.owner) &&
                        !widget.session.reauthenticationRequired) {
                      unawaited(
                        _documents.currentState?.runWorkspaceCommand(
                          pending.command,
                          title: pending.title,
                        ),
                      );
                    }
                  });
                }
                return ListenableBuilder(
                  listenable: widget.session,
                  builder: (context, _) => DocumentsScreen(
                    key: _documents,
                    api: widget.session.api,
                    authenticatedScope: _authenticatedAccount,
                    workspaceUsername: widget.session.account?.username,
                    onSearchWorkspace: _search,
                    onOpenAgentConversation: (id) => _navigate(
                      _location('/agent', {'conversation': id}),
                      requestedBy: _authenticatedAccount(),
                    ),
                    documentId: state.uri.queryParameters['id'],
                    initialBlockId: state.uri.queryParameters['block'],
                    showAllDocuments:
                        state.uri.queryParameters['view'] == 'all',
                    onShowAllDocuments: () => _navigate('/documents?view=all'),
                    onOpenDocument: _openDocument,
                    onOpenDocumentBlock: (id, block) =>
                        _openDocument(id, blockId: block),
                    onOpenAgent: (id) => _agentContext.value = (
                      path: '/documents',
                      id: id,
                      captureIds: const [],
                      excerpt: null,
                      workflow: null,
                    ),
                    onAskAgentSelection: (id, excerpt) =>
                        _agentContext.value = (
                          path: '/documents',
                          id: id,
                          captureIds: const [],
                          excerpt: excerpt,
                          workflow: null,
                        ),
                    onAskAgentDiagram: (workflow) => _agentContext.value = (
                      path: '/documents',
                      id: workflow.documentId,
                      captureIds: const [],
                      excerpt: null,
                      workflow: workflow,
                    ),
                    onOpenBlog: (id) =>
                        _router.go(_location('/blog', {'document': id})),
                    onQuickCapture: _quickCapture,
                    onOpenCaptures: () => _navigate('/captures'),
                    onOpenCapture: _openCaptureResult,
                    onCaptureCountChanged: _updateCaptureCount,
                  ),
                );
              },
            ),
            _workspaceRoute(
              path: '/captures',
              builder: (context, state) {
                if (_captureOnOpen) {
                  _captureOnOpen = false;
                  WidgetsBinding.instance.addPostFrameCallback(
                    (_) => _captures.currentState?.openQuickCapture(),
                  );
                }
                return CapturesScreen(
                  key: _captures,
                  api: widget.session.api,
                  authenticatedScope: _authenticatedAccount,
                  onSearchWorkspace: _search,
                  agentOpen: () => _agentContext.value?.path == '/captures',
                  initialCaptureId: state.uri.queryParameters['id'],
                  onOpenDocument: (id) =>
                      _navigate(_location('/documents', {'id': id})),
                  onOpenAgent: (ids) {
                    if (ids.isEmpty) return;
                    final panel = _agentContext.value;
                    _agentContext.value =
                        panel?.path == '/captures' &&
                            listEquals(panel?.captureIds, ids)
                        ? null
                        : (
                            path: '/captures',
                            id: ids.join(','),
                            captureIds: List.unmodifiable(ids),
                            excerpt: null,
                            workflow: null,
                          );
                  },
                  onCloseAgent: () => _agentContext.value = null,
                  onCaptureCountChanged: _updateCaptureCount,
                );
              },
            ),
            _workspaceRoute(
              path: '/blog',
              builder: (context, state) => BlogScreen(
                key: _blog,
                api: widget.session.api,
                documentId: state.uri.queryParameters['document'],
                onOpenDocument: _openDocument,
              ),
            ),
            _workspaceRoute(
              path: '/settings',
              builder: (context, state) => SettingsScreen(
                key: _settings,
                api: widget.session.api,
                accountPreferences: _preferences,
                onImported: _refreshImportedDocuments,
                onTrashRestored: _refreshRestoredItems,
                initialCategory:
                    SettingsCategory.values
                        .asNameMap()[state.uri.queryParameters['section']] ??
                    SettingsCategory.general,
                conversationId: state.uri.queryParameters['conversation'],
                onClose: _router.canPop() ? _router.pop : null,
                onOpenAgent: () => _navigate('/agent'),
                androidUpdaterBridge: widget.androidUpdaterBridge,
                androidUpdateVersion: state.uri.queryParameters['update'],
              ),
            ),
            _workspaceRoute(
              path: '/agent',
              builder: (context, state) => AgentScreen(
                key: ValueKey(widget.session.account?.id),
                location: readAgentLocation(state.uri),
                draftBook: _agentDrafts,
                onLocationChanged: (location) =>
                    _router.go(agentLocationPath(location)),
                api: widget.session.api,
                authenticatedScope: _authenticatedAccount,
                onOpenSettings: _openAgentSettings,
                onOpenSettingsSection: _openAgentSettingsSection,
                documentId: state.uri.queryParameters['document'],
                captureId: switch (state.uri.queryParametersAll['capture']) {
                  [final single] => single,
                  _ => null,
                },
                captureIds: state.uri.queryParametersAll['capture'] ?? const [],
                onReviewWorkflowDocument: _reviewWorkflowDocument,
                onOpenDocument: (id) =>
                    _navigate(_location('/documents', {'id': id})),
                beforeDocumentWrite: (_) => _canLeave(),
                onAttentionChanged: _updateAgentAttention,
              ),
            ),
          ],
        ),
      ],
    );
    _preferences.addListener(_handlePreferencesChanged);
    widget.session.addListener(_accountChanged);
    _accountChanged();
    _lifecycle.setMethodCallHandler((call) async {
      if (call.method == 'canLeave') return _canLeave(keepLocked: true);
      if (call.method == 'quickCapture' && widget.session.account != null) {
        await _quickCapture();
      }
      return null;
    });
  }

  static String _location(String path, Map<String, String> query) =>
      Uri(path: path, queryParameters: query).toString();

  void _openDocument(String id, {String? blockId}) {
    _agentContext.value = null;
    _router.go(_location('/documents', {'id': id, 'block': ?blockId}));
  }

  Future<bool> _canLeave({bool keepLocked = false}) async {
    if (_navLock) return false;
    _navLock = true;
    try {
      if (_router.routeInformationProvider.value.uri.path == '/tool') {
        return await _tool.currentState?.canLeave(keepLocked: keepLocked) ??
            true;
      }
      return await (_documents.currentState?.canLeave(keepLocked: keepLocked) ??
          _blog.currentState?.canLeave() ??
          _captures.currentState?.canLeave() ??
          Future.value(true));
    } finally {
      _navLock = false;
    }
  }

  Future<void> _navigate(String target, {String? requestedBy}) async {
    if (_router.routeInformationProvider.value.uri.toString() == target) return;
    if (await _canLeave(keepLocked: true) &&
        mounted &&
        (requestedBy == null || requestedBy == _authenticatedAccount())) {
      _agentContext.value = null;
      _router.go(target);
    }
  }

  void _refreshImportedDocuments() {
    unawaited(_documents.currentState?.refreshDocumentList());
  }

  void _refreshRestoredItems(bool captures) {
    if (captures) {
      unawaited(_captures.currentState?.load());
    } else {
      _refreshImportedDocuments();
    }
  }

  Future<void> _openAgentSettings(String? conversationId) =>
      _openAgentSettingsSection(conversationId, 'agent');

  Future<void> _openAgentSettingsSection(
    String? conversationId,
    String section,
  ) async {
    if (!await _canLeave() || !mounted) return;
    await _router.push<void>(
      _location('/settings', {
        'section': section,
        'conversation': ?conversationId,
      }),
    );
  }

  Future<void> _openContextAgentSettings(String? conversationId) =>
      _openContextAgentSettingsSection(conversationId, 'agent');

  Future<void> _openContextAgentSettingsSection(
    String? conversationId,
    String section,
  ) async {
    final context = _navigator.currentContext;
    if (!mounted || context == null) return;
    final category = section == 'connections'
        ? SettingsCategory.connections
        : SettingsCategory.agent;
    await showKbDialog<void>(
      context: context,
      builder: (context) {
        final kb = context.kb;
        final viewport = MediaQuery.sizeOf(context);
        return Dialog(
          backgroundColor: kb.readingSurfaceSolid,
          shape: RoundedRectangleBorder(
            borderRadius: kb.borderRadiusHeroPanel,
            side: BorderSide(color: kb.rimFlat, width: 0.5),
          ),
          clipBehavior: Clip.antiAlias,
          child: ConstrainedBox(
            constraints: BoxConstraints(
              maxWidth: math.min(viewport.width - 24, 960.0),
              maxHeight: math.min(viewport.height * 0.86, 730.0),
            ),
            child: SettingsScreen(
              api: widget.session.api,
              accountPreferences: _preferences,
              onImported: _refreshImportedDocuments,
              onTrashRestored: _refreshRestoredItems,
              initialCategory: category,
              conversationId: conversationId,
              onClose: () => Navigator.pop(context),
              onOpenAgent: () {
                Navigator.pop(context);
                unawaited(_navigate('/agent'));
              },
            ),
          ),
        );
      },
    );
  }

  Future<void> _reviewWorkflowDocument(String id, String? blockId) async {
    final current = _router.routeInformationProvider.value.uri;
    final target = _location('/documents', {'id': id, 'block': ?blockId});
    if (current.path != '/documents' || current.queryParameters['id'] != id) {
      await _navigate(target);
      return;
    }
    await _documents.currentState?.refreshAfterAgent(id);
    if (!mounted || _router.routeInformationProvider.value.uri != current) {
      return;
    }
    _agentContext.value = null;
    if (current.toString() != target) _router.go(target);
  }

  Future<void> _quickCapture() async {
    final captures = _captures.currentState;
    if (captures != null) {
      captures.openQuickCapture();
      return;
    }
    if (await _canLeave(keepLocked: true) && mounted) {
      _captureOnOpen = true;
      _router.go('/captures');
    }
  }

  Future<void> _signOut() async {
    if (await _canLeave(keepLocked: true) && mounted) {
      _agentContext.value = null;
      try {
        await widget.session.signOut();
      } finally {
        if (mounted && widget.session.account != null) {
          await _documents.currentState?.resumeEditing();
          await _tool.currentState?.resumeInteraction();
        }
      }
    }
  }

  void _accountChanged() {
    final owner = widget.session.account?.id;
    if (owner != _draftOwner) {
      WorkspaceHome.clearCacheForApi(widget.session.api);
      _agentDrafts = {};
      _draftOwner = owner;
      _captureCount.value = 0;
      _agentHasAttention.value = false;
    }
    _preferences.bindOwner(owner);
  }

  void _updateCaptureCount(int count) {
    if (!mounted) return;
    final normalized = count < 0 ? 0 : count;
    if (_captureCount.value != normalized) {
      _captureCount.value = normalized;
    }
  }

  void _updateAgentAttention(bool hasAttention) {
    if (!mounted) return;
    if (_agentHasAttention.value != hasAttention) {
      _agentHasAttention.value = hasAttention;
    }
  }

  void _handlePreferencesChanged() {
    if (!mounted) return;
    void apply() {
      if (!mounted) return;
      final nextTheme = _preferences.values?['theme'] as String? ?? 'system';
      if (_themePreference.value != nextTheme) {
        _themePreference.value = nextTheme;
      }
      setState(() {});
    }

    if (SchedulerBinding.instance.schedulerPhase ==
        SchedulerPhase.persistentCallbacks) {
      WidgetsBinding.instance.addPostFrameCallback((_) => apply());
    } else {
      apply();
    }
  }

  String? _authenticatedAccount() => widget.session.reauthenticationRequired
      ? null
      : widget.session.account?.id;

  Future<void> _openWorkspaceSettings(SettingsCategory category) async {
    if (_router.routeInformationProvider.value.uri.path == '/settings') {
      if (_settings.currentState case final page?) {
        page.showCategory(category);
        return;
      }
    }
    await _navigate(
      category == SettingsCategory.general
          ? '/settings'
          : _location('/settings', {'section': category.name}),
    );
  }

  Future<void> _selectAccountAction(WorkspaceAccountAction action) =>
      switch (action) {
        WorkspaceAccountAction.settings => _openWorkspaceSettings(
          SettingsCategory.general,
        ),
        WorkspaceAccountAction.trash => _openWorkspaceSettings(
          SettingsCategory.trash,
        ),
        WorkspaceAccountAction.shortcuts => _openWorkspaceSettings(
          SettingsCategory.shortcuts,
        ),
        WorkspaceAccountAction.logout => _signOut(),
      };

  Future<void> _search() async {
    final context = _navigator.currentContext;
    final session = widget.session;
    final owner = session.account;
    if (context == null ||
        _searchOpen ||
        owner == null ||
        session.reauthenticationRequired) {
      return;
    }
    bool isCurrent() =>
        mounted &&
        identical(widget.session, session) &&
        identical(session.account, owner) &&
        !session.reauthenticationRequired;

    final treeRequest = CancelToken();
    Future<List<dynamic>>? tree;
    Future<List<dynamic>> loadTree() async {
      if (!isCurrent()) return const [];
      final loading = tree ??= session.api
          .get('/api/v1/document-tree', cancelToken: treeRequest)
          .then((value) {
            if (value is! List) throw const FormatException('无效的文档树');
            return value;
          });
      try {
        return await loading;
      } on Exception {
        if (identical(tree, loading)) tree = null;
        rethrow;
      }
    }

    _searchOpen = true;
    try {
      final choice = await showKbDialog<WorkspaceSearchChoice>(
        context: context,
        builder: (_) => ListenableBuilder(
          listenable: session,
          builder: (context, _) => isCurrent()
              ? DocumentSearchDialog(
                  api: session.api,
                  commands: _paletteCommands,
                  loadTree: loadTree,
                  canCreatePage: true,
                )
              : ShadDialog.alert(
                  title: const Text('当前会话已失效'),
                  description: const Text('请重新登录后继续搜索工作区内容。'),
                  actions: <Widget>[
                    ShadButton.outline(
                      onPressed: () => Navigator.pop(context),
                      child: const Text('关闭'),
                    ),
                  ],
                ),
        ),
      );
      if (choice == null || !context.mounted || !isCurrent()) return;
      switch (choice.kind) {
        case 'capture':
          await _openCaptureResult(choice.id);
        case 'document':
          await _openSearchDocument((
            documentId: choice.id,
            blockId: choice.blockId,
          ));
        case 'peekDocument':
          final target = await showKbDialog<DocumentReference>(
            context: context,
            containsPlatformView: true,
            builder: (_) => DocumentReferenceDialog(
              api: session.api,
              target: (documentId: choice.id, blockId: choice.blockId),
              pathFor: (id) async =>
                  documentLocationLabel(await loadTree(), id),
              authenticatedScope: () => isCurrent() ? owner : null,
            ),
          );
          if (target != null && isCurrent()) await _openSearchDocument(target);
        case 'command':
          await _runPaletteCommand(choice.id);
        case 'createDocument':
          await _runDocumentCommand(
            DocumentWorkspaceCommand.create,
            title: choice.id,
          );
      }
    } finally {
      _searchOpen = false;
      treeRequest.cancel();
    }
  }

  Future<void> _openSearchDocument(DocumentReference target) async {
    final open = _router.routeInformationProvider.value.uri;
    if (open.path == '/documents' &&
        open.queryParameters['id'] == target.documentId) {
      if (target.blockId case final block?) {
        await _documents.currentState?.editorController.focusBlock(
          block,
          highlight: true,
        );
      }
    } else {
      await _navigate(
        _location('/documents', {
          'id': target.documentId,
          'block': ?target.blockId,
        }),
      );
    }
  }

  Future<void> _openCaptureResult(String id) async {
    if (_captures.currentState case final captures?) {
      await captures.select(id);
    } else {
      await _navigate(
        _location('/captures', {'id': id}),
        requestedBy: _authenticatedAccount(),
      );
    }
  }

  Future<void> _restoreSidebar() async {
    try {
      final saved = await _localSettings.getBool('workspace.sidebarHidden');
      if (mounted && !_sidebarChanged && saved != null) {
        _sidebarHidden.value = saved;
      }
    } catch (_) {
      // The sidebar still works when local preferences are unavailable.
    }
  }

  Future<void> _toggleSidebar() async {
    _sidebarChanged = true;
    final hidden = !_sidebarHidden.value;
    _sidebarHidden.value = hidden;
    try {
      await _localSettings.setBool('workspace.sidebarHidden', hidden);
    } catch (_) {
      // The current window already reflects the requested layout.
    }
  }

  Future<void> _showShortcuts() async {
    final context = _navigator.currentContext;
    if (context == null) return;
    await showKeyboardShortcuts(context);
  }

  Widget _toolWorkspace(Uri uri) {
    final params = uri.queryParameters;
    final mode = ToolMode.values.asNameMap()[params['mode']] ?? ToolMode.search;
    return Builder(
      builder: (context) {
        final kb = context.kb;
        return KbAtmosphereScaffold(
          variant: KbAtmosphereVariant.quiet,
          body: SafeArea(
            child: Column(
              children: <Widget>[
                Container(
                  height: kMacTitlebarHeight,
                  padding: const EdgeInsets.symmetric(horizontal: 12),
                  child: Row(
                    children: <Widget>[
                      const WindowDragArea(
                        child: SizedBox(
                          height: kMacTitlebarHeight,
                          child: MacTrafficLightSpacer(),
                        ),
                      ),
                      KbGlassCircleButton(
                        tooltip: '返回工作区',
                        icon: LucideIcons.arrowLeft,
                        size: 34,
                        iconSize: 16,
                        onPressed: () => _navigate('/documents'),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: WindowDragArea(
                          child: Align(
                            alignment: Alignment.centerLeft,
                            child: Text(
                              '工具工作区',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: kb.uiTextStyle(
                                fontSize: 14,
                                fontWeight: FontWeight.w600,
                                color: kb.ink,
                              ),
                            ),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
                Expanded(
                  child: _sessionGate(
                    ToolWorkspace(
                      key: _tool,
                      api: widget.session.api,
                      authenticatedScope: () =>
                          widget.session.reauthenticationRequired
                          ? null
                          : widget.session.account,
                      initialLocation: ToolLocation(
                        mode: mode,
                        query: params['q'] ?? '',
                        documentId: params['documentId'],
                        blockId: params['blockId'],
                      ),
                      onOpenDocumentAgent: (id) =>
                          _navigate(_location('/agent', {'document': id})),
                      onOpenCaptureAgent: (ids) {
                        if (ids.isEmpty) return;
                        _navigate(
                          Uri(
                            path: '/agent',
                            queryParameters: {'capture': ids},
                          ).toString(),
                        );
                      },
                      onLocationChanged: (location) {
                        final current =
                            _router.routeInformationProvider.value.uri;
                        if (current.path != '/tool') return;
                        final next = _location('/tool', {
                          'mode': location.mode.name,
                          if (location.query.isNotEmpty) 'q': location.query,
                          'documentId': ?location.documentId,
                          'blockId': ?location.blockId,
                        });
                        if (current.toString() != next) _router.replace(next);
                      },
                    ),
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  Future<void> _runDocumentCommand(
    DocumentWorkspaceCommand command, {
    String title = '',
  }) async {
    final owner = widget.session.account;
    if (owner == null || widget.session.reauthenticationRequired) return;
    if (_documents.currentState case final documents?) {
      await documents.runWorkspaceCommand(command, title: title);
    } else if (await _canLeave(keepLocked: true) &&
        mounted &&
        identical(widget.session.account, owner) &&
        !widget.session.reauthenticationRequired) {
      _agentContext.value = null;
      _documentCommandOnOpen = (command: command, title: title, owner: owner);
      _router.go('/documents');
    }
  }

  Future<void> _setThemePreference(String next) async {
    final owner = widget.session.account?.id;
    if (!_preferences.ready) await _preferences.load();
    if (!mounted || owner == null || widget.session.account?.id != owner) {
      return;
    }
    await _preferences.update('theme', next);
    if (_preferences.status == AccountPreferencesStatus.failed) {
      final context = _navigator.currentContext;
      if (context != null && context.mounted) {
        showKbToast(context, '主题尚未保存，可在设置中重试。', tone: KbStatusTone.warning);
      }
    }
  }

  Future<void> _cycleTheme() {
    final current = _preferences.values?['theme'] as String? ?? 'system';
    final next = switch (current) {
      'light' => 'dark',
      'dark' => 'system',
      _ => 'light',
    };
    return _setThemePreference(next);
  }

  Future<void> _runPaletteCommand(String command) async {
    switch (command) {
      case 'create':
        await _runDocumentCommand(DocumentWorkspaceCommand.create);
      case 'import':
        await _runDocumentCommand(DocumentWorkspaceCommand.importMarkdown);
      case 'trash':
        await _openWorkspaceSettings(SettingsCategory.trash);
      case 'quick-capture':
        await _quickCapture();
      case 'shortcuts':
        await _showShortcuts();
      case 'light' || 'dark' || 'system':
        await _setThemePreference(command);
      default:
        await _navigate(command);
    }
  }

  static const List<WorkspaceSearchCommand> _paletteCommands = [
    (id: 'create', label: '新建页面', icon: LucideIcons.plus, keywords: ['创建']),
    (
      id: 'import',
      label: '导入 Markdown',
      icon: LucideIcons.upload,
      keywords: [],
    ),
    (
      id: '/documents?view=all',
      label: '全部文档',
      icon: LucideIcons.list,
      keywords: ['页面列表', '全部页面'],
    ),
    (
      id: '/documents',
      label: '首页',
      icon: LucideIcons.house,
      keywords: ['知识库', '页面'],
    ),
    (id: '/captures', label: '收集箱', icon: LucideIcons.inbox, keywords: []),
    (
      id: '/agent',
      label: 'Agent',
      icon: LucideIcons.sparkles,
      keywords: ['助手'],
    ),
    (
      id: 'quick-capture',
      label: '快速收集',
      icon: LucideIcons.penLine,
      keywords: ['随手记'],
    ),
    (id: '/blog', label: '博客管理', icon: LucideIcons.globe, keywords: ['发布']),
    (id: '/settings', label: '设置', icon: LucideIcons.settings, keywords: []),
    (
      id: '/tool',
      label: '工具工作区',
      icon: LucideIcons.wrench,
      keywords: ['搜索', '工具'],
    ),
    (id: 'trash', label: '回收站', icon: LucideIcons.trash2, keywords: []),
    (id: 'shortcuts', label: '键盘快捷键', icon: LucideIcons.keyboard, keywords: []),
    (id: 'light', label: '浅色', icon: LucideIcons.sun, keywords: ['主题']),
    (id: 'dark', label: '深色', icon: LucideIcons.moon, keywords: ['暗色', '主题']),
    (id: 'system', label: '跟随系统', icon: LucideIcons.monitor, keywords: ['主题']),
  ];

  Widget _sidebarHeader(
    String path, {
    required bool homeSelected,
    required int captureCount,
  }) => WorkspaceSidebarHeader(
    path: path,
    homeSelected: homeSelected,
    captureCount: captureCount,
    onToggle: _toggleSidebar,
    onSearch: _search,
    onNavigate: _navigate,
  );

  Widget _sidebarFooter(String path) => WorkspaceSidebarFooter(
    path: path,
    username: widget.session.account?.username ?? '',
    themePreference: _themePreference.value,
    onToggleTheme: () => unawaited(_cycleTheme()),
    onNavigate: _navigate,
    onQuickCapture: _quickCapture,
    onAccountAction: _selectAccountAction,
  );

  Future<void> _reauthenticate() async {
    final context = _navigator.currentContext;
    if (context == null) return;
    await showKbDialog<void>(
      context: context,
      builder: (dialogContext) {
        final kb = dialogContext.kb;
        final viewport = MediaQuery.sizeOf(dialogContext);
        return Dialog(
          backgroundColor: kb.readingSurfaceSolid,
          shape: RoundedRectangleBorder(
            borderRadius: kb.borderRadiusHeroPanel,
            side: BorderSide(color: kb.rimFlat, width: 0.5),
          ),
          clipBehavior: Clip.antiAlias,
          child: ConstrainedBox(
            constraints: BoxConstraints(
              maxWidth: math.min(viewport.width - 24, 420.0),
              maxHeight: math.min(viewport.height * 0.85, 520.0),
            ),
            child: Stack(
              children: <Widget>[
                SingleChildScrollView(
                  child: LoginScreen(
                    session: widget.session,
                    embedded: true,
                    onSuccess: () => Navigator.pop(dialogContext),
                  ),
                ),
                Positioned(
                  top: 10,
                  right: 10,
                  child: WorkspaceIconButton(
                    tooltip: '关闭',
                    icon: LucideIcons.x,
                    onPressed: () => Navigator.pop(dialogContext),
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  Widget _sessionGate(Widget content) => ListenableBuilder(
    listenable: widget.session,
    child: content,
    builder: (context, child) {
      return Column(
        children: <Widget>[
          if (widget.session.reauthenticationRequired)
            KbBanner(
              key: const ValueKey('session-reauth-banner'),
              tone: KbStatusTone.warning,
              message: '登录已失效。当前窗口的修改仍然保留。',
              trailing: ShadButton.outline(
                size: ShadButtonSize.sm,
                onPressed: _reauthenticate,
                child: const Text('重新登录'),
              ),
            ),
          Expanded(child: child!),
        ],
      );
    },
  );

  Widget _contextPanel(String path, Widget content) => ValueListenableBuilder(
    valueListenable: _agentContext,
    child: content,
    builder: (context, selection, content) {
      final isOpen = selection != null && selection.path == path;
      Widget? panel;
      if (isOpen) {
        final document = path == '/documents';
        final target = selection.id;
        panel = AgentScreen(
          key: ValueKey((path, target)),
          api: widget.session.api,
          draftBook: _agentDrafts,
          authenticatedScope: _authenticatedAccount,
          onOpenSettings: _openContextAgentSettings,
          onOpenSettingsSection: _openContextAgentSettingsSection,
          documentId: document ? target : null,
          captureId: document || selection.captureIds.length != 1
              ? null
              : selection.captureIds.single,
          captureIds: document ? const [] : selection.captureIds,
          excerpt: selection.excerpt,
          workflow: selection.workflow,
          onReviewWorkflowDocument: _reviewWorkflowDocument,
          onInsertAnswer: document
              ? (markdown, mode, excerpt) async =>
                    await _documents.currentState?.insertAgentAnswer(
                      target,
                      markdown,
                      mode,
                      excerpt,
                    ) ??
                    AgentInsertResult.unavailable
              : null,
          onClose: () => _agentContext.value = null,
          onOpenDocument: (id) =>
              _navigate(_location('/documents', {'id': id})),
          beforeSend: document
              ? () async =>
                    await _documents.currentState?.prepareExternalWrite(
                      target,
                    ) ??
                    false
              : null,
          beforeDocumentWrite: (id) async =>
              await _documents.currentState?.prepareExternalWrite(id) ?? true,
          onBusinessApplied: document
              ? () => _documents.currentState?.refreshAfterAgent(target)
              : () => _captures.currentState?.load(),
        );
      }

      return WorkspaceContextPanelHost(
        open: isOpen,
        panelScope: (path, widget.session.account),
        content: content!,
        panel: panel,
        onDismiss: () => _agentContext.value = null,
      );
    },
  );

  Future<void> _handleBackNavigation(Uri uri) async {
    final path = uri.path;
    if (_agentContext.value != null) {
      _agentContext.value = null;
      return;
    }
    if (path == '/captures' &&
        (await _captures.currentState?.handleBack() ?? false)) {
      return;
    }
    if (path == '/blog' &&
        (await _blog.currentState?.closePostEditor() ?? false)) {
      return;
    }
    if (path == '/documents' &&
        ((uri.queryParameters['id']?.isNotEmpty ?? false) ||
            uri.queryParameters['view'] == 'all')) {
      await _navigate('/documents');
      return;
    }
    if (path != _defaultHomePath) {
      await _navigate(_defaultHomePath);
      return;
    }
    if (await _canLeave(keepLocked: true) && mounted) {
      await SystemNavigator.pop();
    }
  }

  // The shell animates the active destination in one live Navigator. Settling
  // the route immediately keeps rapid navigation and reduced motion synchronous.
  GoRoute _workspaceRoute({
    required String path,
    required GoRouterWidgetBuilder builder,
  }) => GoRoute(
    path: path,
    pageBuilder: (context, state) => NoTransitionPage<void>(
      key: state.pageKey,
      name: state.name ?? state.path,
      restorationId: state.pageKey.value,
      arguments: {...state.pathParameters, ...state.uri.queryParameters},
      child: Builder(builder: (context) => builder(context, state)),
    ),
  );

  Widget _workspace(Uri uri, Widget content) {
    final path = uri.path;
    final documentId = uri.queryParameters['id'];
    final showAllDocuments = uri.queryParameters['view'] == 'all';
    final homeActive =
        path == '/documents' &&
        (documentId == null || documentId.isEmpty) &&
        !showAllDocuments;
    final editingDocument =
        path == '/documents' && documentId != null && documentId.isNotEmpty;
    final atmosphereVariant = homeActive
        ? KbAtmosphereVariant.scenic
        : KbAtmosphereVariant.quiet;
    final scaffold = Builder(
      builder: (context) {
        final compact = isCompactViewport(context);
        final mediaPadding = MediaQuery.paddingOf(context);
        final topInset = mediaPadding.top;
        final bottomInset = mediaPadding.bottom;
        final keyboardOpen = MediaQuery.viewInsetsOf(context).bottom > 120;

        return PopScope(
          canPop: !_isMobile,
          onPopInvokedWithResult: (didPop, _) {
            if (!didPop && _isMobile) {
              unawaited(_handleBackNavigation(uri));
            }
          },
          // Paint Native atmosphere behind SafeArea so mist & warm glow flow
          // edge-to-edge under the Android status bar and floating bottom bar.
          child: KbAtmosphereBackdrop(
            variant: atmosphereVariant,
            child: Scaffold(
              backgroundColor: Colors.transparent,
              body: SafeArea(
                top: topInset > 0,
                bottom: false,
                child: _sessionGate(
                  WorkspaceSidebarSlotScope(
                    controller: _sidebarSlot,
                    child: ListenableBuilder(
                      listenable: _sidebarVisibilityListenable,
                      child: _contextPanel(
                        path,
                        ListenableBuilder(
                          listenable: _mobileNavListenable,
                          child: KbViewTransition(
                            destination: path,
                            enabled: !editingDocument,
                            child: content,
                          ),
                          builder: (context, routeContent) {
                            final routeHidesNav = _mobileNavSlot
                                .hidesBottomNavFor(path);
                            final showBottomNav =
                                compact && !keyboardOpen && !routeHidesNav;
                            final overlayContent =
                                _mobileNavSlot.overlaysContentFor(path) ||
                                homeActive;
                            final contentBottomInset =
                                showBottomNav && !overlayContent
                                ? kWorkspaceMobileBottomBarSpace + bottomInset
                                : 0.0;
                            return WorkspaceMobileNavScope(
                              controller: _mobileNavSlot,
                              bottomClearance: showBottomNav
                                  ? kWorkspaceMobileBottomNavClearance +
                                        bottomInset
                                  : 0.0,
                              child: Stack(
                                fit: StackFit.expand,
                                children: <Widget>[
                                  Positioned(
                                    top: 0,
                                    left: 0,
                                    right: 0,
                                    bottom: contentBottomInset,
                                    child: MediaQuery.removePadding(
                                      context: context,
                                      removeBottom:
                                          showBottomNav && !overlayContent,
                                      child: routeContent!,
                                    ),
                                  ),
                                  Positioned(
                                    left: 0,
                                    right: 0,
                                    bottom: 0,
                                    child: ClipRect(
                                      child: AnimatedSize(
                                        duration: KbMotion.fastOf(context),
                                        curve: KbMotion.curve,
                                        alignment: Alignment.bottomCenter,
                                        child: showBottomNav
                                            ? WorkspaceMobileBottomNav(
                                                key: const ValueKey(
                                                  'mobile-bottom-nav',
                                                ),
                                                currentPath: path,
                                                captureCount:
                                                    _captureCount.value,
                                                agentHasAttention:
                                                    _agentHasAttention.value,
                                                trailingAction: _mobileNavSlot
                                                    .trailingActionFor(path),
                                                // Never blur over active EditorView.
                                                enableBlur: !editingDocument,
                                                showBottomScrim: overlayContent,
                                                onSelect: (target) => unawaited(
                                                  _navigate(target),
                                                ),
                                                onSearch: _search,
                                              )
                                            : const SizedBox(
                                                width: double.infinity,
                                                height: 0,
                                              ),
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                            );
                          },
                        ),
                      ),
                      builder: (context, panelContent) {
                        final forceHidden = _sidebarSlot.isForceHiddenFor(path);
                        return WorkspaceSidebarFrame(
                          key: const ValueKey('workspace-sidebar-frame'),
                          hidden: _sidebarHidden.value || forceHidden,
                          onExpandSidebar: forceHidden ? null : _toggleSidebar,
                          contentKey: const ValueKey('workspace-content'),
                          sidebar: Column(
                            children: <Widget>[
                              ValueListenableBuilder<int>(
                                valueListenable: _captureCount,
                                builder: (context, captureCount, _) =>
                                    _sidebarHeader(
                                      path,
                                      homeSelected: homeActive,
                                      captureCount: captureCount,
                                    ),
                              ),
                              Expanded(
                                child: ListenableBuilder(
                                  listenable: _sidebarSlot,
                                  builder: (context, _) =>
                                      _sidebarSlot.buildFor(context, path),
                                ),
                              ),
                              ListenableBuilder(
                                listenable: _sidebarFooterListenable,
                                builder: (context, _) => _sidebarFooter(path),
                              ),
                            ],
                          ),
                          content: panelContent!,
                        );
                      },
                    ),
                  ),
                ),
              ),
            ),
          ),
        );
      },
    );

    if (!Platform.isMacOS) return scaffold;

    return PlatformMenuBar(
      menus: [
        PlatformMenu(
          label: 'DontsKb',
          menus: [
            PlatformMenuItem(label: '快速收集', onSelected: _quickCapture),
            PlatformMenuItem(
              label: '设置',
              onSelected: () => _navigate('/settings'),
            ),
            PlatformMenuItem(label: '退出登录', onSelected: _signOut),
            PlatformMenuItem(
              label: '检查更新…',
              onSelected: () =>
                  _lifecycle.invokeMethod<void>('checkForUpdates'),
            ),
            if (PlatformProvidedMenuItem.hasMenu(
              PlatformProvidedMenuItemType.quit,
            ))
              const PlatformProvidedMenuItem(
                type: PlatformProvidedMenuItemType.quit,
              ),
          ],
        ),
        PlatformMenu(
          label: '导航',
          menus: [
            PlatformMenuItem(
              label: '搜索或执行命令',
              shortcut: const SingleActivator(
                LogicalKeyboardKey.keyK,
                meta: true,
              ),
              onSelected: _search,
            ),
            PlatformMenuItem(
              label: '切换侧栏',
              shortcut: const SingleActivator(
                LogicalKeyboardKey.backslash,
                meta: true,
              ),
              onSelected: _toggleSidebar,
            ),
            PlatformMenuItem(
              label: '新建页面…',
              shortcut: const SingleActivator(
                LogicalKeyboardKey.keyN,
                meta: true,
                alt: true,
              ),
              onSelected: () =>
                  _runDocumentCommand(DocumentWorkspaceCommand.create),
            ),
            PlatformMenuItem(
              label: '键盘快捷键',
              shortcut: const SingleActivator(
                LogicalKeyboardKey.slash,
                meta: true,
              ),
              onSelected: _showShortcuts,
            ),
            for (final (route, label, _, _) in workspacePrimarySections)
              PlatformMenuItem(
                label: label,
                onSelected: () => _navigate(route),
              ),
            PlatformMenuItem(
              label: '博客管理',
              onSelected: () => _navigate('/blog'),
            ),
          ],
        ),
        if (path == '/documents' &&
            _router.routeInformationProvider.value.uri.queryParameters
                .containsKey('id'))
          PlatformMenu(
            label: '编辑',
            menus: [
              PlatformMenuItem(
                label: '查找与替换…',
                shortcut: const SingleActivator(
                  LogicalKeyboardKey.keyF,
                  meta: true,
                ),
                onSelected: () => _documents.currentState?.openFindReplace(),
              ),
              PlatformMenuItem(
                label: '切换专注模式',
                shortcut: const SingleActivator(
                  LogicalKeyboardKey.keyF,
                  meta: true,
                  shift: true,
                ),
                onSelected: () => _documents.currentState?.toggleFocusMode(),
              ),
            ],
          ),
      ],
      child: scaffold,
    );
  }

  @override
  Widget build(BuildContext context) {
    final values = _preferences.values;
    final themeMode = switch (values?['theme']) {
      'light' => ThemeMode.light,
      'dark' => ThemeMode.dark,
      _ => ThemeMode.system,
    };
    return MultiProvider(
      providers: [
        ChangeNotifierProvider.value(value: widget.session),
        Provider.value(value: widget.session.api),
        Provider.value(value: _assets),
      ],
      child: buildWorkspaceShadApp(
        themeMode: themeMode,
        appBuilder: (context) => MaterialApp.router(
          title: 'DontsKb',
          debugShowCheckedModeBanner: false,
          theme: _lightTheme,
          darkTheme: _darkTheme,
          themeMode: themeMode,
          routerConfig: _router,
          builder: (context, child) => ShadAppBuilder(
            child: EditorAppearance(
              serif: values?['documentFont'] == 'serif',
              wide: values?['documentWidth'] == 'wide',
              child: AndroidUpdateNotice(
                session: widget.session,
                bridge: widget.androidUpdaterBridge,
                onOpenSettings: (version) => unawaited(
                  _navigate(_location('/settings', {'update': version})),
                ),
                child: AndroidShareInbox(
                  session: widget.session,
                  assets: _assets,
                  bridge: widget.androidShareBridge,
                  navigatorKey: _navigator,
                  onSaved: () => unawaited(_captures.currentState?.load()),
                  child: child ?? const SizedBox.shrink(),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }

  @override
  void dispose() {
    _lifecycle.setMethodCallHandler(null);
    widget.session.removeListener(_accountChanged);
    _preferences.removeListener(_handlePreferencesChanged);
    _preferences.dispose();
    _agentContext.dispose();
    _sidebarHidden.dispose();
    _sidebarSlot.dispose();
    _mobileNavSlot.dispose();
    _captureCount.dispose();
    _agentHasAttention.dispose();
    _themePreference.dispose();
    _router.dispose();
    super.dispose();
  }
}
