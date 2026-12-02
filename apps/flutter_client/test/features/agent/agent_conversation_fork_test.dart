import 'dart:async';
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/agent/agent_controller.dart';
import 'package:dontskb_client/features/agent/agent_transcript.dart';
import 'package:dontskb_client/features/agent/agent_thread_view.dart';
import 'package:dontskb_client/features/agent/agent_protocol.dart';
import 'package:dontskb_client/features/agent/agent_screen.dart';
import 'package:dontskb_client/features/agent/agent_submission_store.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';

const _source = '11111111-1111-4111-8111-111111111111';
const _child = '22222222-2222-4222-8222-222222222222';
const _answer = '33333333-3333-4333-8333-333333333333';

class _ForkApi extends ApiClient {
  _ForkApi() : this._(Dio());
  _ForkApi._(Dio dio) : super(origin: Uri.parse('http://localhost'), dio: dio) {
    dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) async {
          final path = options.uri.path;
          Object? result;
          if (path.endsWith('/forks')) {
            forkPaths.add(path);
            forks.add(agentMap(options.data));
            if (gate case final pending?) await pending.future;
            if (failNextFork) {
              failNextFork = false;
              handler.reject(
                DioException(
                  requestOptions: options,
                  type: DioExceptionType.connectionError,
                ),
              );
              return;
            }
            forked = true;
            result = summary(_child);
          } else if (path.endsWith('/conversations')) {
            result = [summary(_source), if (forked) summary(_child)];
          } else if (path.endsWith('/snapshot')) {
            final id = options.uri.pathSegments[4];
            if (id == _child && failChildRead) {
              failChildRead = false;
              handler.reject(
                DioException(
                  requestOptions: options,
                  type: DioExceptionType.connectionError,
                ),
              );
              return;
            }
            result = {
              'conversation': summary(id),
              'tasks': [],
              'sequence': 0,
              'messages': [
                {
                  'id': id == _source ? _answer : 'inherited',
                  'role': 'assistant',
                  'kind': id == _source ? 'status_reply' : 'fork_history',
                  'content': '已有回答',
                },
              ],
            };
          } else if (path.endsWith('/messages')) {
            submittedTo.add(path);
            result = {
              'userMessage': {
                'id': 'sent',
                'role': 'user',
                'kind': 'user_input',
                'content': agentMap(options.data)['content'],
              },
              'sequence': 1,
            };
          } else if (path.endsWith('/model')) {
            result = {
              'revision': 1,
              'selection': {'source': 'personal', 'profileId': 'p'},
            };
          } else {
            result = {'revision': 1, 'items': []};
          }
          handler.resolve(
            Response(
              requestOptions: options,
              statusCode: 200,
              data: {'code': 'success', 'data': result},
            ),
          );
        },
      ),
    );
  }
  final events = StreamController<List<int>>.broadcast();
  final forks = <Map<String, dynamic>>[];
  final forkPaths = <String>[];
  final submittedTo = <String>[];
  bool failNextFork = false;
  bool failChildRead = false;
  bool forked = false;
  Completer<void>? gate;
  Map<String, dynamic> summary(String id) => {
    'id': id,
    'title': id == _source ? '原始会话' : '新分支',
    'updatedAt': DateTime.now().toUtc().toIso8601String(),
  };
  @override
  Stream<List<int>> stream(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) => events.stream;
}

final _composer = find.byWidgetPredicate(
  (w) =>
      w is TextField &&
      (w.decoration?.hintText?.startsWith('向 Agent 提问') ?? false),
);

class _DelayedChildOutbox implements AgentSubmissionStore {
  final child = Completer<List<Map<String, dynamic>>>();
  @override
  Future<List<Map<String, dynamic>>> list(
    String origin,
    String owner,
    String conversation,
  ) async => conversation == _child ? child.future : <Map<String, dynamic>>[];
  @override
  Future<void> remove(
    String origin,
    String owner,
    String conversation,
    String operationId,
  ) async {}
  @override
  Future<void> write(
    String origin,
    String owner,
    String conversation,
    Map<String, dynamic> body,
  ) async {}
}

