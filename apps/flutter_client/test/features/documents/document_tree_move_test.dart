import 'dart:async';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:dio/dio.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/documents/document_tree_controller.dart';
import 'package:dontskb_client/features/documents/documents_screen.dart';
import 'package:dontskb_client/features/documents/document_tree_move.dart';
import 'package:dontskb_client/features/documents/document_tree_drop_row.dart';

import '../../support/device_clock.dart';

const tree = [
  {'id': 'a', 'parentId': null, 'position': 0},
  {'id': 'b', 'parentId': null, 'position': 1},
  {'id': 'c', 'parentId': null, 'position': 2},
  {'id': 'child', 'parentId': 'a', 'position': 0},
  {'id': 'grand', 'parentId': 'child', 'position': 0},
  {'id': 'other', 'parentId': 'b', 'position': 0},
];
TreeMovePlan? plan(String id, TreeDropKind kind, [String? target]) =>
    resolveTreeMove(
      tree,
      TreeDropIntent(documentId: id, kind: kind, targetId: target),
    );

class MoveFailureApi extends ApiClient {
  MoveFailureApi() : super(origin: Uri.parse('https://example.test'));
  int treeReads = 0;
  Map<String, dynamic>? sent;
  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path == '/api/v1/document-tree') {
      treeReads++;
      return [
        {'id': 'a', 'title': '页面甲', 'parentId': null, 'position': 0},
        {'id': 'b', 'title': '页面乙', 'parentId': null, 'position': 1},
      ];
    }
    if (path == '/api/v1/navigation') return {'recent': [], 'favorites': []};
    throw StateError(path);
  }

  @override
  Future<Object?> put(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    sent = Map<String, dynamic>.from(data as Map);
    throw const ApiException(message: '断线');
  }
}

class TreeActionsApi extends ApiClient {
  TreeActionsApi() : super(origin: Uri.parse('https://api.example.test'));

  Completer<List<dynamic>>? pendingTree;
  final creates = <Map<String, dynamic>>[];
  final moves = <({String path, Object? data})>[];
  final List<Map<String, dynamic>> pages = [
    {'id': 'a', 'title': '页面甲', 'parentId': null, 'position': 0},
    {'id': 'child', 'title': '甲的子页面', 'parentId': 'a', 'position': 0},
    {'id': 'b', 'title': '页面乙', 'parentId': null, 'position': 1},
  ];

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async => switch (path) {
    '/api/v1/document-tree' =>
      pendingTree?.future ?? pages.map((page) => {...page}).toList(),
    '/api/v1/application' => {'webOrigin': 'https://web.example.test'},
    '/api/v1/navigation' => {'recent': [], 'favorites': []},
    _ => throw StateError(path),
  };

  @override
  Future<Object?> post(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    expect(path, '/api/v1/documents');
    final request = Map<String, dynamic>.from(data as Map);
    creates.add(request);
    if (creates.length == 1) throw const ApiException(message: '回执丢失');
    final id = 'created-${creates.length}';
    pages.add({
      'id': id,
      'title': '',
      'parentId': request['parentId'],
      'position': 0,
    });
    return {'id': id};
  }

  @override
  Future<Object?> put(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    moves.add((path: path, data: data));
    return null;
  }
}

Future<void> _openTree(
  WidgetTester tester,
  ApiClient api,
  List<String> opened,
) async {
  await tester.binding.setSurfaceSize(const Size(1200, 900));
  addTearDown(() => tester.binding.setSurfaceSize(null));
  await tester.pumpWidget(
    MaterialApp(
      home: Scaffold(
        body: DocumentsScreen(
          api: api,
          onOpenDocument: opened.add,
          onOpenAgent: (_) {},
        ),
      ),
    ),
  );
  await tester.pumpAndSettle();
}

