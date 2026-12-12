import 'dart:async';

import 'package:dio/dio.dart';
import 'package:dontskb_client/app/dontskb_app.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/data/session.dart';
import 'package:dontskb_client/features/documents/workspace_home.dart';
import 'package:dontskb_client/ui/core/kb_motion.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

const _zoneChannel = MethodChannel('dontskb/device_time');
const _summaryPath = '/api/v1/workspace/activity';
const _dayPath = '$_summaryPath/day';

Map<String, Object?> _summary({
  String from = '2026-11-03',
  String to = '2026-12-02',
  int editedPages = 18,
  int? knownTokens = 1280000,
  int unknownRequests = 0,
}) => {
  'from': from,
  'to': to,
  'editedPages': editedPages,
  'newCaptures': 42,
  'activeDays': 16,
  'activeConversations': 12,
  'modelRequests': 86,
  'knownTokens': knownTokens,
  'unknownRequests': unknownRequests,
  'topModel': 'Gemini 2.5 Pro',
  'days': [
    {'date': to, 'editedPages': 2, 'newCaptures': 3, 'activeConversations': 1},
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
    'both groups fit on a phone and history stays in seven-day windows',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(360, 720));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      final fake = _ActivityApi();
      await tester.pumpWidget(_home(fake));
      await tester.pumpAndSettle();

      expect(fake.ranges, ['30d']);
      expect(fake.timeZones, ['Asia/Shanghai']);
      expect(tester.getBottomLeft(find.text('已记录 Token')).dy, lessThan(720));
      expect(
        tester.getTopLeft(find.text('写作与收集').first).dy,
        lessThan(tester.getTopLeft(find.text('Agent 用量')).dy),
      );
      expect(
        find.byKey(const ValueKey('activity-day-2026-11-26')),
        findsOneWidget,
      );
      expect(
        find.byKey(const ValueKey('activity-day-2026-11-25')),
        findsNothing,
      );
      expect(fake.dayReads, isEmpty);
      await tester.tap(find.byTooltip('上一段日期').hitTestable());
      await tester.pumpAndSettle();
      expect(
        find.byKey(const ValueKey('activity-day-2026-11-19')),
        findsOneWidget,
      );
      expect(
        find.byKey(const ValueKey('activity-day-2026-12-02')),
        findsNothing,
      );
      expect(fake.dayReads, isEmpty);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'wide home aligns activity groups and ignores stale range results',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(1100, 800));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      final fake = _ActivityApi();
      final first = Completer<Object?>();
      final second = Completer<Object?>();
      fake.responses['7d'] = first.future;
      fake.responses['all'] = second.future;
      await tester.pumpWidget(_home(fake));
      await tester.pumpAndSettle();

      final writing = tester.getTopLeft(find.text('写作与收集').last);
      final agent = tester.getTopLeft(find.text('Agent 用量'));
      expect(writing.dy, agent.dy);
      expect(writing.dx, lessThan(agent.dx));
      expect(
        find.byKey(const ValueKey('activity-day-2026-11-03')),
        findsOneWidget,
      );
      await tester.tap(find.text('7 天'));
      await tester.pump();
      await tester.tap(find.text('全部'));
      await tester.pump();
      second.complete(
        _summary(editedPages: 92, knownTokens: null, unknownRequests: 86),
      );
      await tester.pumpAndSettle();
      first.complete(_summary(from: '2026-11-26', editedPages: 21));
      await tester.pumpAndSettle();

      expect(fake.ranges, ['30d', '7d', 'all']);
      expect(find.text('92'), findsOneWidget);
      expect(find.text('21'), findsNothing);
      expect(find.text('未知'), findsNothing);
      expect(find.text('已记录 Token'), findsNothing);
    },
  );

  testWidgets(
    'partial usage keeps the recorded subtotal while missing counts stay hidden',
    (tester) async {
      final fake = _ActivityApi()
        ..responses['30d'] = Future.value({
          ..._summary(knownTokens: 34000, unknownRequests: 2),
          'activeDays': null,
          'newCaptures': -1,
          'topModel': ' ',
          'days': [
            {'date': '2026-12-02', 'editedPages': 2, 'activeConversations': 0},
          ],
        })
        ..responses['7d'] = Future.value({
          ..._summary(knownTokens: 0),
          'days': null,
          'modelRequests': 0,
        });
      await tester.pumpWidget(_home(fake));
      await tester.pumpAndSettle();
      expect(find.byTooltip('34000 Token'), findsOneWidget);
      expect(find.text('已记录 Token'), findsOneWidget);
      expect(find.textContaining('未知'), findsNothing);
      expect(find.textContaining('常用模型'), findsNothing);
      expect(find.text('活跃天数'), findsNothing);
      expect(find.text('新增收集'), findsNothing);
      expect(find.text('编辑 2 篇 · 会话 0 个'), findsOneWidget);
      expect(find.text('编辑页面'), findsOneWidget);
      await tester.tap(find.text('7 天'));
      await tester.pumpAndSettle();
      expect(find.text('已记录 Token'), findsOneWidget);
      expect(find.byTooltip('0 Token'), findsOneWidget);
      expect(find.text('该范围内暂无活动。'), findsNothing);
      expect(find.text('查看当天'), findsNothing);
    },
  );

  testWidgets(
    'a failed summary offers a retry and keeps missing groups hidden',
    (tester) async {
      final failed = Completer<Object?>();
      final fake = _ActivityApi()..responses['30d'] = failed.future;
      await tester.pumpWidget(_home(fake));
      await tester.pump();
      failed.completeError(const ApiException(message: '读取失败'));
      await tester.pumpAndSettle();
      expect(find.text('暂时无法加载工作区活动'), findsOneWidget);
      fake.responses['30d'] = Future.value({
        'from': '2026-11-03',
        'to': '2026-12-02',
        'days': [],
      });
      await tester.tap(find.text('重试'));
      await tester.pumpAndSettle();
      expect(find.text('暂时无法加载工作区活动'), findsNothing);
      expect(find.text('已记录 Token'), findsNothing);
      expect(find.text('Agent 用量'), findsNothing);
      expect(find.text('编辑页面'), findsNothing);
      expect(find.text('当天没有活动'), findsOneWidget);
    },
  );

  testWidgets('keyboard changes the selected day across week boundaries', (
    tester,
  ) async {
    await tester.binding.setSurfaceSize(const Size(360, 720));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(_home(_ActivityApi()));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('activity-day-2026-11-26')));
    await tester.pumpAndSettle();
    await tester.sendKeyEvent(LogicalKeyboardKey.arrowLeft);
    await tester.pumpAndSettle();
    expect(find.text('11 月 25 日'), findsOneWidget);
    await tester.sendKeyEvent(LogicalKeyboardKey.arrowRight);
    await tester.pumpAndSettle();
    expect(find.text('11 月 26 日'), findsOneWidget);
    await tester.sendKeyEvent(LogicalKeyboardKey.end);
    await tester.pumpAndSettle();
    expect(find.text('12 月 2 日'), findsOneWidget);
    final day = find.byKey(const ValueKey('activity-day-2026-12-02'));
    expect(
      tester.getBottomLeft(find.text('12 月 2 日')).dy,
      lessThan(tester.getTopLeft(day).dy),
    );
    expect(find.text('查看当天').hitTestable(), findsOneWidget);
  });

  testWidgets('cross-year dates identify the year in the chart and details', (
    tester,
  ) async {
    await tester.binding.setSurfaceSize(const Size(360, 720));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    final fake = _ActivityApi()
      ..responses['all'] = Future.value(
        _summary(from: '2024-12-02', to: '2026-01-03'),
      );
    final semantics = tester.ensureSemantics();
    try {
      await tester.pumpWidget(_home(fake));
      await tester.pumpAndSettle();
      await tester.tap(find.text('全部'));
      await tester.pumpAndSettle();
      expect(find.text('2025 年 12 月 28 日–2026 年 1 月 3 日'), findsOneWidget);
      await tester.tap(find.bySemanticsLabel('2025-12-31，当天没有活动'));
      await tester.pumpAndSettle();
      expect(find.text('2025 年 12 月 31 日'), findsOneWidget);
      await tester.tap(find.text('查看当天'));
      await tester.pumpAndSettle();
      expect(find.text('2025 年 12 月 31 日活动明细'), findsOneWidget);
      expect(find.text('当天暂无活动。'), findsOneWidget);
      expect(fake.detailDates, ['2025-12-31']);
    } finally {
      semantics.dispose();
    }
  });

  testWidgets('resuming refreshes data and selects the new current day', (
    tester,
  ) async {
    final fake = _ActivityApi();
    await tester.pumpWidget(_home(fake));
    await tester.pumpAndSettle();
    final yesterday = find.byKey(const ValueKey('activity-day-2026-12-01'));
    await tester.tap(yesterday);
    await tester.pumpAndSettle();
    expect(find.text('12 月 1 日'), findsOneWidget);

    fake.responses['30d'] = Future.value(
      _summary(from: '2026-11-04', to: '2026-12-03'),
    );
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pumpAndSettle();

    expect(fake.ranges, ['30d', '30d']);
    expect(find.text('编辑 2 篇 · 收集 3 条 · 会话 1 个'), findsOneWidget);
  });

  testWidgets('two refreshes before the next frame keep the latest activity', (
    tester,
  ) async {
    final fake = _ActivityApi();
    await tester.pumpWidget(_home(fake));
    await tester.pumpAndSettle();
    final zone = Completer<String>();
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(_zoneChannel, (_) => zone.future);
    fake.responses['30d'] = Future.value(_summary(editedPages: 87));
    for (var i = 0; i < 2; i++) {
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    }
    zone.complete('Asia/Shanghai');
    await tester.pumpAndSettle();
    expect(find.text('87'), findsOneWidget);
    expect(fake.ranges, ['30d', '30d']);
  });

  testWidgets('an open home refreshes at local midnight', (tester) async {
    final fake = _ActivityApi();
    await tester.pumpWidget(_home(fake));
    await tester.pumpAndSettle();

    fake.responses['30d'] = Future.value(
      _summary(from: '2026-11-04', to: '2026-12-03'),
    );
    final now = DateTime.now();
    final midnight = DateTime(now.year, now.month, now.day + 1);
    await tester.pump(midnight.difference(now) + const Duration(seconds: 5));
    await tester.pumpAndSettle();

    expect(fake.ranges, ['30d', '30d']);
    expect(
      find.byKey(const ValueKey('activity-day-2026-12-03')),
      findsOneWidget,
    );
  });

  testWidgets('a response from the prior account cannot repopulate activity', (
    tester,
  ) async {
    final old = Completer<Object?>();
    final fake = _ActivityApi()..responses['30d'] = old.future;
    final summaries = <String?>[];
    final dio = Dio()
      ..interceptors.add(
        InterceptorsWrapper(
          onRequest: (request, handler) async {
            final path = request.uri.path;
            final token = request.headers['Authorization'];
            if (path == _summaryPath) summaries.add(token as String?);
            final data = switch (path) {
              '/api/v1/auth/me' => {'id': 'user-1', 'username': 'writer'},
              '/api/v1/auth/login' => {
                'token': 'second-token',
                'tokenType': 'Bearer',
                'user': {'id': 'user-2', 'username': 'reader'},
              },
              '/api/v1/document-tree' => <Object>[],
              _ => await fake.get(path, query: request.queryParameters),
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
    final session = SessionController(
      origin: Uri.parse('https://test.invalid'),
      dio: dio,
      store: _MemorySessionStore(),
    );
    addTearDown(session.dispose);
    await tester.runAsync(session.restore);
    await tester.pumpWidget(DontsKbApp(session: session));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));
    expect(summaries, ['Bearer fixture-token']);

    fake.responses['30d'] = Future.value(_summary(editedPages: 82));
    await tester.runAsync(session.signOut);
    await tester.pumpAndSettle();
    await tester.runAsync(() => session.signIn('reader', 'fixture-password'));
    await tester.pumpAndSettle();
    expect(summaries, ['Bearer fixture-token', 'Bearer second-token']);
    expect(find.text('82'), findsOneWidget);

    old.complete(_summary(editedPages: 91));
    await tester.pumpAndSettle();
    expect(find.text('82'), findsOneWidget);
    expect(find.text('91'), findsNothing);
  });

  for (final (kind, label, endpoint) in [
    ('document', '当天页面', '/api/v1/documents/day-item'),
    ('capture', '当天收集', '/api/v1/captures/day-item'),
    ('conversation', '当天会话', '/api/v1/agent/conversations/day-item/snapshot'),
  ]) {
    testWidgets(
      'day activity paginates and opens $kind through the shell',
      (tester) async {
        tester.view.physicalSize = const Size(1024, 844);
        tester.view.devicePixelRatio = 1;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);
        final reads = <String>[];
        final fake = _ActivityApi();
        final dio = Dio()
          ..interceptors.add(
            InterceptorsWrapper(
              onRequest: (request, handler) async {
                final path = request.uri.path;
                reads.add(path);
                final data = switch (path) {
                  '/api/v1/auth/me' => {'id': 'user-1', 'username': 'writer'},
                  _dayPath => fake.day(
                    request.queryParameters,
                    kind: kind,
                    label: label,
                  ),
                  final value when value == endpoint => switch (kind) {
                    'document' => {
                      'id': 'day-item',
                      'title': label,
                      'revision': 1,
                      'content': {
                        'schemaVersion': 4,
                        'editor': {'type': 'doc', 'content': []},
                      },
                    },
                    'capture' => {
                      'id': 'day-item',
                      'title': label,
                      'displayTitle': label,
                      'rawText': '活动收集的正文',
                      'kind': 'note',
                      'revision': 1,
                      'pinned': false,
                      'archived': false,
                      'tags': [],
                      'entries': [],
                      'assets': [],
                      'entryCount': 0,
                    },
                    _ => {
                      'conversation': {'id': 'day-item', 'title': label},
                      'tasks': [],
                      'messages': [],
                      'references': [],
                      'sequence': 0,
                    },
                  },
                  '/api/v1/document-tree' ||
                  '/api/v1/agent/conversations' => <Object>[],
                  _ => await fake.get(path, query: request.queryParameters),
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
        final session = SessionController(
          origin: Uri.parse('https://test.invalid'),
          dio: dio,
          store: _MemorySessionStore(),
        );
        addTearDown(session.dispose);
        await tester.runAsync(session.restore);
        await tester.pumpWidget(DontsKbApp(session: session));
        await tester.pumpAndSettle();
        expect(fake.dayReads, isEmpty);

        await tester.tap(find.text('查看当天'));
        await tester.pumpAndSettle();
        expect(find.text('上一页的项目'), findsOneWidget);
        await tester.tap(find.byTooltip('下一页'));
        await tester.pumpAndSettle();
        expect(fake.dayReads, [1, 2]);
        expect(fake.detailDates, ['2026-12-02', '2026-12-02']);
        expect(fake.detailZones, ['Asia/Shanghai', 'Asia/Shanghai']);
        expect(find.text(label), findsOneWidget);
        await tester.tap(find.text(label));
        await tester.pump();
        await tester.runAsync(() async {
          await Future<void>.delayed(const Duration(milliseconds: 50));
        });
        await tester.pumpAndSettle();
        expect(reads, contains(endpoint));
        await tester.pumpWidget(const SizedBox.shrink());
      },
    );
  }
}

Widget _home(ApiClient api) => MaterialApp(
  home: Scaffold(
    body: WorkspaceHome(
      api: api,
      onCreate: () {},
      onImport: () {},
      onOpenDocument: (_) {},
    ),
  ),
);

class _ActivityApi extends ApiClient {
  _ActivityApi() : super(origin: Uri.parse('https://test.invalid'));

  final ranges = <String>[];
  final timeZones = <String>[];
  final responses = <String, Future<Object?>>{};
  final dayReads = <int>[];
  final detailDates = <String>[];
  final detailZones = <String>[];

  Map<String, Object?> day(
    Map<String, dynamic> query, {
    required String kind,
    required String label,
  }) {
    detailDates.add(query['date'] as String);
    detailZones.add(query['timeZone'] as String);
    final page = int.parse('${query['page']}');
    dayReads.add(page);
    return {
      'items': [
        {
          'kind': kind,
          'id': page == 1 ? 'other' : 'day-item',
          'title': page == 1 ? '上一页的项目' : label,
        },
      ],
      'total': 2,
      'pageSize': 1,
      'page': page,
    };
  }

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path == _summaryPath) {
      timeZones.add(query!['timeZone'] as String);
      final range = query['range'] as String;
      ranges.add(range);
      return responses[range] ?? _summary();
    }
    if (path == _dayPath) {
      detailDates.add(query!['date'] as String);
      return {'items': [], 'total': 0, 'page': 1, 'pageSize': 50};
    }
    return switch (path) {
      '/api/v1/navigation' => {'recent': <Object>[]},
      '/api/v1/captures' => {'items': <Object>[]},
      '/api/v1/captures/stats' => {'total': 0},
      '/api/v1/settings/preferences' => {
        'theme': 'system',
        'documentFont': 'sans',
        'documentWidth': 'standard',
      },
      _ => <String, Object?>{},
    };
  }
}
