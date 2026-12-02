import 'package:go_router/go_router.dart';
import 'package:dontskb_client/features/agent/agent_schedule_receipt.dart';

import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:dontskb_client/app/dontskb_app.dart';
import 'package:dontskb_client/data/session.dart';
import 'package:dontskb_client/features/agent/agent_draft_start.dart';
import 'package:dontskb_client/features/agent/agent_protocol.dart';
import 'package:dontskb_client/features/agent/agent_screen.dart';
import 'package:dontskb_client/features/agent/agent_ui_kit.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:uuid/uuid.dart';

import 'support/memory_session_store.dart';

const _agent = '/api/v1/agent';
const _uuid = Uuid();

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  const configPath = String.fromEnvironment('DONTS_TEST_CONFIG');
  FlutterSecureStorage.setMockInitialValues({});

  testWidgets(
    'Native first send keeps focus while all three HTTP stages are gated',
    (tester) async {
      late final SessionController session;
      final delays = _FirstSendDelays();
      await tester.runAsync(() async {
        final config = agentMap(
          jsonDecode(await File(configPath).readAsString()),
        );
        final origin = Uri.parse(config['origin'] as String);
        expect(origin.scheme, 'http');
        expect(origin.host, '127.0.0.1');
        final modelOrigin = Uri.parse(config['modelOrigin'] as String);
        session = SessionController(
          origin: origin,
          store: MemorySessionStore(),
          dio: delays.dio,
        );
        await session.signIn(
          config['username'] as String,
          config['password'] as String,
        );
        expect(session.account, isNotNull, reason: session.error);
        final provider = agentMap(
          await session.api.post(
            '/api/v1/agent/model-providers',
            data: {
              'operationId': _uuid.v4(),
              'baseRevision': 0,
              'name': '隔离模型服务',
              'baseUrl': modelOrigin.toString(),
              'apiKey': 'synthetic-contract-only',
              'apiStyle': 'responses',
              'useProxy': false,
            },
          ),
        );
        final profile = agentMap(
          await session.api.post(
            '$_agent/model-profiles',
            data: {
              'operationId': _uuid.v4(),
              'baseRevision': 0,
              'name': '隔离任务更新模型',
              'providerId': provider['id'],
              'modelName': 'contract-only',
              'enabled': true,
            },
          ),
        );
        final catalog = agentMap(
          await session.api.get('$_agent/model-profiles'),
        );
        await session.api.put(
          '$_agent/model-profiles/default',
          data: {
            'operationId': _uuid.v4(),
            'catalogRevision': catalog['revision'],
            'selection': {
              'source': 'personal',
              'profileId': profile['id'],
              'expectedModelVersion': profile['configurationVersionId'],
              'expectedRevision': profile['revision'],
              'catalogRevision': catalog['revision'],
            },
          },
        );
      });
      await tester.runAsync(
        () => session.api.post(
          '/api/v1/documents',
          data: {
            'operationId': _uuid.v4(),
            'title': _article,
            'content': {
              'schemaVersion': 4,
              'editor': {
                'type': 'doc',
                'content': [
                  {
                    'type': 'paragraph',
                    'attrs': {'blockId': _uuid.v4()},
                    'content': [
                      {'type': 'text', 'text': '用于验证引用的隔离正文。'},
                    ],
                  },
                ],
              },
            },
          },
        ),
      );
      await tester.pumpWidget(DontsKbApp(session: session));
      await _tap(tester, find.text('Agent').first);
      final composer = find.descendant(
        of: find.byType(AgentScreen),
        matching: find.byWidgetPredicate(
          (widget) =>
              widget is TextField &&
              (widget.decoration?.hintText?.startsWith('向 Agent 提问') ?? false),
        ),
      );
      await _measureFirstSend(tester, composer, delays);
      await _verifyOverview(tester, composer, session);
      await tester.pumpWidget(const SizedBox.shrink());
      session.dispose();
    },
  );
}

