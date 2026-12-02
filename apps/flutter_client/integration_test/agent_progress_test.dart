import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:dontskb_client/app/dontskb_app.dart';
import 'package:dontskb_client/data/session.dart';
import 'package:dontskb_client/features/agent/agent_screen.dart';
import 'package:dontskb_client/features/agent/agent_ui_kit.dart';
import 'package:dontskb_client/features/agent/agent_user_input_card.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';

import 'support/memory_session_store.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('Native Agent conversation keeps a resumed task compact', (
    tester,
  ) async {
    final api = _ProgressApi();
    await _openAgent(tester, api);
    final toggle = find.byKey(const ValueKey('agent-execution-toggle'));
    await _renderUpdates(tester);
    expect(toggle, findsOneWidget);
    expect(api.historyReads, 0);
    expect(find.textContaining('模型输出不完整'), findsNothing);
    expect(find.textContaining('provide_final_answer'), findsNothing);

    final headerY = tester.getTopLeft(toggle).dy;
    await tester.tap(toggle);
    await _renderUpdates(tester);
    expect(tester.getTopLeft(toggle).dy, closeTo(headerY, 1));
    expect(api.historyReads, 1);
    expect(find.text('已载入 16 步'), findsOneWidget);
    expect(find.text('assets/example-26.html'), findsNothing);
    expect(find.text(r'$ python fixture.py'), findsNothing);
    await tester.tap(find.text('查看完整记录'));
    await _renderUpdates(tester);
    final first = find.text('assets/example-12.html');
    final firstY = tester.getTopLeft(first).dy;
    await tester.tap(find.text('查看更早步骤'));
    await _renderUpdates(tester);
    expect(find.text('正在读取…'), findsOneWidget);
    api.failEarlier.complete();
    await _renderUpdates(tester);
    expect(tester.getTopLeft(first).dy, closeTo(firstY, 1));
    await tester.tap(find.text('重试'));
    await _renderUpdates(tester);
    expect(tester.getTopLeft(first).dy, closeTo(firstY, 1));
    expect(find.text('查看更早步骤'), findsNothing);
    double previous = double.negativeInfinity;
    for (var i = 1; i <= 27; i++) {
      final row = find.byKey(ValueKey('agent-execution-item-step-$i'));
      expect(row, findsOneWidget);
      final y = tester.getTopLeft(row).dy;
      expect(y, greaterThan(previous));
      previous = y;
    }
    final logScroll = find.byKey(const ValueKey('agent-execution-log-scroll'));
    await tester.drag(logScroll, const Offset(0, 450));
    await _renderUpdates(tester);
    expect(tester.getTopLeft(first).dy, greaterThan(firstY + 10));
    await tester.tap(find.byTooltip('关闭执行记录'));
    await _renderUpdates(tester);
    expect(tester.getTopLeft(toggle).dy, closeTo(headerY, 1));
    api.finish();
    await _renderUpdates(tester);
    expect(find.text('已生成回答 · 8 分 35 秒'), findsOneWidget);
    expect(find.text('已载入 27 步'), findsOneWidget);
    await tester.tap(toggle.hitTestable());
    await _renderUpdates(tester);
    expect(find.text('查看完整记录'), findsNothing);
    await tester.tap(toggle.hitTestable());
    await _renderUpdates(tester);
    expect(find.text('查看完整记录'), findsOneWidget);
    await tester.binding.setSurfaceSize(const Size(820, 560));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.ensureVisible(find.text('查看完整记录'));
    await tester.tap(find.text('查看完整记录'));
    await _renderUpdates(tester);
    expect(find.text('完整执行记录').hitTestable(), findsOneWidget);
    final cmdRow = find.byKey(const ValueKey('agent-execution-item-step-27'));
    await tester.ensureVisible(cmdRow);
    await _renderUpdates(tester);
    await tester.tap(
      find.descendant(of: cmdRow, matching: find.byTooltip('查看执行详情')),
    );
    await _renderUpdates(tester);
    expect(find.text('python fixture.py'), findsOneWidget);
    expect(find.text('退出码 0'), findsOneWidget);
    expect(find.text('合成图表输出'), findsOneWidget);
    await tester.tap(find.text('关闭'));
    await _renderUpdates(tester);
    await tester.tap(find.byTooltip('关闭执行记录'));
    await _renderUpdates(tester);
    final list = find.byKey(const ValueKey('agent-message-stream'));
    await tester.drag(list, const Offset(0, -5000));
    await tester.pumpAndSettle();
    final sources = find.byKey(const ValueKey('agent-sources-toggle'));
    final sourceY = tester.getTopLeft(sources).dy;
    await tester.tap(sources);
    await _renderUpdates(tester);
    expect(find.text('第 1 份访谈笔记及其参考文献和访谈纪要'), findsOneWidget);
    expect(tester.getTopLeft(sources).dy, closeTo(sourceY, 1));
    expect(find.byKey(const ValueKey('agent-jump-to-latest')), findsOneWidget);
    await tester.pumpWidget(const SizedBox.shrink());
  });

  testWidgets('Native Agent keeps confirmation and recovery in the chat', (
    tester,
  ) async {
    final api = _ProgressApi();
    await _openAgent(tester, api);
    api.waitForConfirmation();
    await _renderUpdates(tester);
    expect(find.byType(AgentUserInputCard), findsOneWidget);
    expect(find.text('选择范围'), findsOneWidget);
    expect(find.text('查看完整记录'), findsNothing);
    await tester.ensureVisible(find.text('近期材料'));
    await tester.tap(find.text('近期材料'));
    await _renderUpdates(tester);
    final submit = find.text('提交回复并继续');
    await tester.ensureVisible(submit);
    await tester.tap(submit);
    await _renderUpdates(tester);
    expect(api.decisions, 1);
    final blocker = find.text('模型未能完成回答');
    expect(blocker, findsOneWidget);
    expect(find.text('model_execution_failed'), findsNothing);
    final resume = find.text('继续');
    await tester.ensureVisible(resume);
    await _renderUpdates(tester);
    expect(resume.hitTestable(), findsOneWidget);
    await tester.tap(resume.hitTestable());
    await _renderUpdates(tester);
    expect(api.resumes, 1);
    expect(api.resumeTarget, 'charts');
    expect(blocker, findsNothing);
    expect(find.text('正在读取文件'), findsOneWidget);
    await tester.pumpWidget(const SizedBox.shrink());
  });

  for (final (reason, message) in [
    ('model_output_limit', '模型已达到单次输出上限。你可以继续任务，也可以直接发送新问题。'),
    ('model_stream_interrupted', '模型连接在回复完成前中断。已完成的工作已保留。'),
  ]) {
    testWidgets('Native Agent answers a new question before resuming $reason', (
      tester,
    ) async {
      final api = _ProgressApi();
      await _openAgent(tester, api);
      api.pauseForModel(reason);
      await _renderUpdates(tester);
      final limit = find.textContaining(message);
      expect(limit, findsOneWidget);
      expect(find.text(reason), findsNothing);
      final partial = find.byWidgetPredicate(
        (widget) => widget is AgentMarkdownView && widget.data == '中断前返回的半句',
      );
      expect(tester.widget<AgentMarkdownView>(partial).muted, isTrue);

      const goal = '给我一个独立的新问题答案';
      final composer = find.byWidgetPredicate(
        (widget) =>
            widget is TextField &&
            (widget.decoration?.hintText?.startsWith('向 Agent 提问') ?? false),
      );
      await tester.enterText(composer, goal);
      await _renderUpdates(tester);
      await tester.tap(find.byTooltip('发送'));
      await _renderUpdates(tester);
      expect(api.submissions, [containsPair('content', goal)]);
      expect(api.submissions.single['action'], 'auto');
      expect(api.submissions.single.containsKey('targetTaskId'), isFalse);
      expect(api.resumes, 0);
      api.finishFollowup();
      await _renderUpdates(tester);
      final followupAnswer = find.text('独立新问题已回答。', findRichText: true);
      expect(followupAnswer, findsOneWidget);
      final stream = find.byKey(const ValueKey('agent-message-stream'));
      final scrollable = find.descendant(
        of: stream,
        matching: find.byType(Scrollable),
      );
      await tester.scrollUntilVisible(limit, -140, scrollable: scrollable);
      expect(limit, findsOneWidget);

      final resume = find.text('继续');
      await tester.ensureVisible(resume);
      await _renderUpdates(tester);
      expect(resume.hitTestable(), findsOneWidget);
      await tester.tap(resume.hitTestable());
      await _renderUpdates(tester);
      expect(api.resumes, 1);
      expect(api.resumeTarget, 'charts');
      expect(api.resumeRevision, 1);
      expect(limit, findsNothing);
      api.finishRecovered();
      await _renderUpdates(tester);
      final recoveredAnswer = find.text('原任务已经恢复并完成。', findRichText: true);
      for (final (answer, distance) in [
        (recoveredAnswer, -160.0),
        (followupAnswer, 160.0),
      ]) {
        await tester.scrollUntilVisible(
          answer,
          distance,
          scrollable: scrollable,
        );
        await Scrollable.ensureVisible(tester.element(answer), alignment: 0.5);
        await tester.pump(const Duration(milliseconds: 250));
        expect(answer.hitTestable(), findsOneWidget);
      }
      await tester.pumpWidget(const SizedBox.shrink());
    });
  }
}

