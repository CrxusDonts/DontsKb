import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/agent/agent_excerpt.dart';
import 'package:dontskb_client/features/agent/agent_workspace_image.dart';
import 'package:dontskb_client/features/documents/documents_screen.dart';
import 'package:dontskb_client/platform/editor_messages.g.dart';
import 'package:dontskb_client/platform/editor_view.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('offline SVG renders as an image and preserves its source', (
    tester,
  ) async {
    final http = (await tester.runAsync(
      () => HttpServer.bind(InternetAddress.loopbackIPv4, 0),
    ))!;
    var requests = 0;
    http.listen((request) async {
      requests++;
      request.response.statusCode = 404;
      await request.response.close();
    });
    final source =
        '''
<svg xmlns="http://www.w3.org/2000/svg" width="160" height="80"
  onload="fetch('http://127.0.0.1:${http.port}/script')">
  <rect width="160" height="80" fill="#ffcc45"/>
  <image href="http://127.0.0.1:${http.port}/image" width="80" height="80"/>
</svg>''';
    Future<void> show(String source, Key key) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: AgentWorkspaceImage(
              key: key,
              bytes: Uint8List.fromList(utf8.encode(source)),
              fileName: 'figure.svg',
              svgSource: source,
            ),
          ),
        ),
      );
    }

    Future<void> waitUntil(bool Function() condition) async {
      final deadline = DateTime.now().add(const Duration(seconds: 13));
      while (!condition() && DateTime.now().isBefore(deadline)) {
        await tester.pump(const Duration(milliseconds: 100));
      }
      expect(condition(), isTrue);
    }

    final enabledZoom = find.byWidgetPredicate(
      (widget) =>
          widget is Semantics &&
          widget.properties.button == true &&
          widget.properties.label == '放大' &&
          widget.properties.enabled == true,
      description: '可用的放大按钮',
    );
    bool canZoom() => enabledZoom.evaluate().isNotEmpty;

    try {
      await show(source, const ValueKey('offline-svg'));
      await waitUntil(canZoom);
      for (final control in ['深色底', '浅色底', '跟随主题']) {
        await tester.tap(find.text(control));
        await tester.pump();
        expect(canZoom(), isTrue);
      }
      await tester.tap(find.byTooltip('放大'));
      await tester.pump();
      await tester.tap(find.byTooltip('适应窗口'));
      await tester.pump();
      await tester.tap(find.text('源码'));
      await tester.pumpAndSettle();
      expect(find.text(source), findsOneWidget);
      await tester.tap(find.text('预览'));
      await tester.pump();
      await waitUntil(canZoom);
      expect(requests, 0);

      await show('<svg>broken', const ValueKey('invalid-svg'));
      final failed = find.text('SVG 无法预览，可查看源码或下载。');
      await waitUntil(() => failed.evaluate().isNotEmpty);
      expect(canZoom(), isFalse);
    } finally {
      await tester.pumpWidget(const SizedBox.shrink());
      await tester.runAsync(() => http.close(force: true));
    }
  });

  testWidgets('bundled Tiptap returns the original document across WKWebView', (
    tester,
  ) async {
    final content = <String, dynamic>{
      'type': 'doc',
      'content': [
        {
          'type': 'paragraph',
          'attrs': {'blockId': 'native-integration'},
          'content': [
            {'type': 'text', 'text': 'Mac 编辑器测试'},
          ],
        },
      ],
    };
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: DocumentsScreen(
            api: _EditorDocumentApi(content),
            documentId: 'native-integration',
            sidebarHeader: const SizedBox.shrink(),
            onOpenDocument: (_) {},
            onOpenAgent: (_) {},
            onAskAgentSelection: (_, _) {},
          ),
        ),
      ),
    );
    final controller = tester
        .state<DocumentsScreenState>(find.byType(DocumentsScreen))
        .editorController;
    Map<String, dynamic>? snapshot;
    final deadline = DateTime.now().add(const Duration(seconds: 15));
    while (snapshot == null && DateTime.now().isBefore(deadline)) {
      await tester.pump(const Duration(milliseconds: 150));
      snapshot = await tester.runAsync(
        () async =>
            (await controller.requestDocumentSnapshot())?.content ??
            <String, dynamic>{},
      );
      if (snapshot?.isEmpty == true) snapshot = null;
    }
    expect(snapshot, isNotNull);
    final paragraph = (snapshot!['content'] as List).single as Map;
    expect(paragraph['attrs']['blockId'], 'native-integration');
    expect(paragraph['content'].single['text'], 'Mac 编辑器测试');

    Future<void> openMore() async {
      await tester.tap(find.byTooltip('更多操作'));
      await tester.pumpAndSettle();
    }

    await openMore();
    await tester.tap(find.text('键盘快捷键'));
    await tester.pumpAndSettle();
    expect(find.text('保存当前文章'), findsOneWidget);
    await tester.tap(find.text('关闭'));
    await tester.pumpAndSettle();

    // Observe the menu command and real AppKit/WebKit reply without replacing it.
    final reply = Completer<bool>();
    final messenger = tester.binding.defaultBinaryMessenger;
    const channel =
        'dev.flutter.pigeon.dontskb_client.EditorPlatformApi.focusEditor';
    const codec = EditorPlatformApi.pigeonChannelCodec;
    messenger.setMockMessageHandler(channel, (message) async {
      final arguments = codec.decodeMessage(message) as List;
      final result = await messenger.delegate.send(channel, message);
      if (arguments[2] == EditorFocusTarget.findReplace && !reply.isCompleted) {
        reply.complete((codec.decodeMessage(result) as List).single as bool);
      }
      return result;
    });
    addTearDown(() => messenger.setMockMessageHandler(channel, null));
    expect(await tester.runAsync(controller.focusTitle), isTrue);
    await openMore();
    await tester.tap(find.text('查找与替换'));
    await tester.pumpAndSettle();
    expect(
      await tester.runAsync(
        () => reply.future.timeout(const Duration(seconds: 5)),
      ),
      isTrue,
    );

    expect(await tester.runAsync(controller.focusBody), isTrue);
    expect(await tester.runAsync(controller.focusTitle), isTrue);
    expect(
      await tester.runAsync(() => controller.setTitle('正文工具验收标题')),
      isTrue,
    );
    final withTitle = await tester.runAsync(
      () => controller.requestDocumentSnapshot(),
    );
    expect(withTitle?.title, '正文工具验收标题');
    expect(await tester.runAsync(() => controller.setTitle('正文工具验收')), isTrue);
    expect(await tester.runAsync(controller.focusBody), isTrue);
    await tester.runAsync(() => controller.focusBlock('native-integration'));
    final frozen = await tester.runAsync(
      () => controller.requestDocumentSnapshot(freeze: true),
    );
    expect(frozen?.content, snapshot);
    expect(await tester.runAsync(controller.focusTitle), isFalse);
    expect(await tester.runAsync(controller.focusBody), isFalse);
    expect(await tester.runAsync(controller.openFindReplace), isFalse);
    expect(
      await tester.runAsync(
        () => controller.insertAgentAnswer(
          '冻结期间不插入',
          AgentInsertMode.append,
          null,
        ),
      ),
      AgentInsertResult.unavailable,
    );
    await tester.runAsync(controller.resumeEditing);
    expect(
      (await tester.runAsync(controller.requestDocumentSnapshot))?.content,
      snapshot,
    );
    expect(
      await tester.runAsync(
        () => controller.insertAgentAnswer(
          '## 来自 Agent\n\n保留 **正文格式**。',
          AgentInsertMode.append,
          null,
        ),
      ),
      AgentInsertResult.inserted,
    );
    final editorState = tester.state(find.byType(EditorView));
    final documentScreen = tester.state<DocumentsScreenState>(
      find.byType(DocumentsScreen),
    );
    documentScreen.toggleFocusMode();
    await tester.pumpAndSettle();
    expect(tester.state(find.byType(EditorView)), same(editorState));
    documentScreen.toggleFocusMode();
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('页面目录'));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('收起页面详情'));
    await tester.pumpAndSettle();
    expect(tester.state(find.byType(EditorView)), same(editorState));
    final updated =
        (await tester.runAsync(controller.requestDocumentSnapshot))!
                .content['content']
            as List;
    expect(updated.first, paragraph);
    expect(updated[1]['type'], 'heading');
    expect(updated[1]['content'].single['text'], '来自 Agent');
    expect(updated.last['content'][1]['marks'].single['type'], 'bold');
  });

  testWidgets(
    'block links preview in place and retain the native navigation target',
    (tester) async {
      const document = '4f9bdb07-007b-4986-b6bb-04f3c5f7e98c';
      const other = 'c91446c4-82b3-4b46-94af-1c2679a4d5ee';
      const block = '目标/段落?一';
      final api = _EditorDocumentApi(
        {
          'type': 'doc',
          'content': [
            {
              'type': 'paragraph',
              'attrs': {'blockId': block},
              'content': [
                {'type': 'text', 'text': '块链接目标'},
              ],
            },
          ],
        },
        documentId: document,
        previewDocumentId: other,
      );
      const send = 'dev.flutter.pigeon.dontskb_client.EditorPlatformApi.send';
      const receive =
          'dev.flutter.pigeon.dontskb_client.EditorFlutterApi.receive';
      const codec = EditorPlatformApi.pigeonChannelCodec;
      final messenger = tester.binding.defaultBinaryMessenger;
      final targetCommands = <Map<String, dynamic>>[];
      final summaries = <Map<String, dynamic>>[];
      ({int view, String session})? editor;
      int? previewView;
      bool? blockLinksEnabled;
      bool? referencePreviewEnabled;
      messenger.setMockMessageHandler(send, (message) async {
        final args = codec.decodeMessage(message) as List;
        final event = jsonDecode(args[1] as String) as Map<String, dynamic>;
        if (event['type'] == 'open' && event['readOnly'] == true) {
          previewView = args[0] as int;
        } else if (event['type'] == 'open') {
          blockLinksEnabled = event['blockLinksEnabled'] as bool?;
          referencePreviewEnabled = event['referencePreviewEnabled'] as bool?;
          editor = (view: args[0] as int, session: event['session'] as String);
        } else if (event['type'] == 'focusBlock') {
          targetCommands.add({...event, 'view': args[0]});
        } else if (event['type'] == 'documentPreview') {
          summaries.add(event);
        }
        return messenger.delegate.send(send, message);
      });
      final copied = <String>[];
      messenger.setMockMethodCallHandler(SystemChannels.platform, (call) async {
        if (call.method == 'Clipboard.setData') {
          copied.add((call.arguments as Map)['text'] as String);
        }
        return null;
      });
      addTearDown(() {
        messenger.setMockMessageHandler(send, null);
        messenger.setMockMethodCallHandler(SystemChannels.platform, null);
      });

      (String, String)? opened;
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: DocumentsScreen(
              api: api,
              documentId: document,
              hideSidebar: true,
              onOpenDocument: (_) =>
                  fail('The block id should accompany opening the document.'),
              onOpenDocumentBlock: (doc, block) => opened = (doc, block),
              onOpenAgent: (_) {},
            ),
          ),
        ),
      );
      Future<void> waitUntil(bool Function() done) async {
        final deadline = DateTime.now().add(const Duration(seconds: 10));
        while (!done() && DateTime.now().isBefore(deadline)) {
          await tester.pump(const Duration(milliseconds: 100));
        }
        expect(done(), isTrue);
      }

      final screen = tester.state<DocumentsScreenState>(
        find.byType(DocumentsScreen),
      );
      await waitUntil(() => editor != null && screen.editorController.isOpen);
      expect(blockLinksEnabled, isTrue);
      expect(referencePreviewEnabled, isTrue);
      Future<void> fromEditor(String type, Map<String, Object> fields) async {
        final target = editor!;
        await messenger.handlePlatformMessage(
          receive,
          codec.encodeMessage([
            target.view,
            jsonEncode({
              'version': 1,
              'type': type,
              'session': target.session,
              ...fields,
            }),
          ]),
          null,
        );
      }

      await fromEditor('copyBlockLink', {'blockId': block});
      await waitUntil(() => copied.isNotEmpty);
      final link = Uri.parse(copied.single);
      expect(link.origin, 'https://web.example.invalid');
      expect(link.pathSegments, ['documents', document]);
      expect(link.queryParameters, {'block': block});

      await fromEditor('openInternalLink', {
        'documentId': document,
        'blockId': block,
      });
      await waitUntil(() => targetCommands.isNotEmpty);
      expect(targetCommands.single, containsPair('blockId', block));
      expect(targetCommands.single, containsPair('highlight', true));
      expect(opened, isNull);

      await fromEditor('openInternalLink', {
        'documentId': document,
        'blockId': '已删除',
      });
      await waitUntil(() => find.text('目标块已不存在').evaluate().isNotEmpty);
      expect(
        await tester.runAsync(
          () => screen.editorController.setTitle('未保存的文章标题'),
        ),
        isTrue,
      );
      await fromEditor('titleChanged', {'title': '未保存的文章标题'});
      await tester.pump();
      final fields = {'documentId': other, 'blockId': block};
      final confirm = find.text('文档尚未保存');

      await fromEditor('requestDocumentPreview', {
        'documentId': other,
        'requestId': 17,
      });
      await waitUntil(() => summaries.isNotEmpty);
      expect(summaries.single, containsPair('excerpt', '块链接目标'));
      expect(summaries.single, containsPair('requestId', 17));

      await fromEditor('peekInternalLink', fields);
      await waitUntil(
        () =>
            previewView != null &&
            targetCommands.any(
              (event) =>
                  event['view'] == previewView && event['blockId'] == block,
            ),
      );
      expect(find.text('引用页面'), findsOneWidget);
      expect(confirm, findsNothing);
      await tester.tap(find.byTooltip('关闭预览'));
      await tester.pumpAndSettle();
      expect(screen.session!.current.title, '未保存的文章标题');
      expect(opened, isNull);

      await fromEditor('peekInternalLink', fields);
      await waitUntil(() => find.text('引用页面').evaluate().isNotEmpty);
      await tester.pumpAndSettle();
      // Keep this navigation assertion independent of the autosave debounce.
      expect(
        await tester.runAsync(
          () => screen.editorController.setTitle('仍待保存的文章标题'),
        ),
        isTrue,
      );
      screen.session!.change(title: '仍待保存的文章标题');
      await tester.tap(find.text('在当前页打开'));
      await waitUntil(() => confirm.evaluate().isNotEmpty);
      await tester.pumpAndSettle();
      await tester.tap(find.text('返回编辑'));
      await tester.pumpAndSettle();
      expect(opened, isNull);
      expect(screen.session!.current.title, '仍待保存的文章标题');

      expect(
        await tester.runAsync(
          () => screen.editorController.setTitle('重新确认的文章标题'),
        ),
        isTrue,
      );
      await fromEditor('titleChanged', {'title': '重新确认的文章标题'});
      await tester.pump();
      await fromEditor('openInternalLink', fields);
      await waitUntil(() => confirm.evaluate().isNotEmpty);
      await tester.pumpAndSettle();
      await tester.tap(find.text('保存并继续'));
      await waitUntil(() => opened != null);
      expect(opened, (other, block));
      expect(screen.session!.revision, 2);
    },
  );

  testWidgets(
    'blog preview renders authorized media and ignores network and script',
    (tester) async {
      final http = (await tester.runAsync(
        () => HttpServer.bind(InternetAddress.loopbackIPv4, 0),
      ))!;
      var requests = 0;
      http.listen((request) async {
        requests++;
        request.response.statusCode = 404;
        await request.response.close();
      });

      const channel = MethodChannel('dontskb/blog-preview-events');
      final events = <int, String>{};
      channel.setMethodCallHandler((call) async {
        final args = call.arguments as Map;
        events[args['viewId'] as int] = call.method;
      });
      const approved = 'f3aa46ab-4034-46d7-a342-47cd22db5350';
      const unknown = 'f2ccf73a-921e-405b-934d-63be512b10e3';
      final media = [
        {
          'key': approved,
          'mimeType': 'image/png',
          'bytes': base64Decode(
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGM4ISL5HwAEkgH18UHs7wAAAABJRU5ErkJggg==',
          ),
        },
      ];

      Future<String?> show(String image, Key key, {bool site = false}) async {
        int? viewId;
        await tester.pumpWidget(
          MaterialApp(
            home: Scaffold(
              body: AppKitView(
                key: key,
                viewType: 'dontskb/blog-preview',
                creationParamsCodec: const StandardMessageCodec(),
                creationParams: {
                  'content': site
                      ? {
                          'kind': 'site',
                          'name': '隔离站点',
                          'tagline': '研究笔记',
                          'role': '作者',
                          'introduction': '站点介绍',
                          'links': [
                            {
                              'label': 'GitHub',
                              'url': 'https://github.com/example',
                            },
                          ],
                          'avatar': 'dontskb-blog-media://preview/$approved',
                        }
                      : {'kind': 'post', 'title': '隔离文章', 'summary': '内容摘要'},
                  'html':
                      '''<h2>隔离发布预览</h2>
                  <figure><img src="dontskb-blog-media://preview/$image" alt="私有附件"
                    onload="new Image().src='dontskb-blog-media://preview/$unknown'"></figure>
                  <pre><code class="language-javascript">const example = 42;</code></pre>
                  <img src="http://127.0.0.1:${http.port}/network.png">
                  <script>new Image().src='dontskb-blog-media://preview/$unknown';</script>
                  ''',
                  'media': media,
                },
                onPlatformViewCreated: (id) => viewId = id,
              ),
            ),
          ),
        );
        final deadline = DateTime.now().add(const Duration(seconds: 10));
        while (events[viewId] == null && DateTime.now().isBefore(deadline)) {
          await tester.pump(const Duration(milliseconds: 100));
        }
        return events[viewId];
      }

      try {
        final actual = await show(approved, const ValueKey('approved'));
        expect(actual, 'ready', reason: 'Observed preview events: $events');
        expect(
          await show(approved, const ValueKey('site'), site: true),
          'ready',
        );
        expect(await show(unknown, const ValueKey('unknown')), 'failed');
        expect(requests, 0);
      } finally {
        channel.setMethodCallHandler(null);
        await tester.runAsync(() => http.close(force: true));
      }
    },
  );

  testWidgets(
    'Draw.io wrapper rejects invalid source before the canvas opens',
    (tester) async {
      final events = await observeDrawio(
        tester,
        source: '<!DOCTYPE mxfile><mxfile/>',
        timeout: const Duration(seconds: 10),
      );
      expect(events, contains(containsPair('message', '无法打开图表源文件。')));
      expect(events, isNot(contains(containsPair('type', 'canvasReady'))));
    },
  );

  testWidgets('Draw.io canvas opens in an isolated macOS view', (tester) async {
    final events = await observeDrawio(
      tester,
      timeout: const Duration(seconds: 35),
    );
    expect(events, contains(containsPair('type', 'canvasReady')));
  }, skip: !const bool.fromEnvironment('DONTS_TEST_DRAWIO_LIVE'));

  testWidgets('isolated native HTML executes the guest and reports failures', (
    tester,
  ) async {
    const channel = MethodChannel('dontskb/html-preview-events');
    final events = <int, String>{};
    channel.setMethodCallHandler((call) async {
      if (call.method == 'status' && call.arguments is Map) {
        final args = call.arguments as Map;
        events[args['viewId'] as int] = args['status'] as String;
      }
    });
    Future<String?> preview(String html, ValueKey<String> key) async {
      int? view;
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: AppKitView(
              key: key,
              viewType: 'dontskb/html-preview',
              creationParamsCodec: const StandardMessageCodec(),
              creationParams: {
                'html': html,
                'externalResources': false,
                'excludedOrigins': ['https://example.invalid'],
              },
              onPlatformViewCreated: (id) => view = id,
            ),
          ),
        ),
      );
      final deadline = DateTime.now().add(const Duration(seconds: 16));
      while (events[view] == null && DateTime.now().isBefore(deadline)) {
        await tester.pump(const Duration(milliseconds: 120));
      }
      return events[view];
    }

    try {
      expect(
        await preview('<p>Native preview</p>', const ValueKey('ready')),
        'ready',
      );
      expect(
        await preview(
          '<script>throw new Error("Synthetic preview failure");</script>',
          const ValueKey('error'),
        ),
        'error',
      );
    } finally {
      channel.setMethodCallHandler(null);
    }
  });
}

