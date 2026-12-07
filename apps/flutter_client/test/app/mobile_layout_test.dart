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
          '/api/v1/captures/tags' => {'items': <Object>[]},
          '/api/v1/agent/conversations' => <Object>[],
          '/api/v1/blog/site' => {'title': '博客', 'subtitle': ''},
          '/api/v1/blog/posts' => <Object>[],
          '/api/v1/blog/tags' => <Object>[],
          '/api/v1/workspace/activity' => {
            'from': '2026-11-10',
            'to': '2026-12-08',
            'editedPages': 4,
            'newCaptures': 6,
            'activeConversations': 2,
            'activeDays': 8,
            'days': <Object>[],
          },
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
    'compact mobile defaults to /agent with zero bottom bar and clean route-only Agent drawer supporting left swipe',
    (tester) async {
      KbMotion.disableContinuousAnimations = true;
      addTearDown(() => KbMotion.disableContinuousAnimations = false);
      tester.view.physicalSize = const Size(424, 622);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final session = _signedInSession();
      addTearDown(session.dispose);
      await tester.runAsync(session.restore);

      await tester.pumpWidget(DontsKbApp(session: session, isMobile: true));
      await tester.pumpAndSettle();

      expect(find.byType(AgentScreen), findsOneWidget);
      expect(find.byKey(const ValueKey('mobile-bottom-nav')), findsNothing);
      expect(find.byType(MultiSplitView), findsNothing);
      expect(
        find.byKey(const ValueKey('mobile-drawer-open-button')),
        findsOneWidget,
      );

      // Open Agent's clean session drawer: no desktop header/footer nav items.
      await tester.tap(find.byKey(const ValueKey('mobile-drawer-open-button')));
      await tester.pumpAndSettle();
      final drawer = find.byKey(const ValueKey('mobile-sidebar-drawer'));
      expect(drawer, findsOneWidget);
      expect(find.byKey(const ValueKey('nav-documents')), findsNothing);
      expect(find.byKey(const ValueKey('nav-blog')), findsNothing);
      expect(find.byKey(const ValueKey('nav-settings')), findsNothing);

      // Swipe left to close the drawer.
      await tester.fling(drawer, const Offset(-220, 0), 800);
      await tester.pumpAndSettle();
      expect(drawer, findsNothing);

      // Open again and dismiss by tapping scrim.
      await tester.tap(find.byKey(const ValueKey('mobile-drawer-open-button')));
      await tester.pumpAndSettle();
      expect(drawer, findsOneWidget);
      await tester.tapAt(const Offset(400, 200));
      await tester.pumpAndSettle();
      expect(drawer, findsNothing);

      await tester.pumpWidget(const SizedBox.shrink());
    },
  );

  testWidgets(
    'foldableWide (840x590) mounts 64dp left Navigation Rail with zero bottom bar, switches primary routes, and opens Quick Capture & Account Sheet',
    (tester) async {
      KbMotion.disableContinuousAnimations = true;
      addTearDown(() => KbMotion.disableContinuousAnimations = false);
      tester.view.physicalSize = const Size(840, 590);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final session = _signedInSession();
      addTearDown(session.dispose);
      await tester.runAsync(session.restore);

      await tester.pumpWidget(DontsKbApp(session: session, isMobile: true));
      await tester.pumpAndSettle();

      expect(find.byType(AgentScreen), findsOneWidget);
      expect(find.byKey(const ValueKey('mobile-bottom-nav')), findsNothing);
      expect(find.byKey(const ValueKey('foldable-nav-rail')), findsOneWidget);

      final agentRail = find.byKey(const ValueKey('foldable-rail-agent'));
      final capturesRail = find.byKey(const ValueKey('foldable-rail-captures'));
      final docsRail = find.byKey(const ValueKey('foldable-rail-documents'));
      expect(
        tester.getTopLeft(agentRail).dy,
        lessThan(tester.getTopLeft(capturesRail).dy),
      );
      expect(
        tester.getTopLeft(capturesRail).dy,
        lessThan(tester.getTopLeft(docsRail).dy),
      );

      // Switch to Captures via rail.
      await tester.tap(capturesRail);
      await tester.pumpAndSettle();
      expect(find.byType(CapturesScreen), findsOneWidget);

      // Switch to Documents via rail.
      await tester.tap(docsRail);
      await tester.pumpAndSettle();
      expect(find.byType(DocumentsScreen), findsOneWidget);

      // Return to Agent and open Quick Capture Sheet via rail '+'.
      await tester.tap(agentRail);
      await tester.pumpAndSettle();
      await tester.tap(
        find.byKey(const ValueKey('foldable-rail-primary-action')),
      );
      await tester.pumpAndSettle();
      expect(find.text('随手记卡片'), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('quick-capture-close')));
      await tester.pumpAndSettle();

      // Search circle opens DocumentSearchDialog.
      await tester.tap(find.byKey(const ValueKey('foldable-rail-search')));
      await tester.pumpAndSettle();
      expect(find.byType(DocumentSearchDialog), findsOneWidget);
      await tester.tapAt(const Offset(10, 10));
      await tester.pumpAndSettle();

      // Avatar opens Account Sheet -> navigate to Blog and Settings.
      await tester.tap(find.byKey(const ValueKey('foldable-rail-avatar')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('account-sheet-blog')), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('account-sheet-blog')));
      await tester.pumpAndSettle();
      expect(find.byType(BlogScreen), findsOneWidget);

      await tester.tap(find.byKey(const ValueKey('foldable-rail-avatar')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('account-sheet-settings')));
      await tester.pumpAndSettle();
      expect(find.byType(SettingsScreen), findsOneWidget);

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
