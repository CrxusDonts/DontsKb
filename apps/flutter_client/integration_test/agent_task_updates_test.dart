import 'dart:convert';
import 'dart:io';

import 'package:dontskb_client/app/dontskb_app.dart';
import 'package:dontskb_client/data/session.dart';
import 'package:dontskb_client/features/agent/agent_protocol.dart';
import 'package:dontskb_client/features/agent/agent_screen.dart';
import 'package:dontskb_client/features/agent/agent_ui_kit.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:uuid/uuid.dart';

import 'support/memory_session_store.dart';

const _agent = '/api/v1/agent';
const _uuid = Uuid();
const _firstGoal = '原生验收：任务引导';
const _secondGoal = '排队原目标：保留同一个任务';
const _editedGoal = '排队新目标：按章节列清单';
const _instruction = '只给出一句总结';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  const configPath = String.fromEnvironment('DONTS_TEST_CONFIG');
  FlutterSecureStorage.setMockInitialValues({});

  testWidgets('edits a queued task and steers the running task on macOS', (
    tester,
  ) async {
    late final SessionController session;
    late final Uri modelOrigin;
    late final String conversationId, firstId, secondId;
    late final String conversationTitle;
    Future<List<Map<String, dynamic>>> readTasks() async => agentList(
      agentMap(
        await session.api.get('$_agent/conversations/$conversationId/snapshot'),
      )['tasks'],
    );
    await tester.runAsync(() async {
      final config = agentMap(
        jsonDecode(await File(configPath).readAsString()),
      );
      final origin = Uri.parse(config['origin'] as String);
      expect(origin.scheme, 'http');
      expect(origin.host, '127.0.0.1');
      modelOrigin = Uri.parse(config['modelOrigin'] as String);
      session = SessionController(origin: origin, store: MemorySessionStore());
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
      final catalog = agentMap(await session.api.get('$_agent/model-profiles'));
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
      final conversation = agentMap(
        await session.api.post(
          '$_agent/conversations',
          data: {'operationId': _uuid.v4()},
        ),
      );
      conversationId = conversation['id'] as String;
      Future<Map<String, dynamic>> enqueue(String goal) async {
        final accepted = agentMap(
          await session.api.post(
            '$_agent/conversations/$conversationId/messages',
            data: {
              'operationId': _uuid.v4(),
              'action': 'new_task',
              'content': goal,
            },
          ),
        );
        return agentMap(accepted['task']);
      }

      firstId = (await enqueue(_firstGoal))['id'] as String;
      final deadline = DateTime.now().add(const Duration(seconds: 15));
      Map<String, dynamic> first;
      do {
        first = (await readTasks()).single;
        if (first['status'] == 'running') break;
        await Future<void>.delayed(const Duration(milliseconds: 150));
      } while (DateTime.now().isBefore(deadline));
      expect(first['status'], 'running');
      expect(first['goalRevision'], 1);

      final second = await enqueue(_secondGoal);
      expect(second['status'], 'queued');
      expect(second['goalRevision'], 1);
      secondId = second['id'] as String;
      final list = agentList(await session.api.get('$_agent/conversations'));
      conversationTitle = list.single['title'] as String;
    });

    await tester.pumpWidget(DontsKbApp(session: session));
    final agent = find.byType(AgentScreen);
    final composer = find.descendant(
      of: agent,
      matching: find.byWidgetPredicate((widget) {
        if (widget is! TextField) return false;
        final hint = widget.decoration?.hintText ?? '';
        return hint.startsWith('向 Agent 提问') ||
            hint.startsWith('输入引导说明') ||
            hint.startsWith('补充当前任务');
      }),
    );

    await _tap(tester, find.text('Agent').first);
    await _tap(tester, find.widgetWithText(InkWell, conversationTitle));
    final edit = find.text('编辑');
    await _tap(tester, edit);
    final queuedGoal = find.byKey(const ValueKey('agent-queued-goal'));
    await _wait(tester, () => queuedGoal.evaluate().isNotEmpty, '原目标已预填');
    expect(tester.widget<TextField>(queuedGoal).controller!.text, _secondGoal);
    await tester.enterText(queuedGoal, _editedGoal);
    await _tap(tester, find.widgetWithText(ShadButton, '保存'));
    await _wait(tester, () => queuedGoal.evaluate().isEmpty, '服务端确认排队目标修改');
    await tester.runAsync(() async {
      final tasks = await readTasks();
      final second = tasks.singleWhere((task) => task['id'] == secondId);
      expect(tasks, hasLength(2));
      expect(second['status'], 'queued');
      expect(second['goal'], _editedGoal);
      expect(second['goalRevision'], 2);
    });
    await _tap(tester, edit);
    await _wait(tester, () => queuedGoal.evaluate().isNotEmpty, '重新打开排队目标');
    expect(tester.widget<TextField>(queuedGoal).controller!.text, _editedGoal);
    await _tap(tester, find.text('关闭'));
    await _wait(tester, () => queuedGoal.evaluate().isEmpty, '返回任务会话');

    await _tap(tester, find.text('引导'));
    await _wait(tester, () => composer.evaluate().length == 1, '引导输入框已打开');
    await tester.enterText(composer, _instruction);
    await _tap(tester, find.byTooltip('发送引导'));
    await _wait(
      tester,
      () =>
          find.textContaining('已按新引导继续。').evaluate().isNotEmpty ||
          find.byTooltip('发送引导').evaluate().isEmpty,
      '显式引导已提交',
    );
    await tester.runAsync(() async {
      final receiptDeadline = DateTime.now().add(const Duration(seconds: 15));
      Map<String, dynamic> first;
      do {
        first = (await readTasks()).singleWhere(
          (task) => task['id'] == firstId,
        );
        if (first['goalRevision'] == 2) break;
        await Future<void>.delayed(const Duration(milliseconds: 150));
      } while (DateTime.now().isBefore(receiptDeadline));
      expect(first['goalRevision'], 2);

      final client = HttpClient();
      try {
        final request = await client.getUrl(
          modelOrigin.replace(path: '/__test/task-update-release'),
        );
        final response = await request.close();
        await response.drain<void>();
        expect(response.statusCode, HttpStatus.noContent);
      } finally {
        client.close();
      }

      final completionDeadline = DateTime.now().add(
        const Duration(seconds: 15),
      );
      List<Map<String, dynamic>> tasks;
      Map<String, dynamic> second;
      do {
        tasks = await readTasks();
        first = tasks.singleWhere((task) => task['id'] == firstId);
        second = tasks.singleWhere((task) => task['id'] == secondId);
        if (first['status'] == 'completed' && second['status'] == 'completed') {
          break;
        }
        await Future<void>.delayed(const Duration(milliseconds: 150));
      } while (DateTime.now().isBefore(completionDeadline));
      expect(tasks, hasLength(2));
      expect(first['status'], 'completed');
      expect(second['status'], 'completed');
      expect(first['goal'], '$_firstGoal\n\n用户引导：$_instruction');
      expect(first['goalRevision'], 2);
      expect(first['answer'], contains('已按新引导继续。'));
      expect(second['goal'], _editedGoal);
      expect(second['goalRevision'], 2);
    });
    await tester.pumpWidget(const SizedBox.shrink());
    session.dispose();
  });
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