Future<void> _openAgent(WidgetTester tester, _ProgressApi api) async {
  final session = SessionController(
    origin: Uri.parse('http://localhost'),
    store: MemorySessionStore(),
    dio: Dio()..httpClientAdapter = api,
  );
  addTearDown(api.events.close);
  addTearDown(session.dispose);
  await session.restore();
  await session.signIn('synthetic', 'synthetic');
  expect(session.account, isNotNull, reason: session.error);
  await tester.pumpWidget(DontsKbApp(session: session));
  await _renderUpdates(tester);
  await tester.tap(find.text('Agent').first);
  await _renderUpdates(tester);
  expect(find.byType(AgentScreen), findsOneWidget);
  await tester.tap(find.widgetWithText(ListTile, '图表讨论'));
  await _renderUpdates(tester);
}

// The live progress indicator keeps scheduling frames while the task runs.
Future<void> _renderUpdates(WidgetTester tester) async {
  for (var frame = 0; frame < 12; frame++) {
    await tester.pump(const Duration(milliseconds: 40));
  }
}

class _ProgressApi implements HttpClientAdapter {
  final events = StreamController<Uint8List>.broadcast();
  final failEarlier = Completer<void>();
  int historyReads = 0;
  int earlierReads = 0;
  int decisions = 0;
  int resumes = 0;
  int _sequence = 0;
  String? resumeTarget;
  int? resumeRevision;
  final submissions = <Map<String, dynamic>>[];
  Map<String, dynamic>? _followup;

