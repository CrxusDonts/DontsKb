import 'dart:convert';
import 'dart:io';

import 'package:dontskb_client/app/dontskb_app.dart';
import 'package:dontskb_client/data/session.dart';
import 'package:dontskb_client/features/agent/agent_protocol.dart';
import 'package:dontskb_client/features/settings/settings_screen.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:uuid/uuid.dart';

import 'support/memory_session_store.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  const configPath = String.fromEnvironment('DONTS_TEST_CONFIG');
  const goal = '原生验收：请用已配置的隔离服务查询资料';

  testWidgets('macOS connects and authorizes MCP within the original task', (
    tester,
  ) async {
    late SessionController session;
    await tester.runAsync(() async {
      final fixture = agentMap(
        jsonDecode(await File(configPath).readAsString()),
      );
      final origin = Uri.parse(fixture['origin'] as String);
      expect(origin.scheme, 'http');
      expect(origin.host, '127.0.0.1');
      session = SessionController(origin: origin, store: MemorySessionStore());
      await session.signIn(
        fixture['username'] as String,
        fixture['password'] as String,
      );
      expect(session.account, isNotNull, reason: session.error);
      const uuid = Uuid();
      final provider = agentMap(
        await session.api.post(
          '/api/v1/agent/model-providers',
          data: {
            'operationId': uuid.v4(),
            'baseRevision': 0,
            'name': '隔离原生模型',
            'apiStyle': 'responses',
            'useProxy': false,
            'baseUrl': fixture['modelOrigin'],
            'apiKey': 'synthetic-contract-only',
          },
        ),
      );
      final profile = agentMap(
        await session.api.post(
          '/api/v1/agent/model-profiles',
          data: {
            'operationId': uuid.v4(),
            'baseRevision': 0,
            'name': '隔离验收模型',
            'providerId': provider['id'],
            'modelName': 'contract-only',
            'enabled': true,
            'supportsVision': true,
          },
        ),
      );
      final catalog = agentMap(
        await session.api.get('/api/v1/agent/model-profiles'),
      );
      await session.api.put(
        '/api/v1/agent/model-profiles/default',
        data: {
          'operationId': uuid.v4(),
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
    await tester.pumpAndSettle();

    Future<void> wait(Finder target) async {
      final deadline = DateTime.now().add(const Duration(seconds: 22));
      while (target.evaluate().isEmpty && DateTime.now().isBefore(deadline)) {
        await tester.pump(const Duration(milliseconds: 100));
      }
      expect(target, findsOneWidget);
    }

    Future<void> tap(Finder target) async {
      await wait(target);
      await tester.ensureVisible(target);
      await tester.tap(target);
      await tester.pumpAndSettle();
    }

    final settings = find.byType(SettingsScreen);
    await tap(
      find.byKey(
        ValueKey(Platform.isAndroid ? 'mobile-nav-agent' : 'nav-agent'),
      ),
    );
    await tap(find.byTooltip('Agent 设置'));
    await wait(settings);
    final category = find.byKey(const ValueKey('settings-category-select'));
    if (category.evaluate().isNotEmpty) {
      await tap(category);
      await tester.pumpAndSettle();
      await tap(
        find
            .widgetWithText(
              ShadOption<SettingsCategory>,
              SettingsCategory.connections.label,
            )
            .last,
      );
    } else {
      await tap(find.byKey(const ValueKey('settings-nav-connections')));
    }
    await tap(find.widgetWithText(ShadButton, 'MCP 服务'));
    await tap(find.text('添加连接'));
    final dialog = find.byType(AlertDialog);
    Finder inDialog(Finder child) =>
        find.descendant(of: dialog, matching: child);
    await tap(inDialog(find.byType(DropdownButton<String>)).first);
    await tap(find.text('contract').last);
    await tap(inDialog(find.byType(DropdownButton<String>)).last);
    await tap(find.text('访问令牌').last);
    final token = inDialog(find.byType(TextField));
    await wait(token);
    await tester.enterText(token, 'synthetic-mcp-only');
    await tap(inDialog(find.text('连接')));
    await wait(find.text('contract · 已连接'));

    late String connectionId;
    await tester.runAsync(() async {
      final connections = agentList(
        await session.api.get('/api/v1/agent/connections'),
      );
      final connection = connections.single;
      connectionId = connection['id'] as String;
      expect(connection['authorizationStatus'], 'not_required');
      expect(connection['credentialConfigured'], isTrue);
      expect(connection['testedAt'], isA<String>());
      expect(
        agentList(connection['tools']).map((tool) => tool['name']),
        contains('lookup'),
      );
      expect(
        await session.api.get('/api/v1/agent/connections/$connectionId/grants'),
        isEmpty,
      );
    });

    await tap(find.descendant(of: settings, matching: find.byTooltip('返回工作区')));
    final composer = find.byWidgetPredicate(
      (widget) =>
          widget is TextField &&
          (widget.decoration?.hintText?.startsWith('向 Agent 提问') ?? false),
    );
    await wait(composer);
    await tester.enterText(composer, goal);
    await tap(find.byTooltip('发送'));
    await wait(find.text('授权并继续'));
    await wait(find.text('授权范围：整个连接'));

    late String taskId, conversationId;
    Future<Map<String, dynamic>> snapshot() async => agentMap(
      await session.api.get(
        '/api/v1/agent/conversations/$conversationId/snapshot',
      ),
    );
    Future<Map<String, dynamic>> waitForTask(String status) async {
      final deadline = DateTime.now().add(const Duration(seconds: 12));
      while (true) {
        final task = agentList((await snapshot())['tasks']).single;
        if (task['status'] == status || DateTime.now().isAfter(deadline)) {
          expect(task['status'], status);
          return task;
        }
        await Future<void>.delayed(const Duration(milliseconds: 80));
      }
    }

    await tester.runAsync(() async {
      final conversations = agentList(
        await session.api.get('/api/v1/agent/conversations'),
      );
      conversationId = conversations.single['id'] as String;
      final waiting = await waitForTask('waiting_confirmation');
      taskId = waiting['id'] as String;
      expect(agentList(waiting['proposals']).single['kind'], 'mcp_access');
      expect(
        await session.api.get('/api/v1/agent/connections/$connectionId/grants'),
        isEmpty,
      );
    });

    await tap(find.text('授权并继续'));
    await wait(find.text('已授权，原任务继续执行。'));
    await wait(find.text('已通过连接读取隔离资料。'));
    await tester.runAsync(() async {
      final task = await waitForTask('completed');
      expect(task['id'], taskId);
      expect(agentList(task['proposals']).single['status'], 'applied');
      expect(
        agentList(task['materials']).map((row) => row['externalSource']),
        contains('mcp:$connectionId/lookup'),
      );
      final grants = agentList(
        await session.api.get('/api/v1/agent/connections/$connectionId/grants'),
      );
      expect(grants.single['resource'], 'connection');
    });
  });
}
