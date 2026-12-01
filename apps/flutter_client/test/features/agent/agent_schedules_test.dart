import 'dart:async';
import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/agent/agent_screen.dart';
import 'package:dontskb_client/features/agent/agent_controller.dart';
import 'package:dontskb_client/features/agent/agent_protocol.dart';
import 'package:dontskb_client/features/agent/agent_task_card.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

const _schedule = <String, dynamic>{
  'id': 's1',
  'createdByTaskId': 'origin',
  'instruction': '汇总本周新文章',
  'type': 'cron',
  'runAt': null,
  'cron': '30 9 * * 1-5',
  'timeZone': 'Asia/Shanghai',
  'nextRunAt': '2030-01-07T01:30:00Z',
  'status': 'active',
  'pauseReason': null,
  'version': 7,
};

class _SchedulesApi extends ApiClient {
  _SchedulesApi() : super(origin: Uri.parse('http://localhost'));
  final events = StreamController<List<int>>.broadcast();
  final changes = <Map<String, dynamic>>[];
  final schedules = <String, List<Map<String, dynamic>>>{
    'a': [
      {..._schedule},
    ],
    'b': [],
  };
  Completer<List<Map<String, dynamic>>>? nextRead;
  Completer<void>? nextWrite;
  ApiException? changeError;
  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path.endsWith('/conversations')) {
      return [
        for (final id in schedules.keys)
          {
            'id': id,
            'title': '会话 $id',
            'updatedAt': DateTime.now().toUtc().toIso8601String(),
          },
      ];
    }
    if (path.endsWith('/snapshot')) {
      final id = path.split('/')[5];
      return {
        'conversation': {'id': id, 'title': '会话 $id'},
        'tasks': [
          for (final task in ['other', 'origin'])
            {
              'id': task,
              'conversationId': id,
              'goal': '目标 $task',
              'status': 'completed',
              'goalRevision': 1,
              'createdAt': '2029-12-20T01:00:00Z',
            },
        ],
        'messages': [],
        'references': [],
        'sequence': 0,
      };
    }
    if (path.endsWith('/schedules')) {
      final gate = nextRead;
      nextRead = null;
      if (gate != null) return gate.future;
      return List.of(schedules[path.split('/')[5]]!);
    }
    if (path.endsWith('/model')) return {'revision': 1, 'selection': null};
    return {'revision': 1, 'items': []};
  }

  @override
  Future<Object?> post(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    expect(path, '/api/v1/agent/conversations/a/schedules/s1/changes');
    final body = Map<String, dynamic>.from(data as Map);
    changes.add(body);
    await nextWrite?.future;
    if (changeError case final error?) throw error;
    final current = schedules['a']!.single;
    final changed = {
      ...current,
      for (final field in ['type', 'instruction', 'cron', 'timeZone', 'runAt'])
        if (body.containsKey(field)) field: body[field],
      'version': (current['version'] as int) + 1,
      'status': switch (body['action']) {
        'pause' => 'paused',
        'resume' => 'active',
        'cancel' => 'cancelled',
        _ => current['status'],
      },
    };
    schedules['a'] = [changed];
    return changed;
  }

  @override
  Stream<List<int>> stream(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) => events.stream;
}

Future<void> _open(
  WidgetTester tester,
  _SchedulesApi api, {
  Object? Function()? owner,
}) async {
  tester.view.devicePixelRatio = 1;
  tester.view.physicalSize = const Size(1180, 800);
  addTearDown(tester.view.resetDevicePixelRatio);
  addTearDown(tester.view.resetPhysicalSize);
  await tester.pumpWidget(
    buildWorkspaceShadApp(
      themeMode: ThemeMode.light,
      appBuilder: (_) => MaterialApp(
        theme: workspaceTheme(Brightness.light),
        home: Scaffold(
          body: AgentScreen(api: api, authenticatedScope: owner),
        ),
      ),
    ),
  );
  await tester.pumpAndSettle();
  await tester.tap(find.text('会话 a').first);
  await tester.pumpAndSettle();
}

