import 'dart:convert';
import 'dart:io';

import 'package:dontskb_client/app/dontskb_app.dart';
import 'package:dontskb_client/data/session.dart';
import 'package:dontskb_client/features/agent/agent_conversation_list.dart';
import 'package:dontskb_client/features/agent/agent_delegated_tasks.dart';
import 'package:dontskb_client/features/agent/agent_protocol.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';

import 'support/memory_session_store.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  FlutterSecureStorage.setMockInitialValues({});
  const configPath = String.fromEnvironment('DONTS_TEST_CONFIG');
  const agent = '/api/v1/agent';

  testWidgets(
    'delegated tasks update live and restore in the original macOS conversation',
    (tester) async {
      late final SessionController session;
      late final Uri modelOrigin;
      late final String goal;
      late final List<Map<String, dynamic>> expected;

      await tester.runAsync(() async {
        final fixture = agentMap(
          jsonDecode(await File(configPath).readAsString()),
        );
        final origin = Uri.parse(fixture['origin'] as String);
        expect(origin.scheme, 'http');
        expect(origin.host, '127.0.0.1');
        modelOrigin = Uri.parse(fixture['modelOrigin'] as String);
        expect(modelOrigin.scheme, 'http');
        expect(modelOrigin.host, '127.0.0.1');
        final delegation = agentMap(fixture['delegation']);
        goal = delegation['goal'] as String;
        expected = agentList(delegation['tasks']);
        expect(expected, hasLength(2));
        session = SessionController(
          origin: origin,
          store: MemorySessionStore(),
        );
        await session.signIn(
          fixture['username'] as String,
          fixture['password'] as String,
        );
        expect(session.account, isNotNull, reason: session.error);
      });

      Future<void> wait(Finder finder, {int count = 1}) async {
        final deadline = DateTime.now().add(const Duration(seconds: 18));
        while (finder.evaluate().length != count &&
            DateTime.now().isBefore(deadline)) {
          await tester.pump(const Duration(milliseconds: 80));
        }
        expect(finder, findsNWidgets(count));
      }

      Future<void> tap(Finder finder) async {
        await wait(finder);
        await tester.ensureVisible(finder);
        await tester.tap(finder);
        await tester.pump();
      }

      final card = find.byType(AgentDelegatedTasks);
      Finder inCard(String value) =>
          find.descendant(of: card, matching: find.text(value));
      final composer = find.byWidgetPredicate(
        (widget) =>
            widget is TextField &&
            (widget.decoration?.hintText?.startsWith('向 Agent 提问') ?? false),
        description: 'Agent composer',
      );
      await tester.pumpWidget(DontsKbApp(session: session));
      await tap(
        find.byKey(
          ValueKey(Platform.isAndroid ? 'mobile-nav-agent' : 'nav-agent'),
        ),
      );
      await wait(composer);
      await tester.enterText(composer, goal);
      await tap(find.byTooltip('发送'));
      for (final child in expected) {
        await wait(inCard(child['goal'] as String));
        expect(inCard(child['summary'] as String), findsNothing);
      }
      await wait(inCard('运行中'), count: 2);

      late final String conversationId, conversationTitle;
      late final List<Object?> initialIds;
      Future<Map<String, dynamic>> parent() async {
        final snapshot = agentMap(
          await session.api.get(
            '$agent/conversations/$conversationId/snapshot',
          ),
        );
        return agentList(snapshot['tasks']).single;
      }

      await tester.runAsync(() async {
        final conversation = agentList(
          await session.api.get('$agent/conversations'),
        ).single;
        conversationId = conversation['id'] as String;
        conversationTitle = conversation['title'] as String;
        final children = agentList((await parent())['delegatedTasks']);
        initialIds = children.map((child) => child['id']).toList();
        expect(initialIds.toSet(), hasLength(2));
        expect(
          children.map((child) => child['goal']),
          expected.map((child) => child['goal']),
        );
        expect(children.map((child) => child['status']), [
          'running',
          'running',
        ]);

        final client = HttpClient();
        try {
          final request = await client.getUrl(
            modelOrigin.replace(path: '/__test/delegation-release'),
          );
          final response = await request.close();
          await response.drain<void>();
          expect(response.statusCode, HttpStatus.noContent);
        } finally {
          client.close(force: true);
        }
      });

      Future<void> expectCompletedRows() async {
        await wait(inCard('已完成'), count: 2);
        for (final (index, child) in expected.indexed) {
          final row = find.byKey(ValueKey(initialIds[index] as String));
          final goal = find.descendant(
            of: row,
            matching: find.text(child['goal'] as String),
          );
          final summary = find.descendant(
            of: row,
            matching: find.text(child['summary'] as String),
          );
          await wait(goal);
          await wait(summary);
          await tester.ensureVisible(summary);
          expect(summary.hitTestable(), findsOneWidget);
        }
      }

      await expectCompletedRows();

      // Tap first delegated task card -> opens workspace subagents tab on demand,
      // switches to the second sibling chip, then closes the pane.
      final firstChildId = initialIds.first as String;
      final secondChildId = initialIds.last as String;
      await tap(find.byKey(ValueKey(firstChildId)));
      final workspacePane = find.byKey(const ValueKey('agent-workspace-pane'));
      await wait(workspacePane);
      await wait(
        find.descendant(
          of: workspacePane,
          matching: find.textContaining(expected.first['goal'] as String),
        ),
      );
      await tap(find.byKey(ValueKey('agent-subagent-chip-$secondChildId')));
      await wait(
        find.descendant(
          of: workspacePane,
          matching: find.textContaining(expected.last['goal'] as String),
        ),
      );
      await tap(find.byTooltip('关闭预览'));
      await wait(workspacePane, count: 0);

      await tester.runAsync(() async {
        final deadline = DateTime.now().add(const Duration(seconds: 12));
        Map<String, dynamic> task;
        do {
          task = await parent();
          if (task['status'] == 'completed') break;
          await Future<void>.delayed(const Duration(milliseconds: 80));
        } while (DateTime.now().isBefore(deadline));
        expect(task['status'], 'completed');
        final children = agentList(task['delegatedTasks']);
        expect(children.map((child) => child['id']), initialIds);
        expect(
          children.map((child) => child['summary']),
          expected.map((child) => child['summary']),
        );
      });

      final newChat = find.byTooltip('新对话');
      if (newChat.evaluate().isNotEmpty) {
        await tap(newChat.first);
      } else {
        await tap(find.text('新对话').first);
      }
      await wait(card, count: 0);

      Finder originalConversation() => find.descendant(
        of: find.byType(AgentConversationList),
        matching: find.text(conversationTitle),
      );
      if (originalConversation().evaluate().isEmpty) {
        await tap(find.byTooltip('会话历史'));
      }
      await tap(originalConversation());
      await expectCompletedRows();
    },
  );
}
