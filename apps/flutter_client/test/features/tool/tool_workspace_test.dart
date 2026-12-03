import 'dart:async';

import 'package:dio/dio.dart';
import 'package:provider/provider.dart';
import 'package:dontskb_client/data/session.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/tool/tool_workspace.dart';

class TestSessionStore implements SessionStore {
  @override
  Future<String?> read(String origin) async => null;
  @override
  Future<void> write(String origin, String token) async {}
  @override
  Future<void> delete(String origin) async {}
}

class TestSession extends SessionController {
  TestSession()
    : super(
        origin: Uri.parse('https://example.com'),
        store: TestSessionStore(),
      );
  void change({required String? id, bool reauth = false}) {
    account = id == null ? null : Account(id: id, username: id);
    reauthenticationRequired = reauth;
    notifyListeners();
  }
}

class FakeToolApi extends ApiClient {
  FakeToolApi() : super(origin: Uri.parse('https://example.com'));
  final document = Completer<Object?>();
  final queries = <String>[];
  final writes = <Map<String, dynamic>>[];
  bool failCreate = true;
  Completer<Object?>? createGate;
  Completer<Object?>? searchGate;
  bool manyResults = false;
  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path == '/api/v1/document-tree') {
      return [
        {'id': 'doc', 'title': '文章一', 'parentId': null, 'position': 0},
      ];
    }
    if (path == '/api/v1/search') {
      queries.add('${query?['q']}');
      if (searchGate != null) return searchGate!.future;
      if (manyResults) {
        return {
          'items': List.generate(
            12,
            (i) => {'type': 'document', 'documentId': 'doc$i', 'title': '文章$i'},
          ),
        };
      }
      return {
        'items': [
          {
            'type': 'document',
            'documentId': 'doc',
            'title': '搜索结果',
            'sourceBlockId': 'block',
          },
        ],
        'nextCursor': null,
      };
    }
    if (path == '/api/v1/captures') return {'items': [], 'nextCursor': null};
    if (path == '/api/v1/documents/doc') return document.future;
    return [];
  }

  @override
  Future<Object?> post(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    writes.add(Map<String, dynamic>.from(data as Map));
    if (createGate != null) return createGate!.future;
    if (failCreate) {
      failCreate = false;
      throw const ApiException(message: 'network');
    }
    return {'id': 'doc'};
  }
}