class _FirstSendDelays {
  _FirstSendDelays() {
    dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) async {
          if (armed) {
            final path = options.uri.path;
            final method = options.method.toUpperCase();
            observed.add('$method ${path.split('/').last}');
            String? stage;
            if (method == 'POST' && path == '$_agent/conversations') {
              stage = 'create';
            } else if (path.startsWith('$_agent/conversations/')) {
              if (method == 'GET' && path.endsWith('/snapshot')) {
                stage = 'snapshot';
              } else if (method == 'POST' && path.endsWith('/messages')) {
                stage = 'message';
              }
            }
            if (stage != null) {
              counts.update(stage, (count) => count + 1, ifAbsent: () => 1);
              await gates[stage]!.future;
            }
          }
          handler.next(options);
        },
        onResponse: (response, handler) {
          if (armed &&
              response.requestOptions.method == 'POST' &&
              response.requestOptions.uri.path.endsWith('/messages')) {
            accepted++;
          }
          handler.next(response);
        },
      ),
    );
  }

  final dio = Dio(BaseOptions(connectTimeout: const Duration(seconds: 12)));
  final gates = {
    for (final stage in ['create', 'snapshot', 'message'])
      stage: Completer<void>(),
  };
  final counts = <String, int>{};
  final observed = <String>[];
  bool armed = false;
  int accepted = 0;
}

Future<void> _measureFirstSend(
  WidgetTester tester,
  Finder composer,
  _FirstSendDelays delays,
) async {
  await _wait(
    tester,
    () =>
        composer.evaluate().length == 1 &&
        find.byType(AgentDraftStart).evaluate().isNotEmpty,
    '本地新会话和输入框已显示',
  );
  expect(tester.widget<TextField>(composer).controller!.text, isEmpty);
  expect(
    tester.widget<TextField>(composer).focusNode?.hasFocus,
    Platform.isMacOS,
  );
  for (var i = 0; i < 2; i++) {
    await _tap(tester, composer);
    await tester.enterText(composer, '@');
    await tester.pump(const Duration(milliseconds: 160));
    await _tap(tester, find.text(_article));
    final remove = find.byTooltip('移除页面：$_article');
    await _wait(tester, () => remove.evaluate().isNotEmpty, '所选文章可移除');
    if (i == 0) await _tap(tester, remove);
  }
  final origin = tester.getTopLeft(composer);
  final focus = tester.widget<TextField>(composer).focusNode;
  const first = '首次发送的安全暂存验收';
  const next = '提交期间继续写的新草稿';
  delays.armed = true;
  await _tap(tester, composer);
  await tester.enterText(composer, first);
  await _wait(
    tester,
    () => tester.widget<TextField>(composer).controller!.text == first,
    '首条输入已进入文本控制器',
  );
  final button = find.byWidgetPredicate(
    (widget) => widget is IconButton && widget.tooltip == '发送',
  );
  await _wait(
    tester,
    () =>
        button.evaluate().length == 1 &&
        tester.widget<IconButton>(button).onPressed != null,
    '发送按钮可用',
  );
  await _tap(tester, button);
  await tester.pump(const Duration(milliseconds: 200));
  debugPrint(
    '首次提交阶段 ${delays.counts}，拦截请求=${delays.observed}，首条泡数量=${find.text(first).evaluate().length}，'
    '输入为空=${tester.widget<TextField>(composer).controller!.text.isEmpty}',
  );
  await _wait(tester, () => delays.counts['create'] == 1, '已安全暂存并开始创建');
  void verify(String input) {
    final field = tester.widget<TextField>(composer);
    expect(field.controller!.text, input);
    expect(field.focusNode, same(focus));
    expect(focus?.hasFocus, isTrue);
    expect(find.bySemanticsLabel(RegExp('我附带的文章《$_article》')), findsOneWidget);
    expect(find.text(first), findsOneWidget);
    expect(find.byTooltip('排队发送'), findsNothing);
    expect(find.byTooltip('停止当前任务'), findsNothing);
  }

  verify('');
  await tester.enterText(composer, next);
  await tester.sendKeyEvent(LogicalKeyboardKey.enter);
  await tester.pump();
  verify(next);
  expect(delays.counts['create'], 1);
  expect(delays.counts['message'], isNull);

  delays.gates['create']!.complete();
  await _wait(tester, () => delays.counts['snapshot'] == 1, '等待真实 Java 快照');
  verify(next);
  delays.gates['snapshot']!.complete();
  await _wait(tester, () => delays.counts['message'] == 1, '等待真实 Java 受理');
  verify(next);
  delays.gates['message']!.complete();
  await _wait(
    tester,
    () => delays.accepted == 1 && find.text(first).evaluate().length == 1,
    '服务端首次消息已受理并连续显示',
  );
  expect(tester.widget<TextField>(composer).controller!.text, next);
  debugPrint(
    '原生首发三段门控：输入框 y=${origin.dy}，首条显示一次，焦点和新草稿持续保留，'
    '创建=${delays.counts['create']}，受理=${delays.counts['message']}',
  );
  delays.armed = false;
}

