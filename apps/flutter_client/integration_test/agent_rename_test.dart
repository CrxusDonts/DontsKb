import 'dart:convert';
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:dontskb_client/app/dontskb_app.dart';
import 'package:dontskb_client/data/session.dart';
import 'package:dontskb_client/features/agent/agent_conversation_header.dart';
import 'package:dontskb_client/features/agent/agent_screen.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import 'support/memory_session_store.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  const configPath = String.fromEnvironment('DONTS_TEST_CONFIG');
  FlutterSecureStorage.setMockInitialValues({});

  testWidgets(
    'macOS Agent renames existing and new conversations on isolated Java',
    (tester) async {
      late final SessionController session;
      late final Directory exchange;
      final dio = Dio(BaseOptions(connectTimeout: const Duration(seconds: 12)));
      var rejectNextRename = false;
      var renameRequests = 0;
      var createRequests = 0;
      dio.interceptors.add(
        InterceptorsWrapper(
          onRequest: (options, handler) {
            final path = options.uri.path;
            if (options.method == 'POST' &&
                path == '/api/v1/agent/conversations') {
              createRequests++;
            }
            if (options.method == 'PUT' && path.endsWith('/title')) {
              renameRequests++;
              if (rejectNextRename) {
                rejectNextRename = false;
                handler.reject(
                  DioException(
                    requestOptions: options,
                    type: DioExceptionType.connectionError,
                  ),
                );
                return;
              }
            }
            handler.next(options);
          },
        ),
      );
      await tester.runAsync(() async {
        final config = jsonDecode(
          await File(configPath).readAsString(),
        ) as Map<String, dynamic>;
        final origin = Uri.parse(config['origin'] as String);
        expect(origin.scheme, 'http');
        expect(origin.host, '127.0.0.1');
        exchange = Directory(config['exchange'] as String);
        session = SessionController(
          origin: origin,
          store: MemorySessionStore(),
          dio: dio,
        );
        await session.signIn(
          config['username'] as String,
          config['password'] as String,
        );
        expect(session.account, isNotNull);
      });
      addTearDown(() {
        session.dispose();
        dio.close(force: true);
      });
      final webResult = await tester.runAsync(() async {
        final handoff = File('${exchange.path}/web-renamed.json');
        final deadline = DateTime.now().add(const Duration(seconds: 90));
        while (!await handoff.exists() && DateTime.now().isBefore(deadline)) {
          await Future<void>.delayed(const Duration(milliseconds: 200));
        }
        expect(await handoff.exists(), isTrue, reason: 'Web 改名交接文件已写入');
        return jsonDecode(await handoff.readAsString()) as Map<String, dynamic>;
      });
      final id = webResult!['id'] as String;
      final webTitle = webResult['title'] as String;
      expect(webTitle, 'Web 整理的读书会 📝');

      await tester.pumpWidget(DontsKbApp(session: session));
      await _tap(tester, find.text('Agent').first);
      await _openConversation(tester, webTitle);
      await _tap(tester, _rename);
      expect(tester.widget<TextField>(_input).controller!.text, webTitle);
      await tester.enterText(_input, '取消后应丢弃');
      await _tap(tester, find.text('取消'));
      await _wait(tester, () => _input.evaluate().isEmpty, '取消改名');
      expect(_heading(webTitle), findsOneWidget);

      await _tap(tester, _rename);
      await tester.enterText(_input, '   ');
      await tester.pump();
      expect(tester.widget<ShadButton>(_saveButton).onPressed, isNull);
      await tester.enterText(_input, '📚' * 81);
      await tester.pump();
      expect(tester.widget<ShadButton>(_saveButton).onPressed, isNull);
      await tester.enterText(_input, '📚' * 80);
      await tester.pump();
      expect(tester.widget<ShadButton>(_saveButton).onPressed, isNotNull);
      expect(renameRequests, 0);

      const nativeTitle = 'macOS 定稿的读书会 📚';
      final paddedTitle = '  $nativeTitle  ';
      await tester.enterText(_input, paddedTitle);
      rejectNextRename = true;
      await _tap(tester, _saveButton);
      await _wait(
        tester,
        () => find.text('保存标题失败，请重试。').evaluate().isNotEmpty,
        '保存错误可见',
      );
      expect(tester.widget<TextField>(_input).controller!.text, paddedTitle);
      expect(_heading(webTitle), findsOneWidget);
      await _tap(tester, _saveButton);
      await _wait(tester, () => _input.evaluate().isEmpty, '重试成功后关闭弹窗');
      expect(_heading(nativeTitle), findsOneWidget);
      expect(renameRequests, 2);
      final search = _fieldWithHint('搜索会话');
      expect(find.text('没有匹配的会话'), findsOneWidget);
      await tester.enterText(search, nativeTitle);
      await _wait(
        tester,
        () => _label(nativeTitle).evaluate().length >= 2,
        '搜索和列表同步显示新标题',
      );

      await _tap(tester, find.text('收集箱').first);
      await _wait(
        tester,
        () => find.byType(AgentScreen).evaluate().isEmpty,
        '离开 Agent',
      );
      await _tap(tester, find.text('Agent').first);
      await _openConversation(tester, nativeTitle);
      await tester.runAsync(() async {
        final result = File('${exchange.path}/native-renamed.json');
        final temporary = File('${result.path}.tmp');
        await temporary.writeAsString(
          jsonEncode({'id': id, 'title': nativeTitle}),
        );
        await temporary.rename(result.path);
      });

      await _tap(tester, find.byTooltip('新对话').first);
      await _wait(tester, () => _rename.evaluate().isEmpty, '仅有本地空草稿');
      expect(createRequests, 0);
      final composer = _fieldWithHint('向 Agent 提问');
      await _wait(tester, () => composer.evaluate().isNotEmpty, '输入框可用');
      await tester.enterText(composer, '原生验收：新对话重命名');
      await _tap(
        tester,
        find.byWidgetPredicate(
          (widget) => widget is IconButton && widget.tooltip == '发送',
        ),
      );
      await _wait(tester, () => _rename.evaluate().isNotEmpty, '首发后可以改名');
      expect(createRequests, 1);
      await _tap(tester, _rename);
      const firstTitle = '首次发送后的手动命名 ✨';
      await tester.enterText(_input, firstTitle);
      await _tap(tester, _saveButton);
      await _wait(tester, () => _input.evaluate().isEmpty, '新会话保存标题');
      expect(_heading(firstTitle), findsOneWidget);
      await tester.pumpWidget(const SizedBox.shrink());
    },
  );
}

