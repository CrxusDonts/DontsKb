import 'dart:convert';
import 'dart:io';

import 'package:dontskb_client/app/dontskb_app.dart';
import 'package:dontskb_client/data/session.dart';
import 'package:dontskb_client/features/agent/agent_protocol.dart';
import 'package:dontskb_client/features/agent/agent_screen.dart';
import 'package:dontskb_client/features/agent/agent_ui_kit.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:uuid/uuid.dart';

import 'support/memory_session_store.dart';

const _agent = '/api/v1/agent';
const _uuid = Uuid();
const _firstGoal = '原生验收：任务引导';
const _secondGoal = '排队原目标：保留同一个任务';
const _editedGoal = '排队新目标：按章节列清单';
const _instruction = '只给出一句总结';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  const configPath = String.fromEnvironment('DONTS_TEST_CONFIG');
  FlutterSecureStorage.setMockInitialValues({});

  testWidgets('macOS queue actions and one-shot supplement', (tester) async {
    late final SessionController session;
    late final Uri modelOrigin;
    late final String conversationId, firstId, secondId, removedId, remainingId;
    late final String conversationTitle;
    Future<List<Map<String, dynamic>>> readTasks() async => agentList(
      agentMap(
        await session.api.get('$_agent/conversations/$conversationId/snapshot'),
      )['tasks'],
    );
    await tester.runAsync(() async {
      final config = agentMap(
        jsonDecode(await File(configPath).readAsString()),
      );
      final origin = Uri.parse(config['origin'] as String);
      expect(origin.scheme, 'http');
      expect(origin.host, '127.0.0.1');
      modelOrigin = Uri.parse(config['modelOrigin'] as String);
      session = SessionController(origin: origin, store: MemorySessionStore());
      await session.signIn(
        config['username'] as String,
        config['password'] as String,
      );
      expect(session.account, isNotNull, reason: session.error);
      final provider = agentMap(
        await session.api.post(
          '/api/v1/agent/model-providers',
          data: {
            'operationId': _uuid.v4(),
            'baseRevision': 0,
            'name': '隔离模型服务',
            'baseUrl': modelOrigin.toString(),
            'apiKey': 'synthetic-contract-only',
            'apiStyle': 'responses',
            'useProxy': false,
          },
        ),
      );
      final profile = agentMap(
        await session.api.post(
          '$_agent/model-profiles',
          data: {
            'operationId': _uuid.v4(),
            'baseRevision': 0,
            'name': '隔离任务更新模型',
            'providerId': provider['id'],
            'modelName': 'contract-only',
            'enabled': true,
          },
        ),
      );
      final catalog = agentMap(await session.api.get('$_agent/model-profiles'));
      await session.api.put(
        '$_agent/model-profiles/default',
        data: {
          'operationId': _uuid.v4(),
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
      final conversation = agentMap(
        await session.api.post(
          '$_agent/conversations',
          data: {'operationId': _uuid.v4()},
        ),
      );
      conversationId = conversation['id'] as String;
      Future<Map<String, dynamic>> enqueue(String goal) async {
        final accepted = agentMap(
          await session.api.post(
            '$_agent/conversations/$conversationId/messages',
            data: {
              'operationId': _uuid.v4(),
              'action': 'new_task',
              'content': goal,
            },
          ),
        );
        return agentMap(accepted['task']);
      }

      firstId = (await enqueue(_firstGoal))['id'] as String;
      final deadline = DateTime.now().add(const Duration(seconds: 15));
      Map<String, dynamic> first;
      do {
        first = (await readTasks()).single;
        if (first['status'] == 'running') break;
        await Future<void>.delayed(const Duration(milliseconds: 150));
      } while (DateTime.now().isBefore(deadline));
      expect(first['status'], 'running');
      expect(first['goalRevision'], 1);

      final second = await enqueue(_secondGoal);
      expect(second['status'], 'queued');
      expect(second['goalRevision'], 1);
      secondId = second['id'] as String;
      removedId = (await enqueue('等待移除的任务'))['id'] as String;
      final list = agentList(await session.api.get('$_agent/conversations'));
      conversationTitle = list.single['title'] as String;
    });

    await tester.pumpWidget(DontsKbApp(session: session));
    final agent = find.byType(AgentScreen);
    final composer = find.descendant(
      of: agent,
      matching: find.byWidgetPredicate((widget) {
        if (widget is! TextField) return false;
        final hint = widget.decoration?.hintText ?? '';
        return hint.startsWith('向 Agent 提问');
      }),
    );

    await _tap(
      tester,
      find.byKey(
        ValueKey(Platform.isAndroid ? 'mobile-nav-agent' : 'nav-agent'),
      ),
    );
    await _tap(tester, find.widgetWithText(ListTile, conversationTitle));
    await _wait(
      tester,
      () =>
          composer.evaluate().length == 1 &&
          find.byKey(ValueKey('agent-queue-$secondId')).evaluate().isNotEmpty,
      '所选会话已载入原有队列与输入框',
    );
    const independentGoal = '保留独立执行的任务';
    await tester.enterText(composer, independentGoal);
    await _tap(tester, find.byTooltip('排队发送'));
    await _wait(
      tester,
      () => find.text('待执行 · 3').evaluate().isNotEmpty,
      '普通发送生成独立的排队任务',
    );
    await tester.runAsync(() async {
      remainingId =
          (await readTasks()).singleWhere(
                (task) =>
                    task['goal'] == independentGoal &&
                    task['status'] == 'queued',
              )['id']
              as String;
    });
    if (Platform.isAndroid) {
      // The bottom navigation returns after the user dismisses the IME.
      await SystemChannels.textInput.invokeMethod<void>('TextInput.hide');
    }
    await _tap(
      tester,
      find.byKey(
        ValueKey(Platform.isAndroid ? 'mobile-nav-agent' : 'nav-agent'),
      ),
    );
    await _tap(tester, find.widgetWithText(ListTile, conversationTitle));
    final reopened = find.byKey(ValueKey('agent-queue-$remainingId'));
    await _wait(tester, () => reopened.evaluate().isNotEmpty, '重开仍是独立排队任务');
    expect(
      find.descendant(of: reopened, matching: find.text(independentGoal)),
      findsOneWidget,
    );
    expect(find.text(independentGoal), findsOneWidget);
    await tester.runAsync(() async {
      final current = (await readTasks()).singleWhere(
        (task) => task['id'] == firstId,
      );
      expect(current['goalRevision'], 1);
      expect(current['goal'], _firstGoal);
    });

    final queue = find.byKey(ValueKey('agent-queue-$secondId'));
    final edit = find.descendant(of: queue, matching: find.byTooltip('编辑目标'));
    await _tap(tester, edit);
    final queuedGoal = find.byKey(const ValueKey('agent-queued-goal'));
    await _wait(tester, () => queuedGoal.evaluate().isNotEmpty, '原目标已预填');
    expect(tester.widget<TextField>(queuedGoal).controller!.text, _secondGoal);
    await tester.enterText(queuedGoal, _editedGoal);
    await _tap(tester, find.widgetWithText(ShadButton, '保存'));
    await _wait(tester, () => queuedGoal.evaluate().isEmpty, '服务端确认排队目标修改');
    await tester.runAsync(() async {
      final tasks = await readTasks();
      final second = tasks.singleWhere((task) => task['id'] == secondId);
      expect(tasks, hasLength(4));
      expect(second['status'], 'queued');
      expect(second['goal'], _editedGoal);
      expect(second['goalRevision'], 2);
    });
    await _tap(tester, edit);
    await _wait(tester, () => queuedGoal.evaluate().isNotEmpty, '重新打开排队目标');
    expect(tester.widget<TextField>(queuedGoal).controller!.text, _editedGoal);
    await _tap(tester, find.text('关闭'));
    await _wait(tester, () => queuedGoal.evaluate().isEmpty, '返回任务会话');

    final removed = find.byKey(ValueKey('agent-queue-$removedId'));
    await _tap(
      tester,
      find.descendant(of: removed, matching: find.byTooltip('移出队列')),
    );
    await _wait(tester, () => removed.evaluate().isEmpty, '任务已移出队列');
    expect(find.text('等待移除的任务'), findsNothing);

    await _tap(
      tester,
      find.descendant(of: queue, matching: find.byTooltip('补充到当前任务')),
    );
    await _wait(tester, () => queue.evaluate().isEmpty, '排队任务已补充到当前任务');
    expect(find.text(_editedGoal), findsNothing);

    await tester.enterText(composer, _instruction);
    await _tap(tester, find.text('补充到当前任务'));
    await _wait(
      tester,
      () => tester.widget<TextField>(composer).controller!.text.isEmpty,
      '补充草稿已提交',
    );
    await tester.runAsync(() async {
      final receiptDeadline = DateTime.now().add(const Duration(seconds: 15));
      Map<String, dynamic> first;
      do {
        first = (await readTasks()).singleWhere(
          (task) => task['id'] == firstId,
        );
        if (first['goalRevision'] == 3) break;
        await Future<void>.delayed(const Duration(milliseconds: 150));
      } while (DateTime.now().isBefore(receiptDeadline));
      expect(first['goalRevision'], 3);

      final client = HttpClient();
      try {
        final request = await client.getUrl(
          modelOrigin.replace(path: '/__test/task-update-release'),
        );
        final response = await request.close();
        await response.drain<void>();
        expect(response.statusCode, HttpStatus.noContent);
      } finally {
        client.close();
      }
    });

    await _measureStreaming(tester, composer);

    await tester.runAsync(() async {
      Map<String, dynamic> first;
      final completionDeadline = DateTime.now().add(
        const Duration(seconds: 15),
      );
      List<Map<String, dynamic>> tasks;
      Map<String, dynamic> remaining;
      do {
        tasks = await readTasks();
        first = tasks.singleWhere((task) => task['id'] == firstId);
        remaining = tasks.singleWhere((task) => task['id'] == remainingId);
        if (first['status'] == 'completed' &&
            remaining['status'] == 'completed') {
          break;
        }
        await Future<void>.delayed(const Duration(milliseconds: 150));
      } while (DateTime.now().isBefore(completionDeadline));
      expect(tasks, hasLength(4));
      expect(first['status'], 'completed');
      expect(remaining['status'], 'completed');
      expect(first['goal'], contains(_editedGoal));
      expect(first['goal'], endsWith('用户引导：$_instruction'));
      expect(first['goalRevision'], 3);
      expect(first['answer'], contains('已按新引导继续。'));
      final second = tasks.singleWhere((task) => task['id'] == secondId);
      final withdrawn = tasks.singleWhere((task) => task['id'] == removedId);
      expect(second['queueDisposition'], 'applied');
      expect(withdrawn['queueDisposition'], 'removed');
      expect(second['goal'], _editedGoal);
    });
    await _wait(
      tester,
      () =>
          find.byKey(ValueKey('agent-queue-$remainingId')).evaluate().isEmpty &&
          find.text(independentGoal).evaluate().isNotEmpty,
      '独立等待任务移回时间线',
    );
    await tester.pumpWidget(const SizedBox.shrink());
    session.dispose();
  });
}

Future<void> _measureStreaming(WidgetTester tester, Finder composer) async {
  final stream = find.byKey(const ValueKey('agent-message-stream'));
  final live = find.byWidgetPredicate(
    (widget) => widget is AgentMarkdownView && widget.isStreaming,
  );
  String text() => tester.widget<AgentMarkdownView>(live).data;
  await _wait(
    tester,
    () => live.evaluate().length == 1 && text().contains('验收段落 07'),
    '长回答正在持续分块输出',
  );
  final scroll = find
      .descendant(of: stream, matching: find.byType(Scrollable))
      .first;
  final position = tester.state<ScrollableState>(scroll).position;
  final composerTop = tester.getTopLeft(composer).dy;
  final answerBottoms = <double>[];
  var previous = text().length;
  var samples = 0;
  await _wait(tester, () {
    if (live.evaluate().length != 1) return false;
    expect(tester.getTopLeft(composer).dy, closeTo(composerTop, 1));
    expect(position.extentAfter, lessThanOrEqualTo(1));
    answerBottoms.add(tester.getBottomRight(live).dy);
    expect(answerBottoms.last, closeTo(answerBottoms.first, 1));
    final next = text().length;
    if (next > previous) samples++;
    previous = next;
    return samples >= 4;
  }, '贴底端连续记录 4 次流式增长');

  Future<void> wheel(double dy) => tester.sendEventToBinding(
    PointerScrollEvent(
      position: tester.getCenter(stream),
      scrollDelta: Offset(0, dy),
      kind: PointerDeviceKind.mouse,
    ),
  );
  await wheel(-24);
  expect(position.extentAfter, closeTo(24, 1));
  final lightlyScrolled = position.pixels;
  final lightScrollPositions = <double>[];
  var lightGrowth = 0;
  previous = text().length;
  await _wait(tester, () {
    if (live.evaluate().length != 1) return false;
    lightScrollPositions.add(position.pixels);
    expect(position.pixels, closeTo(lightlyScrolled, 1));
    final next = text().length;
    if (next > previous) lightGrowth++;
    previous = next;
    return lightGrowth >= 2;
  }, '离底 24 像素后继续输出，阅读位置保持不变');
  await _tap(tester, find.byKey(const ValueKey('agent-jump-to-latest')));
  await _wait(
    tester,
    () => position.extentAfter <= 1 && !position.isScrollingNotifier.value,
    '轻滚后主动返回最新',
  );

  final beforeReading = position.pixels;
  final readingDistance = position.viewportDimension * 0.55;
  await wheel(-readingDistance);
  expect(position.pixels, closeTo(beforeReading - readingDistance, 1));
  final readingOffset = position.pixels;
  final readingPositions = <double>[];
  samples = 0;
  var previousExtent = position.maxScrollExtent;
  await _wait(tester, () {
    expect(tester.getTopLeft(composer).dy, closeTo(composerTop, 1));
    readingPositions.add(position.pixels);
    expect(readingPositions.last, closeTo(readingOffset, 1));
    final nextExtent = position.maxScrollExtent;
    if (nextExtent > previousExtent + 1) samples++;
    previousExtent = nextExtent;
    return samples >= 3;
  }, '手动阅读时连续记录 3 次布局增长');
  await _tap(tester, find.byKey(const ValueKey('agent-jump-to-latest')));
  await _wait(tester, () => position.extentAfter <= 1, '返回最新消息');
  debugPrint(
    '流式定点验证（逻辑像素） 输入框 y=$composerTop，'
    '贴底尾项 y=$answerBottoms，轻滚后 offset=$lightScrollPositions，'
    '阅读 offset=$readingPositions',
  );
}

Future<void> _tap(WidgetTester tester, Finder finder) async {
  final label = finder.describeMatch(Plurality.one);
  await _wait(tester, () => finder.evaluate().isNotEmpty, label);
  await tester.ensureVisible(finder);
  final tappable = finder.hitTestable();
  await _wait(tester, () => tappable.evaluate().isNotEmpty, label);
  await tester.tap(tappable);
  await tester.pump();
}

Future<void> _wait(
  WidgetTester tester,
  bool Function() ready,
  String step,
) async {
  final deadline = DateTime.now().add(const Duration(seconds: 15));
  while (!ready() && DateTime.now().isBefore(deadline)) {
    await tester.pump(const Duration(milliseconds: 100));
  }
  if (ready()) return;
  final notice = tester
      .widgetList<Text>(
        find.descendant(
          of: find.byWidgetPredicate(
            (widget) =>
                widget is MaterialBanner ||
                widget is AlertDialog ||
                widget is ShadAlert ||
                widget is KbBanner,
          ),
          matching: find.byType(Text),
        ),
      )
      .map((text) => text.data)
      .nonNulls
      .join('；');
  fail(notice.isEmpty ? step : '$step。$notice');
}
