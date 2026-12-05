import 'dart:ui' show DisplayFeature, DisplayFeatureState, DisplayFeatureType;

import 'package:dio/dio.dart';
import 'package:dontskb_client/app/document_search.dart';
import 'package:dontskb_client/app/dontskb_app.dart';
import 'package:dontskb_client/app/responsive_layout.dart';
import 'package:dontskb_client/app/workspace_shell.dart';
import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/data/session.dart';
import 'package:dontskb_client/features/agent/agent_screen.dart';
import 'package:dontskb_client/features/blog/blog_screen.dart';
import 'package:dontskb_client/features/captures/captures_screen.dart';
import 'package:dontskb_client/features/documents/documents_screen.dart';
import 'package:dontskb_client/features/settings/settings_screen.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:multi_split_view/multi_split_view.dart';

import '../support/device_clock.dart';

class _MemorySessionStore implements SessionStore {
  String? token = 'fixture-token';

  @override
  Future<void> delete(String origin) async => token = null;

  @override
  Future<String?> read(String origin) async => token;

  @override
  Future<void> write(String origin, String token) async => this.token = token;
}

SessionController _signedInSession() {
  final dio = Dio();
  dio.interceptors.add(
    InterceptorsWrapper(
      onRequest: (request, handler) {
        final data = switch (request.uri.path) {
          '/api/v1/auth/me' => {'id': 'user-1', 'username': 'writer'},
          '/api/v1/navigation' => {'recent': <Object>[]},
          '/api/v1/document-tree' => <Object>[],
          '/api/v1/captures' => {'items': <Object>[]},
          '/api/v1/captures/stats' => {'total': 3},
          '/api/v1/captures/tags' => <Object>[],
          '/api/v1/agent/conversations' => <Object>[],
          '/api/v1/blog/site' => {'title': '博客', 'subtitle': ''},
          '/api/v1/blog/posts' => <Object>[],
          '/api/v1/blog/tags' => <Object>[],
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
            data: {'code': 'success', 'data': data},
          ),
        );
      },
    ),
  );
  return SessionController(
    origin: Uri.parse('https://test.invalid'),
    store: _MemorySessionStore(),
    dio: dio,
  );
}