void main() {
  testWidgets('search opens article with its block id', (tester) async {
    final api = FakeToolApi();
    ToolLocation? location;
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: ToolWorkspace(
            api: api,
            initialLocation: const ToolLocation(
              mode: ToolMode.search,
              query: '测试',
            ),
            onOpenDocumentAgent: (_) {},
            onOpenCaptureAgent: (_) {},
            onLocationChanged: (v) => location = v,
          ),
        ),
      ),
    );
    await tester.pump(const Duration(milliseconds: 250));
    await tester.pump();
    await tester.tap(find.text('搜索结果'));
    await tester.pump();
    expect(location?.mode, ToolMode.editor);
    expect(location?.documentId, 'doc');
    expect(location?.blockId, 'block');
  });
  testWidgets('capture draft prompts before navigation', (tester) async {
    final key = GlobalKey<ToolWorkspaceState>();
    final api = FakeToolApi();
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: ToolWorkspace(
            key: key,
            api: api,
            initialLocation: const ToolLocation(mode: ToolMode.inbox),
            onOpenDocumentAgent: (_) {},
            onOpenCaptureAgent: (_) {},
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.enterText(
      find.widgetWithText(TextField, '粘贴链接、留下摘录，或写下一个念头…'),
      '未保存',
    );
    await tester.tap(find.text('文章'));
    await tester.pumpAndSettle();
    expect(find.text('收集内容尚未保存'), findsOneWidget);
    await tester.tap(find.text('继续编辑'));
    await tester.pumpAndSettle();
    expect(key.currentState!.location.mode, ToolMode.inbox);
  });
  testWidgets('search waits for composing text to commit', (tester) async {
    final api = FakeToolApi();
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: ToolWorkspace(
            api: api,
            initialLocation: const ToolLocation(mode: ToolMode.search),
            onOpenDocumentAgent: (_) {},
            onOpenCaptureAgent: (_) {},
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.showKeyboard(find.byKey(const ValueKey('tool-search-input')));
    tester.testTextInput.updateEditingValue(
      const TextEditingValue(
        text: '中文',
        selection: TextSelection.collapsed(offset: 2),
        composing: TextRange(start: 0, end: 2),
      ),
    );
    await tester.pump(const Duration(milliseconds: 250));
    expect(api.queries, isEmpty);
    tester.testTextInput.updateEditingValue(
      const TextEditingValue(
        text: '中文',
        selection: TextSelection.collapsed(offset: 2),
        composing: TextRange.empty,
      ),
    );
    await tester.pump(const Duration(milliseconds: 250));
    await tester.pump();
    expect(api.queries, ['中文']);
  });
  testWidgets('pending search cannot switch a later inbox back to search', (
    tester,
  ) async {
    final key = GlobalKey<ToolWorkspaceState>();
    final api = FakeToolApi();
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: ToolWorkspace(
            key: key,
            api: api,
            initialLocation: const ToolLocation(mode: ToolMode.search),
            onOpenDocumentAgent: (_) {},
            onOpenCaptureAgent: (_) {},
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.enterText(
      find.byKey(const ValueKey('tool-search-input')),
      'later',
    );
    await tester.tap(find.text('收集箱'));
    await tester.pump(const Duration(milliseconds: 250));
    await tester.pump();
    expect(key.currentState!.location.mode, ToolMode.inbox);
  });
  testWidgets('new article retries the same operation after unknown outcome', (
    tester,
  ) async {
    final api = FakeToolApi();
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: ToolWorkspace(
            api: api,
            initialLocation: const ToolLocation(mode: ToolMode.search),
            onOpenDocumentAgent: (_) {},
            onOpenCaptureAgent: (_) {},
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('新建文章'));
    await tester.pumpAndSettle();
    expect(find.text('创建结果尚未确认，请重试。'), findsOneWidget);
    await tester.tap(find.text('新建文章'));
    await tester.pump();
    expect(api.writes.length, 2);
    expect(api.writes[0], api.writes[1]);
  });
  testWidgets(
    'creation response rechecks newly entered capture before leaving',
    (tester) async {
      final key = GlobalKey<ToolWorkspaceState>();
      final api = FakeToolApi()..createGate = Completer<Object?>();
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: ToolWorkspace(
              key: key,
              api: api,
              initialLocation: const ToolLocation(mode: ToolMode.inbox),
              onOpenDocumentAgent: (_) {},
              onOpenCaptureAgent: (_) {},
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('新建文章'));
      await tester.pump();
      await tester.enterText(
        find.widgetWithText(TextField, '粘贴链接、留下摘录，或写下一个念头…'),
        '请求期间输入',
      );
      api.createGate!.complete({'id': 'doc'});
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));
      expect(find.text('收集内容尚未保存'), findsOneWidget);
      await tester.tap(find.text('继续编辑'));
      await tester.pumpAndSettle();
      expect(key.currentState!.location.mode, ToolMode.inbox);
      expect(find.text('请求期间输入'), findsOneWidget);
      await tester.tap(find.text('打开已创建文章'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));
      await tester.tap(find.text('放弃并离开'));
      await tester.pump();
      expect(key.currentState!.location.documentId, 'doc');
      expect(api.writes.length, 1);
    },
  );
  testWidgets(
    'host search and prefill require authentication and reject duplicate queue',
    (tester) async {
      final api = FakeToolApi();
      final key = GlobalKey<ToolWorkspaceState>();
      var authenticated = false;
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: ToolWorkspace(
              key: key,
              api: api,
              authenticatedScope: () => authenticated ? 'account' : null,
              initialLocation: const ToolLocation(mode: ToolMode.search),
              onOpenDocumentAgent: (_) {},
              onOpenCaptureAgent: (_) {},
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(await key.currentState!.searchForHost('x'), isEmpty);
      expect(await key.currentState!.prefillCapture('外部内容'), isFalse);
      authenticated = true;
      expect(await key.currentState!.prefillCapture('外部内容'), isTrue);
      expect(await key.currentState!.prefillCapture('第二条'), isFalse);
      expect(await key.currentState!.prefillCapture('字' * 20001), isFalse);
      expect((await key.currentState!.searchForHost('x')).length, 1);
    },
  );
  testWidgets('close lock is reversible and prevents interaction', (
    tester,
  ) async {
    final api = FakeToolApi();
    final key = GlobalKey<ToolWorkspaceState>();
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: ToolWorkspace(
            key: key,
            api: api,
            authenticatedScope: () => 'account',
            initialLocation: const ToolLocation(mode: ToolMode.search),
            onOpenDocumentAgent: (_) {},
            onOpenCaptureAgent: (_) {},
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(await key.currentState!.prepareClose(lock: true), isTrue);
    await tester.pump();
    expect(
      tester
          .widget<AbsorbPointer>(
            find.byKey(const ValueKey('tool-interaction-lock')),
          )
          .absorbing,
      isTrue,
    );
    await key.currentState!.resumeInteraction();
    await tester.pump();
    expect(
      tester
          .widget<AbsorbPointer>(
            find.byKey(const ValueKey('tool-interaction-lock')),
          )
          .absorbing,
      isFalse,
    );
  });
  testWidgets('visible search drops results returned for a previous account', (
    tester,
  ) async {
    final api = FakeToolApi();
    var account = 'one';
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: ToolWorkspace(
            api: api,
            authenticatedScope: () => account,
            initialLocation: const ToolLocation(mode: ToolMode.search),
            onOpenDocumentAgent: (_) {},
            onOpenCaptureAgent: (_) {},
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    api.searchGate = Completer<Object?>();
    await tester.enterText(
      find.byKey(const ValueKey('tool-search-input')),
      '秘密',
    );
    await tester.pump(const Duration(milliseconds: 200));
    account = 'two';
    api.searchGate!.complete({
      'items': [
        {'type': 'document', 'documentId': 'secret', 'title': '旧账号私有文章'},
      ],
    });
    await tester.pumpAndSettle();
    expect(find.text('旧账号私有文章'), findsNothing);
  });

  testWidgets('visible search hides old results after account changes', (
    tester,
  ) async {
    final api = FakeToolApi();
    String? account = 'one';
    Widget build() => MaterialApp(
      home: Scaffold(
        body: ToolWorkspace(
          api: api,
          authenticatedScope: () => account,
          initialLocation: const ToolLocation(mode: ToolMode.search),
          onOpenDocumentAgent: (_) {},
          onOpenCaptureAgent: (_) {},
        ),
      ),
    );
    await tester.pumpWidget(build());
    await tester.pumpAndSettle();
    expect(find.text('文章一'), findsOneWidget);
    account = null;
    await tester.pumpWidget(build());
    await tester.pump();
    expect(find.text('文章一'), findsNothing);
  });

  testWidgets(
    'session notifications hide old search and suspend pending capture until reauthentication',
    (tester) async {
      final api = FakeToolApi();
      final session = TestSession()..change(id: 'one');
      addTearDown(session.dispose);
      final key = GlobalKey<ToolWorkspaceState>();
      await tester.pumpWidget(
        ChangeNotifierProvider<SessionController>.value(
          value: session,
          child: MaterialApp(
            home: Scaffold(
              body: ToolWorkspace(
                key: key,
                api: api,
                authenticatedScope: () => session.reauthenticationRequired
                    ? null
                    : session.account?.id,
                initialLocation: const ToolLocation(mode: ToolMode.search),
                onOpenDocumentAgent: (_) {},
                onOpenCaptureAgent: (_) {},
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('文章一'), findsOneWidget);
      expect(await key.currentState!.prefillCapture('待收集'), isTrue);
      await tester.pump();
      expect(find.text('加入收集'), findsOneWidget);
      session.change(id: 'one');
      await tester.pump();
      expect(find.text('文章一'), findsOneWidget);
      expect(find.text('加入收集'), findsOneWidget);
      session.change(id: 'one', reauth: true);
      await tester.pump();
      expect(find.text('文章一'), findsNothing);
      expect(find.text('加入收集'), findsNothing);
      session.change(id: 'one');
      await tester.pumpAndSettle();
      expect(find.text('加入收集'), findsOneWidget);
      expect(find.text('文章一'), findsOneWidget);
      session.change(id: 'two');
      await tester.pump();
      expect(find.text('加入收集'), findsNothing);
    },
  );

  testWidgets('late search is dropped when the authenticated account changes', (
    tester,
  ) async {
    final api = FakeToolApi();
    final key = GlobalKey<ToolWorkspaceState>();
    var account = 'one';
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: ToolWorkspace(
            key: key,
            api: api,
            authenticatedScope: () => account,
            initialLocation: const ToolLocation(mode: ToolMode.search),
            onOpenDocumentAgent: (_) {},
            onOpenCaptureAgent: (_) {},
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    api.searchGate = Completer<Object?>();
    final result = key.currentState!.searchForHost('查询');
    account = 'two';
    api.searchGate!.complete({
      'items': [
        {'type': 'document', 'documentId': 'secret', 'title': '旧账号'},
      ],
    });
    expect(await result, isEmpty);
  });
  testWidgets(
    'queued prefill waits for explicit application and preserves capture drafts',
    (tester) async {
      final key = GlobalKey<ToolWorkspaceState>();
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: ToolWorkspace(
              key: key,
              api: FakeToolApi(),
              authenticatedScope: () => 'account',
              initialLocation: const ToolLocation(mode: ToolMode.inbox),
              onOpenDocumentAgent: (_) {},
              onOpenCaptureAgent: (_) {},
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(await key.currentState!.prefillCapture('待收集'), isTrue);
      await tester.pump();
      await tester.enterText(
        find.widgetWithText(TextField, '粘贴链接、留下摘录，或写下一个念头…'),
        '现有草稿',
      );
      await tester.tap(find.text('加入收集'));
      await tester.pump();
      expect(find.text('现有草稿'), findsOneWidget);
      expect(find.text('请先处理当前收集草稿，再加入待收集内容。'), findsOneWidget);
    },
  );
  testWidgets('stale close approval after resume cannot lock interaction', (
    tester,
  ) async {
    final key = GlobalKey<ToolWorkspaceState>();
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: ToolWorkspace(
            key: key,
            api: FakeToolApi(),
            authenticatedScope: () => 'account',
            initialLocation: const ToolLocation(mode: ToolMode.inbox),
            onOpenDocumentAgent: (_) {},
            onOpenCaptureAgent: (_) {},
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.enterText(
      find.widgetWithText(TextField, '粘贴链接、留下摘录，或写下一个念头…'),
      '草稿',
    );
    final future = key.currentState!.prepareClose(lock: true);
    await tester.pumpAndSettle();
    await key.currentState!.resumeInteraction();
    await tester.pump();
    await tester.tap(find.text('放弃并离开'));
    await tester.pumpAndSettle();
    expect(await future, isFalse);
    expect(
      tester
          .widget<AbsorbPointer>(
            find.byKey(const ValueKey('tool-interaction-lock')),
          )
          .absorbing,
      isFalse,
    );
  });
  testWidgets('host search returns at most eight authorized articles', (
    tester,
  ) async {
    final api = FakeToolApi()..manyResults = true;
    final key = GlobalKey<ToolWorkspaceState>();
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: ToolWorkspace(
            key: key,
            api: api,
            authenticatedScope: () => 'account',
            initialLocation: const ToolLocation(mode: ToolMode.search),
            onOpenDocumentAgent: (_) {},
            onOpenCaptureAgent: (_) {},
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    final result = await key.currentState!.searchForHost('many');
    expect(result.length, 8);
    expect(result.first['id'], 'doc0');
    expect(result.last['id'], 'doc7');
  });
  testWidgets('accepted queued capture moves into the actual quick composer', (
    tester,
  ) async {
    final key = GlobalKey<ToolWorkspaceState>();
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: ToolWorkspace(
            key: key,
            api: FakeToolApi(),
            authenticatedScope: () => 'account',
            initialLocation: const ToolLocation(mode: ToolMode.search),
            onOpenDocumentAgent: (_) {},
            onOpenCaptureAgent: (_) {},
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(await key.currentState!.prefillCapture('待收集内容'), isTrue);
    await tester.pump();
    await tester.tap(find.text('加入收集'));
    await tester.pumpAndSettle();
    expect(key.currentState!.location.mode, ToolMode.inbox);
    expect(find.text('待收集内容'), findsOneWidget);
    expect(find.text('加入收集'), findsNothing);
  });
  testWidgets('pending capture survives a cancelled close', (tester) async {
    final key = GlobalKey<ToolWorkspaceState>();
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: ToolWorkspace(
            key: key,
            api: FakeToolApi(),
            authenticatedScope: () => 'account',
            initialLocation: const ToolLocation(mode: ToolMode.search),
            onOpenDocumentAgent: (_) {},
            onOpenCaptureAgent: (_) {},
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(await key.currentState!.prefillCapture('待收集'), isTrue);
    await tester.pump();
    final closing = key.currentState!.prepareClose(lock: true);
    await tester.pumpAndSettle();
    await tester.tap(find.text('继续收集'));
    await tester.pumpAndSettle();
    expect(await closing, isFalse);
    expect(find.text('加入收集'), findsOneWidget);
  });
  testWidgets('concurrent close requests coalesce and upgrade to a lock', (
    tester,
  ) async {
    final key = GlobalKey<ToolWorkspaceState>();
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: ToolWorkspace(
            key: key,
            api: FakeToolApi(),
            authenticatedScope: () => 'account',
            initialLocation: const ToolLocation(mode: ToolMode.inbox),
            onOpenDocumentAgent: (_) {},
            onOpenCaptureAgent: (_) {},
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.enterText(
      find.widgetWithText(TextField, '粘贴链接、留下摘录，或写下一个念头…'),
      '草稿',
    );
    final first = key.currentState!.prepareClose();
    final second = key.currentState!.prepareClose(lock: true);
    await tester.pumpAndSettle();
    expect(find.text('收集内容尚未保存'), findsOneWidget);
    await tester.tap(find.text('放弃并离开'));
    await tester.pumpAndSettle();
    expect(await first, isTrue);
    expect(await second, isTrue);
    expect(
      tester
          .widget<AbsorbPointer>(
            find.byKey(const ValueKey('tool-interaction-lock')),
          )
          .absorbing,
      isTrue,
    );
    await key.currentState!.resumeInteraction();
    await tester.pump();
    expect(find.text('草稿'), findsOneWidget);
  });
  testWidgets('queued capture is bound to the account that provided it', (
    tester,
  ) async {
    final key = GlobalKey<ToolWorkspaceState>();
    var account = 'one';
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: ToolWorkspace(
            key: key,
            api: FakeToolApi(),
            authenticatedScope: () => account,
            initialLocation: const ToolLocation(mode: ToolMode.search),
            onOpenDocumentAgent: (_) {},
            onOpenCaptureAgent: (_) {},
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(await key.currentState!.prefillCapture('旧账号内容'), isTrue);
    account = 'two';
    expect(await key.currentState!.prefillCapture('新账号内容'), isTrue);
    await tester.pump();
    await tester.tap(find.text('加入收集'));
    await tester.pumpAndSettle();
    expect(find.text('新账号内容'), findsOneWidget);
    expect(find.text('旧账号内容'), findsNothing);
  });
  testWidgets('old account close approval cannot lock a new session', (
    tester,
  ) async {
    final key = GlobalKey<ToolWorkspaceState>();
    Object account = Object();
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: ToolWorkspace(
            key: key,
            api: FakeToolApi(),
            authenticatedScope: () => account,
            initialLocation: const ToolLocation(mode: ToolMode.inbox),
            onOpenDocumentAgent: (_) {},
            onOpenCaptureAgent: (_) {},
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.enterText(
      find.widgetWithText(TextField, '粘贴链接、留下摘录，或写下一个念头…'),
      '草稿',
    );
    final closing = key.currentState!.prepareClose(lock: true);
    await tester.pumpAndSettle();
    account = Object();
    await tester.tap(find.text('放弃并离开'));
    await tester.pumpAndSettle();
    expect(await closing, isFalse);
    expect(
      tester
          .widget<AbsorbPointer>(
            find.byKey(const ValueKey('tool-interaction-lock')),
          )
          .absorbing,
      isFalse,
    );
  });
}