class _EditorDocumentApi extends ApiClient {
  _EditorDocumentApi(
    this.editor, {
    this.documentId = 'native-integration',
    this.previewDocumentId,
  }) : super(origin: Uri.parse('https://example.invalid'));

  final Map<String, dynamic> editor;
  final String documentId;
  final String? previewDocumentId;

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async => switch (path) {
    '/api/v1/document-tree' => [],
    '/api/v1/navigation' => {'favorites': []},
    '/api/v1/application' => {'webOrigin': 'https://web.example.invalid'},
    _ when path == '/api/v1/documents/$documentId' => {
      'title': '正文工具验收',
      'revision': 1,
      'content': {'schemaVersion': 4, 'editor': editor},
    },
    _
        when previewDocumentId != null &&
            path == '/api/v1/documents/$previewDocumentId' =>
      {
        'title': '引用页面',
        'content': {'schemaVersion': 4, 'editor': editor},
      },
    _
        when previewDocumentId != null &&
            path == '/api/v1/documents/$previewDocumentId/tags' =>
      [
        {'name': '引用'},
      ],
    _ => throw StateError(path),
  };

  @override
  Future<Object?> post(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async => null;

  @override
  Future<Object?> put(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async => {'revision': 2};
}

Future<List<Map>> observeDrawio(
  WidgetTester tester, {
  String? source,
  required Duration timeout,
}) async {
  const channel = MethodChannel('dontskb/drawio-events');
  final events = <int, List<Map>>{};
  channel.setMethodCallHandler((call) async {
    final args = call.arguments as Map;
    final event = jsonDecode(args['json'] as String) as Map;
    events.putIfAbsent(args['viewId'] as int, () => []).add(event);
  });
  try {
    int? id;
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: AppKitView(
            viewType: 'dontskb/drawio',
            creationParamsCodec: const StandardMessageCodec(),
            creationParams: {'source': ?source},
            onPlatformViewCreated: (view) => id = view,
          ),
        ),
      ),
    );
    final deadline = DateTime.now().add(timeout);
    while (DateTime.now().isBefore(deadline)) {
      final current = events[id];
      if (current != null &&
          current.any(
            (event) => ['canvasReady', 'error'].contains(event['type']),
          )) {
        return current;
      }
      await tester.pump(const Duration(milliseconds: 100));
    }
    return events[id] ?? const [];
  } finally {
    channel.setMethodCallHandler(null);
  }
}
