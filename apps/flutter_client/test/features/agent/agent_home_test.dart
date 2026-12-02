import 'dart:ui' show SemanticsAction;

import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/features/agent/agent_home.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  testWidgets(
    'home headings and each conversation have separate screen reader actions',
    (tester) async {
      final opened = <String>[];
      await tester.pumpWidget(
        buildWorkspaceShadApp(
          themeMode: ThemeMode.light,
          appBuilder: (_) => MaterialApp(
            theme: workspaceTheme(Brightness.light),
            home: Scaffold(
              body: AgentHome(
                conversations: const [
                  {
                    'id': 'first',
                    'title': '评审记录',
                    'updatedAt': '2026-10-24T12:00:00',
                  },
                  {
                    'id': 'second',
                    'title': '资料整理',
                    'updatedAt': '2026-11-10T12:00:00',
                  },
                ],
                notices: const [],
                onNew: () {},
                onSchedules: () {},
                onSettings: () {},
                onHistory: () {},
                onConversation: opened.add,
              ),
            ),
          ),
        ),
      );
      for (final (title, level) in [('Agent 首页', 1), ('最近会话', 2)]) {
        final node = tester.getSemantics(find.bySemanticsLabel(title));
        expect(node.getSemanticsData().flagsCollection.isHeader, isTrue);
        expect(node.getSemanticsData().headingLevel, level);
        expect(node.getSemanticsData().hasAction(SemanticsAction.tap), isFalse);
      }
      for (final (title, date) in [
        ('评审记录', '2026/10/24'),
        ('资料整理', '2026/11/10'),
      ]) {
        final node = tester.getSemantics(find.bySemanticsLabel(title));
        expect(node.getSemanticsData().flagsCollection.isButton, isTrue);
        expect(node.getSemanticsData().value, contains(date));
        tester.semantics.performAction(
          find.semantics.byLabel(title),
          SemanticsAction.tap,
        );
        await tester.pump();
      }
      expect(opened, ['first', 'second']);
    },
  );
}
