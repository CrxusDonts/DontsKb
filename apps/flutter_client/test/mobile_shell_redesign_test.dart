import 'package:dio/dio.dart';
import 'package:dontskb_client/app/dontskb_app.dart';
import 'package:dontskb_client/app/responsive_layout.dart';
import 'package:dontskb_client/app/workspace_shell.dart';
import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/data/asset_service.dart';
import 'package:dontskb_client/data/session.dart';
import 'package:dontskb_client/features/agent/agent_screen.dart';
import 'package:dontskb_client/features/blog/blog_screen_chrome.dart';
import 'package:dontskb_client/features/captures/capture_repository.dart';
import 'package:dontskb_client/features/documents/documents_screen.dart';
import 'package:dontskb_client/features/settings/settings_navigation.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';
import 'package:file_selector/file_selector.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:multi_split_view/multi_split_view.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import 'support/device_clock.dart';

class _TestSessionStore implements SessionStore {
  String? token = 'fixture-token';

  @override
  Future<void> delete(String origin) async => token = null;

  @override
  Future<String?> read(String origin) async => token;

  @override
  Future<void> write(String origin, String token) async => this.token = token;
}

class _RecordedRequest {
  _RecordedRequest(this.method, this.path, this.data);

  final String method;
  final String path;
  final Object? data;
}

({SessionController session, List<_RecordedRequest> requests}) _createSession({
  String createdCaptureId = '11111111-1111-4111-8111-111111111111',
}) {
  final requests = <_RecordedRequest>[];
  final dio = Dio();
  dio.interceptors.add(
    InterceptorsWrapper(
      onRequest: (request, handler) {
        requests.add(
          _RecordedRequest(request.method, request.uri.path, request.data),
        );
        final path = request.uri.path;
        Object? data;
        if (request.method == 'POST' && path == '/api/v1/captures') {
          data = {
            'id': createdCaptureId,
            'revision': 1,
            'capture': {
              'id': createdCaptureId,
              'revision': 1,
              'kind': 'note',
              'rawText': (request.data as Map?)?['rawText'] ?? '',
              'status': 'ready',
              'tags': (request.data as Map?)?['tags'] ?? const <Object>[],
              'assets': const <Object>[],
              'entries': const <Object>[],
            },
          };
        } else if (request.method == 'POST' &&
            path == '/api/v1/assets/uploads') {
          final body = request.data as Map;
          data = <String, dynamic>{
            'status': 'completed',
            'asset': <String, dynamic>{
              'id': 'asset-1',
              'fileName': body['fileName'],
              'contentType': body['contentType'],
              'size': body['size'],
              'sha256': body['sha256'],
            },
          };
        } else {
          data = switch (path) {
            '/api/v1/auth/me' => {'id': 'user-1', 'username': '林深'},
            '/api/v1/navigation' => {'recent': <Object>[]},
            '/api/v1/document-tree' => <Object>[],
            '/api/v1/captures' => {'items': <Object>[]},
            '/api/v1/captures/stats' => {'total': 2},
            '/api/v1/captures/tags' => {'items': <Object>[]},
            '/api/v1/agent/conversations' => <Object>[],
            '/api/v1/agent/approval-settings' => {'defaultMode': 'default'},
            '/api/v1/agent/model-profiles' => {
              'revision': 1,
              'items': <Object>[],
            },
            '/api/v1/blog/site' => {'title': '博客', 'subtitle': ''},
            '/api/v1/blog/posts' => <Object>[],
            '/api/v1/blog/tags' => <Object>[],
            '/api/v1/workspace/activity' => {
              'from': '2026-11-25',
              'to': '2026-12-08',
              'editedPages': 5,
              'newCaptures': 9,
              'activeConversations': 3,
              'activeDays': 11,
              'days': [
                {
                  'date': '2026-12-07',
                  'editedPages': 2,
                  'newCaptures': 3,
                  'activeConversations': 1,
                },
                {
                  'date': '2026-12-08',
                  'editedPages': 1,
                  'newCaptures': 2,
                  'activeConversations': 1,
                },
              ],
            },
            '/api/v1/settings/preferences' => {
              'theme': 'system',
              'documentFont': 'sans',
              'documentWidth': 'standard',
            },
            _ => <Object>[],
          };
        }
        handler.resolve(
          Response(
            requestOptions: request,
            statusCode: 200,
            data: {'code': 'success', 'data': data},
          ),
        );
      },
    ),
  );
  final session = SessionController(
    origin: Uri.parse('https://test.invalid'),
    store: _TestSessionStore(),
    dio: dio,
  );
  return (session: session, requests: requests);
}

