import 'dart:async';
import 'dart:ui' show SemanticsAction;

import 'package:dio/dio.dart';
import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/agent/agent_location.dart';
import 'package:dontskb_client/features/agent/agent_message_projection.dart';
import 'package:dontskb_client/features/agent/agent_message_stream.dart';
import 'package:dontskb_client/features/agent/agent_protocol.dart';
import 'package:dontskb_client/features/agent/agent_schedule_library.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

class _Pages extends ApiClient {
  _Pages() : super(origin: Uri.parse('http://localhost'));
  final pending =
      <({String path, Map<String, dynamic> query, Completer<Object?> reply})>[];
  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) {
    final reply = Completer<Object?>();
    pending.add((path: path, query: query!, reply: reply));
    return reply.future;
  }
}

void main() {
  testWidgets('screen readers can activate each sent article independently', (
    tester,
  ) async {
    final handle = tester.ensureSemantics();
    var opened = '';
    await tester.pumpWidget(
      MaterialApp(
        theme: workspaceTheme(Brightness.light),
        home: Scaffold(
          body: AgentMessageStream(
            snapshot: AgentSnapshot(
              {'id': 'c'},
              [],
              0,
              messages: [
                {
                  'id': 'm',
                  'role': 'user',
                  'content': '整理文章',
                  'sentReferences': [
                    for (final id in ['甲', '乙'])
                      {
                        'ref': {
                          'refType': 'document',
                          'documentId': id,
                          'revision': 1,
                        },
                        'title': id,
                        'purpose': 'context',
                      },
                  ],
                },
              ],
            ),
            taskCardBuilder: (_, _) => const SizedBox.shrink(),
            onOpenSentReference: (ref) => opened = ref['documentId'] as String,
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    for (final id in ['甲', '乙']) {
      final chip = find.bySemanticsLabel('随消息附带《$id》');
      expect(chip, findsOneWidget);
      final node = tester.getSemantics(chip);
      expect(node.getSemanticsData().flagsCollection.isButton, isTrue);
      tester.semantics.performAction(
        find.semantics.byLabel('随消息附带《$id》'),
        SemanticsAction.tap,
      );
      expect(opened, id);
    }
    handle.dispose();
  });
  testWidgets(
    'page navigation and changing to runs ignore an older list response',
    (tester) async {
      final api = _Pages();
      final location = ValueNotifier(agentLocation(AgentView.schedules));
      await tester.pumpWidget(
        MaterialApp(
          theme: workspaceTheme(Brightness.light),
          home: Scaffold(
            body: ValueListenableBuilder(
              valueListenable: location,
              builder: (context, value, _) => AgentScheduleLibrary(
                api: api,
                location: value,
                reloadToken: 0,
                onNavigate: (value) => location.value = value,
              ),
            ),
          ),
        ),
      );
      expect(api.pending.single.query, {'page': 1, 'pageSize': 20});
      api.pending.single.reply.complete({
        'total': 21,
        'items': [
          {
            'id': 'plan',
            'instruction': '隔离计划',
            'status': 'completed',
            'type': 'once',
            'conversationTitle': '原对话',
          },
        ],
      });
      await tester.pumpAndSettle();
      expect(find.textContaining('已触发 · 单次执行'), findsOneWidget);
      await tester.tap(find.byTooltip('下一页'));
      await tester.pump();
      expect(api.pending.last.query['page'], 2);
      final delayed = api.pending.last.reply;
      await tester.tap(find.text('查看运行记录'));
      await tester.pump();
      expect(api.pending.last.path, '/api/v1/agent/schedules/runs');
      expect(api.pending.last.query, {
        'page': 1,
        'pageSize': 20,
        'scheduleId': 'plan',
      });
      api.pending.last.reply.complete({
        'total': 1,
        'items': [
          {
            'conversationId': 'conversation',
            'createdByTaskId': 'author',
            'taskId': 'occurrence',
            'instruction': '单次运行',
            'resultSummary': '隔离执行结果',
            'status': 'completed',
          },
        ],
      });
      delayed.complete({
        'total': 21,
        'items': [
          {'instruction': '迟到的计划'},
        ],
      });
      await tester.pumpAndSettle();
      expect(find.text('迟到的计划'), findsNothing);
      expect(find.text('隔离执行结果'), findsOneWidget);
      expect(find.textContaining('已完成 ·'), findsOneWidget);
      expect(find.byTooltip('移除计划筛选'), findsOneWidget);
      await tester.tap(find.text('查看本次任务'));
      expect(
        location.value,
        agentLocation(
          AgentView.conversation,
          conversation: 'conversation',
          task: 'occurrence',
        ),
      );
      await tester.pumpWidget(const SizedBox.shrink());
      location.dispose();
    },
  );

  test('only the user trigger supplies its context and edit references', () {
    final ref = {'refType': 'document', 'documentId': 'doc', 'revision': 4};
    final attached = [
      {'ref': ref, 'title': '发送时标题', 'purpose': 'context'},
      {'ref': ref, 'title': '发送时标题', 'purpose': 'edit_target'},
    ];
    final snapshot = AgentSnapshot(
      {'id': 'c'},
      [
        {
          'id': 'new',
          'triggerMessageId': 'm',
          'goal': '新消息',
          'materials': [
            {'title': '候选文档'},
          ],
        },
        {
          'id': 'old',
          'goal': '旧消息',
          'materials': [
            {'title': '旧材料'},
          ],
        },
      ],
      0,
      messages: [
        {
          'id': 'm',
          'role': 'user',
          'content': '新消息',
          'sentReferences': attached,
        },
      ],
    );
    final goals = projectAgentMessageStream(snapshot)
        .whereType<AgentStreamGoal>()
        .toList();
    expect(
      goals.singleWhere((goal) => goal.taskId == 'new').sentReferences,
      attached,
    );
    expect(
      goals.singleWhere((goal) => goal.taskId == 'old').sentReferences,
      isEmpty,
    );
    expect(goals.length, 2);
  });
}
