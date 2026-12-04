import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:ui' as ui;
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:dontskb_client/app/dontskb_app.dart';
import 'package:dontskb_client/data/session.dart';
import 'package:dontskb_client/features/agent/agent_screen.dart';
import 'package:dontskb_client/features/agent/agent_ui_kit.dart';
import 'package:dontskb_client/features/agent/agent_user_input_card.dart';
import 'package:dontskb_client/ui/core/kb_loading.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart' show RenderRepaintBoundary;
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:shadcn_ui/shadcn_ui.dart' show ShadButton;

import '../test/support/agent_chart_delivery.dart';
import 'support/memory_session_store.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('Native loading stays local during rename and a running read', (
    tester,
  ) async {
    final api = _ProgressApi(singleRead: true);
    final frame = GlobalKey();
    await _openAgent(tester, api, frame: frame);
    final toggle = find.byKey(const ValueKey('agent-execution-toggle'));
    await Scrollable.ensureVisible(tester.element(toggle), alignment: .4);
    await _renderUpdates(tester);
    await tester.tap(toggle.hitTestable());
    await _renderUpdates(tester);
    final trace = find.byKey(const ValueKey('agent-tool-trigger-step-1'));
    Finder ringIn(Finder parent) =>
        find.descendant(of: parent, matching: find.byType(KbSpinner));
    expect(trace, findsNothing);
    expect(ringIn(toggle), findsOneWidget);
    await _captureWait(tester, frame, toggle, 'read');
    expect(trace, findsNothing);

    final rename = find.byTooltip('重命名对话');
    await tester.tap(rename.hitTestable());
    await _renderUpdates(tester);
    final input = find.byKey(const ValueKey('agent-conversation-title-input'));
    const title = '春季读书会';
    await tester.enterText(input, title);
    final dialog = find.byType(AlertDialog);
    final save = find
        .descendant(of: dialog, matching: find.byType(ShadButton))
        .last;
    final initialSize = tester.getSize(save);
    await tester.tap(save);
    await _renderUpdates(tester);
    expect(ringIn(save), findsOneWidget);
    expect(tester.getSize(save), initialSize);
    expect(tester.widget<ShadButton>(save).onPressed, isNull);
    await _captureWait(tester, frame, dialog, 'rename');
    api.renameResponse.complete(false);
    await _renderUpdates(tester);
    expect(find.text('保存标题失败，请重试。'), findsOneWidget);
    expect(tester.widget<TextField>(input).controller!.text, title);
    expect(ringIn(save), findsNothing);
    api.renameResponse = Completer<bool>();
    await tester.tap(save);
    await _renderUpdates(tester);
    expect(ringIn(save), findsOneWidget);
    api.renameResponse.complete(true);
    await _renderUpdates(tester);
    expect(dialog, findsNothing);
    expect(find.text(title), findsWidgets);

    api.pauseForModel('model_output_limit');
    await _renderUpdates(tester);
    expect(ringIn(toggle), findsNothing);
    expect(trace, findsNothing);
    expect(find.text('继续'), findsWidgets);

    final schedules = find.text('定时任务').hitTestable();
    if (schedules.evaluate().isEmpty) {
      await tester.tap(find.byKey(const ValueKey('mobile-nav-agent')));
      await _renderUpdates(tester);
    }
    api.schedulesGate = Completer<void>();
    await tester.tap(schedules.first);
    await _renderUpdates(tester);
    final scheduleWait = find.byWidgetPredicate(
      (widget) => widget is KbSpinner && widget.label == '正在读取定时计划',
    );
    expect(scheduleWait, findsOneWidget);
    expect(find.text('暂无定时计划'), findsNothing);
    await _captureWait(tester, frame, find.byKey(frame), 'schedules');
    api.schedulesGate!.complete();
    await _renderUpdates(tester);
    expect(scheduleWait, findsNothing);
    expect(find.text('暂无定时计划'), findsOneWidget);
    await tester.pumpWidget(const SizedBox.shrink());
  });
  testWidgets(
    'Native Agent presents the delivered article before its ten task files',
    (tester) async {
      final api = _ProgressApi(chartDelivery: true);
      final frame = GlobalKey();
      tester.platformDispatcher.platformBrightnessTestValue =
          ui.Brightness.dark;
      addTearDown(tester.platformDispatcher.clearPlatformBrightnessTestValue);
      await _openAgent(tester, api, frame: frame);
      final article = find.text('理解索引结构');
      final files = find.text('任务文件（10）');
      expect(article, findsOneWidget);
      expect(find.text('本次写入'), findsNothing);
      expect(find.text('fig1.png'), findsNothing);
      expect(find.text('5 PNG · 5 HTML'), findsOneWidget);
      await tester.ensureVisible(files);
      await _renderUpdates(tester);
      Future<void> capture(String state) async {
        if (!const bool.fromEnvironment('DONTS_ARTIFACT_CAPTURE')) return;
        const dir = String.fromEnvironment('DONTS_CAPTURE_DIR');
        final path =
            '${dir.isEmpty ? Directory.systemTemp.path : dir}/${Platform.operatingSystem}-delivery-$state.png';
        await tester.runAsync(() async {
          final boundary =
              frame.currentContext!.findRenderObject()!
                  as RenderRepaintBoundary;
          final image = await boundary.toImage(pixelRatio: 2);
          try {
            final data = await image.toByteData(format: ui.ImageByteFormat.png);
            await File(path).writeAsBytes(data!.buffer.asUint8List());
          } finally {
            image.dispose();
          }
        });
      }

      await capture('collapsed');
      await tester.tap(files.hitTestable());
      await _renderUpdates(tester);
      expect(find.text('fig1.png'), findsOneWidget);
      expect(find.text('fig5.html'), findsOneWidget);
      expect(find.text('草稿'), findsNothing);
      await Scrollable.ensureVisible(tester.element(files), alignment: .15);
      await _renderUpdates(tester);
      await capture('expanded');
      await tester.pumpWidget(const SizedBox.shrink());
    },
  );
  testWidgets(
    'Native Agent renders three compact tools and the expanded failure',
    (tester) async {
      final api = _ProgressApi(showcase: true);
      final frame = GlobalKey();
      tester.platformDispatcher.platformBrightnessTestValue =
          ui.Brightness.dark;
      addTearDown(tester.platformDispatcher.clearPlatformBrightnessTestValue);
      await _openAgent(tester, api, frame: frame);
      final first = find.byKey(const ValueKey('agent-tool-trigger-step-1'));
      final second = find.byKey(const ValueKey('agent-tool-trigger-step-2'));
      final third = find.byKey(const ValueKey('agent-tool-trigger-step-3'));
      await Scrollable.ensureVisible(tester.element(first), alignment: .12);
      await _renderUpdates(tester);
      expect(tester.getSize(first).height, 44);
      expect(tester.getTopLeft(second).dy - tester.getTopLeft(first).dy, 54);
      expect(tester.getTopLeft(third).dy - tester.getTopLeft(second).dy, 54);
      expect(find.text('1.2s'), findsOneWidget);
      expect(find.text('4.8s'), findsOneWidget);
      expect(find.text('参数'), findsOneWidget);
      expect(find.text('错误'), findsOneWidget);
      expect(find.text(_ProgressApi.buildError), findsOneWidget);
      if (const bool.fromEnvironment('DONTS_EXECUTION_CAPTURE')) {
        final dir = const String.fromEnvironment('DONTS_CAPTURE_DIR');
        final prefix =
            '${dir.isEmpty ? Directory.systemTemp.path : dir}/${Platform.operatingSystem}-inline-tools';
        await tester.runAsync(() async {
          final boundary =
              frame.currentContext!.findRenderObject()!
                  as RenderRepaintBoundary;
          final rect = tester.getRect(
            find.byKey(const ValueKey('agent-execution-item-step-3')),
          );
          final firstRect = tester.getRect(first);
          final image = await boundary.toImage(pixelRatio: 2);
          try {
            final bytes = await image.toByteData(
              format: ui.ImageByteFormat.png,
            );
            await File('$prefix.png').writeAsBytes(bytes!.buffer.asUint8List());
            await File('$prefix.json').writeAsString(
              jsonEncode({
                'scale': 2,
                'left': firstRect.left - 1,
                'top': firstRect.top - 1,
                'width': firstRect.width + 2,
                'height': rect.bottom - 8 - firstRect.top + 1,
              }),
            );
          } finally {
            image.dispose();
          }
        });
      }
      await tester.tap(third);
      await _renderUpdates(tester);
      expect(find.text(_ProgressApi.buildError), findsNothing);
      await tester.pumpWidget(const SizedBox.shrink());
    },
  );

  testWidgets(
    'Native Agent shows ordered inline steps, paged history and tool details',
    (tester) async {
      final api = _ProgressApi();
      await _openAgent(tester, api);
      final toggle = find.byKey(const ValueKey('agent-execution-toggle'));
      final earlier = find.text('查看更早步骤');
      Future<void> press(Finder target) async {
        await tester.ensureVisible(target);
        await _renderUpdates(tester);
        await tester.tap(target.hitTestable());
        await _renderUpdates(tester);
      }

      expect(api.historyReads, 1);
      expect(find.textContaining('provide_final_answer'), findsNothing);
      expect(
        find.byKey(const ValueKey('agent-tool-trigger-step-26')),
        findsOneWidget,
      );
      expect(find.text(r'$ python fixture.py'), findsNothing);
      await press(earlier);
      expect(find.text('正在读取…'), findsOneWidget);
      api.failEarlier.complete();
      await _renderUpdates(tester);
      final first = find.byKey(const ValueKey('agent-tool-trigger-step-12'));
      final retry = find.text('重试读取步骤');
      await tester.ensureVisible(retry);
      await _renderUpdates(tester);
      final firstY = tester.getTopLeft(first).dy;
      await tester.tap(retry);
      await _renderUpdates(tester);
      expect(tester.getTopLeft(first).dy, closeTo(firstY, 1));
      expect(earlier, findsNothing);
      double previous = double.negativeInfinity;
      for (var i = 1; i <= 27; i++) {
        final row = find.byKey(ValueKey('agent-execution-item-step-$i'));
        final y = tester.getTopLeft(row).dy;
        expect(y, greaterThan(previous));
        previous = y;
      }
      await press(toggle);
      expect(find.text('execute'), findsNothing);
      await press(toggle);
      api.finish();
      await _renderUpdates(tester);
      expect(find.text('已生成回答 · 8 分 35 秒'), findsOneWidget);
      final command = find.text('execute');
      await press(command);
      await press(find.text('结构化详情'));
      expect(find.text('python fixture.py'), findsOneWidget);
      expect(find.text('退出码 0'), findsOneWidget);
      expect(find.text('合成图表输出'), findsOneWidget);
      expect(find.byType(Dialog), findsNothing);
      await press(command);
      final sources = find.byKey(const ValueKey('agent-sources-toggle'));
      await press(sources);
      expect(find.text('第 1 份访谈笔记及其参考文献和访谈纪要'), findsOneWidget);
      await tester.pumpWidget(const SizedBox.shrink());
    },
  );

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
    ('model_request_timeout', '等待模型响应超时，任务已暂停。'),
  ]) {
    testWidgets('Native Agent answers a new question before resuming $reason', (
      tester,
    ) async {
      final api = _ProgressApi();
      await _openAgent(tester, api);
      api.pauseForModel(
        reason,
        editProgress: reason == 'model_request_timeout'
            ? {
                'savedSegments': 2,
                'lastSavedLabel': '工作原理',
                'lastSavedRevision': 8,
                'nextSegmentLabel': '异常恢复',
              }
            : null,
      );
      await _renderUpdates(tester);
      final limit = find.textContaining(message);
      expect(limit, findsOneWidget);
      expect(find.text(reason), findsNothing);
      if (reason == 'model_request_timeout') {
        expect(
          find.textContaining('已保存 2 段，最近保存「工作原理」（版本 8）。下一段是「异常恢复」。'),
          findsOneWidget,
        );
      }
      if (reason == 'model_output_limit' || reason == 'model_request_timeout') {
        final tool = find.byKey(const ValueKey('agent-tool-trigger-step-27'));
        expect(tool, findsNothing);
        final toggle = find.byKey(const ValueKey('agent-execution-toggle'));
        await tester.ensureVisible(toggle);
        await tester.tap(toggle);
        await _renderUpdates(tester);
        expect(tool, findsOneWidget);
        await tester.tap(toggle);
        await _renderUpdates(tester);
        expect(tool, findsNothing);
      }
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
      final stream = find.byKey(const ValueKey('agent-message-stream'));
      final scrollable = find.descendant(
        of: stream,
        matching: find.byType(Scrollable),
      );
      await tester.scrollUntilVisible(
        followupAnswer,
        140,
        scrollable: scrollable,
      );
      expect(followupAnswer, findsOneWidget);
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

// Export frames from this test window only when collecting visual evidence.
Future<void> _captureWait(
  WidgetTester tester,
  GlobalKey frame,
  Finder target,
  String scene,
) async {
  if (!const bool.fromEnvironment('DONTS_LOADING_CAPTURE')) return;
  const output = String.fromEnvironment('DONTS_CAPTURE_DIR');
  final dir = Directory(
    '${output.isEmpty ? Directory.systemTemp.path : output}/loading-frames',
  );
  final boundary =
      frame.currentContext!.findRenderObject()! as RenderRepaintBoundary;
  final targetRect = tester.getRect(target);
  final crop = targetRect
      .inflate(24)
      .shift(-boundary.localToGlobal(Offset.zero))
      .intersect(Offset.zero & boundary.size);
  for (var i = 0; i < 14; i++) {
    await tester.pump(const Duration(milliseconds: 80));
    await tester.runAsync(() async {
      final image = await boundary.toImage();
      final recorder = ui.PictureRecorder();
      final canvas = Canvas(recorder);
      canvas.drawImageRect(image, crop, Offset.zero & crop.size, Paint());
      final picture = recorder.endRecording();
      final region = await picture.toImage(
        crop.width.ceil(),
        crop.height.ceil(),
      );
      try {
        final data = (await region.toByteData(format: ui.ImageByteFormat.png))!;
        await dir.create(recursive: true);
        await File(
          '${dir.path}/${Platform.operatingSystem}-$scene-${i.toString().padLeft(2, '0')}.png',
        ).writeAsBytes(
          data.buffer.asUint8List(data.offsetInBytes, data.lengthInBytes),
        );
      } finally {
        region.dispose();
        picture.dispose();
        image.dispose();
      }
    });
  }
}

Future<void> _openAgent(
  WidgetTester tester,
  _ProgressApi api, {
  GlobalKey? frame,
}) async {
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
  await tester.pumpWidget(
    RepaintBoundary(
      key: frame,
      child: DontsKbApp(session: session),
    ),
  );
  await _renderUpdates(tester);
  await tester.tap(
    find.byKey(ValueKey(Platform.isAndroid ? 'mobile-nav-agent' : 'nav-agent')),
  );
  await _renderUpdates(tester);
  expect(find.byType(AgentScreen), findsOneWidget);
  final conversation = find.widgetWithText(ListTile, '图表讨论');
  if (conversation.evaluate().isEmpty) {
    await tester.tap(find.byTooltip('会话历史'));
    await _renderUpdates(tester);
  }
  await tester.tap(conversation);
  await _renderUpdates(tester);
}

// The live progress indicator keeps scheduling frames while the task runs.
Future<void> _renderUpdates(WidgetTester tester) async {
  for (var frame = 0; frame < 12; frame++) {
    await tester.pump(const Duration(milliseconds: 40));
  }
}

class _ProgressApi implements HttpClientAdapter {
  _ProgressApi({
    this.showcase = false,
    this.chartDelivery = false,
    this.singleRead = false,
  }) {
    if (singleRead) {
      task.addAll({'toolCalls': 1, 'currentAction': 'read_document'});
    }
    if (chartDelivery) {
      task
        ..clear()
        ..addAll(chartDeliveryTask('charts'))
        ..['conversationId'] = 'conversation';
    }
    if (showcase) {
      task.addAll({
        'toolCalls': 3,
        'goal': '检查构建并发布预览',
        'currentAction': 'sql.query',
      });
    }
  }
  final bool showcase, chartDelivery, singleRead;
  static const buildError =
      'Error: build failed: Type error in src/routes/index.tsx:42';

  Timer? _heartbeat;
  late final StreamController<Uint8List> events =
      StreamController<Uint8List>.broadcast(
        onListen: () {
          _heartbeat = Timer.periodic(const Duration(seconds: 5), (_) {
            events.add(
              Uint8List.fromList(utf8.encode('event: heartbeat\ndata: {}\n\n')),
            );
          });
        },
        onCancel: () => _heartbeat?.cancel(),
      );
  final failEarlier = Completer<void>();
  var renameResponse = Completer<bool>();
  Completer<void>? schedulesGate;
  var conversationTitle = '图表讨论';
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

  void pauseForModel(String reason, {Map<String, dynamic>? editProgress}) {
    _update('task', {
      'status': 'blocked',
      'blocker': reason,
      'editProgress': ?editProgress,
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
    if (path.endsWith('/agent/schedules') && schedulesGate != null) {
      await schedulesGate!.future;
      return _json({'items': [], 'total': 0});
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
      'title': conversationTitle,
      'updatedAt': DateTime.now().toUtc().toIso8601String(),
    };
    if (path.endsWith('/title') && options.method == 'PUT') {
      if (!await renameResponse.future) return _json(null, statusCode: 503);
      conversationTitle = (options.data as Map)['title'] as String;
      return _json({...conversation, 'title': conversationTitle});
    }
    if (path.endsWith('/conversations')) return _json([conversation]);
    if (path.endsWith('/snapshot')) {
      return _json({
        'conversation': conversation,
        'tasks': [task, ?_followup],
        if (chartDelivery)
          'references': [
            {'ref': deliveryArticleRef, 'title': '理解索引结构'},
          ],
        'sequence': _sequence,
      });
    }
    if (showcase) {
      final calls = [
        {..._item(1), 'name': 'web_search', 'durationMillis': 1200},
        {..._item(2), 'name': 'sql.query', 'status': 'running'},
        {
          ..._item(3),
          'name': 'deploy',
          'status': 'failed',
          'durationMillis': 4800,
          'outputPreview': buildError,
        },
      ];
      if (path.endsWith('/execution-items')) {
        return _json({'items': calls.reversed.toList()});
      }
      if (path.endsWith('/execution-items/step-3')) {
        return _json({
          'item': calls.last,
          'input': '{"env":"production"}',
          'output': buildError,
        });
      }
    }
    if (path.endsWith('/execution-items')) {
      if (chartDelivery) return _json({'items': []});
      if (singleRead) {
        return _json({
          'items': [
            {..._item(1), 'name': 'read_document', 'status': 'running'},
          ],
        });
      }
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
