import 'dart:async';
import 'dart:io';

import 'package:dio/dio.dart' show CancelToken;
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
import '../features/agent/agent_screen.dart';
import '../features/agent/agent_workflow.dart';
import '../features/blog/blog_screen.dart';
import '../features/captures/android_share_inbox.dart';
import '../features/captures/captures_screen.dart';
import '../features/documents/document_reference.dart';
import '../features/documents/document_reference_dialog.dart';
import '../features/documents/documents_screen.dart';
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
import 'workspace_shell.dart';
import 'workspace_theme.dart';

enum _AccountAction { settings, trash, shortcuts, logout }

class DontsKbApp extends StatefulWidget {
  const DontsKbApp({
    super.key,
    required this.session,
    this.androidShareBridge,
    this.androidUpdaterBridge,
  });

  final SessionController session;
  final AndroidShareBridge? androidShareBridge;
  final AndroidUpdaterBridge? androidUpdaterBridge;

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
          AgentExcerpt? excerpt,
          AgentWorkflow? workflow,
        })?
      >(null);
  final _sidebarHidden = ValueNotifier(false);
  final _accountPopover = ShadPopoverController();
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

  bool _captureOnOpen = false;
  ({DocumentWorkspaceCommand command, String title, Account owner})?
  _documentCommandOnOpen;

  @override
  void initState() {
    super.initState();
    unawaited(_restoreSidebar());
    _router = GoRouter(
      navigatorKey: _navigator,
      initialLocation: '/documents',
      refreshListenable: widget.session,
      redirect: (context, state) {
        final login = state.matchedLocation == '/login';
        return widget.session.account == null
            ? (login ? null : '/login')
            : (login ? '/documents' : null);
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
          builder: (context, state, content) =>
              _workspace(state.uri.path, content),
          routes: [
            GoRoute(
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
                return ValueListenableBuilder<bool>(
                  valueListenable: _sidebarHidden,
                  builder: (context, sidebarHidden, _) => DocumentsScreen(
                    key: _documents,
                    hideSidebar: sidebarHidden,
                    api: widget.session.api,
                    authenticatedScope: _authenticatedAccount,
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
                      excerpt: null,
                      workflow: null,
                    ),
                    onAskAgentSelection: (id, excerpt) =>
                        _agentContext.value = (
                          path: '/documents',
                          id: id,
                          excerpt: excerpt,
                          workflow: null,
                        ),
                    onAskAgentDiagram: (workflow) => _agentContext.value = (
                      path: '/documents',
                      id: workflow.documentId,
                      excerpt: null,
                      workflow: workflow,
                    ),
                    onOpenBlog: (id) =>
                        _router.go(_location('/blog', {'document': id})),
                    onQuickCapture: _quickCapture,
                    onOpenCaptures: () => _navigate('/captures'),
                    onOpenCapture: _openCaptureResult,
                    sidebarHeader: _sidebarHeader('/documents'),
                    sidebarFooter: _sidebarFooter('/documents'),
                  ),
                );
              },
            ),
            GoRoute(
              path: '/captures',
              builder: (context, state) {
                if (_captureOnOpen) {
                  _captureOnOpen = false;
                  WidgetsBinding.instance.addPostFrameCallback(
                    (_) => _captures.currentState?.openQuickCapture(),
                  );
                }
                return ValueListenableBuilder<bool>(
                  valueListenable: _sidebarHidden,
                  builder: (context, hidden, _) => CapturesScreen(
                    key: _captures,
                    hideSidebar: hidden,
                    sidebarHeader: _sidebarHeader('/captures'),
                    sidebarFooter: _sidebarFooter('/captures'),
                    api: widget.session.api,
                    authenticatedScope: _authenticatedAccount,
                    agentOpen: () => _agentContext.value?.path == '/captures',
                    initialCaptureId: state.uri.queryParameters['id'],
                    onOpenDocument: (id) =>
                        _navigate(_location('/documents', {'id': id})),
                    onOpenAgent: (id) {
                      final panel = _agentContext.value;
                      _agentContext.value =
                          panel?.path == '/captures' && panel?.id == id
                          ? null
                          : (
                              path: '/captures',
                              id: id,
                              excerpt: null,
                              workflow: null,
                            );
                    },
                    onCloseAgent: () => _agentContext.value = null,
                  ),
                );
              },
            ),
            GoRoute(
              path: '/blog',
              builder: (context, state) => BlogScreen(
                key: _blog,
                api: widget.session.api,
                documentId: state.uri.queryParameters['document'],
                onOpenDocument: (id) =>
                    _navigate(_location('/documents', {'id': id})),
              ),
            ),
            GoRoute(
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
              ),
            ),
            GoRoute(
              path: '/agent',
              builder: (context, state) => ValueListenableBuilder<bool>(
                valueListenable: _sidebarHidden,
                builder: (context, hidden, _) => AgentScreen(
                  key: ValueKey(state.uri),
                  hideSidebar: hidden,
                  sidebarHeader: _sidebarHeader('/agent'),
                  sidebarFooter: _sidebarFooter('/agent'),
                  api: widget.session.api,
                  authenticatedScope: _authenticatedAccount,
                  onOpenSettings: _openAgentSettings,
                  documentId: state.uri.queryParameters['document'],
                  captureId: state.uri.queryParameters['capture'],
                  onReviewWorkflowDocument: _reviewWorkflowDocument,
                  onOpenDocument: (id) =>
                      _navigate(_location('/documents', {'id': id})),
                  beforeDocumentWrite: (_) => _canLeave(),
                ),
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

  Future<void> _navigate(String target) async {
    if (_router.routeInformationProvider.value.uri.toString() == target) return;
    if (await _canLeave(keepLocked: true) && mounted) {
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

  Future<void> _openAgentSettings(String? conversationId) async {
    if (!await _canLeave() || !mounted) return;
    await _router.push<void>(
      _location('/settings', {
        'section': 'agent',
        'conversation': ?conversationId,
      }),
    );
  }

  Future<void> _openContextAgentSettings(String? conversationId) async {
    final context = _navigator.currentContext;
    if (!mounted || context == null) return;
    await showDialog<void>(
      context: context,
      barrierColor: context.kb.scrim,
      builder: (context) {
        final kb = context.kb;
        final viewport = MediaQuery.sizeOf(context);
        return Dialog(
          backgroundColor: kb.surface,
          shape: RoundedRectangleBorder(borderRadius: kb.borderRadiusDialog),
          clipBehavior: Clip.antiAlias,
          child: ConstrainedBox(
            constraints: BoxConstraints(
              maxWidth: (viewport.width - 48).clamp(360.0, 960.0),
              maxHeight: (viewport.height * 0.86).clamp(400.0, 730.0),
            ),
            child: SettingsScreen(
              api: widget.session.api,
              accountPreferences: _preferences,
              onImported: _refreshImportedDocuments,
              onTrashRestored: _refreshRestoredItems,
              initialCategory: SettingsCategory.agent,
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

  static const _primarySections = [
    ('/agent', 'Agent', LucideIcons.sparkles, 'nav-agent'),
    ('/documents', '知识库', LucideIcons.bookOpen, 'nav-documents'),
    ('/captures', '收集箱', LucideIcons.inbox, 'nav-captures'),
    ('/blog', '博客管理', LucideIcons.globe, 'nav-blog'),
  ];

  void _accountChanged() => _preferences.bindOwner(widget.session.account?.id);

  void _handlePreferencesChanged() {
    if (!mounted) return;
    if (SchedulerBinding.instance.schedulerPhase ==
        SchedulerPhase.persistentCallbacks) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) setState(() {});
      });
    } else {
      setState(() {});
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

  Future<void> _selectAccountAction(_AccountAction action) => switch (action) {
    _AccountAction.settings => _openWorkspaceSettings(SettingsCategory.general),
    _AccountAction.trash => _openWorkspaceSettings(SettingsCategory.trash),
    _AccountAction.shortcuts => _openWorkspaceSettings(
      SettingsCategory.shortcuts,
    ),
    _AccountAction.logout => _signOut(),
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
      final choice = await showDialog<WorkspaceSearchChoice>(
        context: context,
        barrierColor: context.kb.scrim,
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
          final target = await showDialog<DocumentReference>(
            context: context,
            barrierColor: context.kb.scrim,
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
      await _navigate(_location('/captures', {'id': id}));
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
        return Scaffold(
          backgroundColor: kb.paper,
          body: Column(
            children: <Widget>[
              Container(
                height: kMacTitlebarHeight,
                padding: const EdgeInsets.symmetric(horizontal: 10),
                decoration: BoxDecoration(
                  color: kb.paper,
                  border: Border(
                    bottom: BorderSide(color: kb.line.withValues(alpha: 0.6)),
                  ),
                ),
                child: Row(
                  children: <Widget>[
                    const WindowDragArea(
                      child: SizedBox(
                        height: kMacTitlebarHeight,
                        child: MacTrafficLightSpacer(),
                      ),
                    ),
                    WorkspaceIconButton(
                      tooltip: '返回工作区',
                      icon: LucideIcons.arrowLeft,
                      onPressed: () => _navigate('/documents'),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: WindowDragArea(
                        child: Align(
                          alignment: Alignment.centerLeft,
                          child: Text(
                            '工具工作区',
                            style: kb.uiTextStyle(
                              fontSize: 13,
                              fontWeight: FontWeight.w600,
                              color: kb.fg,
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
                    onOpenCaptureAgent: (id) =>
                        _navigate(_location('/agent', {'capture': id})),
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
        final owner = widget.session.account?.id;
        if (!_preferences.ready) await _preferences.load();
        if (!mounted || owner == null || widget.session.account?.id != owner) {
          return;
        }
        await _preferences.update('theme', command);
        if (_preferences.status == AccountPreferencesStatus.failed) {
          final context = _navigator.currentContext;
          if (context != null && context.mounted) {
            final sonner = ShadSonner.maybeOf(context);
            if (sonner != null) {
              sonner.show(const ShadToast(title: Text('主题尚未保存，可在设置中重试。')));
            } else {
              ScaffoldMessenger.maybeOf(
                context,
              )?.showSnackBar(const SnackBar(content: Text('主题尚未保存，可在设置中重试。')));
            }
          }
        }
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
      id: '/agent',
      label: 'Agent',
      icon: LucideIcons.sparkles,
      keywords: ['助手'],
    ),
    (
      id: '/documents',
      label: '知识库',
      icon: LucideIcons.bookOpen,
      keywords: ['首页', '页面'],
    ),
    (id: '/captures', label: '收集箱', icon: LucideIcons.inbox, keywords: []),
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

  Widget _sidebarHeader(String path) => Builder(
    builder: (context) {
      final kb = context.kb;
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          SizedBox(
            height: kMacTitlebarHeight,
            child: Padding(
              padding: const EdgeInsets.only(left: 10, right: 8),
              child: Row(
                children: <Widget>[
                  Expanded(
                    child: WindowDragArea(
                      child: SizedBox(
                        height: kMacTitlebarHeight,
                        child: Row(
                          children: <Widget>[
                            const MacTrafficLightSpacer(),
                            Container(
                              width: 22,
                              height: 22,
                              decoration: BoxDecoration(
                                color: kb.accent,
                                borderRadius: kb.borderRadiusMenuItem,
                              ),
                              child: Icon(
                                LucideIcons.bookOpen,
                                size: 13,
                                color: kb.onPrimary,
                              ),
                            ),
                            const SizedBox(width: 8),
                            Expanded(
                              child: Text(
                                'DontsKb',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: kb.serifTextStyle(
                                  fontSize: 15,
                                  fontWeight: FontWeight.w700,
                                  height: 1.2,
                                  color: kb.fg,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                  WorkspaceIconButton(
                    key: const ValueKey('sidebar-collapse-button'),
                    tooltip:
                        WorkspaceMobileDrawerScope.maybeOf(context)
                                ?.isCompact ==
                            true
                        ? '关闭导航栏'
                        : '折叠侧栏',
                    icon: LucideIcons.panelLeftClose,
                    size: 28,
                    iconSize: 15,
                    onPressed: () {
                      final drawer = WorkspaceMobileDrawerScope.maybeOf(
                        context,
                      );
                      if (drawer != null && drawer.isCompact) {
                        drawer.closeDrawer();
                      } else {
                        _toggleSidebar();
                      }
                    },
                  ),
                ],
              ),
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(10, 2, 10, 0),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                _SidebarSearchButton(
                  onTap: () {
                    WorkspaceMobileDrawerScope.maybeOf(context)?.closeDrawer();
                    _search();
                  },
                ),
                const SizedBox(height: 10),
                for (final (route, label, icon, keyName) in _primarySections)
                  WorkspaceNavItem(
                    key: ValueKey(keyName),
                    label: label,
                    icon: icon,
                    selected: path == route,
                    onTap: () {
                      WorkspaceMobileDrawerScope.maybeOf(context)
                          ?.closeDrawer();
                      _navigate(route);
                    },
                  ),
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 8),
                  child: Container(
                    height: 1,
                    color: kb.line.withValues(alpha: 0.65),
                  ),
                ),
              ],
            ),
          ),
        ],
      );
    },
  );

  Widget _sidebarFooter(String path) => Builder(
    builder: (context) {
      final kb = context.kb;
      return Padding(
        padding: const EdgeInsets.fromLTRB(10, 6, 10, 10),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Container(height: 1, color: kb.line.withValues(alpha: 0.65)),
            const SizedBox(height: 6),
            WorkspaceNavItem(
              key: const ValueKey('nav-settings'),
              label: '设置',
              icon: LucideIcons.settings,
              selected: path == '/settings',
              onTap: () {
                WorkspaceMobileDrawerScope.maybeOf(context)?.closeDrawer();
                _navigate('/settings');
              },
            ),
            const SizedBox(height: 2),
            Row(
              children: <Widget>[
                Expanded(
                  child: ShadPopover(
                    controller: _accountPopover,
                    padding: const EdgeInsets.all(4),
                    decoration: ShadDecoration(
                      color: kb.surface,
                      shadows: kb.shadowOverlay,
                      border: ShadBorder.all(
                        radius: kb.borderRadiusCard,
                        width: 0,
                      ),
                    ),
                    popover: (_) => SizedBox(
                      width: 184,
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: <Widget>[
                          _AccountPopoverOption(
                            icon: LucideIcons.settings,
                            label: '设置',
                            onTap: () {
                              _accountPopover.hide();
                              WorkspaceMobileDrawerScope.maybeOf(context)
                                  ?.closeDrawer();
                              _selectAccountAction(_AccountAction.settings);
                            },
                          ),
                          _AccountPopoverOption(
                            icon: LucideIcons.trash2,
                            label: '回收站',
                            onTap: () {
                              _accountPopover.hide();
                              WorkspaceMobileDrawerScope.maybeOf(context)
                                  ?.closeDrawer();
                              _selectAccountAction(_AccountAction.trash);
                            },
                          ),
                          _AccountPopoverOption(
                            icon: LucideIcons.keyboard,
                            label: '键盘快捷键',
                            onTap: () {
                              _accountPopover.hide();
                              WorkspaceMobileDrawerScope.maybeOf(context)
                                  ?.closeDrawer();
                              _selectAccountAction(_AccountAction.shortcuts);
                            },
                          ),
                          Padding(
                            padding: const EdgeInsets.symmetric(vertical: 3),
                            child: Divider(height: 1, color: kb.line),
                          ),
                          _AccountPopoverOption(
                            icon: LucideIcons.logOut,
                            label: '退出登录',
                            destructive: true,
                            onTap: () {
                              _accountPopover.hide();
                              WorkspaceMobileDrawerScope.maybeOf(context)
                                  ?.closeDrawer();
                              _selectAccountAction(_AccountAction.logout);
                            },
                          ),
                        ],
                      ),
                    ),
                    child: Tooltip(
                      message: '账户',
                      child: _AccountMenuTrigger(
                        key: const ValueKey('sidebar-account-menu'),
                        username: widget.session.account?.username ?? '',
                        onTap: _accountPopover.toggle,
                      ),
                    ),
                  ),
                ),
                const SizedBox(width: 4),
                WorkspaceIconButton(
                  key: const ValueKey('sidebar-quick-capture-button'),
                  tooltip: '快速收集',
                  icon: LucideIcons.plus,
                  size: 30,
                  iconSize: 15,
                  onPressed: () {
                    WorkspaceMobileDrawerScope.maybeOf(context)?.closeDrawer();
                    _quickCapture();
                  },
                ),
              ],
            ),
          ],
        ),
      );
    },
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
          backgroundColor: kb.surface,
          shape: RoundedRectangleBorder(borderRadius: kb.borderRadiusDialog),
          clipBehavior: Clip.antiAlias,
          child: ConstrainedBox(
            constraints: BoxConstraints(
              maxWidth: (viewport.width - 40).clamp(320.0, 420.0),
              maxHeight: (viewport.height * 0.85).clamp(360.0, 520.0),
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
        panel = Material(
          color: context.kb.panel,
          child: AgentScreen(
            key: ValueKey((path, target)),
            api: widget.session.api,
            authenticatedScope: _authenticatedAccount,
            onOpenSettings: _openContextAgentSettings,
            documentId: document ? target : null,
            captureId: document ? null : target,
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
          ),
        );
      }

      return WorkspaceContextPanelHost(
        open: isOpen,
        content: content!,
        panel: panel,
        onDismiss: () => _agentContext.value = null,
      );
    },
  );

  Future<void> _handleBackNavigation(String path) async {
    if (_agentContext.value != null) {
      _agentContext.value = null;
      return;
    }
    if (path != '/documents') {
      await _navigate('/documents');
      return;
    }
    if (await _canLeave(keepLocked: true) && mounted) {
      await SystemNavigator.pop();
    }
  }

  Widget _workspace(String path, Widget content) {
    final sidebarInsideContent =
        path == '/documents' || path == '/captures' || path == '/agent';
    final scaffold = Builder(
      builder: (context) {
        final compact = isCompactViewport(context);
        final topInset = MediaQuery.paddingOf(context).top;
        final keyboardOpen = MediaQuery.viewInsetsOf(context).bottom > 120;
        final showBottomNav = compact && !keyboardOpen;

        return PopScope(
          canPop: !Platform.isAndroid,
          onPopInvokedWithResult: (didPop, _) {
            if (!didPop && Platform.isAndroid) {
              unawaited(_handleBackNavigation(path));
            }
          },
          child: Scaffold(
            body: SafeArea(
              top: topInset > 0,
              bottom: false,
              child: Column(
                children: <Widget>[
                  Expanded(
                    child: _sessionGate(
                      ValueListenableBuilder<bool>(
                        valueListenable: _sidebarHidden,
                        child: _contextPanel(path, content),
                        builder: (context, hidden, panelContent) =>
                            WorkspaceSidebarFrame(
                              hidden: hidden,
                              onExpandSidebar: _toggleSidebar,
                              contentKey: const ValueKey('workspace-content'),
                              sidebar: sidebarInsideContent
                                  ? null
                                  : Column(
                                      children: <Widget>[
                                        _sidebarHeader(path),
                                        const Spacer(),
                                        _sidebarFooter(path),
                                      ],
                                    ),
                              content: panelContent!,
                            ),
                      ),
                    ),
                  ),
                  if (showBottomNav)
                    _MobileBottomNav(
                      key: const ValueKey('mobile-bottom-nav'),
                      currentPath: path,
                      onSelect: (target) => unawaited(_navigate(target)),
                    ),
                ],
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
            for (final (route, label, _, _) in _primarySections)
              PlatformMenuItem(
                label: label,
                onSelected: () => _navigate(route),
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
          theme: workspaceTheme(Brightness.light),
          darkTheme: workspaceTheme(Brightness.dark),
          themeMode: themeMode,
          routerConfig: _router,
          builder: (context, child) => ShadAppBuilder(
            child: EditorAppearance(
              serif: values?['documentFont'] == 'serif',
              wide: values?['documentWidth'] == 'wide',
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
    _accountPopover.dispose();
    _router.dispose();
    super.dispose();
  }
}

class _SidebarSearchButton extends StatefulWidget {
  const _SidebarSearchButton({required this.onTap});

  final VoidCallback onTap;

  @override
  State<_SidebarSearchButton> createState() => _SidebarSearchButtonState();
}

class _SidebarSearchButtonState extends State<_SidebarSearchButton> {
  bool _hovered = false;
  bool _focused = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Semantics(
      button: true,
      label: '搜索或执行命令',
      child: Focus(
        onFocusChange: (focused) => setState(() => _focused = focused),
        onKeyEvent: (node, event) {
          if (event is KeyDownEvent &&
              (event.logicalKey == LogicalKeyboardKey.enter ||
                  event.logicalKey == LogicalKeyboardKey.space)) {
            widget.onTap();
            return KeyEventResult.handled;
          }
          return KeyEventResult.ignored;
        },
        child: MouseRegion(
          cursor: SystemMouseCursors.click,
          onEnter: (_) => setState(() => _hovered = true),
          onExit: (_) => setState(() => _hovered = false),
          child: GestureDetector(
            key: const ValueKey('sidebar-search-button'),
            behavior: HitTestBehavior.opaque,
            onTap: widget.onTap,
            child: AnimatedContainer(
              duration: KbMotion.fastOf(context),
              curve: KbMotion.curve,
              height: 33,
              padding: const EdgeInsets.symmetric(horizontal: 9),
              decoration: BoxDecoration(
                color: _hovered
                    ? Color.alphaBlend(kb.hover, kb.surface)
                    : kb.surface,
                borderRadius: kb.borderRadiusControl,
                border: _focused
                    ? Border.all(color: kb.primary, width: 1.5)
                    : null,
                boxShadow: _hovered ? kb.shadowSurface : kb.shadowCard,
              ),
              child: Row(
                children: <Widget>[
                  Icon(LucideIcons.search, size: 14, color: kb.fgMuted),
                  const SizedBox(width: 7),
                  Expanded(
                    child: Text(
                      '搜索或执行命令',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: kb.uiTextStyle(
                        fontSize: 12.5,
                        color: kb.fgMuted,
                        height: 1.2,
                      ),
                    ),
                  ),
                  const SizedBox(width: 6),
                  const KbKbd('⌘K', fontSize: 10.5),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _AccountMenuTrigger extends StatefulWidget {
  const _AccountMenuTrigger({
    super.key,
    required this.username,
    required this.onTap,
  });

  final String username;
  final VoidCallback onTap;

  @override
  State<_AccountMenuTrigger> createState() => _AccountMenuTriggerState();
}

class _AccountMenuTriggerState extends State<_AccountMenuTrigger> {
  bool _hovered = false;
  bool _focused = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return Semantics(
      button: true,
      label: '账户',
      child: Focus(
        onFocusChange: (focused) => setState(() => _focused = focused),
        onKeyEvent: (_, event) {
          if (event is KeyDownEvent &&
              (event.logicalKey == LogicalKeyboardKey.enter ||
                  event.logicalKey == LogicalKeyboardKey.space)) {
            widget.onTap();
            return KeyEventResult.handled;
          }
          return KeyEventResult.ignored;
        },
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
              height: 32,
              padding: const EdgeInsets.symmetric(horizontal: 8),
              decoration: BoxDecoration(
                color: _hovered ? kb.hover : Colors.transparent,
                borderRadius: kb.borderRadiusMenuItem,
                border: _focused
                    ? Border.all(color: kb.primary, width: 1.5)
                    : null,
              ),
              child: Row(
                children: <Widget>[
                  Container(
                    width: 20,
                    height: 20,
                    decoration: BoxDecoration(
                      color: kb.subtle,
                      borderRadius: kb.borderRadiusMenuItem,
                    ),
                    alignment: Alignment.center,
                    child: Icon(LucideIcons.user, size: 12, color: kb.fg),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      widget.username,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: kb.uiTextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w500,
                        color: kb.fg,
                      ),
                    ),
                  ),
                  Icon(LucideIcons.chevronsUpDown, size: 13, color: kb.fgFaint),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _MobileBottomNav extends StatelessWidget {
  const _MobileBottomNav({
    super.key,
    required this.currentPath,
    required this.onSelect,
  });

  final String currentPath;
  final ValueChanged<String> onSelect;

  static const _destinations = <(String, String, IconData, String)>[
    ('/documents', '知识库', LucideIcons.bookOpen, 'mobile-nav-documents'),
    ('/captures', '收集箱', LucideIcons.inbox, 'mobile-nav-captures'),
    ('/agent', 'Agent', LucideIcons.sparkles, 'mobile-nav-agent'),
    ('/blog', '博客', LucideIcons.globe, 'mobile-nav-blog'),
    ('/settings', '设置', LucideIcons.settings, 'mobile-nav-settings'),
  ];

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    return DecoratedBox(
      decoration: BoxDecoration(
        color: kb.surface,
        border: Border(top: BorderSide(color: kb.line)),
      ),
      child: SafeArea(
        top: false,
        child: SizedBox(
          height: 54,
          child: Row(
            children: <Widget>[
              for (final (route, label, icon, keyName) in _destinations)
                Expanded(
                  child: Semantics(
                    button: true,
                    selected: currentPath == route,
                    label: label,
                    child: InkWell(
                      key: ValueKey(keyName),
                      splashFactory: NoSplash.splashFactory,
                      onTap: () => onSelect(route),
                      child: Column(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: <Widget>[
                          Icon(
                            icon,
                            size: 18,
                            color: currentPath == route
                                ? kb.primary
                                : kb.fgMuted,
                          ),
                          const SizedBox(height: 2),
                          Text(
                            label,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: kb.uiTextStyle(
                              fontSize: 10.5,
                              fontWeight: currentPath == route
                                  ? FontWeight.w600
                                  : FontWeight.w400,
                              color: currentPath == route
                                  ? kb.primary
                                  : kb.fgMuted,
                            ),
                          ),
                        ],
                      ),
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

class _AccountPopoverOption extends StatefulWidget {
  const _AccountPopoverOption({
    required this.icon,
    required this.label,
    required this.onTap,
    this.destructive = false,
  });

  final IconData icon;
  final String label;
  final VoidCallback onTap;
  final bool destructive;

  @override
  State<_AccountPopoverOption> createState() => _AccountPopoverOptionState();
}

class _AccountPopoverOptionState extends State<_AccountPopoverOption> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final kb = context.kb;
    final fg = widget.destructive ? kb.danger : kb.fg;
    final iconColor = widget.destructive ? kb.danger : kb.fgMuted;
    final hoverBg = widget.destructive ? kb.dangerTint : kb.hover;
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
            color: _hovered ? hoverBg : Colors.transparent,
            borderRadius: kb.borderRadiusMenuItem,
          ),
          child: Row(
            children: <Widget>[
              Icon(widget.icon, size: 14, color: iconColor),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  widget.label,
                  style: kb.uiTextStyle(fontSize: 13, color: fg),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
