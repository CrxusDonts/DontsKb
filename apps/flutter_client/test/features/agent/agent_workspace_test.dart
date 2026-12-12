import 'package:dontskb_client/features/agent/agent_workspace_syntax.dart';

import 'dart:async';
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
import 'package:dontskb_client/features/agent/agent_workspace_cache.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:dontskb_client/features/agent/agent_workspace_data.dart';
import 'package:dontskb_client/features/agent/agent_workspace_selection.dart'
    show agentWorkspaceView;

class WorkspaceApi extends ApiClient {
  WorkspaceApi() : super(origin: Uri.parse('http://localhost'));
  final requested = <String>[];
  var fileName = 'x.csv';
  var contentType = 'text/csv';
  var content = 'a,b\n1,2';
  String? webOrigin = 'https://web.example.test';
  bool includeCommands = true;
  bool includeOutputs = true;
  List<Map<String, dynamic>> files = [];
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
          if (includeOutputs)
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
              'sha256': sha256.convert(utf8.encode(content)).toString(),
              'version': 1,
            },
        ],
        'files': files,
        'commands': [
          if (includeCommands)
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
  Future<Uint8List> getBytesBounded(
    String path,
    int maxBytes, {
    CancelToken? cancelToken,
  }) async {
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
  return vm;
}

void testWorkspaceCodePreview() {
  test(
    'shared syntax preserves Unicode source and stops at the preview limits',
    () async {
      for (final (name, hint, source) in [
        ('chart.json', 'dontskb-chart', '{"标题":"🌿"}'),
        ('Dockerfile', null, 'FROM alpine:3'),
        ('plan.mermaid', null, 'flowchart LR\\n A --> B'),
        ('request.http', null, 'GET /api HTTP/1.1'),
        ('log.console', null, r'$ echo hello'),
        ('source.py', null, 'def greet(): return "你好"'),
      ]) {
        final syntax = await workspaceSyntax(source, name, hint);
        expect(syntax.tokens, isNotNull, reason: name);
        expect(
          syntax.tokens!.tokens.any((token) => token.stack != 0),
          isTrue,
          reason: name,
        );
        expect(syntax.tokens!.code, source);
      }
      expect(
        (await workspaceSyntax('x' * 120001, 'long.ts', null)).tokens,
        isNull,
      );
      expect(
        (await workspaceSyntax('const x=1;\\n' * 7000, 'long.ts', null)).tokens,
        isNull,
      );
      expect(
        (await workspaceSyntax('const x=1;', 'file.unknown', null)).tokens,
        isNull,
      );
    },
  );

  testWidgets(
    'verified TypeScript output shows selectable highlighted source',
    (tester) async {
      final api = WorkspaceApi()
        ..fileName = 'report.ts'
        ..contentType = 'text/plain'
        ..content = 'const title = "你好";';
      final vm = await openWorkspaceOutput(tester, api);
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
  Future<Uint8List> getBytesBounded(
    String path,
    int maxBytes, {
    CancelToken? cancelToken,
  }) async {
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
  const designNotes = 'workspace/design/notes.txt';
  const reviewNotes = 'workspace/review/notes.txt';
  final nestedFiles = [
    for (final path in [designNotes, reviewNotes])
      {'relativePath': path, 'fileName': 'notes.txt', 'role': 'source'},
  ];

  test('file links resolve exact paths and only unambiguous short paths', () {
    expect(findWorkspaceFile(nestedFiles, 'notes.txt'), isNull);
    expect(findWorkspaceFile(nestedFiles, reviewNotes), same(nestedFiles.last));
    expect(
      findWorkspaceFile(nestedFiles, 'design/notes.txt'),
      same(nestedFiles.first),
    );
    expect(findWorkspaceFile(nestedFiles, 'other/notes.txt'), isNull);
    expect(
      findWorkspaceFile([
        nestedFiles.first,
        {...nestedFiles.first, 'version': 2},
      ], 'notes.txt'),
      same(nestedFiles.first),
    );
    final rootFile = {'relativePath': 'notes.txt', 'fileName': 'notes.txt'};
    expect(
      findWorkspaceFile([...nestedFiles, rootFile], 'notes.txt'),
      same(rootFile),
    );
  });

  for (final compact in [false, true]) {
    testWidgets(
      'workspace files use full paths in the ${compact ? 'phone picker' : 'split pane'}',
      (tester) async {
        tester.view.devicePixelRatio = 1;
        tester.view.physicalSize = Size(compact ? 390 : 1024, 844);
        addTearDown(tester.view.reset);
        final api = WorkspaceApi()..files = nestedFiles;
        final vm = await openWorkspaceOutput(tester, api);

        if (compact) {
          await tester.tap(find.byTooltip('浏览产物、文件和终端'));
          await tester.pumpAndSettle();
        }
        await tester.tap(find.byKey(const ValueKey('agent-canvas-tab-files')));
        await tester.pumpAndSettle();
        final root = find.byKey(const ValueKey('agent-file-folder-workspace'));
        Finder branch(String path) =>
            find.byKey(ValueKey('agent-file-folder-workspace/$path'));
        Finder leaf(String path) =>
            find.byKey(ValueKey('agent-file-leaf-$path'));

        expect(root, findsOneWidget);
        expect(branch('design'), findsNothing);
        if (compact) {
          await tester.tap(root);
        } else {
          expect(
            Focus.of(tester.element(find.text('产出文件'))).hasPrimaryFocus,
            isTrue,
          );
          await tester.tap(root);
          await tester.pumpAndSettle();
          expect(
            Focus.of(tester.element(find.text('脚本与过程文件'))).hasPrimaryFocus,
            isTrue,
          );
          await tester.sendKeyEvent(LogicalKeyboardKey.arrowLeft);
          await tester.pumpAndSettle();
          expect(branch('design'), findsNothing);
          await tester.sendKeyEvent(LogicalKeyboardKey.arrowRight);
          await tester.pumpAndSettle();
          expect(branch('design'), findsOneWidget);
          await tester.sendKeyEvent(LogicalKeyboardKey.arrowLeft);
          await tester.pumpAndSettle();
          expect(branch('design'), findsNothing);
          await tester.sendKeyEvent(LogicalKeyboardKey.enter);
        }
        await tester.pumpAndSettle();
        await tester.tap(branch('design'));
        await tester.pumpAndSettle();
        await tester.tap(branch('review'));
        await tester.pumpAndSettle();
        expect(leaf(designNotes), findsOneWidget);
        expect(leaf(reviewNotes), findsOneWidget);
        if (compact) {
          await tester.tap(leaf(reviewNotes));
        } else {
          final focusedFolder = FocusManager.instance.primaryFocus;
          tester.view.physicalSize = const Size(1000, 844);
          await tester.pumpAndSettle();
          expect(FocusManager.instance.primaryFocus, same(focusedFolder));
          await tester.sendKeyEvent(LogicalKeyboardKey.tab);
          await tester.pump();
          await tester.sendKeyEvent(LogicalKeyboardKey.enter);
        }
        await tester.pumpAndSettle();
        expect(find.textContaining('$reviewNotes\n'), findsOneWidget);
        expect(find.textContaining('$designNotes\n'), findsNothing);

        if (compact) {
          expect(root, findsNothing);
          await tester.tap(find.byKey(const ValueKey('agent-file-tree-back')));
          await tester.pumpAndSettle();
        }
        expect(
          tester.widget<Semantics>(leaf(reviewNotes)).properties.selected,
          isTrue,
        );
        expect(
          tester.widget<Semantics>(leaf(designNotes)).properties.selected,
          isFalse,
        );
        await tester.tap(leaf(designNotes));
        await tester.pumpAndSettle();
        expect(find.textContaining('$designNotes\n'), findsOneWidget);
        expect(tester.takeException(), isNull);
        await tester.pumpWidget(const SizedBox.shrink());
        vm.dispose();
      },
    );
  }

  testWorkspaceCodePreview();
  testWidgets(
    'workspace HTML loads external resources after verifying origins and preserves the offline choice',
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
      expect(views.single['externalResources'], isTrue);
      expect(views.single['excludedOrigins'], [
        'http://localhost',
        'https://web.example.test',
      ]);
      expect(find.text('加载外部资源'), findsOneWidget);
      await tester.tap(find.text('加载外部资源'));
      await tester.pumpAndSettle();
      expect(views.last['externalResources'], isFalse);
      await tester.tap(find.text('源码'));
      await tester.pumpAndSettle();
      expect(find.text(source), findsOneWidget);
      expect(find.text('加载外部资源'), findsNothing);
      await tester.tap(find.text('预览'));
      await tester.pumpAndSettle();
      expect(views.last['externalResources'], isFalse);
      await tester.tap(find.text('加载外部资源'));
      await tester.pumpAndSettle();
      expect(views.last['externalResources'], isTrue);
      expect(
        api.requested.where((p) => p == '/api/v1/assets/a/content'),
        hasLength(1),
      );
      await tester.pumpWidget(const SizedBox.shrink());
      AgentAssetMemoryCache.clearForApi(api);
      api.webOrigin = null;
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
      expect(views.last['externalResources'], isFalse);
      expect(views.last['excludedOrigins'], ['http://localhost']);
      expect(find.text('加载外部资源'), findsNothing);
      expect(find.text('无法确认应用地址，当前保持离线隔离。'), findsOneWidget);
      api.webOrigin = 'https://web.example.test';
      await tester.tap(find.text('重试读取地址'));
      await tester.pumpAndSettle();
      expect(views.last['externalResources'], isTrue);
      expect(find.text('加载外部资源'), findsOneWidget);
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
      expect(find.text('report.md'), findsOneWidget);
      expect(find.textContaining('附件内容', findRichText: true), findsOneWidget);
      expect(
        find.textContaining('[图片：示意图]', findRichText: true),
        findsOneWidget,
      );
      expect(find.byType(Image), findsNothing);
      await tester.tap(find.text('源码'));
      await tester.pumpAndSettle();
      expect(find.text(source), findsOneWidget);
      await tester.tap(find.text('预览'));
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
      expect(find.text('figure'), findsOneWidget);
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
    'workspace opens output via authenticated asset, folds materials into files, and exposes terminal tab',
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
      expect(find.textContaining('工作台'), findsNothing);
      expect(find.text('x.csv'), findsOneWidget);
      expect(find.text('a'), findsOneWidget);
      expect(find.text('2'), findsOneWidget);
      expect(api.requested, contains('/api/v1/assets/a/content'));

      // Context strip displays non-empty tabs: 产物 (1), 文件 (2), 终端 (1).
      expect(
        find.byKey(const ValueKey('agent-canvas-tab-outputs')),
        findsOneWidget,
      );
      expect(
        find.byKey(const ValueKey('agent-canvas-tab-files')),
        findsOneWidget,
      );
      expect(
        find.byKey(const ValueKey('agent-canvas-tab-terminal')),
        findsOneWidget,
      );

      await tester.tap(find.byKey(const ValueKey('agent-canvas-tab-terminal')));
      await tester.pump();
      final command = find.text('echo ok');
      final start = tester.getTopLeft(command);
      final fade = find.ancestor(
        of: command,
        matching: find.byType(FadeTransition),
      ).first;
      double opacity() => tester.widget<FadeTransition>(fade).opacity.value;
      expect(opacity(), 0.9);
      await tester.pump(const Duration(milliseconds: 45));
      expect(tester.getTopLeft(command), start);
      expect(opacity(), inExclusiveRange(0.9, 1));
      await tester.pumpAndSettle();
      expect(tester.getTopLeft(command), start);
      expect(opacity(), 1);
      expect(find.text('ok'), findsOneWidget);

      await tester.tap(find.byKey(const ValueKey('agent-canvas-tab-files')));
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
  testWidgets(
    'single deliverable canvas hides redundant secondary strip and shows zero 工作台 text',
    (tester) async {
      final api = WorkspaceApi()
        ..fileName = 'summary.md'
        ..contentType = 'text/markdown'
        ..content = '# 独立产物'
        ..includeCommands = false;
      final vm = await openWorkspaceOutput(tester, api);
      expect(find.text('summary.md'), findsOneWidget);
      expect(find.text('预览'), findsOneWidget);
      expect(find.text('源码'), findsOneWidget);
      expect(find.byTooltip('关闭预览'), findsOneWidget);
      expect(find.textContaining('工作台'), findsNothing);
      // Only 1 deliverable and no extra files/commands -> slim context strip hidden.
      expect(
        find.byKey(const ValueKey('agent-canvas-tab-outputs')),
        findsNothing,
      );
      expect(
        find.byKey(const ValueKey('agent-canvas-tab-files')),
        findsNothing,
      );
      expect(
        find.byKey(const ValueKey('agent-canvas-tab-terminal')),
        findsNothing,
      );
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
    expect(find.text('big.bin'), findsOneWidget);
    expect(find.textContaining('超过 6 MiB'), findsOneWidget);
    expect(find.byTooltip('下载'), findsOneWidget);
    expect(find.text('下载文件'), findsOneWidget);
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
  test('pinned output uses only the exact revision and available digest', () {
    const old = {
      'id': 'o',
      'version': 1,
      'relativePath': 'outputs/report.csv',
      'assetId': 'old',
      'sha256': 'oldHash',
    };
    final latest = {
      ...old,
      'version': 2,
      'assetId': 'new',
      'sha256': 'newHash',
    };
    final data = AgentWorkspaceData.fromJson(
      {
        'id': 'task',
        'goalRevision': 1,
        'workspaceOutputs': [old],
      },
      {
        'taskId': 'task',
        'goalRevision': 1,
        'outputs': [latest],
      },
    );
    Map<String, dynamic>? resolve(int version, String sha) =>
        agentWorkspaceView(data, (
          taskId: 'task',
          tab: AgentWorkspaceTab.outputs,
          outputId: 'o',
          outputVersion: (version: version, sha256: sha),
          filePath: null,
          proposalId: null,
          delegatedTaskId: null,
        ), canReviewProposal: true).active.item;
    expect(data.outputs.single['assetId'], 'new');
    expect(resolve(1, 'oldHash')?['assetId'], 'old');
    expect(resolve(2, 'newHash')?['assetId'], 'new');
    expect(resolve(1, 'newHash'), isNull);
    expect(resolve(3, 'another'), isNull);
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

  testWidgets(
    'proposal-only task invokes onClose from embedded review while outputs+proposal returns to output',
    (tester) async {
      final proposal = {
        'id': 'p1',
        'taskId': 't',
        'goalRevision': 1,
        'kind': 'document_edit',
        'status': 'pending',
        'summary': '更新文章结论',
      };

      // 1. Proposal-only task (outputs empty) -> close callback invokes onClose.
      final proposalOnlyApi = WorkspaceApi()
        ..includeOutputs = false
        ..includeCommands = false;
      final vmOnly = AgentController(proposalOnlyApi);
      vmOnly.snapshot = AgentSnapshot.fromJson({
        'conversation': {'id': 'c'},
        'sequence': 0,
        'tasks': [
          {
            'id': 't',
            'goal': '审阅提案',
            'goalRevision': 1,
            'proposals': [proposal],
          },
        ],
      });
      var closedCount = 0;
      AgentWorkspaceSelection selectionOnly = (
        taskId: 't',
        tab: AgentWorkspaceTab.outputs,
        outputId: null,
        outputVersion: null,
        filePath: null,
        proposalId: 'p1',
        delegatedTaskId: null,
      );
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: AgentWorkspace(
              api: proposalOnlyApi,
              controller: vmOnly,
              initialTaskId: 't',
              selection: selectionOnly,
              onSelectionChanged: (next) => selectionOnly = next,
              onReviewProposal: (_) async {},
              onClose: () => closedCount++,
              buildProposalReview: (_, close) => Center(
                child: TextButton(onPressed: close, child: const Text('返回产物')),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('返回产物'));
      await tester.pumpAndSettle();
      expect(closedCount, 1);
      await tester.pumpWidget(const SizedBox.shrink());
      vmOnly.dispose();

      // 2. Outputs + proposal task -> close callback clears proposalId to return to output without closing canvas.
      final mixedApi = WorkspaceApi()
        ..fileName = 'report.md'
        ..contentType = 'text/markdown'
        ..content = '# 产出文档'
        ..includeCommands = false;
      final vmMixed = AgentController(mixedApi);
      vmMixed.snapshot = AgentSnapshot.fromJson({
        'conversation': {'id': 'c'},
        'sequence': 0,
        'tasks': [
          {
            'id': 't',
            'goal': '审阅提案',
            'goalRevision': 1,
            'proposals': [proposal],
          },
        ],
      });
      var mixedClosedCount = 0;
      AgentWorkspaceSelection selectionMixed = (
        taskId: 't',
        tab: AgentWorkspaceTab.outputs,
        outputId: 'o',
        outputVersion: null,
        filePath: null,
        proposalId: 'p1',
        delegatedTaskId: null,
      );
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: StatefulBuilder(
              builder: (context, setState) => AgentWorkspace(
                api: mixedApi,
                controller: vmMixed,
                initialTaskId: 't',
                selection: selectionMixed,
                onSelectionChanged: (next) =>
                    setState(() => selectionMixed = next),
                onReviewProposal: (_) async {},
                onClose: () => mixedClosedCount++,
                buildProposalReview: (_, close) => Center(
                  child: TextButton(
                    onPressed: close,
                    child: const Text('返回产物'),
                  ),
                ),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('返回产物'));
      await tester.pumpAndSettle();
      expect(mixedClosedCount, 0);
      expect(selectionMixed.proposalId, isNull);
      expect(find.textContaining('产出文档', findRichText: true), findsOneWidget);
      await tester.pumpWidget(const SizedBox.shrink());
      vmMixed.dispose();
    },
  );

  testWidgets(
    'responsive artifact header stays accessible across 360px-540px widths with multi-task switcher, preview toggle, CTA, and copy status',
    (tester) async {
      final messenger =
          TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
      messenger.setMockMethodCallHandler(SystemChannels.platform, (call) async {
        return null;
      });
      addTearDown(
        () => messenger.setMockMethodCallHandler(SystemChannels.platform, null),
      );

      final api = WorkspaceApi()
        ..fileName = 'architecture_overview_report.md'
        ..contentType = 'text/markdown'
        ..content = '# 架构总览'
        ..includeCommands = false;
      final vm = AgentController(api);
      vm.snapshot = AgentSnapshot.fromJson({
        'conversation': {'id': 'c'},
        'sequence': 0,
        'tasks': [
          {'id': 't', 'goal': '第一个任务', 'goalRevision': 1},
          {'id': 't2', 'goal': '第二个任务', 'goalRevision': 1},
        ],
      });

      for (final width in const [360.0, 430.0, 460.0, 520.0, 540.0]) {
        await tester.pumpWidget(
          MaterialApp(
            home: Scaffold(
              body: Align(
                alignment: Alignment.topLeft,
                child: SizedBox(
                  width: width,
                  height: 600,
                  child: AgentWorkspace(
                    api: api,
                    controller: vm,
                    initialTaskId: 't',
                    allowArticleActions: true,
                    onClose: () {},
                    onReviewProposal: (_) async {},
                  ),
                ),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();
        expect(find.text('写入文章'), findsOneWidget);
        await tester.tap(find.byTooltip('更多产物操作'));
        await tester.pumpAndSettle();
        await tester.tap(find.text('复制文本内容'));
        await tester.pumpAndSettle();
        expect(
          tester.takeException(),
          isNull,
          reason: 'workspace width $width',
        );
        expect(find.text('已复制内容'), findsOneWidget);
        await tester.pump(const Duration(seconds: 3));
      }

      await tester.pumpWidget(const SizedBox.shrink());
      vm.dispose();
    },
  );

  test('workspace data separates formal delivered outputs, editable drafts, and scratch files', () {
    final view = AgentWorkspaceData.fromJson(
      {
        'id': 't',
        'goalRevision': 1,
        'deliveries': [
          {
            'deliveryId': 'd1',
            'kind': 'output',
            'label': 'final.md',
            'required': true,
            'status': 'delivered',
            'ref': {
              'refType': 'output',
              'sourceTaskId': 't',
              'outputId': 'o-final',
              'version': 2,
            },
          },
          {
            'deliveryId': 'd2',
            'kind': 'output',
            'label': 'draft.md',
            'required': false,
            'status': 'draft',
            'ref': {
              'refType': 'output',
              'sourceTaskId': 't',
              'outputId': 'o-draft',
              'version': 1,
            },
          },
        ],
      },
      {
        'taskId': 't',
        'goalRevision': 1,
        'inputAssets': [],
        'outputs': [
          {
            'id': 'o-draft',
            'relativePath': 'outputs/draft.md',
            'fileName': 'draft.md',
            'role': 'output',
            'sourceKind': 'auto_scan',
            'version': 1,
            'assetId': 'a-draft',
            'size': 2,
          },
          {
            'id': 'o-final',
            'relativePath': 'outputs/final.md',
            'fileName': 'final.md',
            'role': 'output',
            'sourceKind': 'explicit',
            'version': 2,
            'assetId': 'a-final',
            'size': 2,
          },
          {
            'id': 'o-scratch',
            'relativePath': 'work/debug.py',
            'fileName': 'debug.py',
            'role': 'source',
            'sourceKind': 'auto_scan',
            'assetId': 'a-scratch',
            'size': 2,
          },
        ],
        'files': [],
        'commands': [],
      },
    );
    expect(view.deliveredOutputs.map((e) => e['id']), ['o-final']);
    expect(view.draftOutputs.map((e) => e['id']), ['o-draft']);
    expect(view.scratchFiles.map((e) => e['id']), ['o-scratch']);
    // Formal deliverables sort ahead of drafts inside outputs.
    expect(view.outputs.map((e) => e['id']), ['o-final', 'o-draft']);
  });

  testWidgets(
    'workspace opens cross-task reused material using sourceTaskId from visibleRefs',
    (tester) async {
      final api = WorkspaceApi()
        ..includeOutputs = false
        ..includeCommands = false;
      final vm = AgentController(api);
      vm.snapshot = AgentSnapshot.fromJson({
        'conversation': {'id': 'c'},
        'messages': const [],
        'references': [
          {
            'ref': {
              'refType': 'material',
              'sourceTaskId': 'earlier-task',
              'materialId': 'm',
            },
            'title': '材料',
            'versionLabel': 'r3',
            'sourceTaskId': 'earlier-task',
            'goalRevision': 1,
          },
        ],
        'sequence': 0,
        'tasks': [
          {
            'id': 't',
            'goal': '复用上周资料',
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
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('材料'));
      await tester.pumpAndSettle();
      expect(
        api.requested,
        contains('/api/v1/agent/tasks/earlier-task/materials/m'),
      );
      await tester.pumpWidget(const SizedBox.shrink());
      vm.dispose();
    },
  );

  testWidgets(
    'workspace reuses shared cache across close/reopen, preserves IndexedStack tab state, handles SSE goalRevision bump, and keeps content while switching tasks',
    (tester) async {
      final pngBytes = base64Decode(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGM4ISL5HwAEkgH18UHs7wAAAABJRU5ErkJggg==',
      );
      final api = _LiveStabilityWorkspaceApi(pngBytes);
      addTearDown(api.events.close);
      final vm = AgentController(api);
      await vm.select('c');
      final taskId = ValueNotifier<String>('t1');
      addTearDown(() {
        taskId.dispose();
        vm.dispose();
      });

      Widget buildWorkspace() => MaterialApp(
        home: Scaffold(
          body: ValueListenableBuilder<String>(
            valueListenable: taskId,
            builder: (context, id, _) => AgentWorkspace(
              api: api,
              controller: vm,
              initialTaskId: id,
              selection: (
                taskId: id,
                tab: AgentWorkspaceTab.outputs,
                outputId: null,
                outputVersion: null,
                filePath: null,
                proposalId: null,
                delegatedTaskId: null,
              ),
              onReviewProposal: (_) async {},
            ),
          ),
        ),
      );

      // 1. Open workspace on image output and zoom to 125%.
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: AgentWorkspace(
              api: api,
              controller: vm,
              initialTaskId: 't1',
              onReviewProposal: (_) async {},
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('100%'), findsOneWidget);
      expect(api.assetReads['img-1'], 1);

      await tester.tap(find.byTooltip('放大'));
      await tester.pumpAndSettle();
      expect(find.text('125%'), findsOneWidget);

      // Switch to terminal tab and back -> IndexedStack preserves 125% zoom!
      await tester.tap(find.byKey(const ValueKey('agent-canvas-tab-terminal')));
      await tester.pumpAndSettle();
      expect(find.text('echo ok'), findsOneWidget);

      await tester.tap(find.byKey(const ValueKey('agent-canvas-tab-outputs')));
      await tester.pumpAndSettle();
      expect(find.text('125%'), findsOneWidget);
      expect(api.assetReads['img-1'], 1);

      // 2. SSE bumps goalRevision 1 -> 2: keeps existing content rendered while reloading (never flashes error empty state).
      api.task1GoalRevision = 2;
      api.task1Rev2Gate = Completer<void>();
      api.emitEvent(
        AgentEvent('c', 't1', 2, 'task', {
          'task': {
            'id': 't1',
            'conversationId': 'c',
            'goal': '任务一（续）',
            'goalRevision': 2,
          },
        }),
      );
      await tester.pump();
      await tester.pump();
      expect(find.text('无法读取当前内容'), findsNothing);
      expect(find.text('125%'), findsOneWidget);

      api.task1Rev2Gate!.complete();
      await tester.pumpAndSettle();
      expect(find.text('无法读取当前内容'), findsNothing);
      expect(api.workspaceReads.where((id) => id == 't1').length, 2);

      // 3. Close and reopen workspace with the same api -> hits shared AgentAssetMemoryCache with zero refetch.
      await tester.pumpWidget(const SizedBox.shrink());
      await tester.pumpWidget(buildWorkspace());
      await tester.pumpAndSettle();
      expect(api.assetReads['img-1'], 1);
      expect(find.text('100%'), findsOneWidget);

      // 4. Switching tasks keeps previous content visible while loading task 2 (no skeleton flash).
      api.task2Gate = Completer<void>();
      taskId.value = 't2';
      await tester.pump();
      expect(find.text('无法读取当前内容'), findsNothing);
      expect(find.text('100%'), findsOneWidget);

      api.task2Gate!.complete();
      await tester.pumpAndSettle();
      expect(find.text('second.txt'), findsOneWidget);
      await tester.pumpWidget(const SizedBox.shrink());
    },
  );
}

class _LiveStabilityWorkspaceApi extends ApiClient {
  _LiveStabilityWorkspaceApi(this.pngBytes)
    : super(origin: Uri.parse('http://localhost'));

  final Uint8List pngBytes;
  final events = StreamController<List<int>>.broadcast();
  int task1GoalRevision = 1;
  Completer<void>? task1Rev2Gate;
  Completer<void>? task2Gate;
  final workspaceReads = <String>[];
  final assetReads = <String, int>{};

  void emitEvent(AgentEvent event) {
    final frame =
        'event: ${event.kind}\n'
        'data: ${jsonEncode({'schemaVersion': 2, 'eventId': 'e-${event.sequence}', 'conversationId': event.conversationId, 'taskId': event.taskId, 'sequence': event.sequence, 'kind': event.kind, 'payload': event.payload})}\n\n';
    events.add(utf8.encode(frame));
  }

  @override
  Stream<List<int>> stream(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) => events.stream;

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path == '/api/v1/agent/conversations/c/snapshot') {
      return {
        'conversation': {'id': 'c'},
        'sequence': 1,
        'tasks': [
          {'id': 't1', 'goal': '任务一', 'goalRevision': 1},
          {'id': 't2', 'goal': '任务二', 'goalRevision': 1},
        ],
        'messages': const [],
        'references': const [],
      };
    }
    if (path == '/api/v1/agent/conversations/c/schedules') {
      return const [];
    }
    if (path == '/api/v1/agent/models') {
      return {'profiles': const [], 'defaultProfileId': null};
    }
    if (path == '/api/v1/agent/conversations/c/model') {
      return {'profileId': null};
    }
    if (path == '/api/v1/agent/tasks/t1/workspace') {
      workspaceReads.add('t1');
      if (task1GoalRevision == 2) {
        await task1Rev2Gate?.future;
      }
      return {
        'taskId': 't1',
        'goalRevision': task1GoalRevision,
        'sandbox': null,
        'inputAssets': const [],
        'outputs': [
          {
            'id': 'o1',
            'relativePath': 'outputs/chart.png',
            'workspacePath': 'outputs/chart.png',
            'fileName': 'chart.png',
            'role': 'output',
            'sourceKind': 'explicit',
            'assetId': 'img-1',
            'contentType': 'image/png',
            'size': pngBytes.length,
            'sha256': sha256.convert(pngBytes).toString(),
            'version': 1,
          },
        ],
        'files': const [],
        'commands': [
          {
            'callId': 'cmd-1',
            'state': 'succeeded',
            'command': 'echo ok',
            'stdout': 'ok',
            'stderr': '',
          },
        ],
      };
    }
    if (path == '/api/v1/agent/tasks/t2/workspace') {
      workspaceReads.add('t2');
      await task2Gate?.future;
      final textBytes = utf8.encode('hello second');
      return {
        'taskId': 't2',
        'goalRevision': 1,
        'sandbox': null,
        'inputAssets': const [],
        'outputs': [
          {
            'id': 'o2',
            'relativePath': 'outputs/second.txt',
            'workspacePath': 'outputs/second.txt',
            'fileName': 'second.txt',
            'role': 'output',
            'sourceKind': 'explicit',
            'assetId': 'txt-2',
            'contentType': 'text/plain',
            'size': textBytes.length,
            'sha256': sha256.convert(textBytes).toString(),
            'version': 1,
          },
        ],
        'files': const [],
        'commands': const [],
      };
    }
    return null;
  }

  @override
  Future<Uint8List> getBytesBounded(
    String path,
    int maxBytes, {
    CancelToken? cancelToken,
  }) async {
    if (path.contains('img-1')) {
      assetReads['img-1'] = (assetReads['img-1'] ?? 0) + 1;
      return pngBytes;
    }
    assetReads['txt-2'] = (assetReads['txt-2'] ?? 0) + 1;
    return Uint8List.fromList(utf8.encode('hello second'));
  }
}
