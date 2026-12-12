import 'dart:async';
import 'dart:convert';

import 'package:dio/dio.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import 'package:dontskb_client/app/workspace_shell.dart';
import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/data/document_draft_store.dart';
import 'package:dontskb_client/features/documents/document_session.dart';
import 'package:dontskb_client/features/documents/document_title_formatter.dart';
import 'package:dontskb_client/features/documents/documents_screen.dart';
import 'package:dontskb_client/platform/editor_messages.g.dart';
import 'package:dontskb_client/platform/editor_view.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';

class _FakeEditorHostApi extends EditorPlatformApi {
  final sent = <Map<String, dynamic>>[];
  final focusCalls =
      <({int viewId, String session, EditorFocusTarget target})>[];
  final setTitleCalls = <({int viewId, String session, String title})>[];
  String? currentSession;
  String title = '';
  Map<String, dynamic> body = {'type': 'doc', 'content': []};
  bool composing = false;
  bool frozen = false;
  bool showTitle = false;
  bool nextSnapshotDirty = false;
  Map<String, dynamic>? openedContentOverride;

  @override
  Future<void> send(int viewId, String json) async {
    final msg = Map<String, dynamic>.from(jsonDecode(json) as Map);
    sent.add(msg);
    switch (msg['type']) {
      case 'probe':
        EditorView.dispatchTestMessage(viewId, {
          'version': 1,
          'type': 'ready',
          'schema': kExpectedEditorSchemaVersion,
        });
      case 'open':
        currentSession = msg['session'] as String;
        title = (msg['title'] as String?) ?? '';
        body = Map<String, dynamic>.from(
          openedContentOverride ?? msg['content'] as Map,
        );
        showTitle = msg['showTitle'] == true;
        composing = false;
        frozen = false;
        EditorView.dispatchTestMessage(viewId, {
          'version': 1,
          'type': 'opened',
          'session': currentSession,
          'content': body,
          'title': title,
        });
      case 'snapshot':
        if (msg['freeze'] == true && !composing) frozen = true;
        EditorView.dispatchTestMessage(viewId, {
          'version': 1,
          'type': 'snapshot',
          'session': currentSession,
          'requestId': msg['requestId'],
          'content': composing ? null : body,
          'title': composing ? null : title,
          'dirty': composing ? null : nextSnapshotDirty,
        });
      case 'resume':
        frozen = false;
    }
  }

  @override
  Future<bool> focusEditor(
    int viewId,
    String session,
    EditorFocusTarget target,
  ) async {
    focusCalls.add((viewId: viewId, session: session, target: target));
    if (session != currentSession || composing || frozen) return false;
    if (target == EditorFocusTarget.title && !showTitle) return false;
    return true;
  }

  @override
  Future<bool> setTitle(int viewId, String session, String nextTitle) async {
    setTitleCalls.add((viewId: viewId, session: session, title: nextTitle));
    if (session != currentSession || composing) return false;
    title = nextTitle.replaceAll(RegExp(r'[\r\n]+'), ' ');
    return true;
  }
}

class _FakePlatformEditor extends StatefulWidget {
  const _FakePlatformEditor({
    required this.allocateViewId,
    required this.onCreated,
  });

  final int Function() allocateViewId;
  final void Function(int) onCreated;

  @override
  State<_FakePlatformEditor> createState() => _FakePlatformEditorState();
}

class _FakePlatformEditorState extends State<_FakePlatformEditor> {
  late final int _viewId = widget.allocateViewId();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) widget.onCreated(_viewId);
    });
  }

  @override
  Widget build(BuildContext context) =>
      SizedBox.expand(key: ValueKey('fake-editor-$_viewId'));
}

class DocumentTitleApi extends ApiClient {
  DocumentTitleApi() : super(origin: Uri.parse('https://example.test'));

