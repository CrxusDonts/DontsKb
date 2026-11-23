import 'dart:convert';

import 'package:crypto/crypto.dart';
import 'package:dio/dio.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/agent/agent_controller.dart';
import 'package:dontskb_client/features/agent/agent_protocol.dart';
import 'package:dontskb_client/features/agent/agent_workspace.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:dontskb_client/features/agent/agent_workspace_data.dart';

class WorkspaceApi extends ApiClient {
  WorkspaceApi() : super(origin: Uri.parse('http://localhost'));
  final requested = <String>[];
  var fileName = 'x.csv';
  var contentType = 'text/csv';
  var content = 'a,b\n1,2';
  String? webOrigin = 'https://web.example.test';
  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    requested.add(path);
    if (path == '/api/v1/application') {
      return {'webOrigin': webOrigin};
    }
    if (path.endsWith('/workspace')) {
      return {
        'taskId': 't',
        'goalRevision': 1,
        'sandbox': null,
        'inputAssets': [],
        'outputs': [
          {
            'id': 'o',
            'relativePath': 'outputs/$fileName',
            'workspacePath': 'outputs/$fileName',
            'fileName': fileName,
            'role': 'output',
            'sourceKind': 'explicit',
            'assetId': 'a',
            'contentType': contentType,
            'size': utf8.encode(content).length,
          },
        ],
        'files': [],
        'commands': [
          {
            'callId': 'cmd',
            'state': 'succeeded',
            'command': 'echo ok',
            'stdout': 'ok',
            'stderr': '',
          },
        ],
      };
    }
    if (path.endsWith('/materials/m')) {
      return {
        'offset': 0,
        'text': '冻结材料',
        'material': {
          'id': 'm',
          'title': '材料',
          'revision': 3,
          'sha256': 'source-hash',
          'documentId': 'source-document',
          'captureId': null,
          'externalSource': null,
          'characters': 4,
          'readCharacters': 4,
          'byteSize': 12,
          'card': {
            'kind': 'document',
            'subtitle': '修订版本 3',
            'summary': '已冻结的来源摘要',
            'items': [],
          },
        },
      };
    }
    return null;
  }

  @override
  Future<Uint8List> getBytesBounded(String path, int maxBytes) async {
    requested.add(path);
    return Uint8List.fromList(utf8.encode(content));
  }
}

Future<AgentController> openWorkspaceOutput(
  WidgetTester tester,
  WorkspaceApi api,
) async {
  final vm = AgentController(api);
  vm.snapshot = AgentSnapshot.fromJson({
    'conversation': {'id': 'c'},
    'sequence': 0,
    'tasks': [
      {'id': 't', 'goal': '目标', 'goalRevision': 1},
    ],
  });
  await tester.pumpWidget(
    MaterialApp(
      home: Scaffold(
        body: AgentWorkspace(
          api: api,
          controller: vm,
          initialTaskId: 't',
          onReviewProposal: (_) async {},
        ),
      ),
    ),
  );
  await tester.pumpAndSettle();
  await tester.tap(find.text(api.fileName));
  await tester.pumpAndSettle();
  return vm;
}

void testWorkspaceCodePreview() {
  testWidgets(
    'verified TypeScript output shows selectable highlighted source',
    (tester) async {
      const channel = MethodChannel('dontskb/code-preview');
      final messenger =
          TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
      final api = WorkspaceApi()
        ..fileName = 'report.ts'
        ..contentType = 'text/plain'
        ..content = 'const title = "你好";';
      final calls = <MethodCall>[];
      messenger.setMockMethodCallHandler(channel, (call) async {
        calls.add(call);
        return {
          'label': 'TypeScript',
          'spans': [
            [5, 'hljs-keyword'],
            [api.content.length, ''],
          ],
        };
      });
      addTearDown(() => messenger.setMockMethodCallHandler(channel, null));
      final vm = await openWorkspaceOutput(tester, api);
      expect(calls, hasLength(1));
      expect(calls.single.method, 'highlight');
      expect(calls.single.arguments, containsPair('source', api.content));
      expect(calls.single.arguments, containsPair('fileName', api.fileName));
      expect(find.text('TypeScript'), findsOneWidget);
      final code = tester.widget<SelectableText>(
        find.byWidgetPredicate(
          (widget) =>
              widget is SelectableText &&
              widget.textSpan?.toPlainText() == api.content,
        ),
      );
      expect(code.textSpan?.toPlainText(), api.content);
      expect(
        (code.textSpan!.children!.first as TextSpan).style!.color,
        isNotNull,
      );
      await tester.pumpWidget(const SizedBox.shrink());
      vm.dispose();
    },
  );
}

