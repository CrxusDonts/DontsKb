import 'dart:async';
import 'dart:ui' show SemanticsAction;

import 'package:dio/dio.dart';
import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/agent/agent_location.dart';
import 'package:dontskb_client/features/agent/agent_task_answer_footer.dart';
import 'package:dontskb_client/features/agent/agent_waiting_queue.dart';
import 'package:dontskb_client/features/agent/agent_transcript.dart';
import 'package:dontskb_client/features/agent/agent_thread_view.dart';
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
  testWidgets(
    'scheduled and manual queued tasks remain independently actionable',
    (tester) async {
      final scroll = ScrollController();
      addTearDown(scroll.dispose);
      String? opened;
      final tasks = <Map<String, dynamic>>[
        {
          'id': 'running',
          'status': 'running',
          'goalRevision': 1,
          'goal': '正在整理',
        },
        for (final id in ['scheduled', 'manual'])
          {
            'id': id,
            'status': 'queued',
            'canManageQueuedTask': true,
            'goalRevision': 1,
            'goal': '核对笔记',
            if (id == 'scheduled')
              'scheduleTrigger': {
                'instruction': '核对笔记',
                'scheduleId': 's',
                'scheduledFor': '2026-12-01T01:30:00Z',
              },
          },
      ];
      final queue = agentWaitingQueue(tasks);
      expect(queue.length, 2);
      expect(
        agentTranscript(AgentSnapshot({'id': 'c'}, tasks, 0))
            .whereType<AgentScheduleEvent>(),
        isEmpty,
      );
      await tester.pumpWidget(
        MaterialApp(
          theme: workspaceTheme(Brightness.light),
          home: Scaffold(
            body: AgentWaitingQueue(
              tasks: queue,
              scrollController: scroll,
              maxHeight: 140,
              enabled: true,
              runningTarget: null,
              pendingAction: (_) => null,
              onEdit: (_) {},
              onAction: (_, _, _) {},
              onScheduledTask: (id) => opened = id,
            ),
          ),
        ),
      );
      final scheduled = find.byKey(const ValueKey('agent-queue-scheduled'));
      final manual = find.byKey(const ValueKey('agent-queue-manual'));
      expect(
        find.descendant(of: scheduled, matching: find.textContaining('定时触发')),
        findsOneWidget,
      );
      expect(
        find.descendant(of: manual, matching: find.textContaining('定时触发')),
        findsNothing,
      );
      final event = find.bySemanticsLabel(RegExp('核对笔记.*查看本次运行'));
      expect(event, findsOneWidget);
      await tester.tap(
        find.descendant(of: scheduled, matching: find.text('核对笔记')),
      );
      expect(opened, 'scheduled');
      expect(find.byTooltip('补充到当前任务'), findsNothing);
    },
  );

  testWidgets(
    'schedule events keep exact task links, fork anchors and unattributed history distinct',
    (tester) async {
      String? opened;
      AgentForkAnchor? fork;
      const content = '核对合成目录';
      final snapshot = AgentSnapshot(
        {'id': 'c'},
        [
          {
            'id': 'run',
            'goalRevision': 1,
            'status': 'completed',
            'goal': content,
            'triggerMessageId': 'old-trigger',
            'scheduleTrigger': {
              'scheduleId': 'schedule',
              'createdByTaskId': 'plan',
              'scheduledFor': '2026-11-20T09:15:00Z',
              'instruction': content,
            },
          },
          {
            'id': 'unknown',
            'goalRevision': 1,
            'status': 'completed',
            'goal': content,
          },
        ],
        0,
        messages: [
          {
            'id': 'old-trigger',
            'role': 'user',
            'content': content,
            'linkedTaskId': 'run',
          },
          {
            'id': 'inherited',
            'role': 'system',
            'kind': 'fork_history',
            'content': '继承的定时指令',
          },
        ],
      );
      final goals = agentTranscript(snapshot).whereType<AgentStreamGoal>();
      expect(goals.map((g) => g.taskId), ['unknown']);
      await tester.pumpWidget(
        MaterialApp(
          theme: workspaceTheme(Brightness.light),
          home: Scaffold(
            body: AgentThreadView(
              snapshot: snapshot,
              onScheduledTask: (id) => opened = id,
              onFork: (anchor) => fork = anchor,
              runBuilder: (_, _, _, _) => const SizedBox.shrink(),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('定时任务已触发'), findsNWidgets(2));
      expect(find.text('查看本次运行'), findsOneWidget);
      await tester.tap(find.text('查看本次运行'));
      expect(opened, 'run');
      final inherited = find.widgetWithText(ListTile, '继承的定时指令');
      await tester.tap(
        find.descendant(of: inherited, matching: find.byTooltip('消息操作')),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('从这里另开对话'));
      await tester.pumpAndSettle();
      expect(fork, (kind: 'message', id: 'inherited', goalRevision: null));
    },
  );

  testWidgets(
    'numbered source titles have a document icon, frozen revision and an activatable title',
    (tester) async {
      Map<String, dynamic>? shown, opened;
      final source = {
        'sourceTaskId': 't',
        'material': {
          'id': 'm',
          'title': '09-04 项目笔记',
          'documentId': 'd',
          'revision': 3,
        },
      };
      await tester.pumpWidget(
        MaterialApp(
          theme: workspaceTheme(Brightness.light),
          home: Scaffold(
            body: AgentThreadView(
              snapshot: AgentSnapshot(
                {'id': 'c'},
                [
                  {
                    'id': 't',
                    'status': 'completed',
                    'goalRevision': 1,
                    'triggerMessageId': 'u',
                    'goal': '汇总文章',
                    'answer': '已完成。',
                    'usedSources': [source],
                  },
                ],
                0,
                messages: [
                  {
                    'id': 'u',
                    'role': 'user',
                    'content': '汇总文章',
                    'sentReferences': [
                      {
                        'ref': {
                          'refType': 'document',
                          'documentId': 'd',
                          'revision': 3,
                        },
                        'title': '09-04 项目笔记',
                        'versionLabel': 'r3',
                        'purpose': 'context',
                      },
                      {
                        'ref': {
                          'refType': 'document',
                          'documentId': 'target',
                          'revision': 2,
                        },
                        'title': '独立编辑目标',
                        'versionLabel': 'r2',
                        'purpose': 'edit_target',
                      },
                    ],
                  },
                ],
              ),
              onOpenSentReference: (ref) => opened = ref,
              runBuilder: (_, task, _, _) => AgentTaskAnswerFooter(
                usedSources: agentList(task['usedSources']),
                onShowMaterial: (v) => shown = v,
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      final attached = find.bySemanticsLabel('我附带的文章《09-04 项目笔记》r3');
      await tester.tap(attached);
      expect(opened?['documentId'], 'd');
      await tester.tap(find.bySemanticsLabel('要修改的文章《独立编辑目标》r2'));
      expect(opened?['documentId'], 'target');
      expect(shown, isNull);
      await tester.tap(find.text('本回答引用了 1 份来源'));
      await tester.pumpAndSettle();
      expect(find.text('0'), findsNothing);
      expect(find.text('修订 v3'), findsOneWidget);
      expect(find.text('09-04 项目笔记'), findsNWidgets(2));
      await tester.tap(
        find.descendant(
          of: find.byType(AgentTaskAnswerFooter),
          matching: find.text('09-04 项目笔记'),
        ),
      );
      expect(shown, source);
    },
  );
  testWidgets('screen readers can activate each sent article independently', (
    tester,
  ) async {
    final handle = tester.ensureSemantics();
    var opened = '';
    await tester.pumpWidget(
      MaterialApp(
        theme: workspaceTheme(Brightness.light),
        home: Scaffold(
          body: AgentThreadView(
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
            runBuilder: (_, _, answer, _) => answer ?? const SizedBox.shrink(),
            onOpenSentReference: (ref) => opened = ref['documentId'] as String,
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    for (final id in ['甲', '乙']) {
      final chip = find.bySemanticsLabel('我附带的文章《$id》');
      expect(chip, findsOneWidget);
      final node = tester.getSemantics(chip);
      expect(node.getSemanticsData().flagsCollection.isButton, isTrue);
      tester.semantics.performAction(
        find.semantics.byLabel('我附带的文章《$id》'),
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
    final goals = agentTranscript(snapshot)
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

  testWidgets(
    'toggling between schedules and runs reuses cached rows without wiping to spinner',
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
      api.pending.single.reply.complete({
        'total': 1,
        'items': [
          {
            'id': 's1',
            'instruction': '每日摘要计划',
            'status': 'active',
            'type': 'once',
            'conversationTitle': '原对话',
          },
        ],
      });
      await tester.pumpAndSettle();
      expect(find.text('每日摘要计划'), findsOneWidget);

      // Switch to runs and complete its initial load.
      await tester.tap(find.text('运行记录'));
      await tester.pump();
      api.pending.last.reply.complete({
        'total': 1,
        'items': [
          {
            'conversationId': 'c1',
            'createdByTaskId': 't0',
            'taskId': 't1',
            'instruction': '每日摘要运行',
            'resultSummary': '运行已完成',
            'status': 'completed',
          },
        ],
      });
      await tester.pumpAndSettle();
      expect(find.text('每日摘要运行'), findsOneWidget);

      // Toggle back to schedules while background refresh is still pending -> cached row renders immediately!
      await tester.tap(find.text('所有计划'));
      await tester.pump();
      expect(find.text('每日摘要计划'), findsOneWidget);
      expect(find.text('正在读取定时计划'), findsNothing);

      // Toggle back to runs while pending -> cached run renders immediately!
      await tester.tap(find.text('运行记录'));
      await tester.pump();
      expect(find.text('每日摘要运行'), findsOneWidget);
      expect(find.text('正在读取运行记录'), findsNothing);

      await tester.pumpWidget(const SizedBox.shrink());
      location.dispose();
    },
  );
}
