import 'dart:async';

import 'package:dio/dio.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/documents/document_history_dialog.dart';
import 'package:dontskb_client/platform/editor_view.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';

Map<String, dynamic> paragraph(String text) => {
  'type': 'paragraph',
  'attrs': {'blockId': 'block'},
  'content': [
    {'type': 'text', 'text': text},
  ],
};

class HistoryApi extends ApiClient {
  HistoryApi({this.schemaVersion = 4, this.includeSecondRevision = false})
    : super(origin: Uri.parse('https://example.test'));
  final int schemaVersion;
  final bool includeSecondRevision;
  Completer<void>? versionRead;
  Completer<void>? secondVersionRead;
  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path.endsWith('/versions')) {
      return {
        'items': [
          {'revision': 1, 'title': '旧标题', 'savedAt': '2026-01-01'},
          if (includeSecondRevision)
            {'revision': 2, 'title': '修订二标题', 'savedAt': '2026-01-02'},
        ],
        'nextCursor': null,
      };
    }
    if (path.endsWith('/versions/1')) {
      await versionRead?.future;
      return {
        'revision': 1,
        'title': '旧标题',
        'content': {
          'schemaVersion': schemaVersion,
          'editor': {
            'type': 'doc',
            'content': [paragraph('历史内容')],
          },
        },
      };
    }
    if (path.endsWith('/versions/2')) {
      await secondVersionRead?.future;
      return {
        'revision': 2,
        'title': '修订二标题',
        'content': {
          'schemaVersion': schemaVersion,
          'editor': {
            'type': 'doc',
            'content': [paragraph('修订二内容')],
          },
        },
      };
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

  testWidgets(
    'history defaults to diff and full preview uses a read-only editor',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(1400, 900));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
          .setMockMethodCallHandler(
            SystemChannels.platform_views,
            (_) async => null,
          );
      addTearDown(
        () => TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
            .setMockMethodCallHandler(SystemChannels.platform_views, null),
      );
      final api = HistoryApi()..versionRead = Completer<void>();
      await tester.pumpWidget(
        _wrap(
          DocumentHistoryDialog(
            api: api,
            documentId: 'doc',
            currentTitle: '新标题',
            currentContent: {
              'type': 'doc',
              'content': [paragraph('当前内容')],
            },
            onRestore: (_) {},
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('修订 1 · 旧标题'));
      await tester.pump();
      expect(find.text('正在读取修订 1…'), findsOneWidget);
      expect(find.text('选择一个历史版本'), findsNothing);
      api.versionRead!.complete();
      await tester.pumpAndSettle();
      expect(find.text('标题变更'), findsOneWidget);
      expect(find.textContaining('当前第 1 块'), findsOneWidget);
      expect(find.text('查看格式与结构变化'), findsOneWidget);
      await tester.scrollUntilVisible(
        find.text('附件引用'),
        100,
        scrollable: find.byType(Scrollable).last,
      );
      expect(find.text('附件引用'), findsOneWidget);
      await tester.tap(find.text('查看格式与结构变化'));
      await tester.pumpAndSettle();
      expect(
        tester
            .widgetList<EditorView>(find.byType(EditorView))
            .every((editor) => editor.readOnly && editor.showTitle == false),
        isTrue,
      );
      expect(find.byType(EditorView), findsNWidgets(2));
      await tester.tap(find.text('查看全文'));
      await tester.pumpAndSettle();
      final editor = tester.widget<EditorView>(find.byType(EditorView));
      expect(editor.readOnly, isTrue);
      expect(editor.showTitle, isFalse);
      expect(editor.content['type'], 'doc');
    },
  );

  testWidgets('unsupported historical content is not rendered or restored', (
    tester,
  ) async {
    await tester.binding.setSurfaceSize(const Size(1400, 900));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(
      _wrap(
        DocumentHistoryDialog(
          api: HistoryApi(schemaVersion: 99),
          documentId: 'doc',
          currentTitle: '新标题',
          currentContent: {
            'type': 'doc',
            'content': [paragraph('当前内容')],
          },
          onRestore: (_) {},
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('修订 1 · 旧标题'));
    await tester.pumpAndSettle();
    expect(find.text('此历史正文版本不受支持，原内容已保留。'), findsOneWidget);
    final restore = tester.widget<ShadButton>(
      find.byKey(const ValueKey('history-restore-button')),
    );
    expect(restore.enabled, isFalse);
    expect(restore.onPressed, isNull);
    expect(find.byType(EditorView), findsNothing);
  });

  testWidgets(
    'switching revisions keeps previous version visible and toggling diff preserves EditorView',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(1400, 900));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      var createdFullEditorViews = 0;
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
          .setMockMethodCallHandler(SystemChannels.platform_views, (
            call,
          ) async {
            if (call.method == 'create') {
              createdFullEditorViews++;
            }
            return null;
          });
      addTearDown(
        () => TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
            .setMockMethodCallHandler(SystemChannels.platform_views, null),
      );
      final api = HistoryApi(includeSecondRevision: true)
        ..secondVersionRead = Completer<void>();
      await tester.pumpWidget(
        _wrap(
          DocumentHistoryDialog(
            api: api,
            documentId: 'doc',
            currentTitle: '新标题',
            currentContent: {
              'type': 'doc',
              'content': [paragraph('当前内容')],
            },
            onRestore: (_) {},
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Load revision 1, open full preview once, toggle back to diff and back to full preview.
      await tester.tap(find.text('修订 1 · 旧标题'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('查看全文'));
      await tester.pumpAndSettle();
      final firstEditorState = tester.state(
        find.byKey(const ValueKey('history-doc-1')),
      );
      final viewsAfterFirstOpen = createdFullEditorViews;

      await tester.tap(find.text('查看对比'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('查看全文'));
      await tester.pumpAndSettle();
      final secondEditorState = tester.state(
        find.byKey(const ValueKey('history-doc-1')),
      );
      expect(secondEditorState, same(firstEditorState));
      expect(createdFullEditorViews, viewsAfterFirstOpen);

      // Return to diff and select revision 2 while pending -> revision 1 remains visible.
      await tester.tap(find.text('查看对比'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('修订 2 · 修订二标题'));
      await tester.pump();
      expect(find.text('标题变更'), findsOneWidget);
      expect(find.text('正在读取修订 2…'), findsOneWidget);
      final restoreWhileLoading = tester.widget<ShadButton>(
        find.byKey(const ValueKey('history-restore-button')),
      );
      expect(restoreWhileLoading.enabled, isFalse);

      api.secondVersionRead!.complete();
      await tester.pumpAndSettle();
      expect(find.text('恢复后：修订二标题'), findsOneWidget);
      expect(find.text('正在读取修订 2…'), findsNothing);
    },
  );
}
