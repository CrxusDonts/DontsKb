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
import '../features/agent/agent_conversation_draft.dart';
import '../features/agent/agent_excerpt.dart';
import '../features/agent/agent_location.dart';
import '../features/agent/agent_screen.dart';
import '../features/agent/agent_settings.dart';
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

part 'dontskb_app_commands.dart';
part 'dontskb_app_routes.dart';
part 'dontskb_app_workspace.dart';

String _appLocation(String path, Map<String, String> query) =>
    Uri(path: path, queryParameters: query).toString();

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
  static const Set<String> _primaryPaths = <String>{
    '/agent',
    '/captures',
    '/documents',
  };
  final _documents = GlobalKey<DocumentsScreenState>();
  final _captures = GlobalKey<CapturesScreenState>();
  final _blog = GlobalKey<BlogScreenState>();
  final _tool = GlobalKey<ToolWorkspaceState>();
  final _settings = GlobalKey<SettingsScreenState>();
  final _sidebarFrame = GlobalKey<WorkspaceSidebarFrameState>();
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
  late final _mobileShellListenable = Listenable.merge([
    _captureCount,
    _agentHasAttention,
    widget.session,
    _themePreference,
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

  bool get _isMobile =>
      widget.isMobile ?? (Platform.isAndroid || Platform.isIOS);
  String get _defaultHomePath => _isMobile ? '/agent' : '/documents';
  late String _lastPrimaryPath = _defaultHomePath;

  AgentDraftBook _agentDrafts = {};
  String? _draftOwner;
  bool _captureOnOpen = false;
  ({DocumentWorkspaceCommand command, String title, Account owner})?
  _documentCommandOnOpen;

  @override
  void initState() {
    super.initState();
    unawaited(_restoreSidebar());
    _router = _createRouter();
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

  void _openDocument(String id, {String? blockId}) {
    _agentContext.value = null;
    _router.go(_appLocation('/documents', {'id': id, 'block': ?blockId}));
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

  void _refreshAfterAgentBusiness({String? documentId}) {
    WorkspaceHome.clearCacheForApi(widget.session.api);
    if (documentId != null && documentId.isNotEmpty) {
      unawaited(_documents.currentState?.refreshAfterAgent(documentId));
    } else {
      unawaited(_documents.currentState?.refreshDocumentList());
    }
    unawaited(_captures.currentState?.load());
    unawaited(_blog.currentState?.refreshAfterAgent());
    unawaited(_preferences.load());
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

  void _recordPrimaryPath(String path) {
    if (_primaryPaths.contains(path)) {
      _lastPrimaryPath = path;
    }
  }

  Future<void> _backToPrimary() async {
    if (_router.canPop()) {
      _router.pop();
      return;
    }
    final target = _primaryPaths.contains(_lastPrimaryPath)
        ? _lastPrimaryPath
        : _defaultHomePath;
    await _navigate(target);
  }

  Future<void> _handleBackNavigation(Uri uri) async {
    final path = uri.path;
    // 1. Close open companion Agent Sheet / split pane.
    if (_agentContext.value != null) {
      _agentContext.value = null;
      return;
    }
    // 2. Close open mobile slide-over drawer (Agent session drawer).
    if (_sidebarFrame.currentState?.closeMobileDrawerIfOpen() ?? false) {
      return;
    }
    // 3. Secondary page back navigation.
    if (path == '/agent' && readAgentLocation(uri).view != AgentView.home) {
      await _navigate('/agent');
      return;
    }
    if (path == '/captures' &&
        (await _captures.currentState?.handleBack() ?? false)) {
      return;
    }
    if (path == '/blog') {
      if (await _blog.currentState?.closePostEditor() ?? false) {
        return;
      }
      await _backToPrimary();
      return;
    }
    if (path == '/settings') {
      await _backToPrimary();
      return;
    }
    if (path == '/documents' &&
        ((uri.queryParameters['id']?.isNotEmpty ?? false) ||
            uri.queryParameters['view'] == 'all')) {
      await _navigate('/documents');
      return;
    }
    // 4. Non-default primary tab returns to default home (/agent on mobile).
    if (path != _defaultHomePath) {
      await _navigate(_defaultHomePath);
      return;
    }
    // 5. Already on default home root -> confirm canLeave then exit app.
    if (await _canLeave(keepLocked: true) && mounted) {
      await SystemNavigator.pop();
    }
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
      child: WorkspaceDeviceScope(
        isMobile: _isMobile,
        child: buildWorkspaceShadApp(
          themeMode: themeMode,
          appBuilder: (context) => MaterialApp.router(
            title: 'DontsApp',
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
                    _navigate(_appLocation('/settings', {'update': version})),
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
