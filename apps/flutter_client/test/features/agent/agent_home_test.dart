import 'dart:ui' show SemanticsAction;

import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/features/agent/agent_home.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  testWidgets(
    'desktop home shows calm serif greeting, prioritizes attention up to 2 rows, and exposes separate screen reader actions',
    (tester) async {
      tester.view.physicalSize = const Size(1024, 760);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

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
                    'id': 'older-attention',
                    'title': '待审批整理',
                    'updatedAt': '2026-10-20T12:00:00',
                    'attention': [
                      {'kind': 'approval', 'taskId': 't1', 'title': '更新笔记'},
                    ],
                  },
                  {
                    'id': 'newest',
                    'title': '资料整理',
                    'updatedAt': '2026-11-10T12:00:00',
                  },
                  {
                    'id': 'third',
                    'title': '评审记录',
                    'updatedAt': '2026-10-24T12:00:00',
                  },
                ],
                onSchedules: () {},
                onSettings: () {},
                onHistory: () {},
                onConversation: opened.add,
              ),
            ),
          ),
        ),
      );

      expect(find.text('Agent 首页'), findsNothing);
      expect(find.text('最近会话'), findsNothing);
      expect(find.text('评审记录'), findsNothing);

      final greeting = tester.widget<Text>(find.text('有什么可以帮你？'));
      expect(greeting.style?.fontFamily, KbTokens.defaultFontSerif);
      final headingNode = tester.getSemantics(
        find.bySemanticsLabel('有什么可以帮你？'),
      );
      expect(headingNode.getSemanticsData().flagsCollection.isHeader, isTrue);
      expect(headingNode.getSemanticsData().headingLevel, 1);
      expect(
        headingNode.getSemanticsData().hasAction(SemanticsAction.tap),
        isFalse,
      );

      for (final (title, expectedValue) in [
        ('待审批整理', '待确认'),
        ('资料整理', '2026/11/10'),
      ]) {
        final node = tester.getSemantics(find.bySemanticsLabel(title));
        expect(node.getSemanticsData().flagsCollection.isButton, isTrue);
        expect(node.getSemanticsData().value, contains(expectedValue));
        tester.semantics.performAction(
          find.semantics.byLabel(title),
          SemanticsAction.tap,
        );
        await tester.pump();
      }
      expect(opened, ['older-attention', 'newest']);
    },
  );

  testWidgets(
    'mobile home shows serif greeting, subtitle, up to 3 rows with attention pill, and top bar actions',
    (tester) async {
      tester.view.physicalSize = const Size(390, 844);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final opened = <String>[];
      var historyTapped = false;
      var schedulesTapped = false;
      var newTapped = false;
      await tester.pumpWidget(
        buildWorkspaceShadApp(
          themeMode: ThemeMode.light,
          appBuilder: (_) => MaterialApp(
            theme: workspaceTheme(Brightness.light),
            home: Scaffold(
              body: AgentHome(
                conversations: const [
                  {
                    'id': 'c1',
                    'title': '本周阅读摘录归档',
                    'updatedAt': '2026-10-20T12:00:00',
                    'attention': [
                      {'kind': 'approval', 'taskId': 't1', 'title': '更新笔记'},
                    ],
                  },
                  {
                    'id': 'c2',
                    'title': '工作流设计备忘',
                    'updatedAt': '2026-11-10T12:00:00',
                  },
                  {
                    'id': 'c3',
                    'title': '双链结构梳理',
                    'updatedAt': '2026-11-09T12:00:00',
                  },
                  {
                    'id': 'c4',
                    'title': '第四条超出上限',
                    'updatedAt': '2026-11-01T12:00:00',
                  },
                ],
                onSchedules: () => schedulesTapped = true,
                onSettings: () {},
                onHistory: () => historyTapped = true,
                onNewConversation: () => newTapped = true,
                onConversation: opened.add,
              ),
            ),
          ),
        ),
      );

      for (final (title, level) in [('随时提问或整理收集', 1), ('继续最近对话', 2)]) {
        final node = tester.getSemantics(find.bySemanticsLabel(title));
        expect(node.getSemanticsData().flagsCollection.isHeader, isTrue);
        expect(node.getSemanticsData().headingLevel, level);
      }
      expect(find.text('基于你的个人知识库与近期灵感，保持专注与秩序。'), findsOneWidget);
      expect(find.text('待确认'), findsOneWidget);
      expect(find.text('第四条超出上限'), findsNothing);

      await tester.tap(find.byTooltip('历史对话'));
      await tester.tap(find.byTooltip('定时任务'));
      await tester.tap(
        find.byKey(const ValueKey('agent-mobile-new-conversation')),
      );
      await tester.pump();
      expect(historyTapped, isTrue);
      expect(schedulesTapped, isTrue);
      expect(newTapped, isTrue);

      tester.semantics.performAction(
        find.semantics.byLabel('本周阅读摘录归档'),
        SemanticsAction.tap,
      );
      await tester.pump();
      expect(opened, ['c1']);
    },
  );
}
