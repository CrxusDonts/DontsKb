import 'dart:convert';
import 'dart:io';

import 'package:dontskb_client/app/dontskb_app.dart';
import 'package:dontskb_client/data/session.dart';
import 'package:dontskb_client/features/captures/capture_repository.dart';
import 'package:dontskb_client/features/captures/capture_widgets.dart';
import 'package:dontskb_client/features/captures/captures_screen.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';

import 'support/memory_session_store.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  const configPath = String.fromEnvironment('DONTS_TEST_CONFIG');

  testWidgets('refreshes filtered random captures through the macOS inbox', (
    tester,
  ) async {
    late final SessionController session;
    late final CaptureRepository captures;
    late final String firstId, secondId;
    await tester.runAsync(() async {
      final config = jsonDecode(await File(configPath).readAsString()) as Map;
      final origin = Uri.parse(config['origin'] as String);
      expect(origin.scheme, 'http');
      expect(origin.host, '127.0.0.1');
      session = SessionController(origin: origin, store: MemorySessionStore());
      await session.signIn(
        config['username'] as String,
        config['password'] as String,
      );
      expect(session.account, isNotNull, reason: session.error);
      captures = CaptureRepository(
        request: (method, path, {data, query}) => switch (method) {
          'POST' => session.api.post(path, data: data, query: query),
          'GET' => session.api.get(path, query: query),
          _ => throw UnsupportedError(method),
        },
      );
      final first = await captures.create(rawText: '验收漫步第一张', tags: ['原生侧栏标签']);
      firstId = first['id'] as String;
      await captures.mutate('POST', firstId, '/entries', {'body': '较早的验收追记'});
      await captures.mutate('POST', firstId, '/entries', {'body': '最新的验收追记'});
      final second = await captures.create(rawText: '其他收集内容');
      secondId = second['id'] as String;
    });

    await tester.pumpWidget(DontsKbApp(session: session));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('nav-captures')));
    await _wait(tester, find.text('其他收集内容'));
    await _wait(tester, find.text('最新的验收追记'));
    expect(find.text('较早的验收追记'), findsNothing);
    final inbox = find.byKey(const ValueKey('capture-list'));
    final initialWidth = tester.getSize(inbox).width;
    Finder reader(String id) =>
        find.byKey(ValueKey('capture-detail-scroll-$id'));
    await tester.tap(find.text('其他收集内容'));
    await _wait(tester, reader(secondId));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('下一张卡片 (J)'));
    await _wait(tester, reader(firstId));
    expect(reader(secondId), findsNothing);
    await tester.tap(find.byTooltip('关闭详情'));
    await _waitUntil(tester, () => reader(firstId).evaluate().isEmpty);
    expect(tester.getSize(inbox).width, initialWidth);
    final allView = find.byKey(const ValueKey('capture-filter-view-all'));
    await _wait(tester, find.descendant(of: allView, matching: find.text('2')));
    await tester.runAsync(() async {
      expect(await captures.listTags(), contains((name: '原生侧栏标签', count: 1)));
    });
    final sidebarScroll = find.descendant(
      of: find.byKey(const PageStorageKey('capture-sidebar-scroll')),
      matching: find.byType(Scrollable),
    );
    final sidebarTag = find.byKey(const ValueKey('capture-filter-tag-原生侧栏标签'));
    await tester.scrollUntilVisible(sidebarTag, 100, scrollable: sidebarScroll);
    expect(
      find.descendant(of: sidebarTag, matching: find.text('1')),
      findsOneWidget,
    );
    await tester.ensureVisible(sidebarTag);
    await tester.tap(sidebarTag);
    final unrelated = find.text('其他收集内容');
    Future<void> waitForFilteredCard() async {
      await _waitUntil(tester, () => unrelated.evaluate().isEmpty);
      await _wait(tester, find.text('验收漫步第一张'));
    }

    await waitForFilteredCard();
    final clearTag = find.byTooltip('清除标签筛选');
    await tester.ensureVisible(clearTag);
    await tester.tap(clearTag);
    await _wait(tester, unrelated);
    final screen = find.byType(CapturesScreen);
    final search = find.descendant(
      of: screen,
      matching: find.byWidgetPredicate(
        (widget) => widget is TextField && widget.decoration?.labelText == '搜索',
      ),
    );
    await _wait(tester, search.hitTestable());
    await tester.enterText(search, '验收漫步');
    await waitForFilteredCard();
    await tester.tap(find.byTooltip('清空搜索'));
    await _wait(tester, unrelated);
    await tester.enterText(search, '验收漫步');
    await waitForFilteredCard();
    final randomView = find.byKey(const ValueKey('capture-filter-view-random'));
    await Scrollable.ensureVisible(tester.element(randomView), alignment: .5);
    await tester.pumpAndSettle();
    await _wait(tester, randomView.hitTestable());
    await tester.tap(randomView.hitTestable());
    final reroll = find.byWidgetPredicate(
      (widget) =>
          widget is CaptureEditorialButton &&
          widget.label == '换一批' &&
          widget.onPressed != null,
    );
    await _wait(tester, reroll.hitTestable());
    await _wait(tester, find.text('验收漫步第一张'));
    expect(find.text('其他收集内容'), findsNothing);
    expect(find.text('加载更多'), findsNothing);

    await tester.runAsync(() => captures.create(rawText: '验收漫步第二张'));
    expect(find.text('验收漫步第二张'), findsNothing);
    await tester.tap(reroll);
    await _wait(tester, find.text('验收漫步第二张'));
    expect(find.text('验收漫步第一张'), findsOneWidget);
    expect(find.text('其他收集内容'), findsNothing);

    const body = '  验收漫步表单正文 #新增侧栏标签  ';
    const title = '原生展开收集验收';
    const entry = '同一请求提交的首条追记';
    final quick = find.descendant(
      of: screen,
      matching: find.byWidgetPredicate(
        (widget) =>
            widget is TextField &&
            widget.decoration?.hintText == '粘贴链接、留下摘录，或写下一个念头…',
      ),
    );
    await tester.enterText(quick, body);
    await tester.tap(find.byTooltip('标题、追记与图片'));
    final dialog = find.byType(AlertDialog);
    await _wait(tester, dialog);
    Future<void> enter(String label, String value) async {
      final field = find.descendant(
        of: dialog,
        matching: find.byWidgetPredicate(
          (widget) =>
              widget is TextField && widget.decoration?.labelText == label,
        ),
      );
      await tester.ensureVisible(field);
      await tester.enterText(field, value);
    }

    await enter('自定义标题', title);
    await enter('首条追记', entry);
    await tester.tap(find.descendant(of: dialog, matching: find.text('保存')));
    await _wait(tester, find.byTooltip('复制 Markdown'));
    await _wait(tester, find.descendant(of: allView, matching: find.text('4')));
    await tester.scrollUntilVisible(
      find.byKey(const ValueKey('capture-filter-tag-新增侧栏标签')),
      100,
      scrollable: sidebarScroll,
    );
    await tester.runAsync(() async {
      final page = await captures.list({'q': title});
      final card = (page['items'] as List).single as Map;
      expect(card['title'], title);
      expect(card['rawText'], body);
      expect(card['entryCount'], 1);
      expect(card['latestEntry']['body'], entry);
      final detail = await captures.get(card['id'] as String);
      expect((detail['entries'] as List).single['body'], entry);
    });
  });
}

Future<void> _wait(WidgetTester tester, Finder target) async {
  await _waitUntil(tester, () => target.evaluate().isNotEmpty);
  expect(target, findsOneWidget);
}

Future<void> _waitUntil(WidgetTester tester, bool Function() condition) async {
  final deadline = DateTime.now().add(const Duration(seconds: 10));
  while (!condition() && DateTime.now().isBefore(deadline)) {
    await tester.pump(const Duration(milliseconds: 100));
  }
  expect(condition(), isTrue);
}
