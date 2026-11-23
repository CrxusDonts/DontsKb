import 'dart:convert';
import 'dart:io';

import 'package:dontskb_client/app/document_search.dart';
import 'package:dontskb_client/app/dontskb_app.dart';
import 'package:dontskb_client/data/session.dart';
import 'package:dontskb_client/features/documents/document_reference_dialog.dart';
import 'package:dontskb_client/features/documents/documents_screen.dart';
import 'package:dontskb_client/platform/editor_view.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:uuid/uuid.dart';

import 'support/memory_session_store.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  const configPath = String.fromEnvironment('DONTS_TEST_CONFIG');
  const keyword = 'nativepaletteblocktarget';
  const targetTitle = '原生搜索预览目标';
  const newTitle = 'Palettestandalone';

  testWidgets('opens a matched block and creates a page from global search', (
    tester,
  ) async {
    late final SessionController session;
    late final String targetId;
    final targetBlock = const Uuid().v4();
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
      Future<String> create(
        String title,
        String block,
        String text, {
        String? parentId,
      }) async {
        final created = await session.api.post(
          '/api/v1/documents',
          data: {
            'operationId': const Uuid().v4(),
            'title': title,
            'parentId': ?parentId,
            'content': {
              'schemaVersion': 4,
              'editor': {
                'type': 'doc',
                'content': [
                  {
                    'type': 'paragraph',
                    'attrs': {'blockId': block},
                    'content': [
                      {'type': 'text', 'text': text},
                    ],
                  },
                ],
              },
            },
          },
        ) as Map;
        return created['id'] as String;
      }

      final parent = await create(
        '原生搜索预览上级',
        const Uuid().v4(),
        'parent content',
      );
      targetId = await create(
        targetTitle,
        targetBlock,
        keyword,
        parentId: parent,
      );
    });

    await tester.pumpWidget(DontsKbApp(session: session));
    final page = find.byType(DocumentsScreen);
    final palette = find.byType(DocumentSearchDialog);
    final preview = find.byType(DocumentReferenceDialog);
    final searchButton = find.text('搜索或执行命令');

    Future<void> waitFor(String step, bool Function() ready) async {
      final deadline = DateTime.now().add(const Duration(seconds: 12));
      while (!ready() && DateTime.now().isBefore(deadline)) {
        await tester.pump(const Duration(milliseconds: 100));
      }
      final messages = tester
          .widgetList<Text>(
            find.descendant(
              of: find.byWidgetPredicate(
                (widget) =>
                    widget is AlertDialog ||
                    widget is Dialog ||
                    widget is SnackBar,
              ),
              matching: find.byType(Text),
            ),
          )
          .map((text) => text.data)
          .nonNulls
          .join('；');
      expect(ready(), isTrue, reason: '$step $messages');
    }

    bool routeReady(Finder dialog) =>
        dialog.evaluate().isNotEmpty &&
        ModalRoute.of(tester.element(dialog))?.animation?.isCompleted == true;

    Future<void> search(String query) async {
      await waitFor(
        '工作区搜索入口可用',
        () => searchButton.hitTestable().evaluate().isNotEmpty,
      );
      await tester.tap(searchButton);
      await waitFor('搜索面板已经打开', () => routeReady(palette));
      await tester.enterText(
        find.descendant(of: palette, matching: find.byType(TextField)),
        query,
      );
      await tester.pump(const Duration(milliseconds: 250));
    }

    await search(keyword);
    await waitFor(
      'Java 搜索返回正文命中结果',
      () => find
          .byKey(ValueKey('search-item-document-$targetId-$targetBlock'))
          .evaluate()
          .isNotEmpty,
    );
    await tester.tap(find.byTooltip('就地预览').first);
    final reader = find.descendant(
      of: preview,
      matching: find.byType(EditorView),
    );
    final path = find.descendant(
      of: preview,
      matching: find.text('个人空间 / 原生搜索预览上级'),
    );
    await waitFor(
      '只读预览显示目标和上级页面',
      () =>
          routeReady(preview) &&
          reader.evaluate().isNotEmpty &&
          path.evaluate().isNotEmpty,
    );
    expect(tester.widget<DocumentsScreen>(page).documentId, isNull);
    final readOnly = tester.widget<EditorView>(reader);
    expect(readOnly.readOnly, isTrue);
    expect(readOnly.initialBlockId, targetBlock);
    expect(readOnly.documentId, targetId);
    await tester.tap(find.text('在当前页打开'));
    await waitFor(
      '当前页打开目标文章的编辑器',
      () =>
          preview.evaluate().isEmpty &&
          tester.state<DocumentsScreenState>(page).editorController.isOpen,
    );
    expect(tester.widget<DocumentsScreen>(page).documentId, targetId);
    expect(tester.widget<DocumentsScreen>(page).initialBlockId, targetBlock);

    await search(' $newTitle ');
    final create = find.text('新建页面「$newTitle」');
    await waitFor('未命中结果时显示新建页面操作', () => create.evaluate().isNotEmpty);
    await tester.tap(create);
    final save = find.widgetWithText(Dialog, '文档尚未保存');
    bool openedNewPage() =>
        tester.state<DocumentsScreenState>(page).session?.current.title ==
        newTitle;
    await waitFor('工作区打开新页面或提示保存', () => openedNewPage() || routeReady(save));
    if (save.evaluate().isNotEmpty) {
      await tester.tap(find.text('保存并继续'));
      await waitFor('保存当前文章后打开新页面', openedNewPage);
    }
    final newId = tester.widget<DocumentsScreen>(page).documentId!;
    expect(newId, isNot(targetId));
    await tester.runAsync(() async {
      final saved = await session.api.get('/api/v1/documents/$newId') as Map;
      expect(saved['title'], newTitle);
      expect(saved['parentId'], isNull);
    });
    await tester.pumpWidget(const SizedBox.shrink());
    session.dispose();
  });
}