void main() {
  mockDeviceClock();
  testWidgets('sidebar remembers expanded branches when hidden and restored', (
    tester,
  ) async {
    final api = TreeActionsApi();
    await tester.binding.setSurfaceSize(const Size(1200, 900));
    addTearDown(() => tester.binding.setSurfaceSize(null));

    Widget workspace({bool hidden = false}) => MaterialApp(
      home: Scaffold(
        body: DocumentsScreen(
          api: api,
          hideSidebar: hidden,
          onOpenDocument: (_) {},
          onOpenAgent: (_) {},
        ),
      ),
    );

    await tester.pumpWidget(workspace());
    await tester.pumpAndSettle();
    expect(find.text('甲的子页面'), findsNothing);
    await tester.tap(find.byTooltip('展开页面：页面甲'));
    await tester.pumpAndSettle();
    expect(find.text('甲的子页面'), findsOneWidget);

    await tester.pumpWidget(workspace(hidden: true));
    await tester.pumpAndSettle();
    expect(find.text('页面甲'), findsNothing);
    await tester.pumpWidget(workspace());
    await tester.pumpAndSettle();
    expect(find.text('甲的子页面'), findsOneWidget);
  });

  testWidgets('late tree data reveals only the selected page ancestors', (
    tester,
  ) async {
    final api = TreeActionsApi();
    api.pages.addAll([
      {'id': 'grand', 'title': '孙页面', 'parentId': 'child', 'position': 0},
      {'id': 'other', 'title': '乙的子页面', 'parentId': 'b', 'position': 0},
    ]);
    final pending = api.pendingTree = Completer();
    await tester.binding.setSurfaceSize(const Size(1200, 900));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    Widget workspace(String id) => MaterialApp(
      home: Scaffold(
        body: DocumentsScreen(
          api: api,
          documentId: id,
          onOpenDocument: (_) {},
          onOpenAgent: (_) {},
        ),
      ),
    );
    await tester.pumpWidget(workspace('child'));
    await tester.pump();
    pending.complete(api.pages);
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('tree-drop-child')), findsOneWidget);
    expect(find.byKey(const ValueKey('tree-drop-grand')), findsNothing);
    expect(find.byKey(const ValueKey('tree-drop-other')), findsNothing);

    await tester.tap(find.byTooltip('折叠页面：页面甲'));
    await tester.pumpAndSettle();
    await tester
        .state<DocumentsScreenState>(find.byType(DocumentsScreen))
        .refreshDocumentList();
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('tree-drop-child')), findsNothing);
    await tester.tap(find.byTooltip('展开页面：页面乙'));
    await tester.pumpAndSettle();
    await tester.pumpWidget(workspace('grand'));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('tree-drop-grand')), findsOneWidget);
    expect(find.byKey(const ValueKey('tree-drop-other')), findsOneWidget);
  });

  testWidgets('row menu creates children and binds retries to each parent', (
    tester,
  ) async {
    final api = TreeActionsApi();
    final opened = <String>[];
    await _openTree(tester, api, opened);
    final mouse = await tester.createGesture(kind: PointerDeviceKind.mouse);
    addTearDown(mouse.removePointer);
    await mouse.addPointer();

    Future<void> createUnder(String label) async {
      await mouse.moveTo(tester.getCenter(find.text(label)));
      await tester.pumpAndSettle();
      await tester.tap(find.byTooltip('页面操作：$label'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('新建子页面'));
      await tester.pumpAndSettle();
    }

    await createUnder('页面甲');
    expect(opened, isEmpty);
    await createUnder('页面乙');
    await createUnder('页面甲');
    expect(opened, ['created-2', 'created-3']);
    expect(api.creates.map((item) => item['parentId']), ['a', 'b', 'a']);
    expect(api.creates.first, api.creates.last);
    expect(
      api.creates.first['operationId'],
      isNot(api.creates[1]['operationId']),
    );
  });

  testWidgets('keyboard opens the focused row menu and copies its Web URL', (
    tester,
  ) async {
    final opened = <String>[];
    await _openTree(tester, TreeActionsApi(), opened);
    final row = find.widgetWithText(InkWell, '页面甲');
    tester.widget<InkWell>(row).focusNode!.requestFocus();
    await tester.pump();
    await tester.sendKeyEvent(LogicalKeyboardKey.end);
    await tester.sendKeyDownEvent(LogicalKeyboardKey.shiftLeft);
    await tester.sendKeyEvent(LogicalKeyboardKey.f10);
    await tester.sendKeyUpEvent(LogicalKeyboardKey.shiftLeft);
    await tester.pumpAndSettle();
    String? copied;
    tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
      SystemChannels.platform,
      (method) async {
        if (method.method == 'Clipboard.setData') {
          copied = method.arguments['text'] as String;
        }
        return null;
      },
    );
    addTearDown(
      () => tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
        SystemChannels.platform,
        null,
      ),
    );
    await tester.tap(find.text('复制页面链接'));
    await tester.pumpAndSettle();
    expect(copied, 'https://web.example.test/documents/b');
    expect(opened, isEmpty);
  });

  testWidgets('arrow keys navigate, cancel and commit a keyboard move', (
    tester,
  ) async {
    final api = TreeActionsApi();
    await _openTree(tester, api, []);
    FocusNode focus(String name) =>
        tester.widget<InkWell>(find.widgetWithText(InkWell, name)).focusNode!;
    Future<void> key(LogicalKeyboardKey key) async {
      await tester.sendKeyEvent(key);
      await tester.pumpAndSettle();
    }

    focus('页面甲').requestFocus();
    await tester.pump();
    await key(LogicalKeyboardKey.arrowLeft);
    expect(find.text('甲的子页面'), findsNothing);
    await key(LogicalKeyboardKey.arrowRight);
    expect(find.text('甲的子页面'), findsOneWidget);
    await key(LogicalKeyboardKey.arrowRight);
    expect(focus('甲的子页面').hasPrimaryFocus, isTrue);
    await key(LogicalKeyboardKey.arrowLeft);
    expect(focus('页面甲').hasPrimaryFocus, isTrue);
    await key(LogicalKeyboardKey.end);
    expect(focus('页面乙').hasPrimaryFocus, isTrue);
    await key(LogicalKeyboardKey.space);
    await key(LogicalKeyboardKey.arrowUp);
    expect(find.textContaining('空格确认'), findsOneWidget);
    await key(LogicalKeyboardKey.escape);
    expect(api.moves, isEmpty);
    await key(LogicalKeyboardKey.space);
    await key(LogicalKeyboardKey.arrowUp);
    await key(LogicalKeyboardKey.space);
    expect(api.moves.single.path, '/api/v1/document-tree/b/position');
    expect(api.moves.single.data, {'parentId': 'a', 'position': 0});
  });

  testWidgets('row move excludes descendants and disables the current parent', (
    tester,
  ) async {
    final api = TreeActionsApi();
    await _openTree(tester, api, []);
    final a = find.widgetWithText(InkWell, '页面甲');
    tester.widget<InkWell>(a).focusNode!.requestFocus();
    await tester.pump();
    await tester.sendKeyEvent(LogicalKeyboardKey.arrowLeft);
    await tester.pumpAndSettle();
    await tester.tap(
      a,
      buttons: kSecondaryButton,
      kind: PointerDeviceKind.mouse,
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('移动页面'));
    await tester.pumpAndSettle();
    final picker = find.byKey(const ValueKey('move-document-dialog'));
    final root = find.byKey(const ValueKey('move-target-root'));
    expect(tester.widget<InkWell>(root).onTap, isNull);
    expect(
      find.descendant(of: picker, matching: find.text('甲的子页面')),
      findsNothing,
    );
    await tester.tap(find.descendant(of: picker, matching: find.text('页面乙')));
    await tester.pumpAndSettle();
    expect(api.moves.single.path, '/api/v1/document-tree/a/position');
    expect(api.moves.single.data, {'parentId': 'b', 'position': 0});
  });

  test('same-parent positions are calculated after removal', () {
    expect(plan('c', TreeDropKind.before, 'a')!.position, 0);
    expect(plan('a', TreeDropKind.after, 'c')!.position, 2);
    expect(plan('a', TreeDropKind.before, 'b'), isNull);
    expect(plan('b', TreeDropKind.after, 'a'), isNull);
  });
  test('cross-parent insert and root append preserve intended parent', () {
    final inside = plan('c', TreeDropKind.inside, 'b')!;
    expect(inside.parentId, 'b');
    expect(inside.position, 1);
    final before = plan('c', TreeDropKind.before, 'other')!;
    expect(before.parentId, 'b');
    expect(before.position, 0);
    final root = plan('child', TreeDropKind.root)!;
    expect(root.parentId, isNull);
    expect(root.position, 3);
  });
  test('rejects own descendants even if hidden, stale target, and no-op', () {
    expect(excludedTreeParents(tree, 'a'), {'a', 'child', 'grand'});
    expect(plan('a', TreeDropKind.inside, 'grand'), isNull);
    expect(plan('a', TreeDropKind.before, 'child'), isNull);
    expect(plan('a', TreeDropKind.inside, 'a'), isNull);
    expect(plan('a', TreeDropKind.before, 'missing'), isNull);
    expect(plan('c', TreeDropKind.root), isNull);
  });
  test('uses fresh sibling order rather than original tree positions', () {
    final fresh = [
      ...tree.map((e) => {...e}),
    ];
    fresh.firstWhere((e) => e['id'] == 'a')['position'] = 2;
    fresh.firstWhere((e) => e['id'] == 'b')['position'] = 0;
    fresh.firstWhere((e) => e['id'] == 'c')['position'] = 1;
    final resolved = resolveTreeMove(
      fresh,
      const TreeDropIntent(
        documentId: 'a',
        kind: TreeDropKind.before,
        targetId: 'c',
      ),
    )!;
    expect(resolved.position, 1);
  });
  testWidgets('dragging to a row center chooses the inside target', (
    tester,
  ) async {
    TreeDropIntent? dropped;
    Widget row(String id) => DocumentTreeDropRow(
      documentId: id,
      title: id,
      canDrop: (intent) => intent.documentId != intent.targetId,
      onDrop: (intent) => dropped = intent,
      onDraggingChanged: (_) {},
      child: SizedBox(width: 250, height: 40, child: Text(id)),
    );
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(body: Column(children: [row('a'), row('b')])),
      ),
    );
    final gesture = await tester.startGesture(tester.getCenter(find.text('a')));
    await gesture.moveBy(const Offset(10, 10));
    await tester.pump();
    await gesture.moveTo(tester.getCenter(find.text('b')));
    await tester.pump();
    await gesture.up();
    await tester.pumpAndSettle();
    expect(dropped?.documentId, 'a');
    expect(dropped?.targetId, 'b');
    expect(dropped?.kind, TreeDropKind.inside);
  });
  testWidgets('failed move rereads the server and keeps navigation available', (
    tester,
  ) async {
    final api = MoveFailureApi();
    await tester.binding.setSurfaceSize(const Size(1200, 900));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: DocumentsScreen(
            api: api,
            onOpenDocument: (_) {},
            onOpenAgent: (_) {},
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    final gesture = await tester.startGesture(
      tester.getCenter(find.text('页面甲')),
    );
    await gesture.moveBy(const Offset(10, 10));
    await tester.pump();
    await gesture.moveTo(tester.getCenter(find.text('页面乙')));
    await tester.pump();
    await gesture.up();
    await tester.pumpAndSettle();
    expect(api.sent, {'parentId': 'b', 'position': 0});
    expect(api.treeReads, 3);
    expect(find.text('页面甲'), findsOneWidget);
    expect(find.textContaining('移动结果未确认'), findsOneWidget);
  });
  test('sidebar search queries global search with documents scope', () async {
    final calls = <Map<String, Object?>>[];
    final api = _SidebarSearchApi(calls);
    final controller = DocumentTreeController(
      api: api,
      authenticatedScope: () => 'account',
      onError: (message) {
        if (message != null) fail(message);
      },
      onMoveUnavailable: () {},
    );
    addTearDown(controller.dispose);
    controller.search.text = '搜索';
    await controller.refresh();
    expect(calls, [
      {
        'path': '/api/v1/search',
        'query': {'q': '搜索', 'scope': 'documents', 'limit': 100},
      },
    ]);
    expect(controller.visibleItems.map((item) => (item.id, item.title)), [
      ('doc-1', '搜索命中'),
      ('doc-2', '无标题'),
    ]);
    controller.confirmTitle('doc-2', '更新后');
    expect(controller.visibleItems[1].title, '更新后');
  });
}

class _SidebarSearchApi extends ApiClient {
  _SidebarSearchApi(this.calls)
    : super(origin: Uri.parse('https://api.example.test'));

  final List<Map<String, Object?>> calls;

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    calls.add({'path': path, 'query': query});
    return {
      'items': [
        {
          'type': 'document',
          'documentId': 'doc-1',
          'title': '搜索命中',
          'snippet': '摘要',
        },
        {'type': 'capture', 'captureId': 'cap-1', 'title': '忽略收集'},
        {'type': 'document', 'documentId': 'doc-2', 'title': '', 'snippet': ''},
      ],
      'nextCursor': null,
    };
  }
}