const _article = '原生验收引用文章';

Future<void> _verifyOverview(
  WidgetTester tester,
  Finder composer,
  SessionController session,
) async {
  final id = await tester.runAsync(() async {
    final rows = agentList(await session.api.get('$_agent/conversations'));
    return rows.single['id'] as String;
  });
  Future<void> openHome() async {
    if (Platform.isAndroid) {
      await SystemChannels.textInput.invokeMethod<void>('TextInput.hide');
      await tester.pump(const Duration(milliseconds: 400));
    }
    final global = find.byWidgetPredicate(
      (widget) =>
          widget.key == const ValueKey('mobile-nav-agent') ||
          widget.key == const ValueKey('nav-agent'),
    );
    await _wait(tester, () => global.evaluate().isNotEmpty, '工作区导航已显示');
    await _tap(tester, global.first);
    await _wait(
      tester,
      () => find.text('Agent 首页').evaluate().isNotEmpty,
      '工作区已返回首页',
    );
  }

  final router = GoRouter.of(tester.element(find.byType(AgentScreen)));
  await _wait(
    tester,
    () =>
        router
            .routerDelegate
            .currentConfiguration
            .uri
            .queryParameters['conversation'] ==
        id,
    '首发已有独立会话地址',
  );
  await openHome();
  await _wait(
    tester,
    () => find.text('Agent 首页').evaluate().isNotEmpty,
    '全局入口进入首页',
  );
  expect(tester.widget<TextField>(composer).controller!.text, isEmpty);
  await _tap(tester, composer);
  await tester.enterText(composer, '单独保存的新会话草稿');
  await _wait(
    tester,
    () => tester.widget<TextField>(composer).controller!.text == '单独保存的新会话草稿',
    '首页输入已进入新草稿',
  );
  await openHome();
  await _wait(
    tester,
    () => find.text('Agent 首页').evaluate().isNotEmpty,
    '新草稿返回首页',
  );
  expect(
    tester.widget<TextField>(composer).controller!.text,
    '单独保存的新会话草稿',
    reason: '再次点击全局首页保留当前输入',
  );
  await _tap(
    tester,
    find.descendant(
      of: find.byType(ListTile),
      matching: find.text('首次发送的安全暂存验收'),
    ),
  );
  await _wait(
    tester,
    () => find
        .bySemanticsLabel(RegExp('我附带的文章《$_article》'))
        .evaluate()
        .isNotEmpty,
    '重开显示原消息引用',
  );
  expect(tester.widget<TextField>(composer).controller!.text, '提交期间继续写的新草稿');
  final drafts = tester
      .widget<AgentScreen>(find.byType(AgentScreen))
      .draftBook!;
  expect(
    drafts.entries
        .where((e) => e.key.conversation == null)
        .single
        .value
        .input
        .text,
    '单独保存的新会话草稿',
    reason: '打开历史前已保存独立草稿',
  );
  expect(find.text('本回答引用了 1 份来源'), findsNothing);
  await _tap(tester, find.bySemanticsLabel(RegExp('我附带的文章《$_article》')));
  await _wait(
    tester,
    () => find.byTooltip('关闭预览').evaluate().isNotEmpty,
    '打开文章预览',
  );
  await _wait(
    tester,
    () => find.text(_article).evaluate().isNotEmpty,
    '文章标题已载入预览',
  );
  await _tap(tester, find.byTooltip('关闭预览'));
  await tester.runAsync(() async {
    final conversation = agentMap(
      await session.api.get('$_agent/conversations/$id/snapshot'),
    );
    final message = agentList(conversation['messages'])
        .firstWhere((item) => item['role'] == 'user');
    final sent = agentList(message['sentReferences']).single;
    expect(sent['purpose'], 'context');
    expect(sent['title'], _article);
    final ref = agentMap(sent['ref']);
    final article = agentMap(
      await session.api.get('/api/v1/documents/${ref['documentId']}'),
    );
    await session.api.post(
      '/api/v1/documents/${ref['documentId']}/trash',
      data: {'baseRevision': article['revision']},
    );
  });
  await _tap(tester, find.bySemanticsLabel(RegExp('我附带的文章《$_article》')));
  await _wait(
    tester,
    () => find.text('文章已删除或无权访问').evaluate().isNotEmpty,
    '删除文章后，保留发送快照并说明访问状态',
  );
  await _tap(tester, find.byTooltip('关闭预览'));
  await tester.enterText(composer, '安排一次原生定时运行');
  await _tap(tester, find.byTooltip('发送'));
  await _wait(
    tester,
    () => find.byType(AgentScheduleReceipt).evaluate().isNotEmpty,
    '会话内显示定时计划回执',
  );
  await openHome();
  await _tap(tester, find.text('定时任务').last);
  await _wait(
    tester,
    () => find.text('执行原生定时检查').evaluate().isNotEmpty,
    '跨会话列出已创建计划',
  );
  await _tap(tester, find.text('查看运行记录'));
  final deadline = DateTime.now().add(const Duration(seconds: 45));
  while (find.text('查看本次任务').evaluate().isEmpty &&
      DateTime.now().isBefore(deadline)) {
    await tester.pump(const Duration(milliseconds: 500));
    final reload = find.byTooltip('刷新定时任务');
    if (reload.evaluate().isNotEmpty) await tester.tap(reload);
    await tester.pump(const Duration(milliseconds: 200));
  }
  await _tap(tester, find.text('查看本次任务'));
  await _wait(
    tester,
    () => find.text('当前任务 · 查看完整对话').evaluate().isNotEmpty,
    '定位到单次运行任务',
  );
  final query = router.routerDelegate.currentConfiguration.uri.queryParameters;
  expect(query['conversation'], id);
  final runId = query['task'];
  final history = await tester.runAsync(
    () async => agentMap(
      await session.api.get(
        '$_agent/schedules/runs',
        query: {'page': 1, 'pageSize': 20},
      ),
    ),
  );
  final run = agentList(history!['items']).single;
  expect(runId, run['taskId']);
  expect(runId, isNot(run['createdByTaskId']));
  expect(find.text('定时任务已触发'), findsOneWidget);
  expect(find.textContaining('本地时间'), findsWidgets);
  await _tap(tester, find.text('当前任务 · 查看完整对话'));
  await _tap(tester, find.text('查看本次运行'));
  expect(
    router.routerDelegate.currentConfiguration.uri.queryParameters['task'],
    runId,
  );

  await openHome();
  expect(tester.widget<TextField>(composer).controller!.text, '单独保存的新会话草稿');
}