final _rename = find.byTooltip('重命名对话');
final _input = find.byKey(const ValueKey('agent-conversation-title-input'));
final _saveButton = find.widgetWithText(ShadButton, '保存');

Finder _label(String title) => find.byWidgetPredicate(
  (widget) => widget is Text && widget.data == title,
  description: '标题“$title”',
);

Finder _heading(String title) => find.descendant(
  of: find.byType(AgentConversationHeader),
  matching: _label(title),
);

Finder _fieldWithHint(String hint) => find.byWidgetPredicate(
  (widget) =>
      widget is TextField &&
      (widget.decoration?.hintText?.startsWith(hint) ?? false),
);

Future<void> _openConversation(WidgetTester tester, String title) async {
  final search = _fieldWithHint('搜索会话');
  await _wait(tester, () => search.evaluate().isNotEmpty, '会话搜索可用');
  await tester.enterText(search, title);
  await _tap(tester, _label(title).first);
  await _wait(
    tester,
    () =>
        _heading(title).evaluate().isNotEmpty && _rename.evaluate().isNotEmpty,
    '当前会话标题已显示',
  );
}

Future<void> _tap(WidgetTester tester, Finder finder) async {
  final tappable = finder.hitTestable();
  await _wait(tester, () => tappable.evaluate().isNotEmpty, '点击 $finder');
  await tester.tap(tappable);
  await tester.pump();
}

Future<void> _wait(
  WidgetTester tester,
  bool Function() ready,
  String step,
) async {
  final deadline = DateTime.now().add(const Duration(seconds: 20));
  while (!ready() && DateTime.now().isBefore(deadline)) {
    await tester.pump(const Duration(milliseconds: 100));
  }
  expect(ready(), isTrue, reason: step);
}
