import 'dart:async';

import 'package:dio/dio.dart';
import 'package:dontskb_client/app/dontskb_app.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/data/session.dart';
import 'package:dontskb_client/features/documents/documents_screen.dart';
import 'package:dontskb_client/features/documents/workspace_activity.dart';
import 'package:dontskb_client/features/documents/workspace_home.dart';
import 'package:dontskb_client/ui/core/kb_motion.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

const _zoneChannel = MethodChannel('dontskb/device_time');
const _summaryPath = '/api/v1/workspace/activity';

Map<String, Object?> _summary({
  String from = '2026-11-06',
  String to = '2026-12-05',
  int editedPages = 18,
  int newCaptures = 10,
  int activeDays = 12,
  int activeConversations = 22,
  int modelRequests = 413,
}) => {
  'from': from,
  'to': to,
  'editedPages': editedPages,
  'newCaptures': newCaptures,
  'activeDays': activeDays,
  'activeConversations': activeConversations,
  'modelRequests': modelRequests,
  'knownTokens': 1280000,
  'unknownRequests': 0,
  'topModel': 'Gemini 2.5 Pro',
  'days': [
    {'date': to, 'editedPages': 2, 'newCaptures': 2, 'activeConversations': 4},
  ],
};

class _MemorySessionStore implements SessionStore {
  @override
  Future<void> delete(String origin) async {}

  @override
  Future<String?> read(String origin) async => 'fixture-token';

  @override
  Future<void> write(String origin, String token) async {}
}

class _ControlledHomeApi extends ApiClient {
  _ControlledHomeApi() : super(origin: Uri.parse('https://test.invalid'));

  final ranges = <String>[];
  int navigationCalls = 0;
  int captureCalls = 0;
  Map<String, dynamic>? captureQuery;
  final activityResponses = <String, Future<Object?>>{};
  Future<Object?>? navigationResponse;
  Future<Object?>? capturesResponse;
  Future<Object?>? statsResponse;

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path == _summaryPath) {
      final range = query!['range'] as String;
      ranges.add(range);
      return activityResponses[range] ?? _summary();
    }
    if (path == '/api/v1/navigation') {
      navigationCalls++;
      return navigationResponse ??
          {
            'recent': [
              {
                'id': 'doc-1',
                'title': '架构笔记',
                'updatedAt': '2026-12-05T08:00:00Z',
              },
            ],
          };
    }
    if (path == '/api/v1/captures') {
      captureCalls++;
      captureQuery = query;
      return capturesResponse ??
          {
            'items': [
              {
                'id': 'cap-1',
                'kind': 'note',
                'displayTitle': '待整理想法',
                'rawText': '待整理想法',
                'createdAt': '2026-12-05T08:00:00Z',
              },
            ],
          };
    }
    if (path == '/api/v1/captures/stats') {
      return statsResponse ?? {'total': 10};
    }
    return <String, Object?>{};
  }
}

