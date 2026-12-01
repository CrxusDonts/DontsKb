import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:dontskb_client/app/dontskb_app.dart';
import 'package:dontskb_client/data/session.dart';
import 'package:dontskb_client/features/agent/agent_hero_empty_state.dart';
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
    'macOS first send keeps focus while all three HTTP stages are gated',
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
  await _tap(tester, find.byTooltip('新对话').first);
  await _wait(
    tester,
    () =>
        composer.evaluate().length == 1 &&
        find.byType(AgentHeroEmptyState).evaluate().isNotEmpty,
    '本地新会话和输入框已显示',
  );
  expect(tester.widget<TextField>(composer).controller!.text, isEmpty);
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
    expect(tester.getTopLeft(composer).dy, closeTo(origin.dy, 1));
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
  fail(notice.isEmpty ? step : '$step。$notice');
}
