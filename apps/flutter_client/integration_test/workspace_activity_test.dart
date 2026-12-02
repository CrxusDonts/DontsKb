import 'dart:convert';
import 'dart:io';

import 'package:dontskb_client/app/dontskb_app.dart';
import 'package:dontskb_client/data/session.dart';
import 'package:dontskb_client/features/agent/agent_screen.dart';
import 'package:dontskb_client/features/captures/captures_screen.dart';
import 'package:dontskb_client/features/documents/documents_screen.dart';
import 'package:dontskb_client/features/documents/workspace_home.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:integration_test/integration_test.dart';

import 'support/memory_session_store.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets(
    'macOS reads the same activity and opens all three destinations',
    (tester) async {
      late SessionController session;
      late Map<String, dynamic> activity;
      await tester.runAsync(() async {
        const path = String.fromEnvironment('DONTS_TEST_CONFIG');
        final config = jsonDecode(await File(path).readAsString()) as Map;
        final origin = Uri.parse(config['origin'] as String);
        expect(origin.scheme, 'http');
        expect(origin.host, '127.0.0.1');
        activity = Map<String, dynamic>.from(config['activity'] as Map);
        session = SessionController(
          origin: origin,
          store: MemorySessionStore(),
        );
        await session.signIn(
          config['username'] as String,
          config['password'] as String,
        );
        expect(session.account, isNotNull, reason: session.error);
      });
      await tester.pumpWidget(DontsKbApp(session: session));
      addTearDown(() async {
        await tester.pumpWidget(const SizedBox.shrink());
        session.dispose();
      });

      Future<void> waitUntil(bool Function() ready, String label) async {
        final deadline = DateTime.now().add(const Duration(seconds: 20));
        while (!ready() && DateTime.now().isBefore(deadline)) {
          await tester.pump(const Duration(milliseconds: 100));
        }
        expect(ready(), isTrue, reason: label);
      }

      final home = find.byType(WorkspaceHome);
      final openDay = find.text('查看当天');
      await waitUntil(() => home.evaluate().isNotEmpty, '工作区首页');

      for (final (range, count) in [('30d', 2), ('7d', 1), ('all', 3)]) {
        final filter = find.byKey(ValueKey('workspace-activity-range-$range'));
        await waitUntil(() => filter.evaluate().isNotEmpty, '活动范围 $range');
        await tester.ensureVisible(filter);
        await tester.tap(filter);
        await tester.pump();
        final editedMetric = find.byWidgetPredicate((widget) {
          if (widget is! Column) return false;
          final labels = widget.children.whereType<Text>().map(
            (text) => text.data,
          );
          return labels.contains('编辑页面') && labels.contains(count.toString());
        });
        await waitUntil(
          () =>
              editedMetric.evaluate().isNotEmpty &&
              openDay.evaluate().isNotEmpty,
          '$range 显示 $count 篇已编辑页面',
        );
      }

      for (final (kind, route, parameter) in [
        ('conversation', '/agent', 'conversation'),
        ('capture', '/captures', 'id'),
        ('document', '/documents', 'id'),
      ]) {
        await waitUntil(
          () => openDay.evaluate().isNotEmpty,
          '打开 $kind 之前的工作区活动明细入口',
        );
        final router = GoRouter.of(tester.element(home));
        final id = activity['${kind}Id'] as String;
        await tester.ensureVisible(openDay);
        await tester.tap(openDay);
        await tester.pump();
        final item = find.byKey(ValueKey('workspace-activity-item-$kind-$id'));
        await waitUntil(() => item.evaluate().isNotEmpty, '当天包含 $kind');
        await tester.ensureVisible(item);
        await tester.tap(item);
        await waitUntil(() {
          final uri = router.routeInformationProvider.value.uri;
          final destination = find.byWidgetPredicate(
            (widget) => switch (widget) {
              AgentScreen() =>
                kind == 'conversation' && widget.location?.conversation == id,
              CapturesScreen() =>
                kind == 'capture' && widget.initialCaptureId == id,
              DocumentsScreen() =>
                kind == 'document' && widget.documentId == id,
              _ => false,
            },
          );
          return uri.path == route &&
              uri.queryParameters[parameter] == id &&
              destination.evaluate().isNotEmpty;
        }, 'macOS 通过当天明细打开 $kind');
        if (kind != 'document') {
          // Start the next independent destination at a fresh workspace home.
          await tester.pumpWidget(const SizedBox.shrink());
          await tester.pumpWidget(DontsKbApp(session: session));
        }
      }
    },
  );
}