Widget _wrapApp(
  Widget child, {
  bool? isMobile,
  Brightness brightness = Brightness.light,
}) {
  final widget = buildWorkspaceShadApp(
    themeMode: brightness == Brightness.dark ? ThemeMode.dark : ThemeMode.light,
    appBuilder: (_) => MaterialApp(
      theme: workspaceTheme(Brightness.light),
      darkTheme: workspaceTheme(Brightness.dark),
      themeMode: brightness == Brightness.dark
          ? ThemeMode.dark
          : ThemeMode.light,
      builder: (_, inner) => ShadAppBuilder(child: inner),
      home: Scaffold(body: child),
    ),
  );
  return isMobile == null
      ? widget
      : WorkspaceDeviceScope(isMobile: isMobile, child: widget);
}

void main() {
  mockDeviceClock();

  setUp(() {
    KbMotion.disableContinuousAnimations = true;
  });

  tearDown(() {
    KbMotion.disableContinuousAnimations = false;
    WorkspaceSidebarFrame.resetSharedWidthsForTesting();
  });

  group('responsive_layout.dart viewport tiers', () {
    Future<
      ({
        WorkspaceViewportMode mode,
        bool singlePane,
        bool foldableWide,
        bool dragDisabled,
        bool touchMobile,
      })
    >
    probeViewport(WidgetTester tester, Size size, {bool? isMobile}) async {
      tester.view.physicalSize = size;
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      late WorkspaceViewportMode mode;
      late bool singlePane;
      late bool foldableWide;
      late bool dragDisabled;
      late bool touchMobile;

      await tester.pumpWidget(
        _wrapApp(
          Builder(
            builder: (context) {
              mode = workspaceViewportModeOf(context);
              singlePane = isMobileSinglePane(context);
              foldableWide = isFoldableWide(context);
              dragDisabled = isTouchDragDisabled(context);
              touchMobile = isTouchMobileDevice(context);
              return const SizedBox.shrink();
            },
          ),
          isMobile: isMobile,
        ),
      );
      return (
        mode: mode,
        singlePane: singlePane,
        foldableWide: foldableWide,
        dragDisabled: dragDisabled,
        touchMobile: touchMobile,
      );
    }

    testWidgets('classifies Xiaomi 18 Fold cover (424x622) as compact', (
      tester,
    ) async {
      final result = await probeViewport(
        tester,
        const Size(424, 622),
        isMobile: true,
      );
      expect(result.mode, WorkspaceViewportMode.compact);
      expect(result.singlePane, isTrue);
      expect(result.foldableWide, isFalse);
      expect(result.dragDisabled, isTrue);
      expect(result.touchMobile, isTrue);
    });

    testWidgets(
      'classifies unfolded portrait foldable (640x840) as foldablePortrait',
      (tester) async {
        final result = await probeViewport(
          tester,
          const Size(640, 840),
          isMobile: true,
        );
        expect(result.mode, WorkspaceViewportMode.foldablePortrait);
        expect(result.singlePane, isTrue);
        expect(result.foldableWide, isFalse);
        expect(result.dragDisabled, isTrue);
      },
    );

    testWidgets(
      'classifies Xiaomi 18 Fold unfolded (840x590) as foldableWide',
      (tester) async {
        final result = await probeViewport(
          tester,
          const Size(840, 590),
          isMobile: true,
        );
        expect(result.mode, WorkspaceViewportMode.foldableWide);
        expect(result.singlePane, isFalse);
        expect(result.foldableWide, isTrue);
        expect(result.dragDisabled, isTrue);
      },
    );

    testWidgets('classifies desktop (1280x800) as desktop with drag enabled', (
      tester,
    ) async {
      final result = await probeViewport(
        tester,
        const Size(1280, 800),
        isMobile: false,
      );
      expect(result.mode, WorkspaceViewportMode.desktop);
      expect(result.singlePane, isFalse);
      expect(result.foldableWide, isFalse);
      expect(result.dragDisabled, isFalse);
      expect(result.touchMobile, isFalse);
    });
  });

  group('WorkspaceMobileTopBar & WorkspaceMobileFab', () {
    testWidgets(
      'renders 48dp top bar with 3-segment capsule (Agent | 收集 | 文档), well pill, dots, swipe switch, avatar, and 52dp glow FAB',
      (tester) async {
        tester.view.physicalSize = const Size(424, 622);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);

        var currentPath = '/agent';
        var accountOpened = 0;
        var quickCaptureOpened = 0;

        await tester.pumpWidget(
          StatefulBuilder(
            builder: (context, setState) => _wrapApp(
              WorkspaceMobileShellScope(
                mode: WorkspaceViewportMode.compact,
                isMobile: true,
                currentPath: currentPath,
                captureCount: 4,
                agentHasAttention: true,
                username: '林深',
                onNavigate: (next) => setState(() => currentPath = next),
                onSearch: () {},
                onOpenAccountSheet: () => accountOpened++,
                onOpenQuickCapture: () => quickCaptureOpened++,
                onBackToPrimary: () {},
                child: Stack(
                  fit: StackFit.expand,
                  children: const <Widget>[
                    Align(
                      alignment: Alignment.topCenter,
                      child: WorkspaceMobileTopBar(
                        leading: Icon(LucideIcons.menu, size: 18),
                      ),
                    ),
                    WorkspaceMobileFab(),
                  ],
                ),
              ),
              isMobile: true,
            ),
          ),
        );
        await tester.pumpAndSettle();

        // Top bar height is 48dp; capsule height is 36dp.
        expect(tester.getSize(find.byType(WorkspaceMobileTopBar)).height, 48.0);
        expect(
          tester.getSize(find.byKey(const ValueKey('mobile-top-nav-capsule')))
              .height,
          36.0,
        );

        // Segment order: Agent -> 收集 -> 文档.
        final agentTab = find.byKey(const ValueKey('mobile-top-nav-agent'));
        final capturesTab = find.byKey(
          const ValueKey('mobile-top-nav-captures'),
        );
        final docsTab = find.byKey(const ValueKey('mobile-top-nav-documents'));
        expect(
          tester.getTopLeft(agentTab).dx,
          lessThan(tester.getTopLeft(capturesTab).dx),
        );
        expect(
          tester.getTopLeft(capturesTab).dx,
          lessThan(tester.getTopLeft(docsTab).dx),
        );

        // Active pill strictly uses `well` fill (not glow).
        final pill = tester.widget<DecoratedBox>(
          find.byKey(const ValueKey('mobile-top-nav-active-pill')),
        );
        final decoration = pill.decoration as BoxDecoration;
        expect(decoration.color, KbTokens.light.well);
        expect(decoration.color, isNot(KbTokens.light.glow));

        // Attention & capture dots visible.
        expect(
          find.byKey(const ValueKey('mobile-top-nav-agent-dot')),
          findsOneWidget,
        );
        expect(
          find.byKey(const ValueKey('mobile-top-nav-captures-dot')),
          findsOneWidget,
        );

        // Swipe left across capsule switches /agent -> /captures.
        await tester.fling(
          find.byKey(const ValueKey('mobile-top-nav-capsule')),
          const Offset(-80, 0),
          400,
        );
        await tester.pumpAndSettle();
        expect(currentPath, '/captures');

        // Swipe left again switches /captures -> /documents.
        await tester.fling(
          find.byKey(const ValueKey('mobile-top-nav-capsule')),
          const Offset(-80, 0),
          400,
        );
        await tester.pumpAndSettle();
        expect(currentPath, '/documents');

        // Swipe right switches /documents -> /captures.
        await tester.fling(
          find.byKey(const ValueKey('mobile-top-nav-capsule')),
          const Offset(80, 0),
          400,
        );
        await tester.pumpAndSettle();
        expect(currentPath, '/captures');

        // Avatar opens account sheet.
        expect(find.text('林'), findsOneWidget);
        await tester.tap(find.byKey(const ValueKey('mobile-top-bar-avatar')));
        await tester.pumpAndSettle();
        expect(accountOpened, 1);

        // 52dp warm-glow FAB triggers quick capture.
        final fabFinder = find.byKey(const ValueKey('mobile-floating-fab'));
        expect(tester.getSize(fabFinder), const Size(52, 52));
        expect(tester.widget<KbGlassCircleButton>(fabFinder).glow, isTrue);
        await tester.tap(fabFinder);
        await tester.pumpAndSettle();
        expect(quickCaptureOpened, 1);
      },
    );
  });

  group('WorkspaceMobileAccountSheet', () {
    testWidgets(
      'displays username, 3-way theme toggle, expandable writing activity heatmap without BackdropFilter, and 52dp action rows',
      (tester) async {
        tester.view.physicalSize = const Size(424, 622);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);

        final fixture = _createSession();
        addTearDown(fixture.session.dispose);

        String? selectedTheme;
        var searchTapped = 0;
        var blogTapped = 0;
        var trashTapped = 0;
        var settingsTapped = 0;
        var signOutTapped = 0;

        await tester.pumpWidget(
          _wrapApp(
            Builder(
              builder: (context) => Center(
                child: ElevatedButton(
                  onPressed: () => showWorkspaceMobileAccountSheet(
                    context: context,
                    api: fixture.session.api,
                    authorized: () => true,
                    username: '林深',
                    themePreference: 'system',
                    onSelectTheme: (next) => selectedTheme = next,
                    onSearch: () => searchTapped++,
                    onOpenBlog: () => blogTapped++,
                    onOpenTrash: () => trashTapped++,
                    onOpenSettings: () => settingsTapped++,
                    onSignOut: () => signOutTapped++,
                  ),
                  child: const Text('open-sheet'),
                ),
              ),
            ),
            isMobile: true,
          ),
        );

        await tester.tap(find.text('open-sheet'));
        await tester.pumpAndSettle();

        expect(find.text('林深'), findsOneWidget);
        expect(find.text('近 30 天活跃 11 天'), findsOneWidget);
        expect(find.text('编辑 5 篇 · 收集 9 条'), findsOneWidget);

        // Switch theme via 3-way toggle.
        await tester.tap(find.byKey(const ValueKey('account-sheet-theme-dark')));
        await tester.pumpAndSettle();
        expect(selectedTheme, 'dark');

        // Expand writing activity heatmap inline and verify zero BackdropFilter.
        expect(
          find.byKey(const ValueKey('account-sheet-activity-heatmap')),
          findsNothing,
        );
        await tester.tap(
          find.byKey(const ValueKey('account-sheet-activity-toggle')),
        );
        await tester.pumpAndSettle();
        expect(
          find.byKey(const ValueKey('account-sheet-activity-heatmap')),
          findsOneWidget,
        );
        expect(find.byType(BackdropFilter), findsNothing);

        // Verify 52dp row heights.
        expect(
          tester.getSize(find.byKey(const ValueKey('account-sheet-blog')))
              .height,
          greaterThanOrEqualTo(52.0),
        );
        expect(
          tester.getSize(find.byKey(const ValueKey('account-sheet-settings')))
              .height,
          greaterThanOrEqualTo(52.0),
        );

        // Tap settings closes sheet and invokes callback.
        await tester.ensureVisible(
          find.byKey(const ValueKey('account-sheet-settings')),
        );
        await tester.tap(find.byKey(const ValueKey('account-sheet-settings')));
        await tester.pumpAndSettle();
        expect(settingsTapped, 1);
        expect(searchTapped, 0);
        expect(blogTapped, 0);
        expect(trashTapped, 0);
        expect(signOutTapped, 0);
      },
    );
  });

  group('WorkspaceQuickCaptureSheet', () {
    testWidgets(
      'supports plain save, secondary save-and-open-agent, tags, and file picking',
      (tester) async {
        tester.view.physicalSize = const Size(424, 622);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);

        final fixture = _createSession();
        addTearDown(fixture.session.dispose);
        final api = fixture.session.api;
        final assets = AssetService(api);
        final results = <WorkspaceQuickCaptureResult?>[];

        await tester.pumpWidget(
          _wrapApp(
            Builder(
              builder: (context) => Center(
                child: ElevatedButton(
                  onPressed: () async {
                    final result = await showWorkspaceQuickCaptureSheet(
                      context: context,
                      api: api,
                      assets: assets,
                      authenticatedScope: () => 'user-1',
                      repository: CaptureRepository(
                        request: (method, path, {data, query}) =>
                            api.post(path, data: data, query: query),
                      ),
                      pickFiles: () async => <XFile>[
                        XFile.fromData(
                          Uint8List.fromList(<int>[1, 2, 3, 4]),
                          name: 'sketch.png',
                          path: 'sketch.png',
                          mimeType: 'image/png',
                        ),
                      ],
                    );
                    results.add(result);
                  },
                  child: const Text('open-capture'),
                ),
              ),
            ),
            isMobile: true,
          ),
        );

        // 1. Plain Save with text, inline tag, and picked file.
        await tester.tap(find.text('open-capture'));
        await tester.pumpAndSettle();
        await tester.enterText(
          find.byKey(const ValueKey('quick-capture-input')),
          '记录一条架构灵感 #折叠屏',
        );
        await tester.tap(
          find.byKey(const ValueKey('quick-capture-pick-files')),
        );
        await tester.pumpAndSettle();
        expect(find.text('sketch.png'), findsOneWidget);

        await tester.tap(find.byKey(const ValueKey('quick-capture-save')));
        await tester.pumpAndSettle();
        expect(results.length, 1);
        expect(results.last?.openInAgent, isFalse);
        expect(results.last?.captureId, '11111111-1111-4111-8111-111111111111');

        // 2. Secondary Save & Organize with Agent.
        await tester.tap(find.text('open-capture'));
        await tester.pumpAndSettle();
        await tester.enterText(
          find.byKey(const ValueKey('quick-capture-input')),
          '请帮我整理这段摘录',
        );
        await tester.pump();
        await tester.tap(
          find.byKey(const ValueKey('quick-capture-save-and-agent')),
        );
        await tester.pumpAndSettle();
        expect(results.length, 2);
        expect(results.last?.openInAgent, isTrue);
      },
    );
  });

  group('WorkspaceContextPanelHost', () {
    testWidgets(
      'uses blur-free draggable 88% bottom sheet on compact mobile and blur-free 360dp split on foldableWide',
      (tester) async {
        tester.view.physicalSize = const Size(424, 622);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);

        var dismissed = 0;
        Widget buildHost() => _wrapApp(
          WorkspaceContextPanelHost(
            open: true,
            onDismiss: () => dismissed++,
            content: const Center(child: Text('editor-canvas')),
            panel: const Center(child: Text('companion-agent')),
          ),
          isMobile: true,
        );

        await tester.pumpWidget(buildHost());
        await tester.pumpAndSettle();

        final sheet = find.byKey(const ValueKey('context-panel-bottom-sheet'));
        expect(sheet, findsOneWidget);
        expect(tester.getSize(sheet).width, 424.0);
        expect(tester.getSize(sheet).height, closeTo(622.0 * 0.88, 1.0));
        // Strictly ZERO BackdropFilter over EditorView.
        expect(find.byType(BackdropFilter), findsNothing);

        // Swipe down on grabber dismisses bottom sheet.
        await tester.fling(
          find.byKey(const ValueKey('context-panel-sheet-grabber')),
          const Offset(0, 180),
          600,
        );
        await tester.pumpAndSettle();
        expect(dismissed, 1);

        // Escape key dismisses bottom sheet.
        await tester.sendKeyEvent(LogicalKeyboardKey.escape);
        await tester.pumpAndSettle();
        expect(dismissed, 2);

        // Resize to foldableWide (840x590): switches to blur-free 360dp right split.
        tester.view.physicalSize = const Size(840, 590);
        await tester.pumpAndSettle();
        final split = find.byKey(
          const ValueKey('context-panel-foldable-split'),
        );
        expect(split, findsOneWidget);
        expect(tester.getSize(split).width, closeTo(360.0, 2.0));
        expect(find.byType(BackdropFilter), findsNothing);
      },
    );
  });

  group('Settings & Blog mobile back buttons and desktop zero-regression', () {
    testWidgets(
      'SettingsHeader and BlogScreenTopbar show clean [←] back buttons on mobile single-pane returning to _lastPrimaryPath',
      (tester) async {
        tester.view.physicalSize = const Size(424, 622);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);

        var backCount = 0;
        await tester.pumpWidget(
          _wrapApp(
            WorkspaceMobileShellScope(
              mode: WorkspaceViewportMode.compact,
              isMobile: true,
              currentPath: '/settings',
              captureCount: 0,
              agentHasAttention: false,
              username: '林深',
              onNavigate: (_) {},
              onSearch: () {},
              onOpenAccountSheet: () {},
              onOpenQuickCapture: () {},
              onBackToPrimary: () => backCount++,
              child: Column(
                children: <Widget>[
                  const SettingsHeader(),
                  BlogScreenTopbar(
                    isPostEditor: false,
                    showBackButton: false,
                    backButtonLabel: '返回文章列表',
                    hasUnsaved: false,
                    onBack: () {},
                  ),
                ],
              ),
            ),
            isMobile: true,
          ),
        );
        await tester.pumpAndSettle();

        expect(
          find.byKey(const ValueKey('settings-mobile-back-button')),
          findsOneWidget,
        );
        expect(
          find.byKey(const ValueKey('blog-mobile-back-button')),
          findsOneWidget,
        );
        expect(
          find.byKey(const ValueKey('mobile-drawer-open-button')),
          findsNothing,
        );

        await tester.tap(
          find.byKey(const ValueKey('settings-mobile-back-button')),
        );
        await tester.tap(find.byKey(const ValueKey('blog-mobile-back-button')));
        await tester.pumpAndSettle();
        expect(backCount, 2);
      },
    );

    testWidgets(
      'desktop 1280x800 defaults to /documents with unchanged desktop sidebar and zero mobile chrome',
      (tester) async {
        tester.view.physicalSize = const Size(1280, 800);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);

        final fixture = _createSession();
        addTearDown(fixture.session.dispose);
        await tester.runAsync(fixture.session.restore);

        await tester.pumpWidget(
          DontsKbApp(session: fixture.session, isMobile: false),
        );
        await tester.pumpAndSettle();

        expect(find.byType(DocumentsScreen), findsOneWidget);
        expect(find.byType(AgentScreen), findsNothing);
        expect(find.byType(MultiSplitView), findsOneWidget);
        expect(find.byKey(const ValueKey('nav-documents')), findsOneWidget);
        expect(find.byKey(const ValueKey('nav-captures')), findsOneWidget);
        expect(find.byKey(const ValueKey('nav-agent')), findsOneWidget);
        expect(find.byKey(const ValueKey('nav-blog')), findsOneWidget);
        expect(find.byKey(const ValueKey('nav-settings')), findsOneWidget);
        expect(find.byKey(const ValueKey('foldable-nav-rail')), findsNothing);
        expect(find.byKey(const ValueKey('mobile-bottom-nav')), findsNothing);

        await tester.pumpWidget(const SizedBox.shrink());
      },
    );

    testWidgets(
      'quick capture plain save stays on route with toast while secondary save navigates to /agent?capture=<id> without auto-sending LLM',
      (tester) async {
        tester.view.physicalSize = const Size(840, 590);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);

        final fixture = _createSession();
        addTearDown(fixture.session.dispose);
        await tester.runAsync(fixture.session.restore);

        await tester.pumpWidget(
          DontsKbApp(session: fixture.session, isMobile: true),
        );
        await tester.pumpAndSettle();

        // Plain save stays on /agent and displays toast with 查看.
        await tester.tap(
          find.byKey(const ValueKey('foldable-rail-primary-action')),
        );
        await tester.pumpAndSettle();
        await tester.enterText(
          find.byKey(const ValueKey('quick-capture-input')),
          '随手记一条笔记',
        );
        await tester.pump();
        await tester.tap(find.byKey(const ValueKey('quick-capture-save')));
        await tester.pump();
        await tester.pump(const Duration(milliseconds: 250));

        expect(find.byType(AgentScreen), findsOneWidget);
        expect(find.text('已保存为收集卡片'), findsOneWidget);
        expect(find.text('查看'), findsOneWidget);
        expect(
          find.byKey(const ValueKey('foldable-rail-captures-dot')),
          findsOneWidget,
        );
        await tester.pump(const Duration(seconds: 3));
        await tester.pumpAndSettle();

        // Secondary save navigates to /agent?capture=<id> WITHOUT auto-sending LLM tasks.
        await tester.tap(
          find.byKey(const ValueKey('foldable-rail-primary-action')),
        );
        await tester.pumpAndSettle();
        await tester.enterText(
          find.byKey(const ValueKey('quick-capture-input')),
          '交给 Agent 整理',
        );
        await tester.pump();
        await tester.tap(
          find.byKey(const ValueKey('quick-capture-save-and-agent')),
        );
        await tester.pumpAndSettle();

        expect(find.byType(AgentScreen), findsOneWidget);
        expect(
          fixture.requests
              .where((r) => r.method == 'POST' && r.path == '/api/v1/captures')
              .length,
          2,
        );
        final llmPosts = fixture.requests.where(
          (r) =>
              r.method == 'POST' &&
              (r.path.contains('/agent/conversations') ||
                  r.path.contains('/tasks')),
        );
        expect(llmPosts, isEmpty);

        await tester.pumpWidget(const SizedBox.shrink());
      },
    );

    testWidgets(
      'end-to-end 424x622 cover and 840x590 wide-foldable integration across Agent, Captures, and Documents with zero bottom bar and zero duplicate sidebars',
      (tester) async {
        tester.view.physicalSize = const Size(424, 622);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);

        final fixture = _createSession();
        addTearDown(fixture.session.dispose);
        await tester.runAsync(fixture.session.restore);

        await tester.pumpWidget(
          DontsKbApp(session: fixture.session, isMobile: true),
        );
        await tester.pumpAndSettle();

        // 1. Cover 424x622 lands on /agent with 3-segment capsule & zero bottom bar.
        expect(find.byType(AgentScreen), findsOneWidget);
        expect(
          find.byKey(const ValueKey('mobile-top-nav-capsule')),
          findsOneWidget,
        );
        expect(find.byKey(const ValueKey('mobile-bottom-nav')), findsNothing);
        expect(find.byKey(const ValueKey('foldable-nav-rail')), findsNothing);

        // Open clean Agent session drawer via top-left [≡] trigger.
        await tester.tap(
          find.byKey(const ValueKey('mobile-drawer-open-button')),
        );
        await tester.pumpAndSettle();
        expect(
          find.byKey(const ValueKey('mobile-sidebar-drawer')),
          findsOneWidget,
        );
        // Close drawer via exposed right-edge scrim tap.
        await tester.tapAt(const Offset(390, 311));
        await tester.pumpAndSettle();

        // 2. Switch to 收集 via top capsule -> Captures mounts shell mobileTopBar + zero bottom bar.
        await tester.tap(find.byKey(const ValueKey('mobile-top-nav-captures')));
        await tester.pumpAndSettle();
        expect(
          find.byKey(const ValueKey('mobile-top-nav-capsule')),
          findsOneWidget,
        );
        expect(find.byKey(const ValueKey('mobile-bottom-nav')), findsNothing);
        expect(
          find.byKey(const ValueKey('capture-mobile-filter-button')),
          findsOneWidget,
        );

        // 3. Switch to 文档 via top capsule -> MobileDocumentsHub with 0 Draggable.
        await tester.tap(
          find.byKey(const ValueKey('mobile-top-nav-documents')),
        );
        await tester.pumpAndSettle();
        expect(find.byType(DocumentsScreen), findsOneWidget);
        expect(
          find.byKey(const ValueKey('mobile-documents-hub-slot')),
          findsOneWidget,
        );
        expect(
          find.byKey(const ValueKey('mobile-top-nav-capsule')),
          findsOneWidget,
        );
        expect(find.byKey(const ValueKey('mobile-bottom-nav')), findsNothing);
        expect(find.byType(Draggable<String>), findsNothing);

        // 4. Unfold to 840x590 wide-foldable: 64dp left rail, zero bottom bar, zero duplicate sidebars.
        tester.view.physicalSize = const Size(840, 590);
        await tester.pumpAndSettle();
        expect(find.byKey(const ValueKey('foldable-nav-rail')), findsOneWidget);
        expect(find.byKey(const ValueKey('mobile-bottom-nav')), findsNothing);
        expect(find.byType(MultiSplitView), findsNothing);
        expect(find.byType(Draggable<String>), findsNothing);

        // Switch to Agent on 840x590: exactly ONE foldable session pane, zero shell MultiSplitView.
        await tester.tap(find.byKey(const ValueKey('foldable-rail-agent')));
        await tester.pumpAndSettle();
        expect(find.byType(AgentScreen), findsOneWidget);
        expect(
          find.byKey(const ValueKey('agent-foldable-session-pane')),
          findsOneWidget,
        );
        expect(
          find.byKey(const ValueKey('workspace-sidebar-panel')),
          findsOneWidget,
        );
        expect(find.byType(MultiSplitView), findsNothing);

        // Switch to Captures on 840x590: split pane beside rail, zero shell MultiSplitView.
        await tester.tap(find.byKey(const ValueKey('foldable-rail-captures')));
        await tester.pumpAndSettle();
        expect(find.byKey(const ValueKey('foldable-nav-rail')), findsOneWidget);
        expect(find.byType(MultiSplitView), findsNothing);

        await tester.pumpWidget(const SizedBox.shrink());
      },
    );
  });
}
