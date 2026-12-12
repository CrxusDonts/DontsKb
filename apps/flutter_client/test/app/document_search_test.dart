import 'package:dio/dio.dart';
import 'package:dontskb_client/app/document_search.dart';
import 'package:dontskb_client/app/dontskb_app.dart';
import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/data/session.dart';
import 'package:dontskb_client/features/documents/document_reference_dialog.dart';
import 'package:dontskb_client/features/documents/documents_screen.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  tearDown(() {
    KbMotion.disableContinuousAnimations = false;
  });

  testWidgets('search previews a matched block before opening the article', (
    tester,
  ) async {
    KbMotion.disableContinuousAnimations = true;
    const id = '4f9bdb07-007b-4986-b6bb-04f3c5f7e98c';
    const newId = 'c91446c4-82b3-4b46-94af-1c2679a4d5ee';
    const blockId = 'matching-block';
    final created = <Map>[];
    final dio = Dio();
    dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) {
          final data = switch (options.uri.path) {
            '/api/v1/document-tree' => [
              {'id': 'folder', 'title': '上级页面'},
              {'id': id, 'title': '搜索目标', 'parentId': 'folder'},
            ],
            '/api/v1/navigation' => {'recent': [], 'favorites': []},
            '/api/v1/captures' => {'items': []},
            '/api/v1/captures/stats' => {'total': 0},
            '/api/v1/search' => {
              'items': [
                if (options.queryParameters['q'] != '新页面标题')
                  {
                    'type': 'document',
                    'documentId': id,
                    'sourceBlockId': blockId,
                    'title': '搜索目标',
                    'snippet': '命中摘要',
                  },
              ],
            },
            '/api/v1/documents/$id' => {
              'title': '搜索目标',
              'revision': 1,
              'content': {
                'schemaVersion': 4,
                'editor': {
                  'type': 'doc',
                  'content': [
                    {
                      'type': 'paragraph',
                      'attrs': {'blockId': blockId},
                      'content': [
                        {'type': 'text', 'text': '来自已保存正文的摘要'},
                      ],
                    },
                  ],
                },
              },
            },
            '/api/v1/documents/$id/tags' => [
              {'name': '资料'},
            ],
            '/api/v1/documents' when options.method == 'POST' => {'id': newId},
            '/api/v1/documents/$newId' => {
              'title': '新页面标题',
              'revision': 1,
              'content': {
                'schemaVersion': 4,
                'editor': {'type': 'doc', 'content': []},
              },
            },
            _ => <String, Object>{},
          };
          if (options.method == 'POST' &&
              options.uri.path == '/api/v1/documents') {
            created.add(options.data as Map);
          }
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
    final session =
        SessionController(
            origin: Uri.parse('https://kb.invalid'),
            store: const KeychainSessionStore(),
            dio: dio,
          )
          ..restoring = false
          ..account = const Account(id: 'test-owner', username: 'tester');
    addTearDown(session.dispose);
    await tester.pumpWidget(DontsKbApp(session: session));
    await tester.pumpAndSettle();
    final page = find.byType(DocumentsScreen);
    final preview = find.byType(DocumentReferenceDialog);

    Future<void> search([String query = '命中']) async {
      await tester.tap(find.text('搜索或执行命令'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 40));
      final panel = find
          .descendant(
            of: find.byType(DocumentSearchDialog),
            matching: find.byType(KbGlassPanel),
          )
          .first;
      // The route already supplies the dialog transition.
      tester.element(panel).visitAncestorElements((element) {
        expect(
          element.widget,
          isNot(anyOf(isA<FadeTransition>(), isA<ScaleTransition>())),
        );
        return element.widget is! DocumentSearchDialog;
      });
      await tester.pumpAndSettle();
      await tester.enterText(
        find.descendant(
          of: find.byType(DocumentSearchDialog),
          matching: find.byType(TextField),
        ),
        query,
      );
      await tester.pump(const Duration(milliseconds: 250));
      await tester.pumpAndSettle();
    }

    await search();
    expect(find.text('搜索结果'), findsOneWidget);
    expect(find.text('命中摘要'), findsNWidgets(2));
    expect(find.text('来自已保存正文的摘要'), findsNothing);
    expect(find.byType(KbKbd), findsWidgets);
    await tester.tap(find.byTooltip('就地预览'));
    await tester.pumpAndSettle();
    expect(find.byType(DocumentSearchDialog), findsNothing);
    expect(tester.widget<DocumentReferenceDialog>(preview).target, (
      documentId: id,
      blockId: blockId,
    ));
    expect(find.text('个人空间 / 上级页面'), findsOneWidget);
    expect(tester.widget<DocumentsScreen>(page).documentId, isNull);
    await tester.tap(find.byTooltip('关闭预览'));
    await tester.pumpAndSettle();
    expect(tester.widget<DocumentsScreen>(page).documentId, isNull);

    // The preview action is still available without the wide summary pane.
    await tester.binding.setSurfaceSize(const Size(680, 650));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await search();
    expect(find.text('来自已保存正文的摘要'), findsNothing);
    await tester.tap(find.byTooltip('就地预览'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('在当前页打开'));
    await tester.pumpAndSettle();
    expect(tester.widget<DocumentsScreen>(page).documentId, id);
    expect(tester.widget<DocumentsScreen>(page).initialBlockId, blockId);

    await search('搜索目标');
    expect(find.text('新建页面「搜索目标」'), findsNothing);
    await tester.sendKeyEvent(LogicalKeyboardKey.escape);
    await tester.pumpAndSettle();
    await search('  新页面标题  ');
    await tester.tap(find.text('新建页面「新页面标题」'));
    await tester.pumpAndSettle();
    expect(created, hasLength(1));
    expect(created.single, containsPair('title', '新页面标题'));
    expect(created.single['parentId'], isNull);
    expect(tester.widget<DocumentsScreen>(page).documentId, newId);
    await tester.pumpWidget(const SizedBox.shrink());
  });

  testWidgets('search selects a capture after composition', (tester) async {
    KbMotion.disableContinuousAnimations = true;
    final dio = Dio();
    final queries = <Map<String, dynamic>>[];
    dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) {
          final Object data;
          if (options.uri.path == '/api/v1/navigation') {
            data = {'recent': <Object>[]};
          } else {
            queries.add(options.queryParameters);
            data = {
              'items': [
                {
                  'type': 'capture',
                  'captureId': 'found-capture',
                  'title': '一条收集',
                  'snippet': '一段很长的上下文会挤掉关键词，🧑🏽‍💻甲乙丙丁戊己庚辛壬癸和读书笔记',
                },
              ],
              'nextCursor': null,
            };
          }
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
    Object? selection;
    await tester.pumpWidget(
      MaterialApp(
        theme: workspaceTheme(Brightness.light),
        home: Builder(
          builder: (context) => TextButton(
            onPressed: () async {
              selection = await showDialog<Object>(
                context: context,
                builder: (context) => ensureKbShadTheme(
                  context,
                  child: DocumentSearchDialog(api: api),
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
    final searchInput = find.byType(TextField);
    await tester.showKeyboard(searchInput);
    tester.testTextInput.updateEditingValue(
      const TextEditingValue(
        text: '读书笔记',
        selection: TextSelection.collapsed(offset: 4),
        composing: TextRange(start: 0, end: 4),
      ),
    );
    await tester.pump(const Duration(milliseconds: 250));
    expect(queries, isEmpty);
    tester.testTextInput.updateEditingValue(
      const TextEditingValue(
        text: '读书笔记',
        selection: TextSelection.collapsed(offset: 4),
      ),
    );
    await tester.pump(const Duration(milliseconds: 250));
    await tester.pumpAndSettle();
    expect(queries, [
      {'q': '读书笔记', 'scope': 'all'},
    ]);
    expect(find.text('…🧑🏽‍💻甲乙丙丁戊己庚辛壬癸和读书笔记'), findsOneWidget);
    await tester.tap(
      find.byKey(const ValueKey('search-item-capture-found-capture-')),
    );
    await tester.pumpAndSettle();
    expect(selection, (kind: 'capture', id: 'found-capture', blockId: null));
  });

  testWidgets('workspace search forwards a selected tag to Java', (
    tester,
  ) async {
    KbMotion.disableContinuousAnimations = true;
    final dio = Dio();
    final queries = <Map<String, dynamic>>[];
    dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) {
          if (options.uri.path == '/api/v1/search') {
            queries.add(options.queryParameters);
          }
          final data = switch (options.uri.path) {
            '/api/v1/navigation' => {'recent': []},
            '/api/v1/tags' => [
              {'name': '资料'},
            ],
            '/api/v1/document-tree' => <Object>[],
            _ => {'items': [], 'nextCursor': null},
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
        home: Scaffold(
          body: Builder(
            builder: (context) => ensureKbShadTheme(
              context,
              child: DocumentSearchDialog(api: api),
            ),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('筛选'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('全部标签'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('资料').last);
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField), '笔记');
    await tester.pump(const Duration(milliseconds: 250));
    await tester.pumpAndSettle();
    expect(queries, [
      {'q': '笔记', 'scope': 'documents', 'tag': '资料'},
    ]);
    Future<void> tapAndSearch(Finder target) async {
      await tester.tap(target);
      await tester.pump(const Duration(milliseconds: 250));
      await tester.pumpAndSettle();
    }

    await tapAndSearch(find.byKey(const ValueKey('search-scope-all')));
    expect(queries.last, {'q': '笔记', 'scope': 'all'});
    await tapAndSearch(find.text('任意时间'));
    await tapAndSearch(find.text('最近 7 天').last);
    await tapAndSearch(find.byKey(const ValueKey('search-scope-captures')));
    final today = DateTime.now();
    expect(queries.last, {
      'q': '笔记',
      'scope': 'captures',
      'updatedAfter': DateTime(
        today.year,
        today.month,
        today.day - 6,
      ).toUtc().toIso8601String(),
    });
    await tapAndSearch(find.text('在全部内容中搜索'));
    expect(queries.last, {'q': '笔记', 'scope': 'all'});
    expect(find.text('在全部内容中搜索'), findsNothing);
  });
}