Future<void> _open(
  WidgetTester tester,
  _ForkApi api, {
  AgentSubmissionStore? store,
}) async {
  KbMotion.disableContinuousAnimations = true;
  addTearDown(() => KbMotion.disableContinuousAnimations = false);
  await tester.pumpWidget(
    buildWorkspaceShadApp(
      themeMode: ThemeMode.light,
      appBuilder: (_) => MaterialApp(
        theme: workspaceTheme(Brightness.light),
        home: Scaffold(
          body: AgentScreen(
            api: api,
            authenticatedScope: store == null ? null : () => 'fork-test',
            submissionStore: store,
          ),
        ),
      ),
    ),
  );
  await tester.pumpAndSettle();
  await _selectSource(tester);
}

Future<void> _selectSource(WidgetTester tester) async {
  if (find.text('原始会话').evaluate().isEmpty) {
    await tester.tap(find.byTooltip('会话历史'));
    await tester.pumpAndSettle();
  }
  await tester.tap(find.text('原始会话').first);
  await tester.pumpAndSettle();
  await _waitFor(tester, find.byKey(const ValueKey('cmsg:$_answer')));
  await _waitFor(tester, find.byTooltip('重命名对话'));
}

Future<void> _fork(WidgetTester tester) async {
  final menu = find.descendant(
    of: find.byKey(const ValueKey('cmsg:$_answer')),
    matching: find.byTooltip('消息操作'),
  );
  expect(menu, findsOneWidget);
  await tester.ensureVisible(menu);
  await tester.tap(menu);
  await tester.pumpAndSettle();
  await tester.tap(find.text('从这里另开对话'));
  await tester.pumpAndSettle();
}

Future<void> _waitFor(
  WidgetTester tester,
  Finder finder, {
  String Function()? detail,
}) async {
  for (var i = 0; i < 100 && finder.evaluate().isEmpty; i++) {
    await tester.pump(const Duration(milliseconds: 50));
  }
  expect(
    finder,
    findsWidgets,
    reason:
        detail?.call() ??
        tester.widgetList<Text>(find.byType(Text)).map((t) => t.data).join(' '),
  );
}

