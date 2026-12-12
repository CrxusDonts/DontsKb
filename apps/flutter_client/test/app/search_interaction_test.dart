import 'package:dio/dio.dart';
import 'package:dontskb_client/app/document_search.dart';
import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  final input = find.byKey(const ValueKey('command-palette-input'));
  late List<Map<String, dynamic>> queries;
  WorkspaceSearchChoice? choice;

  Future<void> openSearch(WidgetTester tester) async {
    KbMotion.disableContinuousAnimations = true;
    addTearDown(() => KbMotion.disableContinuousAnimations = false);
    queries = [];
    choice = null;
    final dio = Dio();
    dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) {
          final params = options.queryParameters;
          if (options.uri.path == '/api/v1/search') queries.add(params);
          final Object data = switch (options.uri.path) {
            '/api/v1/navigation' => {'recent': []},
            '/api/v1/tags' || '/api/v1/document-tree' => [],
            _ => {
              'items': [
                if (params['q'] == '灵感')
                  {'type': 'capture', 'captureId': 'c1', 'title': '收集的灵感'},
              ],
              'nextCursor': params['q'] == '灵感' ? 'next' : null,
            },
          };
          handler.resolve(
            Response(
              requestOptions: options,
              statusCode: 200,
              data: {'code': 'success', 'data': data},
            ),
          );
        },
      ),
    );
    final api = ApiClient(origin: Uri.parse('https://kb.invalid'), dio: dio);
    await tester.pumpWidget(
      MaterialApp(
        theme: workspaceTheme(Brightness.light),
        home: Builder(
          builder: (context) => TextButton(
            onPressed: () async {
              choice = await showDialog<WorkspaceSearchChoice>(
                context: context,
                builder: (context) => ensureKbShadTheme(
                  context,
                  child: DocumentSearchDialog(api: api, canCreatePage: true),
                ),
              );
            },
            child: const Text('打开'),
          ),
        ),
      ),
    );
    await tester.tap(find.text('打开'));
    await tester.pumpAndSettle();
  }

  Future<void> search(WidgetTester tester, String query) async {
    await tester.enterText(input, query);
    await tester.pump(const Duration(milliseconds: 250));
    await tester.pumpAndSettle();
  }

  testWidgets('an empty match keeps focus so the search can be corrected', (
    tester,
  ) async {
    await openSearch(tester);
    await search(tester, '不匹配');
    await tester.testTextInput.receiveAction(TextInputAction.search);
    await tester.pumpAndSettle();
    expect(
      tester.widget<EditableText>(find.byType(EditableText)).focusNode.hasFocus,
      isTrue,
    );
    await search(tester, '灵感');
    await tester.testTextInput.receiveAction(TextInputAction.search);
    await tester.pumpAndSettle();
    expect(choice, (kind: 'capture', id: 'c1', blockId: null));
  });

  testWidgets(
    'clearing a pending search retains scope, focus and drops stale results',
    (tester) async {
      await openSearch(tester);
      await tester.tap(find.byKey(const ValueKey('search-scope-captures')));
      await tester.pumpAndSettle();
      await tester.enterText(input, '旧关键词');
      await tester.pump();
      await tester.tap(find.byTooltip('清空搜索词'));
      await tester.pump(const Duration(milliseconds: 250));
      await tester.pumpAndSettle();
      expect(queries, isEmpty);
      expect(tester.widget<TextField>(input).controller!.text, isEmpty);
      expect(
        tester
            .widget<EditableText>(find.byType(EditableText))
            .focusNode
            .hasFocus,
        isTrue,
      );
      expect(find.byTooltip('清空搜索词'), findsNothing);
      await search(tester, '灵感');
      expect(queries.single, {'q': '灵感', 'scope': 'captures'});
      expect(
        find.byKey(const ValueKey('search-item-capture-c1-')),
        findsOneWidget,
      );
    },
  );

  for (final (screen, keyboard) in [
    (const Size(360, 640), 345.0),
    (const Size(640, 360), 176.0),
  ]) {
    testWidgets(
      'phone keyboard and filters keep results reachable at $screen',
      (tester) async {
        tester.view.devicePixelRatio = 1;
        tester.view.physicalSize = screen;
        addTearDown(tester.view.reset);
        await openSearch(tester);
        await tester.tap(find.byTooltip('筛选'));
        await tester.pumpAndSettle();
        tester.view.viewInsets = FakeViewPadding(bottom: keyboard);
        await tester.pumpAndSettle();
        await search(tester, '灵感');
        expect(tester.takeException(), isNull);
        final row = find
            .byKey(const ValueKey('search-item-capture-c1-'))
            .hitTestable();
        expect(row, findsOneWidget);
        await tester.tap(row);
        await tester.pumpAndSettle();
        expect(choice, (kind: 'capture', id: 'c1', blockId: null));
      },
    );
  }
}