void main() {
  setUp(() {
    KbMotion.disableContinuousAnimations = true;
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(_zoneChannel, (_) async => 'Asia/Shanghai');
  });

  tearDown(() {
    KbMotion.disableContinuousAnimations = false;
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(_zoneChannel, null);
  });

  testWidgets(
    'compact home keeps the last visit and starred documents within reach',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(360, 740));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      final now = DateTime.now().toUtc().toIso8601String();
      final api = _ControlledHomeApi()
        ..navigationResponse = Future.value({
          'recent': [
            for (var i = 0; i < 10; i++)
              {
                'id': 'd$i',
                'title': '最近的文档$i',
                'visitedAt': now,
                'updatedAt': '2025-05-18T00:00:00Z',
              },
          ],
          'favorites': [
            {'id': 'star', 'title': '手边的参考资料'},
          ],
        });
      final opened = <String>[];
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: WorkspaceHome(
              api: api,
              onCreate: () {},
              onImport: () {},
              onOpenDocument: opened.add,
              onOpenCaptures: () {},
              onShowAllDocuments: () {},
              onQuickCapture: () {},
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('最近的文档0').hitTestable(), findsOneWidget);
      expect(find.text('最近访问 · 刚刚'), findsNWidgets(3));
      expect(find.text('最近编辑'), findsNothing);
      expect(find.text('最近的文档3'), findsNothing);
      await tester.tap(find.text('展开其余 7 篇'));
      await tester.pumpAndSettle();
      expect(find.text('最近的文档9'), findsOneWidget);
      await tester.tap(find.text('星标页面'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('手边的参考资料'));
      expect(opened, ['star']);
      expect(api.navigationCalls, 1);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'desktop shows search, one all-pages link and collapsible long favorites',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(1200, 820));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      var searches = 0;
      final api = _ControlledHomeApi()
        ..navigationResponse = Future.value({
          'recent': [],
          'favorites': [
            for (var i = 0; i < 51; i++)
              {
                'id': 'star-$i',
                'title': '星标文档$i',
                'updatedAt': DateTime.now().toIso8601String(),
              },
          ],
        });
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: WorkspaceHome(
              api: api,
              onCreate: () {},
              onImport: () {},
              onOpenDocument: (_) {},
              onOpenCaptures: () {},
              onQuickCapture: () {},
              onShowAllDocuments: () {},
              onSearch: () => searches++,
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('全部页面'), findsOneWidget);
      await tester.tap(find.text('搜索知识'));
      expect(searches, 1);
      expect(find.text('最后更新 · 刚刚'), findsNWidgets(3));
      await tester.tap(find.text('再看 20 篇'));
      await tester.pumpAndSettle();
      expect(find.text('星标文档22'), findsOneWidget);
      await tester.ensureVisible(find.text('收起列表'));
      await tester.tap(find.text('收起列表'));
      await tester.pumpAndSettle();
      expect(find.text('星标文档3'), findsNothing);
      expect(api.navigationCalls, 1);
    },
  );

  testWidgets('a slow or failed count does not hide available captures', (
    tester,
  ) async {
    final stats = Completer<Object?>();
    final api = _ControlledHomeApi()..statsResponse = stats.future;
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: WorkspaceHome(
            api: api,
            onCreate: () {},
            onImport: () {},
            onOpenDocument: (_) {},
            onOpenCaptures: () {},
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('待整理想法'), findsOneWidget);
    expect(api.captureQuery, {'view': 'recent', 'limit': 3});
    stats.completeError(Exception('count unavailable'));
    await tester.pumpAndSettle();
    expect(find.text('待整理想法'), findsOneWidget);
    expect(find.text('0 条'), findsNothing);
  });

  testWidgets(
    'range switches keep previous activity, Hero text, and layout height stable',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(1100, 860));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      final api = _ControlledHomeApi();
      final pending7d = Completer<Object?>();
      api.activityResponses['7d'] = pending7d.future;

      await tester.pumpWidget(
        MaterialApp(
          theme: ThemeData(platform: TargetPlatform.macOS),
          home: Scaffold(
            body: WorkspaceHome(
              api: api,
              onCreate: () {},
              onImport: () {},
              onOpenDocument: (_) {},
              onOpenCaptures: () {},
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.byType(RefreshIndicator), findsNothing);
      expect(find.text('413'), findsOneWidget);
      expect(find.text('近 30 天编辑 18 篇，收集 10 条'), findsOneWidget);
      final quickActionTopBefore = tester.getTopLeft(find.text('新建页面')).dy;

      // Switch to 7 天 while response is in flight: zero collapse or jump.
      await tester.tap(find.text('7 天'));
      await tester.pump();

      expect(
        find.byKey(const ValueKey('workspace-activity-loading-skeleton')),
        findsNothing,
      );
      expect(find.text('正在整理你的写作节奏…'), findsNothing);
      expect(find.text('413'), findsOneWidget);
      expect(find.text('近 30 天编辑 18 篇，收集 10 条'), findsOneWidget);
      expect(
        find.byKey(const ValueKey('workspace-activity-refreshing-spinner')),
        findsOneWidget,
      );
      final quickActionTopDuring = tester.getTopLeft(find.text('新建页面')).dy;
      expect((quickActionTopDuring - quickActionTopBefore).abs(), lessThan(1));

      pending7d.complete(
        _summary(
          from: '2026-11-29',
          editedPages: 5,
          newCaptures: 3,
          activeDays: 4,
          modelRequests: 62,
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('62'), findsOneWidget);
      expect(find.text('近 7 天编辑 5 篇，收集 3 条'), findsOneWidget);
      expect(
        find.byKey(const ValueKey('workspace-activity-refreshing-spinner')),
        findsNothing,
      );
    },
  );

  testWidgets(
    'cold load skeleton reserves stable card height before activity arrives',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(1100, 860));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      final api = _ControlledHomeApi();
      final pending30d = Completer<Object?>();
      api.activityResponses['30d'] = pending30d.future;

      await tester.pumpWidget(
        MaterialApp(
          theme: ThemeData(platform: TargetPlatform.macOS),
          home: Scaffold(
            body: WorkspaceHome(
              api: api,
              onCreate: () {},
              onImport: () {},
              onOpenDocument: (_) {},
              onOpenCaptures: () {},
            ),
          ),
        ),
      );
      await tester.pump();

      expect(
        find.byKey(const ValueKey('workspace-activity-loading-skeleton')),
        findsOneWidget,
      );
      final loadingHeight = tester
          .getSize(find.byType(WorkspaceActivity))
          .height;
      expect(loadingHeight, greaterThanOrEqualTo(240));

      pending30d.complete(_summary());
      await tester.pumpAndSettle();

      final loadedHeight = tester
          .getSize(find.byType(WorkspaceActivity))
          .height;
      expect((loadedHeight - loadingHeight).abs(), lessThan(70));
    },
  );

  testWidgets(
    'macOS focus bounces do not refetch and background resume keeps content visible',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(1100, 860));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      final api = _ControlledHomeApi();
      await tester.pumpWidget(
        MaterialApp(
          theme: ThemeData(platform: TargetPlatform.macOS),
          home: Scaffold(
            body: WorkspaceHome(
              api: api,
              onCreate: () {},
              onImport: () {},
              onOpenDocument: (_) {},
              onOpenCaptures: () {},
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(api.ranges, ['30d']);
      final quickActionTopBefore = tester.getTopLeft(find.text('新建页面')).dy;

      // Simulate repeated macOS window focus loss/regain without backgrounding.
      for (var i = 0; i < 4; i++) {
        tester.binding.handleAppLifecycleStateChanged(
          AppLifecycleState.inactive,
        );
        tester.binding.handleAppLifecycleStateChanged(
          AppLifecycleState.resumed,
        );
        await tester.pump();
      }
      expect(api.ranges, ['30d']);
      expect(find.text('413'), findsOneWidget);

      // Returning from paused triggers a silent stale-while-revalidate refresh.
      final resumedSummary = Completer<Object?>();
      api.activityResponses['30d'] = resumedSummary.future;
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await tester.pump();

      expect(find.text('413'), findsOneWidget);
      expect(find.text('正在整理你的写作节奏…'), findsNothing);
      expect(
        (tester.getTopLeft(find.text('新建页面')).dy - quickActionTopBefore).abs(),
        lessThan(1),
      );

      resumedSummary.complete(_summary(modelRequests: 418));
      await tester.pumpAndSettle();
      expect(api.ranges, ['30d', '30d']);
      expect(find.text('418'), findsOneWidget);
    },
  );

  testWidgets(
    'DontsKbApp rebuilds, document tree reloads, and route returns never collapse Home to loading',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(1200, 860));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      var activityCalls = 0;
      var navCalls = 0;
      var captureCalls = 0;
      var failTreeOnce = false;
      Completer<Object?>? holdNextActivity;

      final dio = Dio()
        ..interceptors.add(
          InterceptorsWrapper(
            onRequest: (request, handler) async {
              final path = request.uri.path;
              if (path == '/api/v1/document-tree' && failTreeOnce) {
                failTreeOnce = false;
                handler.resolve(
                  Response(
                    requestOptions: request,
                    statusCode: 503,
                    data: {'code': 'unavailable', 'desc': 'temporary'},
                  ),
                );
                return;
              }
              Object? data;
              switch (path) {
                case '/api/v1/auth/me':
                  data = {'id': 'user-1', 'username': 'writer'};
                case '/api/v1/settings/preferences':
                  data = {
                    'theme': 'light',
                    'documentFont': 'sans',
                    'documentWidth': 'standard',
                  };
                case '/api/v1/document-tree':
                  data = <Object>[
                    {'id': 'doc-1', 'title': '架构笔记', 'parentId': null},
                  ];
                case _summaryPath:
                  activityCalls++;
                  if (holdNextActivity case final pending?) {
                    holdNextActivity = null;
                    data = await pending.future;
                  } else {
                    data = _summary();
                  }
                case '/api/v1/navigation':
                  navCalls++;
                  data = {
                    'recent': [
                      {
                        'id': 'doc-1',
                        'title': '架构笔记',
                        'updatedAt': '2026-12-05T08:00:00Z',
                      },
                    ],
                  };
                case '/api/v1/captures':
                  captureCalls++;
                  data = {
                    'items': [
                      {
                        'id': 'cap-1',
                        'kind': 'note',
                        'displayTitle': '待整理想法',
                        'rawText': '待整理想法',
                        'createdAt': '2026-12-05T08:00:00Z',
                      },
                    ],
                  };
                case '/api/v1/captures/stats':
                  data = {'total': 10};
                case '/api/v1/agent/conversations':
                  data = <Object>[];
                case '/api/v1/auth/devices':
                  data = <Object>[];
                default:
                  data = <String, Object?>{};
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
        dio: dio,
        store: _MemorySessionStore(),
      );
      addTearDown(session.dispose);
      await tester.runAsync(session.restore);
      await tester.pumpWidget(DontsKbApp(session: session));
      await tester.pumpAndSettle();

      expect(activityCalls, 1);
      expect(navCalls, 1);
      expect(captureCalls, 1);
      expect(find.text('413'), findsOneWidget);
      expect(find.text('待整理想法'), findsOneWidget);
      final initialHomeElement = tester.element(find.byType(WorkspaceHome));

      // Trigger document-tree error banner insertion + recovery on DocumentsScreen:
      // WorkspaceHome must NOT remount or refire Home APIs.
      final docsState = tester.state<DocumentsScreenState>(
        find.byType(DocumentsScreen),
      );
      failTreeOnce = true;
      await tester.runAsync(docsState.refreshDocumentList);
      await tester.pumpAndSettle();
      expect(
        identical(
          tester.element(find.byType(WorkspaceHome)),
          initialHomeElement,
        ),
        isTrue,
      );
      await tester.runAsync(docsState.refreshDocumentList);
      await tester.pumpAndSettle();
      expect(
        identical(
          tester.element(find.byType(WorkspaceHome)),
          initialHomeElement,
        ),
        isTrue,
      );
      expect(activityCalls, 1);
      expect(navCalls, 1);
      expect(captureCalls, 1);

      // Navigate away to All Documents (/documents?view=all) and return to Home
      // while activity revalidation is pending: cached Home & Activity render
      // immediately without flashing loading.
      await tester.tap(find.text('全部页面').first);
      await tester.pumpAndSettle();
      holdNextActivity = Completer<Object?>();
      await tester.tap(find.byKey(const ValueKey('nav-documents')));
      await tester.pump();
      await tester.pump();

      expect(find.text('正在整理你的写作节奏…'), findsNothing);
      expect(
        find.byKey(const ValueKey('workspace-activity-loading-skeleton')),
        findsNothing,
      );
      expect(find.text('413'), findsOneWidget);
      expect(find.text('待整理想法'), findsOneWidget);
      expect(find.text('10 条'), findsOneWidget);

      holdNextActivity!.complete(_summary(modelRequests: 415));
      await tester.pumpAndSettle();
      expect(find.text('415'), findsOneWidget);

      // Also verify returning across a full ShellRoute transition (/settings -> /documents).
      await tester.tap(find.byKey(const ValueKey('nav-settings')));
      await tester.pumpAndSettle();
      holdNextActivity = Completer<Object?>();
      await tester.tap(find.byKey(const ValueKey('nav-documents')));
      await tester.pump();
      await tester.pump();

      expect(find.text('正在整理你的写作节奏…'), findsNothing);
      expect(
        find.byKey(const ValueKey('workspace-activity-loading-skeleton')),
        findsNothing,
      );
      expect(find.text('415'), findsOneWidget);
      expect(find.text('待整理想法'), findsOneWidget);

      holdNextActivity!.complete(_summary(modelRequests: 416));
      await tester.pumpAndSettle();
      expect(find.text('416'), findsOneWidget);

      await tester.pumpWidget(const SizedBox.shrink());
    },
  );

  testWidgets(
    'Android pull-to-refresh keeps existing Home content visible while revalidating',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(390, 844));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      final api = _ControlledHomeApi();
      await tester.pumpWidget(
        MaterialApp(
          theme: ThemeData(platform: TargetPlatform.android),
          home: Scaffold(
            body: WorkspaceHome(
              api: api,
              onCreate: () {},
              onImport: () {},
              onOpenDocument: (_) {},
              onOpenCaptures: () {},
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.byType(RefreshIndicator), findsOneWidget);
      expect(find.text('413'), findsOneWidget);
      expect(find.text('架构笔记'), findsOneWidget);
      expect(find.text('待整理想法'), findsOneWidget);

      final pendingActivity = Completer<Object?>();
      final pendingNav = Completer<Object?>();
      final pendingCaptures = Completer<Object?>();
      api.activityResponses['30d'] = pendingActivity.future;
      api.navigationResponse = pendingNav.future;
      api.capturesResponse = pendingCaptures.future;

      final indicator = tester.widget<RefreshIndicator>(
        find.byType(RefreshIndicator),
      );
      final refreshDone = indicator.onRefresh();
      await tester.pump();

      expect(find.text('正在整理你的写作节奏…'), findsNothing);
      expect(
        find.byKey(const ValueKey('workspace-activity-loading-skeleton')),
        findsNothing,
      );
      expect(find.text('413'), findsOneWidget);
      expect(find.text('架构笔记'), findsOneWidget);
      expect(find.text('待整理想法'), findsOneWidget);

      pendingActivity.complete(_summary(modelRequests: 420));
      pendingNav.complete({
        'recent': [
          {
            'id': 'doc-2',
            'title': '新更新的文档',
            'updatedAt': '2026-12-05T09:00:00Z',
          },
        ],
      });
      pendingCaptures.complete({
        'items': [
          {
            'id': 'cap-2',
            'kind': 'note',
            'displayTitle': '新收集卡片',
            'rawText': '新收集卡片',
            'createdAt': '2026-12-05T09:00:00Z',
          },
        ],
      });
      await refreshDone;
      await tester.pumpAndSettle();

      expect(find.text('420'), findsOneWidget);
      expect(find.text('新更新的文档'), findsOneWidget);
      expect(find.text('新收集卡片'), findsOneWidget);
    },
  );
}