Future<void> _close(WidgetTester tester, _SchedulesApi api) async {
  await tester.pumpWidget(const SizedBox.shrink());
  await api.events.close();
  await tester.pump(const Duration(seconds: 31));
}

void main() {
  testWidgets(
    'reopening shows a schedule only on its creating task; narrow view can pause, resume and cancel',
    (tester) async {
      final api = _SchedulesApi();
      await _open(tester, api);
      final receipt = find.text('汇总本周新文章');
      expect(receipt, findsOneWidget);
      final task = tester.widget<AgentTaskCard>(
        find.ancestor(of: receipt, matching: find.byType(AgentTaskCard)),
      );
      expect(task.task['id'], 'origin');
      expect(find.textContaining('工作日 09:30'), findsOneWidget);
      expect(find.textContaining('2030-01-07 09:30'), findsOneWidget);
      expect(find.textContaining('Asia/Shanghai'), findsWidgets);
      tester.view.physicalSize = const Size(340, 720);
      await tester.pumpAndSettle();
      for (final action in ['暂停', '恢复', '取消定时任务']) {
        final more = find.byTooltip('定时任务更多操作');
        await tester.ensureVisible(more);
        await tester.tap(more);
        await tester.pumpAndSettle();
        final button = find.text(action);
        await tester.ensureVisible(button);
        await tester.tap(button);
        await tester.pumpAndSettle();
        if (action == '取消定时任务') {
          await tester.tap(find.text('确认取消'));
          await tester.pumpAndSettle();
        }
      }
      expect(api.changes, [
        {'action': 'pause', 'expectedVersion': 7},
        {'action': 'resume', 'expectedVersion': 8},
        {'action': 'cancel', 'expectedVersion': 9},
      ]);
      expect(find.text('已取消'), findsOneWidget);
      expect(find.byTooltip('编辑定时任务'), findsNothing);
      expect(tester.takeException(), isNull);
      await _close(tester, api);
    },
  );

  testWidgets(
    'edits a one-time run in its own time zone and switches to a five-field cron',
    (tester) async {
      final api = _SchedulesApi();
      api.schedules['a'] = [
        {
          ..._schedule,
          'type': 'once',
          'runAt': '2030-07-08T13:31:09Z',
          'cron': null,
          'timeZone': 'America/New_York',
          'nextRunAt': '2030-07-08T13:31:09Z',
        },
      ];
      await _open(tester, api);
      tester.view.physicalSize = const Size(355, 740);
      await tester.pumpAndSettle();
      Future<void> edit() async {
        final button = find.byTooltip('编辑定时任务');
        await tester.ensureVisible(button);
        await tester.tap(button);
        await tester.pumpAndSettle();
      }

      Future<void> tapText(String text) async {
        final item = find.text(text).last;
        await tester.ensureVisible(item);
        await tester.tap(item);
        await tester.pumpAndSettle();
      }

      await edit();
      expect(find.text('2030-07-08'), findsOneWidget);
      expect(find.text('09:31'), findsOneWidget);
      await tester.enterText(
        find.byKey(const ValueKey('schedule-instruction')),
        '整理今日文章',
      );
      await tapText('保存');
      expect(api.changes.single, {
        'action': 'edit',
        'expectedVersion': 7,
        'type': 'once',
        'instruction': '整理今日文章',
        'runAt': '2030-07-08T13:31:09.000Z',
        'cron': null,
        'timeZone': 'America/New_York',
      });
      await edit();
      await tapText('定期执行');
      await tapText('每天');
      await tapText('自定义');
      final cron = find.byKey(const ValueKey('schedule-cron'));
      await tester.enterText(cron, '0 12 * *');
      await tapText('保存');
      expect(api.changes, hasLength(1));
      await tester.enterText(cron, '0 12 1 * *');
      await tapText('保存');
      expect(api.changes.last, {
        'action': 'edit',
        'expectedVersion': 8,
        'type': 'cron',
        'instruction': '整理今日文章',
        'runAt': null,
        'cron': '0 12 1 * *',
        'timeZone': 'America/New_York',
      });
      expect(tester.takeException(), isNull);
      await _close(tester, api);
    },
  );

  testWidgets(
    'completed manage_schedule tool refreshes an already open conversation',
    (tester) async {
      final api = _SchedulesApi();
      api.schedules['a'] = [];
      await _open(tester, api);
      expect(find.text('汇总本周新文章'), findsNothing);
      api.schedules['a'] = [
        {..._schedule},
      ];
      final event = {
        'schemaVersion': 2,
        'conversationId': 'a',
        'eventId': 'e1',
        'sequence': 1,
        'taskId': 'origin',
        'kind': 'activity',
        'payload': {
          'executionItem': {
            'taskId': 'origin',
            'id': 'call',
            'callId': 'call',
            'kind': 'tool',
            'name': 'manage_schedule',
            'revision': 2,
            'status': 'completed',
            'preview': '定时任务',
            'outputPreview': '已创建',
          },
        },
      };
      api.events.add(utf8.encode('data: ${jsonEncode(event)}\n\n'));
      await tester.pumpAndSettle();
      expect(find.text('汇总本周新文章'), findsOneWidget);
      await _close(tester, api);
    },
  );

  testWidgets(
    'a delayed read cannot replace the next conversation or its reopened data',
    (tester) async {
      final api = _SchedulesApi();
      final gate = api.nextRead = Completer<List<Map<String, dynamic>>>();
      await _open(tester, api);
      await tester.tap(find.text('会话 b').first);
      await tester.pumpAndSettle();
      gate.complete([
        {..._schedule, 'instruction': '上一会话旧值'},
      ]);
      await tester.pumpAndSettle();
      expect(find.text('上一会话旧值'), findsNothing);
      api.schedules['a'] = [
        {..._schedule, 'instruction': '重开后新值', 'version': 8},
      ];
      await tester.tap(find.text('会话 a').first);
      await tester.pumpAndSettle();
      expect(find.text('重开后新值'), findsOneWidget);
      await _close(tester, api);
    },
  );

  test('a late list cannot roll back a confirmed mutation; an old account cannot submit again', () async {
    final api = _SchedulesApi();
    var owner = 'alice';
    final vm = AgentController(api, goalOwner: () => owner);
    addTearDown(() async {
      vm.dispose();
      await api.events.close();
    });
    await vm.select('a');
    final store = vm.schedules!;
    final oldRead = api.nextRead = Completer<List<Map<String, dynamic>>>();
    final reload = store.reload();
    final original = store.forTask('origin').single;
    await store.change(original, 'pause');
    oldRead.complete([
      {..._schedule},
    ]);
    await reload;
    expect(store.forTask('origin').single.status, 'paused');
    final paused = store.forTask('origin').single;
    final write = api.nextWrite = Completer<void>();
    final changing = store.change(paused, 'resume');
    owner = 'bob';
    api.schedules['a'] = [
      {..._schedule, 'instruction': '新账号的任务'},
    ];
    await vm.select('a');
    write.complete();
    await changing;
    expect(store.forTask('origin'), isEmpty);
    expect(vm.schedules!.forTask('origin').single.instruction, '新账号的任务');
    await expectLater(store.change(paused, 'cancel'), throwsStateError);
    expect(api.changes, hasLength(2));
  });

  testWidgets(
    'a conflicting edit keeps the draft and explains how to reopen the new version',
    (tester) async {
      final api = _SchedulesApi();
      await _open(tester, api);
      await tester.tap(find.byTooltip('编辑定时任务'));
      await tester.pumpAndSettle();
      await tester.enterText(
        find.byKey(const ValueKey('schedule-instruction')),
        '编辑中的指令',
      );
      api.changeError = const ApiException(message: '版本冲突', statusCode: 409);
      api.schedules['a'] = [
        {..._schedule, 'instruction': '服务器新指令', 'version': 8},
      ];
      await tester.tap(find.text('保存'));
      await tester.pumpAndSettle();
      expect(find.text('编辑中的指令'), findsOneWidget);
      expect(find.textContaining('重新打开'), findsOneWidget);
      Navigator.of(tester.element(find.text('保存'))).pop();
      await tester.pumpAndSettle();
      expect(find.text('服务器新指令'), findsOneWidget);
      expect(api.changes, hasLength(1));
      await _close(tester, api);
    },
  );

  testWidgets(
    'a conversation at capacity explains its pause and allows cancelling only its future runs',
    (tester) async {
      final api = _SchedulesApi();
      api.schedules['a'] = [
        {
          ..._schedule,
          'status': 'paused',
          'pauseReason': 'conversation_full',
          'nextRunAt': null,
        },
      ];
      await _open(tester, api);
      expect(find.textContaining('会话已满'), findsOneWidget);
      await tester.tap(find.byTooltip('定时任务更多操作'));
      await tester.pumpAndSettle();
      expect(find.text('恢复'), findsNothing);
      expect(find.text('取消定时任务'), findsOneWidget);
      await _close(tester, api);
    },
  );

  testWidgets(
    'an expired session explains the pause and can be resumed after sign-in',
    (tester) async {
      final api = _SchedulesApi();
      api.schedules['a'] = [
        {
          ..._schedule,
          'status': 'paused',
          'pauseReason': 'session_expired',
          'nextRunAt': null,
        },
      ];
      await _open(tester, api);
      expect(find.textContaining('登录已失效'), findsOneWidget);
      await tester.tap(find.byTooltip('定时任务更多操作'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('恢复'));
      await tester.pumpAndSettle();
      expect(find.text('已安排'), findsOneWidget);
      await _close(tester, api);
    },
  );
  testWidgets(
    'a fired one-time schedule describes the trigger and hides controls',
    (tester) async {
      final api = _SchedulesApi();
      api.schedules['a'] = [
        {
          ..._schedule,
          'status': 'completed',
          'type': 'once',
          'runAt': '2030-01-07T01:30:00Z',
          'cron': null,
          'nextRunAt': null,
        },
      ];
      await _open(tester, api);
      expect(find.text('已触发'), findsOneWidget);
      expect(find.byTooltip('编辑定时任务'), findsNothing);
      expect(find.textContaining('2030-01-07 09:30'), findsOneWidget);
      await _close(tester, api);
    },
  );

  testWidgets('leaving the conversation dismisses its open schedule editor', (
    tester,
  ) async {
    final api = _SchedulesApi();
    await _open(tester, api);
    final controller = tester
        .widget<AgentTaskCard>(find.byType(AgentTaskCard).first)
        .controller;
    await tester.tap(find.byTooltip('编辑定时任务'));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('schedule-instruction')), findsOneWidget);
    await controller.select('b');
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('schedule-instruction')), findsNothing);
    expect(find.text('汇总本周新文章'), findsNothing);
    expect(api.changes, isEmpty);
    await _close(tester, api);
  });

  testWidgets(
    'a conversation-wide schedule change advances the cursor and reloads a remote pause',
    (tester) async {
      final api = _SchedulesApi();
      await _open(tester, api);
      api.schedules['a'] = [
        {
          ..._schedule,
          'status': 'paused',
          'pauseReason': 'session_expired',
          'version': 8,
        },
      ];
      final payload = {
        'schemaVersion': 2,
        'eventId': 'changed',
        'conversationId': 'a',
        'sequence': 1,
        'kind': 'schedule_changed',
        'taskId': null,
        'payload': <String, dynamic>{},
      };
      final event = AgentEvent.fromJson(payload, 'a');
      expect(event.taskId, isNull);
      api.events.add(utf8.encode('data: ${jsonEncode(payload)}\n\n'));
      await tester.pumpAndSettle();
      expect(find.textContaining('登录已失效'), findsOneWidget);
      final controller = tester
          .widget<AgentTaskCard>(find.byType(AgentTaskCard).first)
          .controller;
      expect(controller.snapshot?.sequence, 1);
      expect(controller.snapshot?.tasks, hasLength(2));
      await _close(tester, api);
    },
  );
}