void main() {
  mockDeviceClock();
  tearDown(() {
    WorkspaceSidebarFrame.resetSharedWidthsForTesting();
  });

  testWidgets(
    'uses bottom navigation and slide-over drawer on compact phone viewports and hides bottom nav with keyboard',
    (tester) async {
      tester.view.physicalSize = const Size(390, 844);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      addTearDown(tester.view.resetViewInsets);

      final session = _signedInSession();
      addTearDown(session.dispose);
      await tester.runAsync(session.restore);

      await tester.pumpWidget(DontsKbApp(session: session));
      await tester.pumpAndSettle();

      expect(find.byKey(const ValueKey('mobile-bottom-nav')), findsOneWidget);
      expect(find.byType(MultiSplitView), findsNothing);
      expect(
        find.byKey(const ValueKey('mobile-drawer-open-button')),
        findsOneWidget,
      );

      await tester.tap(find.byKey(const ValueKey('mobile-drawer-open-button')));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 55));
      final drawer = find.byKey(const ValueKey('mobile-sidebar-drawer'));
      final enteringX = tester.getTopLeft(drawer).dx;
      expect(enteringX, inExclusiveRange(-304.0, 0.0));
      await tester.tapAt(const Offset(360, 200));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 55));
      expect(tester.getTopLeft(drawer).dx, lessThan(enteringX));
      await tester.pumpAndSettle();
      expect(drawer, findsNothing);
      await tester.tap(find.byKey(const ValueKey('mobile-drawer-open-button')));
      await tester.pumpAndSettle();
      expect(
        find.byKey(const ValueKey('mobile-sidebar-drawer')),
        findsOneWidget,
      );

      await tester.tapAt(const Offset(360, 200));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('mobile-sidebar-drawer')), findsNothing);

      tester.view.viewInsets = const FakeViewPadding(bottom: 300);
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('mobile-bottom-nav')), findsNothing);
    },
  );

  testWidgets(
    'mobile navigation mounts the latest route immediately and respects reduced motion',
    (tester) async {
      tester.view.physicalSize = const Size(390, 844);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      addTearDown(
        tester.platformDispatcher.clearAccessibilityFeaturesTestValue,
      );
      final session = _signedInSession();
      addTearDown(session.dispose);
      await tester.runAsync(session.restore);
      await tester.pumpWidget(DontsKbApp(session: session));
      await tester.pumpAndSettle();
      final docs = find.byType(DocumentsScreen);
      final captures = find.byType(CapturesScreen);
      final origin = tester.getTopLeft(docs);
      await tester.tap(find.byKey(const ValueKey('mobile-nav-captures')));
      await tester.pump();
      final first = tester.getTopLeft(captures);
      await tester.pump(const Duration(milliseconds: 45));
      expect(
        tester.getTopLeft(captures).dy,
        inExclusiveRange(origin.dy, first.dy),
      );
      await tester.tap(find.byKey(const ValueKey('mobile-nav-documents')));
      await tester.pump();
      expect(docs, findsOneWidget);
      expect(captures, findsNothing);
      tester.platformDispatcher.accessibilityFeaturesTestValue =
          const FakeAccessibilityFeatures(disableAnimations: true);
      await tester.pump();
      expect(tester.getTopLeft(docs), origin);
      await tester.tap(find.byKey(const ValueKey('mobile-nav-captures')));
      await tester.pump();
      expect(tester.getTopLeft(captures), origin);
      expect(docs, findsNothing);
      await tester.pumpAndSettle();
      await tester.pumpWidget(const SizedBox.shrink());
    },
  );

  testWidgets(
    'mobile defaults to /documents with [首页, 收集箱, Agent, 搜索] nav order, single + 随手记 FAB, Agent mobile home, and drawer access to Blog/Settings',
    (tester) async {
      KbMotion.disableContinuousAnimations = true;
      addTearDown(() => KbMotion.disableContinuousAnimations = false);
      tester.view.physicalSize = const Size(390, 844);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final session = _signedInSession();
      addTearDown(session.dispose);
      await tester.runAsync(session.restore);

      await tester.pumpWidget(DontsKbApp(session: session, isMobile: true));
      await tester.pumpAndSettle();

      // Default landing on mobile is /documents (Tab 1: 首页).
      expect(find.byType(DocumentsScreen), findsOneWidget);
      expect(find.byType(CapturesScreen), findsNothing);

      // 4-tab bottom nav order: 首页 -> 收集箱 -> Agent -> 搜索 (no Blog/Settings tabs).
      final homeTab = find.byKey(const ValueKey('mobile-nav-documents'));
      final capturesTab = find.byKey(const ValueKey('mobile-nav-captures'));
      final agentTab = find.byKey(const ValueKey('mobile-nav-agent'));
      final searchTab = find.byKey(const ValueKey('mobile-nav-search'));
      expect(homeTab, findsOneWidget);
      expect(capturesTab, findsOneWidget);
      expect(agentTab, findsOneWidget);
      expect(searchTab, findsOneWidget);
      expect(find.byKey(const ValueKey('mobile-nav-blog')), findsNothing);
      expect(find.byKey(const ValueKey('mobile-nav-settings')), findsNothing);
      expect(
        tester.getTopLeft(homeTab).dx,
        lessThan(tester.getTopLeft(capturesTab).dx),
      );
      expect(
        tester.getTopLeft(capturesTab).dx,
        lessThan(tester.getTopLeft(agentTab).dx),
      );
      expect(
        tester.getTopLeft(agentTab).dx,
        lessThan(tester.getTopLeft(searchTab).dx),
      );

      // Switch to 收集箱 tab: single 62px Glow '+' circle without duplicate topbar/inline create bars.
      await tester.tap(capturesTab);
      await tester.pumpAndSettle();
      expect(find.byType(CapturesScreen), findsOneWidget);
      expect(find.text('+ 收集'), findsNothing);
      final fab = find.byKey(const ValueKey('mobile-quick-capture-fab'));
      expect(fab, findsOneWidget);
      final fabWidget = tester.widget<KbGlassCircleButton>(fab);
      expect(fabWidget.glow, isTrue);
      expect(fabWidget.tooltip, '随手记');
      await tester.tap(fab);
      await tester.pumpAndSettle();
      expect(find.text('快速收集'), findsOneWidget);
      await tester.tap(find.text('取消'));
      await tester.pumpAndSettle();

      // Search tab opens workspace search dialog.
      await tester.tap(searchTab);
      await tester.pumpAndSettle();
      expect(find.byType(DocumentSearchDialog), findsOneWidget);
      await tester.tapAt(const Offset(10, 10));
      await tester.pumpAndSettle();

      // Agent tab opens calm mobile Agent landing with drawer trigger.
      await tester.tap(agentTab);
      await tester.pumpAndSettle();
      expect(find.byType(AgentScreen), findsOneWidget);
      expect(find.text('随时提问或整理收集'), findsOneWidget);
      expect(
        find.byKey(const ValueKey('mobile-drawer-open-button')),
        findsOneWidget,
      );

      // Drawer provides access to 博客管理 and 设置.
      await tester.tap(find.byKey(const ValueKey('mobile-drawer-open-button')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('nav-blog')), findsOneWidget);
      expect(find.byKey(const ValueKey('nav-settings')), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('nav-blog')));
      await tester.pumpAndSettle();
      expect(find.byType(BlogScreen), findsOneWidget);
      expect(
        find.byKey(const ValueKey('mobile-drawer-open-button')),
        findsOneWidget,
      );

      await tester.tap(find.byKey(const ValueKey('mobile-drawer-open-button')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('nav-settings')));
      await tester.pumpAndSettle();
      expect(find.byType(SettingsScreen), findsOneWidget);
      expect(
        find.byKey(const ValueKey('mobile-drawer-open-button')),
        findsOneWidget,
      );

      await tester.pumpWidget(const SizedBox.shrink());
    },
  );

  testWidgets(
    'keeps split sidebar on desktop and unfolded foldable viewports and detects vertical hinge',
    (tester) async {
      tester.view.physicalSize = const Size(900, 800);
      tester.view.devicePixelRatio = 1.0;
      tester.view.displayFeatures = const <DisplayFeature>[
        DisplayFeature(
          bounds: Rect.fromLTWH(440, 0, 20, 800),
          type: DisplayFeatureType.hinge,
          state: DisplayFeatureState.postureFlat,
        ),
      ];
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      addTearDown(tester.view.resetDisplayFeatures);

      Rect? detectedHinge;
      await tester.pumpWidget(
        buildWorkspaceShadApp(
          themeMode: ThemeMode.light,
          appBuilder: (_) => MaterialApp(
            home: Scaffold(
              body: Builder(
                builder: (context) {
                  detectedHinge = verticalHingeBounds(context);
                  return const WorkspaceSidebarFrame(
                    sidebar: ColoredBox(color: Colors.grey),
                    content: Center(child: Text('折叠屏内容区')),
                  );
                },
              ),
            ),
          ),
        ),
      );

      expect(detectedHinge, const Rect.fromLTWH(440, 0, 20, 800));
      expect(find.byType(MultiSplitView), findsOneWidget);
      expect(find.byKey(const ValueKey('mobile-bottom-nav')), findsNothing);
    },
  );
}
