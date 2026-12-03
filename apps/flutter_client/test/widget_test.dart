import 'package:dio/dio.dart';
import 'package:dontskb_client/app/dontskb_app.dart';
import 'package:dontskb_client/app/workspace_shell.dart';
import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/data/session.dart';
import 'package:dontskb_client/platform/window_chrome.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import 'support/device_clock.dart';

class MemorySessionStore implements SessionStore {
  String? token;

  @override
  Future<void> delete(String origin) async => token = null;

  @override
  Future<String?> read(String origin) async => token;

  @override
  Future<void> write(String origin, String token) async => this.token = token;
}

void main() {
  mockDeviceClock();
  tearDown(() {
    KbMotion.disableContinuousAnimations = false;
    WorkspaceSidebarFrame.resetSharedWidthsForTesting();
  });

  testWidgets(
    'signs in and exposes ordered primary navigation, floating collapse/expand, and account menu',
    (tester) async {
      final dio = Dio();
      dio.interceptors.add(
        InterceptorsWrapper(
          onRequest: (request, handler) {
            final value = switch (request.uri.path) {
              '/api/v1/auth/login' => {
                'token': 'fixture-token',
                'tokenType': 'Bearer',
                'user': {'id': 'fixture-owner', 'username': 'writer'},
              },
              '/api/v1/navigation' => {'items': <Object>[]},
              '/api/v1/settings/preferences' => {
                'theme': 'system',
                'documentFont': 'sans',
                'documentWidth': 'standard',
              },
              '/api/v1/trash' => {
                'items': <Object>[],
                'page': 1,
                'pageSize': 50,
                'total': 0,
              },
              _ => <Object>[],
            };
            handler.resolve(
              Response(
                requestOptions: request,
                statusCode: 200,
                data: {'code': 'success', 'data': value},
              ),
            );
          },
        ),
      );
      final store = MemorySessionStore();
      final session = SessionController(
        origin: Uri.parse('https://test.invalid'),
        store: store,
        dio: dio,
      );
      addTearDown(session.dispose);
      await session.restore();
      await tester.pumpWidget(DontsKbApp(session: session));
      await tester.pumpAndSettle();

      await tester.enterText(
        find.byKey(const ValueKey('login-username')),
        'writer',
      );
      await tester.enterText(
        find.byKey(const ValueKey('login-password')),
        'fixture-pass',
      );
      await tester.tap(find.widgetWithText(ShadButton, '登录'));
      await tester.pumpAndSettle();

      expect(store.token, 'fixture-token');

      // Scheme 2: 1% terracotta brand square mark & borderless sidebar search trigger
      final brandSquare = tester.widget<Container>(
        find
            .ancestor(
              of: find.byIcon(LucideIcons.bookOpen).first,
              matching: find.byType(Container),
            )
            .first,
      );
      expect(
        (brandSquare.decoration as BoxDecoration?)?.color,
        KbTokens.light.accent,
      );
      final searchTrigger = tester.widget<AnimatedContainer>(
        find.descendant(
          of: find.byKey(const ValueKey('sidebar-search-button')),
          matching: find.byType(AnimatedContainer),
        ),
      );
      final searchDecoration = searchTrigger.decoration as BoxDecoration?;
      expect(searchDecoration?.color, KbTokens.light.surface);
      expect(searchDecoration?.border, isNull);
      expect(searchDecoration?.boxShadow, isNotEmpty);

      final agentNav = find.widgetWithText(WorkspaceNavItem, 'Agent');
      final docsNav = find.widgetWithText(WorkspaceNavItem, '知识库');
      final capturesNav = find.widgetWithText(WorkspaceNavItem, '收集箱');
      final blogNav = find.widgetWithText(WorkspaceNavItem, '博客管理');
      final settingsNav = find.widgetWithText(WorkspaceNavItem, '设置');

      expect(agentNav, findsOneWidget);
      expect(docsNav, findsOneWidget);
      expect(capturesNav, findsOneWidget);
      expect(blogNav, findsOneWidget);
      expect(settingsNav, findsOneWidget);

      // Verify primary navigation order: Agent -> 知识库 -> 收集箱 -> 博客管理
      expect(
        tester.getTopLeft(agentNav).dy,
        lessThan(tester.getTopLeft(docsNav).dy),
      );
      expect(
        tester.getTopLeft(docsNav).dy,
        lessThan(tester.getTopLeft(capturesNav).dy),
      );
      expect(
        tester.getTopLeft(capturesNav).dy,
        lessThan(tester.getTopLeft(blogNav).dy),
      );

      // Collapse sidebar and confirm no 40px vertical strip pushes content right
      await tester.tap(find.byTooltip('折叠侧栏'));
      await tester.pumpAndSettle();
      expect(capturesNav, findsNothing);
      expect(find.text('继续写作'), findsOneWidget);
      expect(
        tester.getTopLeft(find.byKey(const ValueKey('workspace-content'))).dx,
        equals(0.0),
      );

      // Expand sidebar via floating expand control
      await tester.tap(find.byTooltip('展开侧栏'));
      await tester.pumpAndSettle();
      expect(capturesNav, findsOneWidget);

      // Account menu -> Trash and Shortcuts
      await tester.tap(find.byTooltip('账户'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('回收站').last);
      await tester.pumpAndSettle();
      expect(find.text('回收站为空'), findsOneWidget);

      await tester.tap(find.byTooltip('账户'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('键盘快捷键').last);
      await tester.pumpAndSettle();
      expect(find.text('保存当前文章'), findsOneWidget);
    },
  );

  testWidgets('renders Warm Editorial skeleton while session is restoring', (
    tester,
  ) async {
    KbMotion.disableContinuousAnimations = true;
    final session = SessionController(
      origin: Uri.parse('https://test.invalid'),
      store: MemorySessionStore(),
      dio: Dio(),
    );
    addTearDown(session.dispose);

    await tester.pumpWidget(DontsKbApp(session: session));
    await tester.pumpAndSettle();

    expect(
      find.byKey(const ValueKey('login-restoring-skeleton')),
      findsOneWidget,
    );
    expect(find.byType(CircularProgressIndicator), findsNothing);
  });

  testWidgets('shows Warm Editorial reauth alert banner when session expires', (
    tester,
  ) async {
    final dio = Dio();
    dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (request, handler) {
          handler.resolve(
            Response(
              requestOptions: request,
              statusCode: 200,
              data: {'code': 'success', 'data': <Object>[]},
            ),
          );
        },
      ),
    );
    final session =
        SessionController(
            origin: Uri.parse('https://test.invalid'),
            store: MemorySessionStore(),
            dio: dio,
          )
          ..restoring = false
          ..account = const Account(id: 'u1', username: 'writer')
          ..reauthenticationRequired = true;
    addTearDown(session.dispose);

    await tester.pumpWidget(DontsKbApp(session: session));
    await tester.pumpAndSettle();

    expect(find.byKey(const ValueKey('session-reauth-banner')), findsOneWidget);
    expect(find.byType(KbBanner), findsOneWidget);
    expect(find.byType(MaterialBanner), findsNothing);
    expect(find.text('重新登录'), findsOneWidget);
  });

  testWidgets(
    'WorkspaceSidebarFrame uses default 248px width and clean collapsed expand control',
    (tester) async {
      var expanded = false;
      final chrome = WindowChromeController(isMacOS: true);
      addTearDown(chrome.dispose);

      Widget buildFrame({required bool hidden}) => buildWorkspaceShadApp(
        themeMode: ThemeMode.light,
        appBuilder: (context) => MaterialApp(
          theme: workspaceTheme(Brightness.light),
          builder: (context, child) => ShadAppBuilder(child: child),
          home: Scaffold(
            body: WorkspaceSidebarFrame(
              hidden: hidden,
              chromeController: chrome,
              onExpandSidebar: () => expanded = true,
              sidebar: const SizedBox.expand(key: ValueKey('test-sidebar')),
              contentKey: const ValueKey('test-content'),
              content: const SizedBox.expand(),
            ),
          ),
        ),
      );

      await tester.pumpWidget(buildFrame(hidden: false));
      await tester.pumpAndSettle();

      expect(
        tester.getSize(find.byKey(const ValueKey('test-sidebar'))).width,
        closeTo(kWorkspaceSidebarDefaultWidth, 1.0),
      );

      final content = find.byKey(const ValueKey('test-content'));
      final contentElement = tester.element(content);
      await tester.pumpWidget(buildFrame(hidden: true));
      await tester.pump(const Duration(milliseconds: 60));
      expect(tester.getTopLeft(content).dx, inExclusiveRange(0.0, 248.0));
      expect(tester.element(content), same(contentElement));
      await tester.pumpAndSettle();

      expect(find.byKey(const ValueKey('test-sidebar')), findsNothing);
      expect(
        tester.getTopLeft(find.byKey(const ValueKey('test-content'))).dx,
        equals(0.0),
      );
      // Expand button is shifted right past the macOS traffic-light spacer
      expect(
        tester
            .getTopLeft(find.byKey(const ValueKey('sidebar-expand-button')))
            .dx,
        greaterThanOrEqualTo(kMacTrafficLightInset),
      );

      await tester.tap(find.byTooltip('展开侧栏'));
      await tester.pumpAndSettle();
      expect(expanded, isTrue);
    },
  );

  testWidgets(
    'WorkspaceContextPanelHost docks side-by-side at 820px and dismisses narrow slide-over drawer via scrim and Escape',
    (tester) async {
      final dpr = tester.view.devicePixelRatio;
      tester.view.physicalSize = Size(820 * dpr, 640 * dpr);
      addTearDown(tester.view.resetPhysicalSize);

      Widget buildHost({required bool open, required VoidCallback onDismiss}) =>
          buildWorkspaceShadApp(
            themeMode: ThemeMode.light,
            appBuilder: (context) => MaterialApp(
              theme: workspaceTheme(Brightness.light),
              builder: (context, child) => ShadAppBuilder(child: child),
              home: Scaffold(
                body: WorkspaceContextPanelHost(
                  open: open,
                  content: const Center(child: Text('主内容区')),
                  panel: const Center(child: Text('情境面板')),
                  onDismiss: onDismiss,
                ),
              ),
            ),
          );

      // Compact macOS minimum width (820px) docks side-by-side with no scrim.
      await tester.pumpWidget(buildHost(open: true, onDismiss: () {}));
      await tester.pumpAndSettle();
      expect(find.text('主内容区'), findsOneWidget);
      expect(find.text('情境面板'), findsOneWidget);
      expect(find.byKey(const ValueKey('context-panel-scrim')), findsNothing);

      // Narrow viewport (< 760px) uses slide-over drawer with scrim + Escape.
      tester.view.physicalSize = Size(720 * dpr, 640 * dpr);
      var open = true;
      await tester.pumpWidget(
        StatefulBuilder(
          builder: (context, setState) => buildHost(
            open: open,
            onDismiss: () => setState(() => open = false),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('情境面板'), findsOneWidget);
      expect(find.byKey(const ValueKey('context-panel-scrim')), findsOneWidget);

      // Tap scrim outside drawer
      await tester.tapAt(const Offset(40, 300));
      await tester.pumpAndSettle();
      expect(open, isFalse);
      expect(find.text('情境面板'), findsNothing);

      // Reopen and dismiss via Escape
      open = true;
      await tester.pumpWidget(
        StatefulBuilder(
          builder: (context, setState) => buildHost(
            open: open,
            onDismiss: () => setState(() => open = false),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('情境面板'), findsOneWidget);

      await tester.sendKeyEvent(LogicalKeyboardKey.escape);
      await tester.pumpAndSettle();
      expect(open, isFalse);
    },
  );

  testWidgets(
    'docked context panel resizes the live canvas and releases it immediately on reduced motion',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(1000, 700));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      const canvasKey = ValueKey('live-canvas');
      var taps = 0;
      Widget frame({required bool open, bool reduced = false}) => MaterialApp(
        home: Builder(
          builder: (context) => MediaQuery(
            data: MediaQuery.of(context).copyWith(disableAnimations: reduced),
            child: Scaffold(
              body: WorkspaceContextPanelHost(
                open: open,
                content: const SizedBox.expand(key: canvasKey),
                panel: open
                    ? TextButton(
                        onPressed: () => taps++,
                        child: const Text('面板动作'),
                      )
                    : null,
                onDismiss: () {},
              ),
            ),
          ),
        ),
      );

      final canvas = find.byKey(canvasKey);
      await tester.pumpWidget(frame(open: false));
      final original = tester.element(canvas);
      final width = tester.getSize(canvas).width;
      await tester.pumpWidget(frame(open: true));
      await tester.pump(const Duration(milliseconds: 45));
      final middle = tester.getSize(canvas).width;
      await tester.pumpAndSettle();
      final openWidth = tester.getSize(canvas).width;
      expect(middle, inExclusiveRange(openWidth, width));
      final action = tester.getCenter(find.text('面板动作'));
      await tester.pumpWidget(frame(open: false));
      await tester.tapAt(action);
      expect(taps, 0);
      await tester.pumpWidget(frame(open: false, reduced: true));
      expect(find.text('面板动作'), findsNothing);
      expect(tester.getSize(canvas).width, width);
      await tester.pumpWidget(frame(open: true, reduced: true));
      expect(tester.getSize(canvas).width, openWidth);
      expect(tester.element(canvas), same(original));
    },
  );

  testWidgets(
    'nested WorkspaceSidebarFrame suppresses duplicate expand button and every primary route shows single clickable expand control when collapsed',
    (tester) async {
      KbMotion.disableContinuousAnimations = true;
      await tester.binding.setSurfaceSize(const Size(1200, 760));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      // Part 1: Verify nested WorkspaceSidebarFrame never duplicates '展开侧栏'.
      var outerExpanded = 0;
      var innerExpanded = 0;
      await tester.pumpWidget(
        buildWorkspaceShadApp(
          themeMode: ThemeMode.light,
          appBuilder: (context) => MaterialApp(
            theme: workspaceTheme(Brightness.light),
            builder: (context, child) => ShadAppBuilder(child: child),
            home: Scaffold(
              body: WorkspaceSidebarFrame(
                hidden: true,
                onExpandSidebar: () => outerExpanded++,
                content: WorkspaceSidebarFrame(
                  hidden: true,
                  onExpandSidebar: () => innerExpanded++,
                  sidebar: const SizedBox.expand(),
                  content: const Center(child: Text('嵌套内容')),
                ),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.byTooltip('展开侧栏'), findsOneWidget);
      await tester.tap(find.byTooltip('展开侧栏'));
      await tester.pumpAndSettle();
      expect(outerExpanded, 1);
      expect(innerExpanded, 0);

      // Part 2: Verify single clickable '展开侧栏' across /documents, /captures,
      // /agent, /blog, and /settings inside DontsKbApp.
      final dio = Dio();
      dio.interceptors.add(
        InterceptorsWrapper(
          onRequest: (request, handler) {
            final value = switch (request.uri.path) {
              '/api/v1/navigation' => {
                'recent': <Object>[],
                'favorites': <Object>[],
              },
              '/api/v1/captures' => {'items': <Object>[]},
              '/api/v1/captures/stats' => {'total': 0},
              '/api/v1/blog/site' => {'title': '博客', 'subtitle': ''},
              '/api/v1/blog/posts' => <Object>[],
              '/api/v1/blog/tags' => <Object>[],
              '/api/v1/agent/conversations' => <Object>[],
              '/api/v1/settings/preferences' => {
                'theme': 'system',
                'documentFont': 'sans',
                'documentWidth': 'standard',
              },
              _ => <Object>[],
            };
            handler.resolve(
              Response(
                requestOptions: request,
                statusCode: 200,
                data: {'code': 'success', 'data': value},
              ),
            );
          },
        ),
      );
      final session =
          SessionController(
              origin: Uri.parse('https://test.invalid'),
              store: MemorySessionStore(),
              dio: dio,
            )
            ..restoring = false
            ..account = const Account(id: 'u1', username: 'writer');
      addTearDown(session.dispose);

      await tester.pumpWidget(DontsKbApp(session: session));
      await tester.pumpAndSettle();

      for (final navKey in const <String>[
        'nav-documents',
        'nav-captures',
        'nav-agent',
        'nav-blog',
        'nav-settings',
      ]) {
        await tester.tap(find.byKey(ValueKey(navKey)));
        await tester.pumpAndSettle();
        expect(find.byTooltip('折叠侧栏'), findsOneWidget, reason: navKey);

        await tester.tap(find.byTooltip('折叠侧栏'));
        await tester.pumpAndSettle();
        expect(find.byTooltip('展开侧栏'), findsOneWidget, reason: navKey);
        expect(find.byTooltip('折叠侧栏'), findsNothing, reason: navKey);

        await tester.tap(find.byTooltip('展开侧栏'));
        await tester.pumpAndSettle();
        expect(find.byTooltip('展开侧栏'), findsNothing, reason: navKey);
        if (navKey == 'nav-agent' &&
            find.byTooltip('显示会话').evaluate().isNotEmpty) {
          // If AgentScreen has not yet auto-restored showHistory on expand,
          // click its toggle so subsequent routes stay navigable in this check.
          await tester.tap(find.byTooltip('显示会话'));
          await tester.pumpAndSettle();
        }
        expect(find.byTooltip('折叠侧栏'), findsOneWidget, reason: navKey);
      }

      await tester.pumpWidget(const SizedBox.shrink());
    },
  );
}