class LargeWorkspaceApi extends ApiClient {
  LargeWorkspaceApi(this.bytes)
    : super(origin: Uri.parse('https://kb.invalid'));
  final Uint8List bytes;
  String? path;
  int? limit;
  @override
  Future<Uint8List> getBytesBounded(String path, int maxBytes) async {
    this.path = path;
    limit = maxBytes;
    return bytes;
  }
}

class LargePreviewApi extends WorkspaceApi {
  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path.endsWith('/workspace')) {
      return {
        'taskId': 't',
        'goalRevision': 1,
        'sandbox': null,
        'inputAssets': [],
        'outputs': [
          {
            'id': 'big',
            'relativePath': 'outputs/big.bin',
            'fileName': 'big.bin',
            'role': 'output',
            'sourceKind': 'explicit',
            'assetId': 'large',
            'contentType': 'application/octet-stream',
            'size': 6 * 1024 * 1024 + 1,
          },
        ],
        'files': [],
        'commands': [],
      };
    }
    return super.get(path, query: query, cancelToken: cancelToken);
  }
}

void main() {
  testWorkspaceCodePreview();
  testWidgets(
    'workspace HTML is offline until explicitly allowed and preserves source',
    (tester) async {
      const source = '<img src="https://cdn.example.test/image.png"><p>报告</p>';
      final api = WorkspaceApi()
        ..fileName = 'report.html'
        ..contentType = 'text/html'
        ..content = source;
      final views = <Map<dynamic, dynamic>>[];
      final messenger =
          TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
      messenger.setMockMethodCallHandler(SystemChannels.platform_views, (
        call,
      ) async {
        if (call.method == 'create') {
          final args = call.arguments as Map;
          expect(args['viewType'], 'dontskb/html-preview');
          final params = const StandardMessageCodec().decodeMessage(
            ByteData.sublistView(args['params'] as Uint8List),
          ) as Map;
          views.add(params);
          await messenger.handlePlatformMessage(
            'dontskb/html-preview-events',
            const StandardMethodCodec().encodeMethodCall(
              MethodCall('status', {
                'viewId': args['id'],
                'status': 'ready',
                'externalOriginCount': 1,
              }),
            ),
            (_) {},
          );
        }
        return null;
      });
      addTearDown(
        () => messenger.setMockMethodCallHandler(
          SystemChannels.platform_views,
          null,
        ),
      );
      final vm = await openWorkspaceOutput(tester, api);
      expect(views.single['externalResources'], isFalse);
      expect(views.single['excludedOrigins'], [
        'http://localhost',
        'https://web.example.test',
      ]);
      expect(find.text('已拦截 1 个外部资源源'), findsOneWidget);
      await tester.tap(find.text('源码'));
      await tester.pumpAndSettle();
      expect(find.text(source), findsOneWidget);
      expect(find.text('允许外部资源'), findsNothing);
      await tester.tap(find.text('预览'));
      await tester.pumpAndSettle();
      expect(views.last['externalResources'], isFalse);
      await tester.tap(find.text('允许外部资源'));
      await tester.pumpAndSettle();
      expect(views.last['externalResources'], isTrue);
      await tester.tap(find.text('恢复离线隔离'));
      await tester.pumpAndSettle();
      expect(views.last['externalResources'], isFalse);
      expect(
        api.requested.where((p) => p == '/api/v1/assets/a/content'),
        hasLength(1),
      );
      await tester.tap(find.text('关闭'));
      await tester.pumpAndSettle();
      api.webOrigin = null;
      await tester.tap(find.text(api.fileName));
      await tester.pumpAndSettle();
      expect(views.last['externalResources'], isFalse);
      expect(views.last['excludedOrigins'], ['http://localhost']);
      expect(find.text('允许外部资源'), findsNothing);
      expect(find.text('无法确认应用地址，当前保持离线隔离。'), findsOneWidget);
      api.webOrigin = 'https://web.example.test';
      await tester.tap(find.text('重试读取地址'));
      await tester.pumpAndSettle();
      expect(views.last['externalResources'], isFalse);
      expect(find.text('允许外部资源'), findsOneWidget);
      await tester.pumpWidget(const SizedBox.shrink());
      vm.dispose();
    },
  );

  testWidgets(
    'workspace TSV shows table limits and switches to the original source',
    (tester) async {
      final source = [
        List.generate(51, (i) => '表头 $i').join('\t'),
        for (var i = 0; i < 201; i++) '第 $i 行\t"带\t制表符"',
      ].join('\r\n');
      final api = WorkspaceApi()
        ..fileName = 'report.tsv'
        ..contentType = 'text/tab-separated-values'
        ..content = source;
      final vm = await openWorkspaceOutput(tester, api);
      expect(find.text('200 行 · 50 列 · TSV（已截断预览）'), findsOneWidget);
      expect(find.text('表头 0'), findsOneWidget);
      expect(find.textContaining('最多预览前 200 行、50 列'), findsOneWidget);
      await tester.tap(find.text('源码'));
      await tester.pumpAndSettle();
      expect(find.text(source), findsOneWidget);
      expect(find.textContaining('最多预览前 200 行、50 列'), findsNothing);
      expect(
        api.requested.where((p) => p == '/api/v1/assets/a/content'),
        hasLength(1),
      );
      await tester.pumpWidget(const SizedBox.shrink());
      vm.dispose();
    },
  );

  testWidgets(
    'workspace Markdown keeps external images as text and can show source',
    (tester) async {
      const source = '# 附件内容\n\n![示意图](https://example.invalid/chart.png)';
      final api = WorkspaceApi()
        ..fileName = 'report.md'
        ..contentType = 'text/markdown'
        ..content = source;
      final vm = AgentController(api);
      vm.snapshot = AgentSnapshot.fromJson({
        'conversation': {'id': 'c'},
        'sequence': 0,
        'tasks': [
          {'id': 't', 'goal': '目标', 'goalRevision': 1},
        ],
      });
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: AgentWorkspace(
              api: api,
              controller: vm,
              initialTaskId: 't',
              onReviewProposal: (_) async {},
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('report.md'));
      await tester.pumpAndSettle();
      expect(find.textContaining('附件内容', findRichText: true), findsOneWidget);
      expect(
        find.textContaining('[图片：示意图]', findRichText: true),
        findsOneWidget,
      );
      expect(find.byType(Image), findsNothing);
      await tester.tap(find.text('源码'));
      await tester.pumpAndSettle();
      expect(find.text(source), findsOneWidget);
      await tester.tap(find.text('阅读'));
      await tester.pumpAndSettle();
      expect(
        find.textContaining('[图片：示意图]', findRichText: true),
        findsOneWidget,
      );
      expect(
        api.requested.where((p) => p == '/api/v1/assets/a/content'),
        hasLength(1),
      );
      await tester.pumpWidget(const SizedBox.shrink());
      vm.dispose();
    },
  );

  testWidgets(
    'workspace recognizes SVG by MIME and exposes its original source',
    (tester) async {
      const source =
          '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10"/>';
      final api = WorkspaceApi()
        ..fileName = 'figure'
        ..contentType = 'image/svg+xml; charset=utf-8'
        ..content = source;
      final messenger =
          TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
      messenger.setMockMethodCallHandler(SystemChannels.platform_views, (
        call,
      ) async {
        if (call.method == 'create') {
          final args = call.arguments as Map;
          expect(args['viewType'], 'dontskb/svg-preview');
          final channel = MethodChannel('dontskb/svg-preview/${args['id']}');
          messenger.setMockMethodCallHandler(
            channel,
            (call) async => call.method == 'waitForImage' ? true : null,
          );
          addTearDown(() => messenger.setMockMethodCallHandler(channel, null));
        }
        return null;
      });
      addTearDown(
        () => messenger.setMockMethodCallHandler(
          SystemChannels.platform_views,
          null,
        ),
      );
      final vm = AgentController(api);
      vm.snapshot = AgentSnapshot.fromJson({
        'conversation': {'id': 'c'},
        'sequence': 0,
        'tasks': [
          {'id': 't', 'goal': '目标', 'goalRevision': 1},
        ],
      });
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: AgentWorkspace(
              api: api,
              controller: vm,
              initialTaskId: 't',
              onReviewProposal: (_) async {},
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('figure'));
      await tester.pumpAndSettle();
      expect(find.text('预览'), findsOneWidget);
      expect(find.text('浅色底'), findsOneWidget);
      expect(find.text('深色底'), findsOneWidget);
      await tester.tap(find.text('源码'));
      await tester.pumpAndSettle();
      expect(find.text(source), findsOneWidget);
      expect(find.text('深色底'), findsNothing);
      expect(
        api.requested.where((p) => p == '/api/v1/assets/a/content'),
        hasLength(1),
      );
      await tester.pumpWidget(const SizedBox.shrink());
      vm.dispose();
    },
  );
  testWidgets(
    'workspace opens output via authenticated asset and reads materials',
    (tester) async {
      final api = WorkspaceApi();
      final openedDocuments = <String>[];
      final vm = AgentController(api);
      vm.snapshot = AgentSnapshot.fromJson({
        'conversation': {'id': 'c'},
        'sequence': 0,
        'tasks': [
          {
            'id': 't',
            'goal': '目标',
            'goalRevision': 1,
            'materials': [
              {'id': 'm', 'title': '材料', 'revision': 3},
            ],
          },
        ],
      });
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: AgentWorkspace(
              api: api,
              controller: vm,
              initialTaskId: 't',
              onReviewProposal: (_) async {},
              onOpenDocument: openedDocuments.add,
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('x.csv'), findsOneWidget);
      await tester.tap(find.text('x.csv'));
      await tester.pumpAndSettle();
      expect(find.text('a'), findsOneWidget);
      expect(find.text('2'), findsOneWidget);
      expect(api.requested, contains('/api/v1/assets/a/content'));
      await tester.tap(find.text('关闭').last);
      await tester.pumpAndSettle();
      await tester.tap(find.text('输入'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('材料'));
      await tester.pumpAndSettle();
      expect(find.text('已冻结的来源摘要'), findsOneWidget);
      expect(find.text('冻结材料'), findsNothing);
      await tester.tap(find.text('查看冻结原文'));
      await tester.pumpAndSettle();
      expect(find.text('冻结材料'), findsOneWidget);
      expect(api.requested, contains('/api/v1/agent/tasks/t/materials/m'));
      await tester.tap(find.text('打开文章'));
      await tester.pumpAndSettle();
      expect(openedDocuments, ['source-document']);
      expect(find.text('已冻结的来源摘要'), findsNothing);
      await tester.pumpWidget(const SizedBox.shrink());
      vm.dispose();
    },
  );
  testWidgets('large file preview disabled while download remains available', (
    tester,
  ) async {
    final api = LargePreviewApi();
    final vm = AgentController(api);
    vm.snapshot = AgentSnapshot.fromJson({
      'conversation': {'id': 'c'},
      'sequence': 0,
      'tasks': [
        {'id': 't', 'goal': '目标', 'goalRevision': 1},
      ],
    });
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: AgentWorkspace(
            api: api,
            controller: vm,
            initialTaskId: 't',
            onReviewProposal: (_) async {},
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('big.bin'));
    await tester.pumpAndSettle();
    expect(find.textContaining('超过 6 MiB'), findsOneWidget);
    expect(
      tester
          .widget<TextButton>(find.widgetWithText(TextButton, '下载'))
          .onPressed,
      isNotNull,
    );
    expect(api.requested.where((p) => p.contains('/assets/')), isEmpty);
    await tester.pumpWidget(const SizedBox.shrink());
    vm.dispose();
  });
  test('workspace projection separates deliverables from source and keeps commands', () {
    final view = AgentWorkspaceData.fromJson(
      {
        'id': 't',
        'goalRevision': 2,
        'materials': [
          {'id': 'm'},
        ],
      },
      {
        'taskId': 't',
        'goalRevision': 2,
        'inputAssets': [
          {'assetId': 'i', 'fileName': 'in.txt', 'size': 1, 'sha256': 'a'},
        ],
        'outputs': [
          {
            'id': 'o',
            'relativePath': 'outputs/result.md',
            'fileName': 'result.md',
            'role': 'output',
            'sourceKind': 'auto_scan',
            'assetId': 'a',
            'size': 2,
            'sha256': 'b',
          },
          {
            'id': 's',
            'relativePath': 'work/run.py',
            'fileName': 'run.py',
            'role': 'source',
            'sourceKind': 'auto_scan',
            'assetId': 'b',
            'size': 1,
          },
        ],
        'files': [],
        'commands': [
          {
            'callId': 'c',
            'state': 'succeeded',
            'command': 'echo',
            'stdout': 'ok',
            'stderr': '',
          },
        ],
      },
    );
    expect(view.outputs.map((x) => x['id']), ['o']);
    expect(
      view.files.map((x) => x['relativePath']),
      containsAll(['outputs/result.md', 'work/run.py']),
    );
    expect(view.commands.single['stdout'], 'ok');
    expect(view.materials.single['id'], 'm');
  });
  test('workspace refuses another task or changed goal revision', () {
    expect(
      () => AgentWorkspaceData.fromJson(
        {'id': 't', 'goalRevision': 2},
        {'taskId': 't', 'goalRevision': 1},
      ),
      throwsStateError,
    );
    expect(
      () => AgentWorkspaceData.fromJson(
        {'id': 't', 'goalRevision': 2},
        {'taskId': 'other', 'goalRevision': 2},
      ),
      throwsStateError,
    );
  });
  test('asset bytes checked against server size and digest', () {
    final bytes = Uint8List.fromList(utf8.encode('hello'));
    expect(
      verifyWorkspaceAsset(bytes, {
        'size': 5,
        'sha256': sha256.convert(bytes).toString(),
      }),
      same(bytes),
    );
    expect(
      () => verifyWorkspaceAsset(bytes, {'size': 4}),
      throwsFormatException,
    );
    expect(
      () => verifyWorkspaceAsset(bytes, {'size': 5, 'sha256': '0' * 64}),
      throwsFormatException,
    );
  });
  test('large declared asset is downloadable, not previewable, with integrity validation', () async {
    final bytes = Uint8List(6 * 1024 * 1024 + 1);
    final digest = sha256.convert(bytes).toString();
    final api = LargeWorkspaceApi(bytes);
    final repository = AgentWorkspaceRepository(api);
    final item = {'assetId': 'large', 'size': bytes.length, 'sha256': digest};
    expect(workspaceCanPreview(item), isFalse);
    expect((await repository.asset(item)).length, bytes.length);
    expect(api.path, '/api/v1/assets/large/content');
    expect(api.limit, bytes.length);
    await expectLater(
      repository.asset({...item, 'sha256': '0' * 64}),
      throwsFormatException,
    );
    await expectLater(
      repository.asset({...item, 'size': 33 * 1024 * 1024}),
      throwsA(isA<StateError>()),
    );
  });
  test('table parser handles BOM, escaped quotes, multiline cells and ragged records', () {
    final csv = WorkspaceDelimitedTable.parse(
      '\ufeffa,,c\r\n"hello, world","x""y"\n"first\nsecond",two,three,four\n\n',
    );
    expect(csv.delimiter, ',');
    expect(csv.headers, ['a', '列 2', 'c', '列 4']);
    expect(csv.rows, [
      ['hello, world', 'x"y'],
      ['first\nsecond', 'two', 'three', 'four'],
    ]);
    expect(csv.truncated, isFalse);
    final tsv = WorkspaceDelimitedTable.parse('名称\t说明\r一\t二\r');
    expect(tsv.delimiter, '\t');
    expect(tsv.rows, [
      ['一', '二'],
    ]);
  });

  test(
    'table parser marks oversized input and preserves whole surrogate pairs',
    () {
      const limit = WorkspaceDelimitedTable.sourceLimit;
      final prefix = 'x' * (limit - 3);
      final text = 'a\n$prefix🙂tail';
      final csv = WorkspaceDelimitedTable.parse(text);
      expect(csv.truncated, isTrue);
      expect(csv.rows.single.single, prefix);
    },
  );
}