void registerForkInteraction([Size? size]) {
  testWidgets(
    'fork from the message menu, retry and continue (${size ?? 'native'})',
    (tester) async {
      if (size != null) {
        tester.view.devicePixelRatio = 1;
        tester.view.physicalSize = size;
        addTearDown(tester.view.resetDevicePixelRatio);
        addTearDown(tester.view.resetPhysicalSize);
      }
      final api = _ForkApi()..failNextFork = true;
      LocalAgentSubmissionStore? store;
      if (size == null) {
        if (Platform.isMacOS) {
          // A live macOS IME can overwrite test keyboard input on focus loss.
          tester.testTextInput.register();
          addTearDown(tester.testTextInput.unregister);
        }
        final temp = await Directory.systemTemp.createTemp(
          'dontskb-fork-device-',
        );
        addTearDown(() => temp.delete(recursive: true));
        final outbox = await Directory('${temp.path}/agent-outbox-v1').create();
        // This isolated installation has no legacy messages to migrate.
        await File('${outbox.path}/legacy-keys.json').writeAsString('[]');
        store = LocalAgentSubmissionStore(supportDirectory: () async => temp);
      }
      await _open(tester, api, store: store);
      await tester.enterText(_composer, '原会话草稿');
      await _fork(tester);
      await _waitFor(tester, find.textContaining('另开对话失败'));
      expect(tester.widget<TextField>(_composer).controller!.text, '原会话草稿');
      expect(
        api.forks,
        hasLength(1),
        reason: tester.widget<Text>(find.textContaining('另开对话失败')).data,
      );
      await tester.tap(find.text('重试'));
      await tester.pumpAndSettle();
      await _waitFor(tester, find.byKey(const ValueKey('cmsg:inherited')));
      await _waitFor(tester, find.byTooltip('重命名对话'));
      expect(api.forkPaths.toSet(), {
        '/api/v1/agent/conversations/$_source/forks',
      });
      expect(api.forks[0]['anchor'], {'kind': 'message', 'id': _answer});
      expect(
        api.forks[0]['operationId'],
        isA<String>().having((v) => v.length, 'UUID length', 36),
      );
      expect(api.forks[1], api.forks[0]);
      expect(find.byKey(const ValueKey('cmsg:inherited')), findsOneWidget);
      expect(tester.widget<TextField>(_composer).controller!.text, isEmpty);
      await tester.enterText(_composer, '从这里继续');
      expect(tester.widget<TextField>(_composer).controller!.text, '从这里继续');
      final send = find
          .byWidgetPredicate(
            (widget) =>
                widget is IconButton &&
                widget.tooltip == '发送' &&
                widget.onPressed != null,
          )
          .hitTestable();
      await _waitFor(tester, send);
      await tester.tap(send);
      await tester.pumpAndSettle();
      await _waitFor(
        tester,
        find.byKey(const ValueKey('cmsg:sent')),
        detail: () {
          final stream = tester.widget<AgentThreadView>(
            find.byType(AgentThreadView),
          );
          final input = tester.widget<TextField>(_composer).controller!.value;
          return 'requests ${api.submittedTo} messages ${stream.snapshot.messages} draft $input';
        },
      );
      expect(api.submittedTo, ['/api/v1/agent/conversations/$_child/messages']);
      await _selectSource(tester);
      expect(tester.widget<TextField>(_composer).controller!.text, '原会话草稿');
      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
    },
  );
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  test('a lost fork response is retried across client restarts, then a new fork gets a new ID', () async {
    FlutterSecureStorage.setMockInitialValues({});
    const legacy = MethodChannel('dontskb/legacy-agent-submissions');
    final messenger =
        TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
    messenger.setMockMethodCallHandler(legacy, (_) async => <String>[]);
    addTearDown(() => messenger.setMockMethodCallHandler(legacy, null));
    final directory = await Directory.systemTemp.createTemp(
      'dontskb-fork-test-',
    );
    addTearDown(() => directory.delete(recursive: true));
    const anchor = (kind: 'message', id: _answer, goalRevision: null);
    Future<_ForkApi> request({required bool fail}) async {
      final api = _ForkApi()..failNextFork = fail;
      final store = LocalAgentSubmissionStore(
        supportDirectory: () async => directory,
      );
      final controller = AgentController(
        api,
        goalOwner: () => 'test-account',
        submissionStore: store,
      );
      try {
        await controller.select(_source);
        final response = controller.forkConversation(_source, anchor);
        if (fail) {
          await expectLater(response, throwsA(isA<ApiException>()));
        } else {
          expect((await response).conversation['id'], _child);
        }
        expect(await store.list(api.origin, 'test-account', _source), isEmpty);
        return api;
      } finally {
        controller.dispose();
        await api.events.close();
      }
    }

    final first = await request(fail: true);
    final retried = await request(fail: false);
    final next = await request(fail: false);
    expect(first.forks.single, retried.forks.single);
    expect(
      next.forks.single['operationId'],
      isNot(retried.forks.single['operationId']),
    );
  });
  test(
    'a confirmed queued or retried local message becomes a forkable turn',
    () {
      final snapshot = AgentSnapshot({'id': _source}, [], 0)
          .withPendingMessage({
            'id': 'pending:op',
            'operationId': 'op',
            'role': 'user',
            'content': '文字',
            '_localPending': true,
            '_localQueued': true,
          })
          .markMessageFailed('op')
          .withAcceptedMessages({
            'userMessage': {
              'id': 'confirmed',
              'operationId': 'op',
              'role': 'user',
              'content': '文字',
            },
          });
      expect(agentTranscript(snapshot).single.forkAnchor, (
        kind: 'message',
        id: 'confirmed',
        goalRevision: null,
      ));
    },
  );
  test(
    'anchors identify persisted turns and omit unclosed and local messages',
    () {
      final rows = agentTranscript(
        AgentSnapshot(
          {'id': _source},
          [
            {
              'id': 'task',
              'goalRevision': 2,
              'goal': '目标',
              'status': 'completed',
              'answer': '最终答复',
              'messageHistory': {
                'items': [
                  {'id': 'closed-1', 'text': '过程文字'},
                  {'id': 'closed-2', 'text': '最终答复'},
                ],
              },
            },
            {
              'id': 'live',
              'goalRevision': 3,
              'goal': '下一个',
              'status': 'running',
              'currentText': '尚未闭合',
              'currentMessageId': 'partial',
            },
            {
              'id': 'paused',
              'goalRevision': 1,
              'goal': '中断',
              'status': 'blocked',
              'currentText': '半条保留',
              'currentMessageId': 'interrupted',
            },
          ],
          1,
          messages: [
            {'id': 'sent', 'role': 'user', 'content': '已发'},
            {
              'id': 'pending:op',
              'role': 'user',
              'content': '待发送',
              '_localPending': true,
            },
            {
              'id': 'failed',
              'role': 'user',
              'content': '失败',
              '_localFailed': true,
            },
            {
              'id': 'm',
              'role': 'assistant',
              'kind': 'fork_history',
              'content': '上一个会话',
              'references': [
                {'refType': 'document', 'documentId': 'secret'},
              ],
            },
          ],
        ),
      );
      expect(
        {
          for (final row in rows) ...{
            if (row.forkAnchor != null) row.id: row.forkAnchor,
            if (row case AgentRunTurn(:final interim))
              for (final note in interim)
                if (note.forkAnchor != null) note.id: note.forkAnchor,
            if (row case AgentRunTurn(answer: final reply?)
                when reply.forkAnchor != null)
              reply.id: reply.forkAnchor,
          },
        },
        {
          'cmsg:sent': (kind: 'message', id: 'sent', goalRevision: null),
          'cmsg:m': (kind: 'message', id: 'm', goalRevision: null),
          'goal:task': (kind: 'task_goal', id: 'task', goalRevision: 2),
          'goal:live': (kind: 'task_goal', id: 'live', goalRevision: 3),
          'goal:paused': (kind: 'task_goal', id: 'paused', goalRevision: 1),
          'msg:closed-1': (
            kind: 'task_message',
            id: 'closed-1',
            goalRevision: null,
          ),
          'msg:closed-2': (kind: 'task_answer', id: 'task', goalRevision: 2),
        },
      );
      expect(
        rows
            .whereType<AgentStreamAssistant>()
            .singleWhere((r) => r.id == 'cmsg:m')
            .references,
        isEmpty,
      );
    },
  );
  registerForkInteraction(const Size(1200, 860));
  registerForkInteraction(const Size(390, 840));
  testWidgets('typing into a visible child survives a late outbox read', (
    tester,
  ) async {
    final api = _ForkApi();
    final store = _DelayedChildOutbox();
    await _open(tester, api, store: store);
    await _fork(tester);
    expect(find.byKey(const ValueKey('cmsg:inherited')), findsOneWidget);
    await tester.enterText(_composer, '刚在新会话中写下');
    store.child.complete([]);
    await tester.pumpAndSettle();
    expect(tester.widget<TextField>(_composer).controller!.text, '刚在新会话中写下');
    await tester.tap(find.byTooltip('发送'));
    await tester.pumpAndSettle();
    expect(api.submittedTo, ['/api/v1/agent/conversations/$_child/messages']);
    await tester.pumpWidget(const SizedBox.shrink());
    await api.events.close();
  });
  testWidgets(
    'failed child snapshot preserves the source and retries the accepted operation',
    (tester) async {
      final api = _ForkApi()..failChildRead = true;
      await _open(tester, api);
      await tester.enterText(_composer, '保留草稿');
      await _fork(tester);
      expect(find.byKey(const ValueKey('cmsg:$_answer')), findsOneWidget);
      expect(tester.widget<TextField>(_composer).controller!.text, '保留草稿');
      await tester.tap(find.text('重试'));
      await tester.pumpAndSettle();
      expect(api.forks, hasLength(2));
      expect(api.forks.last, api.forks.first);
      expect(find.byKey(const ValueKey('cmsg:inherited')), findsOneWidget);
      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
    },
  );
  testWidgets(
    'a delayed fork cannot navigate after leaving and returning to its source',
    (tester) async {
      final api = _ForkApi()..gate = Completer<void>();
      await _open(tester, api);
      await _fork(tester);
      await tester.tap(find.byTooltip('新对话').first);
      await tester.pumpAndSettle();
      await _selectSource(tester);
      api.gate!.complete();
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('cmsg:$_answer')), findsOneWidget);
      expect(find.byKey(const ValueKey('cmsg:inherited')), findsNothing);
      await tester.pumpWidget(const SizedBox.shrink());
      await api.events.close();
    },
  );
  test('inherited messages keep server order before the child task', () {
    final rows = agentTranscript(
      AgentSnapshot(
        {'id': _child},
        [
          {'id': 'task', 'goal': '继续', 'createdAt': '2026-10-01T00:00:00Z'},
        ],
        1,
        messages: [
          {
            'id': 'm1',
            'role': 'user',
            'kind': 'fork_history',
            'content': '早先的问题',
            'createdAt': '2026-12-01T00:00:00Z',
          },
          {
            'id': 'm2',
            'role': 'assistant',
            'kind': 'fork_history',
            'content': '当时的回答',
            'createdAt': '2026-11-01T00:00:00Z',
          },
        ],
      ),
    );
    expect(rows.take(3).map((row) => row.id), [
      'cmsg:m1',
      'cmsg:m2',
      'goal:task',
    ]);
  });
}