  final Map<String, dynamic> task = {
    'id': 'charts',
    'conversationId': 'conversation',
    'goal': '画几张图来讲解',
    'goalRevision': 1,
    'status': 'running',
    'currentAction': 'read_file',
    'toolCalls': 27,
    'deliveries': [
      {
        'kind': 'answer',
        'label': '回答用户问题',
        'required': true,
        'status': 'incomplete',
        'reason': 'model_output_incomplete',
        'nextAction': 'provide_final_answer',
      },
    ],
  };
  final Map<String, dynamic> proposal = {
    'id': 'question',
    'kind': 'user_input',
    'status': 'pending',
    'digest': 'synthetic-digest',
    'summary': '选择范围',
  };

  void waitForConfirmation() {
    _update('task', {
      'status': 'waiting_confirmation',
      'proposals': [proposal],
    });
  }

  void pauseForModel(String reason) {
    _update('task', {
      'status': 'blocked',
      'blocker': reason,
      'closedMessages': [
        {'id': 'partial', 'text': '中断前返回的半句'},
      ],
      'canResume': true,
      'currentAction': null,
    });
  }

  void finishFollowup() {
    _update('result', {
      'status': 'completed',
      'answer': '独立新问题已回答。',
    }, target: _followup!);
  }

  void finishRecovered() {
    _update('result', {
      'status': 'completed',
      'answer': '原任务已经恢复并完成。',
      'currentAction': null,
      'deliveries': [],
    });
  }

  void finish() {
    _update('result', {
      'status': 'completed',
      'activeMillis': 515000,
      'answer': List.generate(32, (i) => '研究结论第 ${i + 1} 段。').join('\n\n'),
      'usedSources': [
        for (var i = 1; i <= 30; i++)
          {
            'sourceTaskId': 'charts',
            'material': {
              'id': 'source-$i',
              'title': '第 $i 份访谈笔记及其参考文献和访谈纪要',
              'readCharacters': 10,
            },
          },
      ],
      'deliveries': [],
    });
  }

  void _update(
    String kind,
    Map<String, dynamic> changes, {
    Map<String, dynamic>? target,
  }) {
    final updated = (target ?? task)..addAll(changes);
    final event = {
      'schemaVersion': 2,
      'sequence': ++_sequence,
      'eventId': 'event-$_sequence',
      'conversationId': 'conversation',
      'taskId': updated['id'],
      'kind': kind,
      'payload': {'task': updated},
    };
    events.add(
      Uint8List.fromList(
        utf8.encode('event: $kind\ndata: ${jsonEncode(event)}\n\n'),
      ),
    );
  }