  final reads = <String, Completer<Object?>>{};
  final writes = <Map<String, dynamic>>[];
  final favoriteWrites = <Map<String, dynamic>>[];
  final favoriteReceipt = Completer<Object?>();
  final docs = <String, Map<String, dynamic>>{
    'page': {
      'id': 'page',
      'title': '原有标题',
      'revision': 1,
      'content': {
        'schemaVersion': 4,
        'editor': {
          'type': 'doc',
          'content': [
            {
              'type': 'paragraph',
              'attrs': {'blockId': 'p'},
            },
          ],
        },
      },
    },
  };

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (reads[path] case final pending?) return pending.future;
    if (path.startsWith('/api/v1/documents/')) {
      final id = path.substring('/api/v1/documents/'.length);
      return docs[id] ?? (throw StateError(path));
    }
    return switch (path) {
      '/api/v1/document-tree' => [
        for (final entry in docs.entries)
          {
            'id': entry.key,
            'title': entry.value['title'],
            'parentId': null,
            'position': 0,
          },
      ],
      '/api/v1/navigation' => {'favorites': [], 'recent': []},
      _ => throw StateError(path),
    };
  }

  @override
  Future<Object?> put(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    final body = Map<String, dynamic>.from(data as Map);
    if (path.endsWith('/favorite')) {
      favoriteWrites.add(body);
      return favoriteReceipt.future;
    }
    writes.add(body);
    final id = path.substring('/api/v1/documents/'.length);
    final current = docs[id]!;
    final nextRevision = (current['revision'] as int) + 1;
    docs[id] = {
      'id': id,
      'title': body['title'],
      'revision': nextRevision,
      'content': body['content'],
    };
    return docs[id];
  }

  @override
  Future<Object?> post(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path == '/api/v1/documents') {
      final request = Map<String, dynamic>.from(data as Map);
      const id = 'created-doc';
      docs[id] = {
        'id': id,
        'title': request['title'] as String? ?? '',
        'revision': 1,
        'content': request['content'],
      };
      return {'id': id};
    }
    return null;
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
  late _FakeEditorHostApi host;
  var nextViewId = 100;

  setUp(() {
    KbMotion.disableContinuousAnimations = true;
    host = _FakeEditorHostApi();
    EditorView.testHostOverride = host;
    EditorView.testPlatformViewBuilder = (context, widget, onCreated) =>
        _FakePlatformEditor(
          allocateViewId: () => ++nextViewId,
          onCreated: onCreated,
        );
  });

  tearDown(() {
    EditorView.testHostOverride = null;
    EditorView.testPlatformViewBuilder = null;
    KbMotion.disableContinuousAnimations = false;
  });

  for (final (action, resource) in [
    ('文档附件', 'attachments'),
    ('反向链接', 'backlinks'),
  ]) {
    testWidgets(
      '$action opens while loading and stays closed after dismissal',
      (tester) async {
        await tester.binding.setSurfaceSize(const Size(1280, 820));
        addTearDown(() => tester.binding.setSurfaceSize(null));
        final api = DocumentTitleApi();
        final pending = api.reads['/api/v1/documents/page/$resource'] =
            Completer();
        await tester.pumpWidget(
          _wrap(
            DocumentsScreen(
              api: api,
              documentId: 'page',
              onOpenDocument: (_) {},
              onOpenAgent: (_) {},
            ),
          ),
        );
        await tester.pumpAndSettle();
        await tester.tap(find.byTooltip('更多操作'));
        await tester.pumpAndSettle();
        await tester.tap(find.text(action));
        await tester.pump();
        await tester.pump(const Duration(milliseconds: 250));
        expect(find.text('正在加载$action…'), findsOneWidget);
        await tester.tap(find.text('关闭'));
        await tester.pumpAndSettle();
        pending.completeError(const ApiException(message: '旧请求失败'));
        await tester.pumpAndSettle();
        expect(find.textContaining('旧请求失败'), findsNothing);
        expect(find.text(action), findsNothing);
      },
    );
  }

  testWidgets(
    'favorite clicks are serialized and late receipts stay on their document',
    (tester) async {
      final api = DocumentTitleApi();
      api.docs['other'] = {
        ...api.docs['page']!,
        'id': 'other',
        'title': '其他文档',
      };
      await tester.binding.setSurfaceSize(const Size(1280, 820));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      Future<void> open(String id) async {
        await tester.pumpWidget(
          _wrap(
            DocumentsScreen(
              api: api,
              documentId: id,
              onOpenDocument: (_) {},
              onOpenAgent: (_) {},
            ),
          ),
        );
        await tester.pumpAndSettle();
      }

      final favorite = find.byWidgetPredicate(
        (w) => w is KbGlassCircleButton && w.tooltip == '收藏',
      );
      await open('page');
      await tester.tap(favorite);
      await tester.tap(favorite);
      expect(api.favoriteWrites, [
        {'favorite': true},
      ]);
      await open('other');
      api.favoriteReceipt.complete({'documentId': 'page', 'favorite': true});
      await tester.pumpAndSettle();
      expect(tester.widget<KbGlassCircleButton>(favorite).selected, isFalse);
    },
  );

  testWidgets(
    'focus mode keeps an in-flight favorite request and applies the server value',
    (tester) async {
      final api = DocumentTitleApi();
      await tester.binding.setSurfaceSize(const Size(1280, 820));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      await tester.pumpWidget(
        _wrap(
          DocumentsScreen(
            api: api,
            documentId: 'page',
            onOpenDocument: (_) {},
            onOpenAgent: (_) {},
          ),
        ),
      );
      await tester.pumpAndSettle();
      final favorite = find.byWidgetPredicate(
        (w) => w is KbGlassCircleButton && w.tooltip == '收藏',
      );
      await tester.tap(favorite);
      final page = tester.state<DocumentsScreenState>(
        find.byType(DocumentsScreen),
      );
      page.toggleFocusMode();
      await tester.pumpAndSettle();
      page.toggleFocusMode();
      await tester.pumpAndSettle();
      expect(tester.widget<KbGlassCircleButton>(favorite).onPressed, isNull);
      api.favoriteReceipt.complete({'documentId': 'page', 'favorite': false});
      await tester.pumpAndSettle();
      expect(tester.widget<KbGlassCircleButton>(favorite).onPressed, isNotNull);
      expect(tester.widget<KbGlassCircleButton>(favorite).selected, isFalse);
    },
  );

  testWidgets(
    'integrated editor title syncs breadcrumb, composing, atomic snapshot, setTitle and focusTitle',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(1280, 820));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      final api = DocumentTitleApi();
      String? currentDocId = 'page';
      late StateSetter setHostState;

      await tester.pumpWidget(
        _wrap(
          StatefulBuilder(
            builder: (context, setState) {
              setHostState = setState;
              return DocumentsScreen(
                api: api,
                documentId: currentDocId,
                onOpenDocument: (id) => setHostState(() => currentDocId = id),
                onOpenAgent: (_) {},
              );
            },
          ),
        ),
      );
      await tester.pumpAndSettle();

      // No separate pinned Flutter TextField title above EditorView.
      expect(
        find.byWidgetPredicate(
          (widget) =>
              widget is TextField && widget.decoration?.hintText == '无标题',
        ),
        findsNothing,
      );

      final screen = tester.state<DocumentsScreenState>(
        find.byType(DocumentsScreen),
      );
      final openMsg = host.sent.lastWhere((m) => m['type'] == 'open');
      expect(openMsg['title'], '原有标题');
      expect(openMsg['showTitle'], isTrue);
      expect(host.currentSession, isNotNull);

      final viewId = nextViewId;
      final sessionId = host.currentSession!;

      // Merged IME composition blocks commit/save until composition ends.
      host.composing = true;
      EditorView.dispatchTestMessage(viewId, {
        'version': 1,
        'type': 'composing',
        'session': sessionId,
        'active': true,
      });
      await tester.pump();
      expect(screen.session!.composing, isTrue);
      expect(screen.session!.current.title, '原有标题');

      host.composing = false;
      host.title = '候选标题';
      EditorView.dispatchTestMessage(viewId, {
        'version': 1,
        'type': 'composing',
        'session': sessionId,
        'active': false,
      });
      EditorView.dispatchTestMessage(viewId, {
        'version': 1,
        'type': 'titleChanged',
        'session': sessionId,
        'title': '候选标题',
      });
      await tester.pump();

      expect(screen.session!.composing, isFalse);
      expect(screen.session!.current.title, '候选标题');
      expect(
        tester
            .widget<Text>(
              find.byKey(const ValueKey('document-breadcrumb-title')),
            )
            .data,
        '候选标题',
      );
      // Local titleChanged must not echo setTitle back to JS.
      expect(host.setTitleCalls, isEmpty);

      // Atomic snapshot captures both title and body before PUT.
      host.title = '最终原子标题';
      host.body = {
        'type': 'doc',
        'content': [
          {
            'type': 'paragraph',
            'attrs': {'blockId': 'p-final'},
            'content': [
              {'type': 'text', 'text': '原子正文'},
            ],
          },
        ],
      };
      await screen.session!.save();
      await tester.pump();

      expect(screen.session!.status, SaveStatus.saved);
      expect(api.writes.single['title'], '最终原子标题');
      expect(
        (api.writes.single['content']
            as Map)['editor']['content'][0]['attrs']['blockId'],
        'p-final',
      );

      // Programmatic setTitle forwards over Pigeon and updates host state.
      expect(await screen.editorController.setTitle('外部更新标题'), isTrue);
      expect(host.setTitleCalls.single.title, '外部更新标题');
      await screen.session!.save();
      await tester.pump();
      expect(screen.session!.confirmed.title, '外部更新标题');

      // More menu popover opens with tooltip '更多操作'.
      await tester.tap(find.byTooltip('更多操作'));
      await tester.pumpAndSettle();
      expect(find.text('历史版本'), findsOneWidget);
      expect(find.text('导出此页'), findsOneWidget);
      await tester.tap(find.byTooltip('更多操作'));
      await tester.pumpAndSettle();

      // Creating a new document requests focusTitle once opened.
      await screen.runWorkspaceCommand(DocumentWorkspaceCommand.create);
      await tester.pumpAndSettle();
      expect(currentDocId, 'created-doc');
      expect(
        host.focusCalls.any((call) => call.target == EditorFocusTarget.title),
        isTrue,
      );

      await tester.pumpWidget(const SizedBox.shrink());
    },
  );

  test(
    'DocumentTitleFormatter normalizes pasted line breaks and keeps caret',
    () {
      const formatter = DocumentTitleFormatter();
      final formatted = formatter.formatEditUpdate(
        TextEditingValue.empty,
        const TextEditingValue(
          text: '甲\r\n\n乙\n丙',
          selection: TextSelection(baseOffset: 7, extentOffset: 4),
        ),
      );
      expect(formatted.text, '甲 乙 丙');
      expect(
        formatted.selection,
        const TextSelection(baseOffset: 5, extentOffset: 2),
      );
    },
  );

  testWidgets(
    'DocumentsScreen adopts WorkspaceSidebarFrame when sidebarHeader is provided',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(1280, 820));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      await tester.pumpWidget(
        _wrap(
          DocumentsScreen(
            api: DocumentTitleApi(),
            sidebarHeader: const Text('工作区顶栏'),
            sidebarFooter: const Text('工作区底栏'),
            onOpenDocument: (_) {},
            onOpenAgent: (_) {},
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.byType(WorkspaceSidebarFrame), findsOneWidget);
      expect(find.text('工作区顶栏'), findsOneWidget);
      expect(find.text('工作区底栏'), findsOneWidget);
      await tester.pumpWidget(const SizedBox.shrink());
    },
  );

  testWidgets(
    'document topbar stays overflow-free at 260px compact canvas width',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(260, 600));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      await tester.pumpWidget(
        _wrap(
          DocumentsScreen(
            api: DocumentTitleApi(),
            documentId: 'page',
            hideSidebar: true,
            onOpenDocument: (_) {},
            onOpenAgent: (_) {},
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(tester.takeException(), isNull);
      expect(find.text('已保存'), findsNothing);
      expect(find.byTooltip('修改已保存到服务器'), findsOneWidget);
      expect(find.bySemanticsLabel('保存状态：已保存'), findsOneWidget);
      expect(find.byTooltip('询问助手'), findsOneWidget);
      expect(find.byTooltip('更多操作'), findsOneWidget);
      expect(
        find.byKey(const ValueKey('document-breadcrumb-title')),
        findsOneWidget,
      );
      await tester.pumpWidget(const SizedBox.shrink());
    },
  );

  testWidgets(
    'canLeave leaves cleanly without PUT on opened baseline and captures debounced edits when dirty is true',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(1280, 820));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      final api = DocumentTitleApi();
      api.docs['rich'] = {
        'id': 'rich',
        'title': '非段落结尾',
        'revision': 1,
        'content': {
          'schemaVersion': 4,
          'editor': {
            'type': 'doc',
            'content': [
              {
                'type': 'paragraph',
                'attrs': {'blockId': 'p1'},
                'content': [
                  {
                    'type': 'text',
                    'text': '外链',
                    'marks': [
                      {
                        'type': 'link',
                        'attrs': {'href': 'https://dontskb.test'},
                      },
                    ],
                  },
                ],
              },
              {
                'type': 'orderedList',
                'attrs': {'blockId': 'ol1'},
                'content': [
                  {
                    'type': 'listItem',
                    'attrs': {'blockId': 'li1'},
                    'content': [
                      {
                        'type': 'paragraph',
                        'attrs': {'blockId': 'p2'},
                        'content': [
                          {'type': 'text', 'text': '条目'},
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        },
      };

      // Simulate Tiptap-normalized attributes on opened without changing content.
      host.openedContentOverride = {
        'type': 'doc',
        'content': [
          {
            'type': 'paragraph',
            'attrs': {'blockId': 'p1', 'textAlign': null},
            'content': [
              {
                'type': 'text',
                'text': '外链',
                'marks': [
                  {
                    'type': 'link',
                    'attrs': {
                      'href': 'https://dontskb.test',
                      'target': '_blank',
                      'rel': 'noopener noreferrer nofollow',
                      'class': null,
                    },
                  },
                ],
              },
            ],
          },
          {
            'type': 'orderedList',
            'attrs': {'blockId': 'ol1', 'start': 1},
            'content': [
              {
                'type': 'listItem',
                'attrs': {'blockId': 'li1'},
                'content': [
                  {
                    'type': 'paragraph',
                    'attrs': {'blockId': 'p2', 'textAlign': null},
                    'content': [
                      {'type': 'text', 'text': '条目'},
                    ],
                  },
                ],
              },
            ],
          },
        ],
      };

      await tester.pumpWidget(
        _wrap(
          DocumentsScreen(
            api: api,
            documentId: 'rich',
            onOpenDocument: (_) {},
            onOpenAgent: (_) {},
          ),
        ),
      );
      await tester.pumpAndSettle();

      final screen = tester.state<DocumentsScreenState>(
        find.byType(DocumentsScreen),
      );
      expect(screen.session!.dirty, isFalse);
      expect(screen.session!.status, SaveStatus.saved);
      expect(api.writes, isEmpty);

      // Clean snapshot leaves immediately with zero PUT requests and no dialog.
      expect(await screen.canLeave(), isTrue);
      await tester.pumpAndSettle();
      expect(find.text('文档尚未保存'), findsNothing);
      expect(api.writes, isEmpty);
      expect(screen.session!.status, SaveStatus.saved);

      // Edit made within debounce window (dirty: true) is captured by canLeave().
      host.nextSnapshotDirty = true;
      host.body = {
        'type': 'doc',
        'content': [
          {
            'type': 'paragraph',
            'attrs': {'blockId': 'p1', 'textAlign': null},
            'content': [
              {'type': 'text', 'text': '未消抖的新文字'},
            ],
          },
        ],
      };
      final leaveFuture = screen.canLeave();
      await tester.pumpAndSettle();
      expect(find.text('文档尚未保存'), findsOneWidget);
      await tester.tap(find.text('放弃修改'));
      await tester.pumpAndSettle();
      expect(await leaveFuture, isTrue);

      await tester.pumpWidget(const SizedBox.shrink());
    },
  );

  testWidgets('draft write failure offers a local retry before submission', (
    tester,
  ) async {
    await tester.binding.setSurfaceSize(const Size(1280, 820));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    final api = DocumentTitleApi();
    var diskFull = true;
    final drafts = InMemoryDocumentDraftStore(
      onWrite: (_, _) {
        if (diskFull) throw StateError('disk full');
      },
    );
    await tester.pumpWidget(
      _wrap(
        DocumentsScreen(
          api: api,
          documentId: 'page',
          authenticatedScope: () => 'acc-1',
          draftStore: drafts,
          onOpenDocument: (_) {},
          onOpenAgent: (_) {},
        ),
      ),
    );
    await tester.pumpAndSettle();
    final screen = tester.state<DocumentsScreenState>(
      find.byType(DocumentsScreen),
    );
    host.title = '未同步的修改';
    await screen.session!.save();
    await tester.pumpAndSettle();
    expect(find.textContaining('本机草稿写入失败'), findsOneWidget);
    expect(find.text('复制当前内容'), findsOneWidget);
    expect(api.writes, isEmpty);

    diskFull = false;
    await tester.tap(find.text('重试'));
    await tester.pumpAndSettle();
    expect(api.writes.single['title'], '未同步的修改');
    expect(screen.session!.status, SaveStatus.saved);
    expect(find.textContaining('本机草稿写入失败'), findsNothing);
    await tester.pumpWidget(const SizedBox.shrink());
  });

  testWidgets(
    'reopening a document with an unconfirmed local draft offers restore and discard',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(1280, 820));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      final api = DocumentTitleApi();
      final drafts = InMemoryDocumentDraftStore();
      const draftKey = (
        origin: 'https://example.test',
        accountId: 'acc-1',
        documentId: 'page',
      );
      await drafts.write(
        draftKey,
        DocumentDraft(
          baseRevision: 1,
          title: '恢复后的草稿标题',
          content: {
            'schemaVersion': 4,
            'editor': {
              'type': 'doc',
              'content': [
                {
                  'type': 'paragraph',
                  'attrs': {'blockId': 'p'},
                  'content': [
                    {'type': 'text', 'text': '崩溃前写下的正文'},
                  ],
                },
              ],
            },
          },
          updatedAt: DateTime.utc(2026, 12, 9, 9, 45),
          draftRevision: 3,
        ),
      );

      await tester.pumpWidget(
        _wrap(
          DocumentsScreen(
            api: api,
            documentId: 'page',
            authenticatedScope: () => 'acc-1',
            draftStore: drafts,
            onOpenDocument: (_) {},
            onOpenAgent: (_) {},
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.textContaining('发现本机未确认草稿'), findsOneWidget);
      expect(find.text('恢复草稿'), findsOneWidget);
      expect(find.text('放弃草稿'), findsOneWidget);
      final preview = host.sent.lastWhere((m) => m['type'] == 'open');
      expect(preview['readOnly'], isTrue);
      expect(preview['showTitle'], isTrue);

      await tester.tap(find.text('恢复草稿'));
      await tester.pumpAndSettle();

      final screen = tester.state<DocumentsScreenState>(
        find.byType(DocumentsScreen),
      );
      expect(screen.session!.current.title, '恢复后的草稿标题');
      expect(screen.session!.status, SaveStatus.dirty);
      expect(find.text('恢复草稿'), findsNothing);
      final latestOpen = host.sent.lastWhere((m) => m['type'] == 'open');
      expect(latestOpen['title'], '恢复后的草稿标题');
      expect(latestOpen['readOnly'], isFalse);

      await tester.pumpWidget(const SizedBox.shrink());
    },
  );

  testWidgets(
    'restoring a stale-revision draft shows conflict banner and future-version drafts stay preserved',
    (tester) async {
      await tester.binding.setSurfaceSize(const Size(1280, 820));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      final api = DocumentTitleApi();
      api.docs['page'] = {
        ...api.docs['page']!,
        'revision': 2,
        'title': '服务器修订二',
      };
      final drafts = InMemoryDocumentDraftStore();
      const pageKey = (
        origin: 'https://example.test',
        accountId: 'acc-1',
        documentId: 'page',
      );
      await drafts.write(
        pageKey,
        DocumentDraft(
          baseRevision: 1,
          title: '旧基线草稿',
          content: {
            'schemaVersion': 4,
            'editor': {
              'type': 'doc',
              'content': [
                {
                  'type': 'paragraph',
                  'attrs': {'blockId': 'p'},
                },
              ],
            },
          },
          updatedAt: DateTime.utc(2026, 12, 9, 10, 0),
          draftRevision: 2,
        ),
      );

      await tester.pumpWidget(
        _wrap(
          DocumentsScreen(
            api: api,
            documentId: 'page',
            authenticatedScope: () => 'acc-1',
            draftStore: drafts,
            onOpenDocument: (_) {},
            onOpenAgent: (_) {},
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.textContaining('基于修订 1，当前服务器为修订 2'), findsOneWidget);
      await tester.tap(find.text('恢复草稿'));
      await tester.pumpAndSettle();

      final screen = tester.state<DocumentsScreenState>(
        find.byType(DocumentsScreen),
      );
      expect(screen.session!.status, SaveStatus.conflict);
      expect(screen.session!.revision, 1);
      expect(find.text('查看并解决冲突'), findsOneWidget);
      expect(api.writes, isEmpty);

      // Future-version draft shows non-destructive notice and remains untouched.
      api.docs['future'] = {
        ...api.docs['page']!,
        'id': 'future',
        'revision': 1,
        'title': '未来草稿文档',
      };
      const futureKey = (
        origin: 'https://example.test',
        accountId: 'acc-1',
        documentId: 'future',
      );
      final futureRaw = <String, dynamic>{
        'version': 1,
        'baseRevision': 1,
        'title': '未来草稿',
        'content': {
          'schemaVersion': 5,
          'editor': {'type': 'doc', 'content': <Object>[]},
        },
        'updatedAt': '2026-12-09T12:00:00Z',
        'draftRevision': 1,
      };
      drafts.seedRawDraft(futureKey, futureRaw);

      await tester.pumpWidget(
        _wrap(
          DocumentsScreen(
            api: api,
            documentId: 'future',
            authenticatedScope: () => 'acc-1',
            draftStore: drafts,
            onOpenDocument: (_) {},
            onOpenAgent: (_) {},
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.textContaining('已原样保留'), findsOneWidget);
      expect(find.text('放弃草稿'), findsNothing);
      expect(drafts.rawEntries[futureKey], futureRaw);

      await tester.pumpWidget(const SizedBox.shrink());
    },
  );
}
