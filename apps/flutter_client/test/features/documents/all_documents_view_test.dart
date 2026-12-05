import 'dart:async';

import 'package:dio/dio.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/documents/all_documents_view.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';

class FakeApi extends ApiClient {
  FakeApi() : super(origin: Uri.parse('https://example.test'));
  Completer<void>? tagGate;
  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path == '/api/v1/tags') {
      return [
        {'id': 'tag', 'name': '写作'},
      ];
    }
    if (path == '/api/v1/tags/tag/documents') {
      await tagGate?.future;
      return [
        {'id': 'child', 'title': '子页面', 'updatedAt': '2026-01-01T00:00:00Z'},
      ];
    }
    if (path == '/api/v1/documents') {
      return [
        {'id': 'child', 'title': '子页面', 'updatedAt': '2026-01-01T00:00:00Z'},
      ];
    }
    throw StateError(path);
  }
}

Widget _wrap(Widget child) => buildWorkspaceShadApp(
  themeMode: ThemeMode.light,
  appBuilder: (context) => MaterialApp(
    theme: workspaceTheme(Brightness.light),
    builder: (context, inner) => ShadAppBuilder(child: inner),
    home: Scaffold(body: child),
  ),
);

void main() {
  setUp(() => KbMotion.disableContinuousAnimations = true);
  tearDown(() => KbMotion.disableContinuousAnimations = false);

  testWidgets('merges tree, previews and opens the filtered page', (
    tester,
  ) async {
    final opened = <String>[];
    final previewed = <String>[];
    await tester.pumpWidget(
      _wrap(
        AllDocumentsView(
          api: FakeApi(),
          tree: const [
            {'id': 'parent', 'title': '上级', 'parentId': null},
            {'id': 'child', 'title': '子页面', 'parentId': 'parent'},
          ],
          onCreate: () {},
          onOpenDocument: opened.add,
          onPeekDocument: previewed.add,
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('共 2 篇文档'), findsOneWidget);
    final filter = find.byKey(const ValueKey('all-docs-filter'));
    await tester.enterText(filter, '上级');
    await tester.pump();
    expect(find.text('共 2 篇文档'), findsOneWidget);
    await tester.enterText(filter, '子页面');
    await tester.pump();
    expect(find.text('共 1 篇文档'), findsOneWidget);
    await tester.tap(find.byTooltip('预览 子页面'));
    expect(previewed, ['child']);
    expect(opened, isEmpty);
    await tester.tap(find.byKey(const ValueKey('all-docs-check-child')));
    await tester.pump();
    expect(find.text('已选择 1 篇'), findsOneWidget);
    await tester.tap(find.text('打开所选'));
    expect(opened, ['child']);
  });

  testWidgets('tag filter uses the bounded tag result', (tester) async {
    await tester.pumpWidget(
      _wrap(
        AllDocumentsView(
          api: FakeApi(),
          tree: const [
            {'id': 'parent', 'title': '上级', 'parentId': null},
          ],
          onCreate: () {},
          onOpenDocument: (_) {},
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('#写作'));
    await tester.pumpAndSettle();
    expect(find.text('共 1 篇文档'), findsOneWidget);
    expect(find.text('子页面'), findsOneWidget);
  });

  testWidgets(
    'switching tag filter keeps existing documents visible while loading',
    (tester) async {
      final api = FakeApi()..tagGate = Completer<void>();
      await tester.pumpWidget(
        _wrap(
          AllDocumentsView(
            api: api,
            tree: const [
              {'id': 'parent', 'title': '上级', 'parentId': null},
            ],
            onCreate: () {},
            onOpenDocument: (_) {},
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('上级'), findsOneWidget);

      await tester.tap(find.text('#写作'));
      await tester.pump();
      // Existing rows stay rendered instead of wiping to skeleton rows.
      expect(find.text('上级'), findsOneWidget);
      expect(find.text('正在更新…'), findsOneWidget);
      expect(find.byType(KbSkeleton), findsNothing);

      api.tagGate!.complete();
      await tester.pumpAndSettle();
      expect(find.text('子页面'), findsOneWidget);
      expect(find.text('正在更新…'), findsNothing);
    },
  );
}