Future<void> _tap(WidgetTester tester, Finder finder) async {
  final label = finder.describeMatch(Plurality.one);
  await _wait(tester, () => finder.evaluate().isNotEmpty, label);
  await tester.ensureVisible(finder);
  final tappable = finder.hitTestable();
  await _wait(tester, () => tappable.evaluate().isNotEmpty, label);
  await tester.tap(tappable);
  await tester.pump();
}

Future<void> _wait(
  WidgetTester tester,
  bool Function() ready,
  String step,
) async {
  final deadline = DateTime.now().add(const Duration(seconds: 15));
  while (!ready() && DateTime.now().isBefore(deadline)) {
    await tester.pump(const Duration(milliseconds: 100));
  }
  if (ready()) return;
  final notice = tester
      .widgetList<Text>(
        find.descendant(
          of: find.byWidgetPredicate(
            (widget) =>
                widget is MaterialBanner ||
                widget is AlertDialog ||
                widget is ShadAlert ||
                widget is AgentStatusBanner,
          ),
          matching: find.byType(Text),
        ),
      )
      .map((text) => text.data)
      .nonNulls
      .join('；');
  final labels = tester
      .widgetList<Text>(find.byType(Text))
      .map((text) => text.data)
      .nonNulls
      .take(50)
      .join('、');
  fail('$step。$notice。当前界面 $labels');
}
