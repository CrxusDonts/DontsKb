import 'dart:ui' show DisplayFeature, DisplayFeatureState, DisplayFeatureType;

import 'package:dio/dio.dart';
import 'package:dontskb_client/app/dontskb_app.dart';
import 'package:dontskb_client/app/responsive_layout.dart';
import 'package:dontskb_client/app/workspace_shell.dart';
import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/data/session.dart';
import 'package:dontskb_client/features/settings/settings_screen.dart';
import 'package:dontskb_client/features/documents/documents_screen.dart';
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
          '/api/v1/captures/stats' => {'total': 0},
          '/api/v1/settings/preferences' => {
            'theme': 'system',
            'documentFont': 'sans',
            'documentWidth': 'standard',
          },
          _ => <Object, Object?>{},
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
      final settings = find.byType(SettingsScreen);
      final origin = tester.getTopLeft(docs);
      await tester.tap(find.byKey(const ValueKey('mobile-nav-settings')));
      await tester.pump();
      final first = tester.getTopLeft(settings);
      await tester.pump(const Duration(milliseconds: 45));
      expect(
        tester.getTopLeft(settings).dy,
        inExclusiveRange(origin.dy, first.dy),
      );
      await tester.tap(find.byKey(const ValueKey('mobile-nav-documents')));
      await tester.pump();
      expect(docs, findsOneWidget);
      expect(settings, findsNothing);
      tester.platformDispatcher.accessibilityFeaturesTestValue =
          const FakeAccessibilityFeatures(disableAnimations: true);
      await tester.pump();
      expect(tester.getTopLeft(docs), origin);
      await tester.tap(find.byKey(const ValueKey('mobile-nav-settings')));
      await tester.pump();
      expect(tester.getTopLeft(settings), origin);
      expect(docs, findsNothing);
      await tester.pumpAndSettle();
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
