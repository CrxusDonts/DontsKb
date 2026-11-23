import 'dart:convert';
import 'dart:io';

import 'package:dontskb_client/app/dontskb_app.dart';
import 'package:dontskb_client/data/asset_service.dart';
import 'package:dontskb_client/data/session.dart';
import 'package:dontskb_client/features/documents/documents_screen.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:uuid/uuid.dart';

import 'support/memory_session_store.dart';

const _uuid = Uuid();
const _originalTitle = '原生导出父页';
const _updatedTitle = '原生导出保存后的父页';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  const configPath = String.fromEnvironment('DONTS_TEST_CONFIG');
  testWidgets('exports the active page and descendants through the macOS menu', (
    tester,
  ) async {
    late final SessionController session;
    late final String parentId;
    late final String outputPath;
    await tester.runAsync(() async {
      final config = jsonDecode(await File(configPath).readAsString()) as Map;
      final origin = Uri.parse(config['origin'] as String);
      expect(origin.scheme, 'http');
      expect(origin.host, '127.0.0.1');
      outputPath = config['exportFile'] as String;
      session = SessionController(origin: origin, store: MemorySessionStore());
      await session.signIn(
        config['username'] as String,
        config['password'] as String,
      );
      expect(session.account, isNotNull, reason: session.error);
      Future<Map> create(
        String title,
        List<Map<String, Object?>> blocks, {
        String? parentId,
      }) async => await session.api.post(
        '/api/v1/documents',
        data: {
          'operationId': _uuid.v4(),
          'title': title,
          'parentId': ?parentId,
          'content': {
            'schemaVersion': 4,
            'editor': {'type': 'doc', 'content': blocks},
          },
        },
      ) as Map;
      parentId =
          (await create(_originalTitle, [_paragraph('原生导出父页正文')]))['id']
              as String;
      final bytes = Uint8List.fromList(
        utf8.encode('dontskb native export attachment\n'),
      );
      final asset = await AssetService(session.api).upload(
        filename: 'native-export.txt',
        mimeType: 'text/plain',
        bytes: bytes,
        kind: 'attachment',
      );
      await create('原生导出子页', [
        _paragraph('原生导出子页正文'),
        {
          'type': 'attachment',
          'attrs': {
            'blockId': _uuid.v4(),
            'assetId': asset['id'],
            'filename': 'native-export.txt',
            'mimeType': 'text/plain',
            'size': bytes.length,
          },
        },
      ], parentId: parentId);
      await create('无关导出测试页', [_paragraph('这篇页面不在导出范围。')]);
    });

    const picker =
        'dev.flutter.pigeon.file_selector_macos.FileSelectorApi.displaySavePanel';
    tester.binding.defaultBinaryMessenger.setMockMessageHandler(
      picker,
      (_) async => const StandardMessageCodec().encodeMessage([outputPath]),
    );
    addTearDown(
      () => tester.binding.defaultBinaryMessenger.setMockMessageHandler(
        picker,
        null,
      ),
    );

    await tester.pumpWidget(DontsKbApp(session: session));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('sidebar-search-button')));
    await tester.pumpAndSettle();
    await tester.enterText(
      find.byKey(const ValueKey('command-palette-input')),
      _originalTitle,
    );
    final result = find.byKey(ValueKey('search-item-document-$parentId-'));
    await _wait(tester, () => result.hitTestable().evaluate().isNotEmpty);
    await tester.tap(result);
    DocumentsScreenState screen() =>
        tester.state<DocumentsScreenState>(find.byType(DocumentsScreen));
    await _wait(
      tester,
      () =>
          screen().session?.id == parentId && screen().editorController.isOpen,
    );
    final loaded = await tester.runAsync(
      () => screen().editorController.requestDocumentSnapshot(),
    );
    expect(loaded?.title, _originalTitle);
    expect(
      await tester.runAsync(
        () => screen().editorController.setTitle(_updatedTitle),
      ),
      isTrue,
    );
    screen().session!.change(title: _updatedTitle);
    await tester.pump();
    await tester.tap(find.byTooltip('更多操作'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('导出此页'));
    final parent = find.byKey(ValueKey('export-page-$parentId'));
    await _wait(tester, () => parent.evaluate().isNotEmpty);
    expect(
      tester
          .widget<ShadCheckbox>(
            find.descendant(of: parent, matching: find.byType(ShadCheckbox)),
          )
          .value,
      isTrue,
    );
    expect(find.text('已选择 1 个页面，将导出 1 个页面'), findsOneWidget);
    await tester.tap(find.text('包含子页面'));
    await tester.pumpAndSettle();
    expect(find.text('已选择 1 个页面，将导出 2 个页面'), findsOneWidget);
    await tester.tap(find.text('导出'));
    await _wait(
      tester,
      () => find.text('已保存 2 个页面的 ZIP。').evaluate().isNotEmpty,
    );
  });
}

Map<String, Object?> _paragraph(String text) => {
  'type': 'paragraph',
  'attrs': {'blockId': _uuid.v4()},
  'content': [
    {'type': 'text', 'text': text},
  ],
};

Future<void> _wait(WidgetTester tester, bool Function() condition) async {
  final deadline = DateTime.now().add(const Duration(seconds: 12));
  while (!condition() && DateTime.now().isBefore(deadline)) {
    await tester.pump(const Duration(milliseconds: 80));
  }
  expect(condition(), isTrue);
}