  Map<String, dynamic> _item(int i) => {
    'id': 'step-$i',
    'taskId': 'charts',
    'kind': 'tool',
    'name': switch (i) {
      27 => 'execute',
      18 || 19 || 20 => 'load_skill_through_path',
      23 => 'open_reference',
      _ => 'read_file',
    },
    'status': 'completed',
    'preview': i == 27
        ? r'$ python fixture.py'
        : '读取 · /workspace/assets/example-$i.html',
    'startedAt': '2026-11-30T00:00:00Z',
    'revision': 1,
  };

  ResponseBody _json(Object? data, {int statusCode = 200}) =>
      ResponseBody.fromString(
        jsonEncode({
          'code': statusCode == 200 ? 'success' : 'unavailable',
          'data': data,
        }),
        statusCode,
        headers: {
          Headers.contentTypeHeader: ['application/json'],
        },
      );

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    final path = options.uri.path;
    if (options.responseType == ResponseType.stream) {
      return ResponseBody(
        events.stream,
        200,
        headers: {
          Headers.contentTypeHeader: ['text/event-stream'],
        },
      );
    }
    if (path.endsWith('/auth/login')) {
      return _json({
        'token': 'fixture-token',
        'tokenType': 'Bearer',
        'user': {'id': 'fixture-user', 'username': 'synthetic'},
      });
    }
    final conversation = {
      'id': 'conversation',
      'title': '图表讨论',
      'updatedAt': DateTime.now().toUtc().toIso8601String(),
    };
    if (path.endsWith('/conversations')) return _json([conversation]);
    if (path.endsWith('/snapshot')) {
      return _json({
        'conversation': conversation,
        'tasks': [task, ?_followup],
        'sequence': _sequence,
      });
    }
    if (path.endsWith('/execution-items')) {
      historyReads++;
      final earlier = options.queryParameters['cursor'] == 'earlier-page';
      if (earlier && ++earlierReads == 1) {
        await failEarlier.future;
        return _json(null, statusCode: 503);
      }
      return _json({
        if (!earlier) 'nextCursor': 'earlier-page',
        'items': [
          for (var i = earlier ? 11 : 27; i >= (earlier ? 1 : 12); i--)
            _item(i),
        ],
      });
    }
    if (path.endsWith('/execution-items/step-27')) {
      return _json({
        'item': _item(27),
        'input': '{"command":"python fixture.py"}',
        'output': '{"exitCode":0,"stdout":"合成图表输出"}',
      });
    }
    if (path.endsWith('/proposals/question')) {
      return _json({
        'proposal': proposal,
        'userInput': {
          'title': '选择范围',
          'questions': [
            {
              'id': 'scope',
              'prompt': '整理哪些资料？',
              'selectionMode': 'single',
              'required': true,
              'options': [
                {'id': 'recent', 'label': '近期材料'},
              ],
            },
          ],
        },
      });
    }
    if (path.endsWith('/proposals/question/respond')) {
      decisions++;
      proposal['status'] = 'applied';
      proposal['receipt'] = {'action': 'user_input'};
      _update('task', {
        'status': 'blocked',
        'blocker': 'model_execution_failed',
        'canResume': true,
        'proposals': [proposal],
        'deliveries': [],
      });
      return _json(proposal);
    }
    if (options.method == 'POST' && path.endsWith('/messages')) {
      final data = options.data is Map
          ? options.data as Map
          : jsonDecode(
              utf8.decode(<int>[
                await for (final chunk in requestStream!) ...chunk,
              ]),
            ) as Map;
      if (data['action'] == 'auto') {
        submissions.add(Map<String, dynamic>.from(data));
        final followup = {
          'id': 'followup',
          'conversationId': 'conversation',
          'goal': data['content'],
          'goalRevision': 1,
          'status': 'running',
        };
        _followup = followup;
        return _json({'resolution': 'task_created', 'task': followup});
      }
      if (data['action'] != 'resume') return _json(null, statusCode: 400);
      resumeTarget = data['targetTaskId'] as String?;
      resumeRevision = data['expectedGoalRevision'] as int?;
      resumes++;
      _update('task', {
        'status': 'running',
        'blocker': null,
        'canResume': false,
      });
      return _json({
        'tasks': [task],
      });
    }
    if (path.endsWith('/model-profiles') || path.endsWith('/model-providers')) {
      return _json({'revision': 1, 'items': []});
    }
    return _json([]);
  }

  @override
  void close({bool force = false}) {}
}
