import 'package:dio/dio.dart';
import 'package:dontskb_client/app/workspace_navigation.dart';
import 'package:dontskb_client/app/workspace_shell.dart';
import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/agent/agent_page_reference.dart';
import 'package:dontskb_client/features/documents/all_documents_view.dart';
import 'package:dontskb_client/features/documents/document_mobile_top_bar.dart';
import 'package:dontskb_client/features/documents/document_tree_drop_row.dart';
import 'package:dontskb_client/features/documents/document_tree_row.dart';
import 'package:dontskb_client/features/documents/document_tree_sidebar.dart';
import 'package:dontskb_client/features/documents/documents_screen.dart';
import 'package:dontskb_client/features/documents/foldable_documents_split_pane.dart';
import 'package:dontskb_client/features/documents/mobile_documents_hub.dart';
import 'package:dontskb_client/features/documents/workspace_home.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

import 'support/device_clock.dart';

class _DocsRedesignApi extends ApiClient {
  _DocsRedesignApi({
    List<Map<String, dynamic>>? initialPages,
    List<Map<String, dynamic>>? favorites,
    List<Map<String, dynamic>>? recent,
  }) : pages = initialPages ?? _defaultPages(),
       favorites =
           favorites ??
           [
             {'id': 'doc-1', 'title': 'Multi-Agent 体系'},
             {'id': 'doc-2', 'title': '产品共识'},
           ],
       recent =
           recent ??
           [
             {
               'id': 'doc-1',
               'title': 'Multi-Agent 体系',
               'visitedAt': DateTime.now()
                   .subtract(const Duration(minutes: 12))
                   .toUtc()
                   .toIso8601String(),
             },
             {
               'id': 'doc-2',
               'title': '产品共识',
               'updatedAt': DateTime.now()
                   .subtract(const Duration(hours: 3))
                   .toUtc()
                   .toIso8601String(),
             },
           ],
       super(origin: Uri.parse('https://api.example.test'));

  final List<Map<String, dynamic>> pages;
  final List<Map<String, dynamic>> favorites;
  final List<Map<String, dynamic>> recent;
  final List<Map<String, dynamic>> createdRequests = [];
  final List<String> movedPaths = [];
  final List<String> trashedIds = [];

  static List<Map<String, dynamic>> _defaultPages() => [
    {'id': 'folder-1', 'title': '技术文档', 'parentId': null, 'position': 0},
    {'id': 'doc-1', 'title': 'Multi-Agent 体系', 'parentId': 'folder-1', 'position': 0},
    {'id': 'doc-2', 'title': '产品共识', 'parentId': null, 'position': 1},
    for (var i = 3; i <= 18; i++)
      {'id': 'doc-$i', 'title': '工作笔记 $i', 'parentId': null, 'position': i - 1},
  ];

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path == '/api/v1/document-tree') {
      return [for (final p in pages) Map<String, dynamic>.from(p)];
    }
    if (path == '/api/v1/navigation') {
      return {'favorites': favorites, 'recent': recent};
    }
    if (path == '/api/v1/documents') {
      return [
        for (final p in pages)
          {
            'id': p['id'],
            'title': p['title'],
            'updatedAt': '2026-12-07T08:00:00Z',
          },
      ];
    }
    if (path == '/api/v1/tags') {
      return [
        {'id': 't1', 'name': '架构'},
      ];
    }
    if (path == '/api/v1/application') {
      return {'webOrigin': 'https://web.example.test'};
    }
    if (path == '/api/v1/workspace/activity') {
      return {
        'from': '2026-11-08',
        'to': '2026-12-07',
        'editedPages': 5,
        'newCaptures': 3,
        'activeDays': 4,
        'activeConversations': 2,
        'modelRequests': 12,
        'knownTokens': 1000,
        'unknownRequests': 0,
        'days': <Object>[],
      };
    }
    if (path.startsWith('/api/v1/documents/')) {
      final id = Uri.decodeComponent(
        path.substring('/api/v1/documents/'.length),
      );
      final found = pages.cast<Map<String, dynamic>?>().firstWhere(
        (p) => p?['id'] == id,
        orElse: () => null,
      );
      return {
        'id': id,
        'title': found?['title'] ?? '示例文档',
        'revision': 2,
        'content': {
          'schemaVersion': 4,
          'editor': {
            'type': 'doc',
            'content': [
              {
                'type': 'paragraph',
                'attrs': {'blockId': 'b-1'},
                'content': [
                  {'type': 'text', 'text': '示例正文'},
                ],
              },
            ],
          },
        },
      };
    }
    return <String, dynamic>{};
  }

  @override
  Future<Object?> post(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path == '/api/v1/documents') {
      final req = Map<String, dynamic>.from(data as Map);
      createdRequests.add(req);
      final id = 'created-${createdRequests.length}';
      pages.add({
        'id': id,
        'title': req['title'] ?? '',
        'parentId': req['parentId'],
        'position': pages.length,
      });
      return {'id': id};
    }
    if (path.endsWith('/visit')) {
      final id = path.split('/')[4];
      final timestamp = DateTime.now().toUtc().toIso8601String();
      recent.removeWhere((page) => page['id'] == id);
      recent.insert(0, {
        ...pages.firstWhere((page) => page['id'] == id),
        'visitedAt': timestamp,
      });
      return {'documentId': id, 'visitedAt': timestamp};
    }
    if (path.endsWith('/trash')) {
      final id = path
          .substring('/api/v1/documents/'.length)
          .replaceFirst('/trash', '');
      trashedIds.add(id);
      pages.removeWhere((p) => p['id'] == id);
      return {'ok': true};
    }
    return <String, dynamic>{};
  }

  @override
  Future<Object?> put(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path.endsWith('/favorite')) {
      final id = path.split('/')[4];
      final add = (data as Map)['favorite'] == true;
      favorites.removeWhere((page) => page['id'] == id);
      if (add) {
        favorites.insert(0, pages.firstWhere((page) => page['id'] == id));
      }
      return {'documentId': id, 'favorite': add};
    }
    movedPaths.add(path);
    return null;
  }
}

Widget _wrapApp(
  Widget child, {
  WorkspaceMobileNavSlotController? mobileNavController,
}) {
  Widget body = child;
  if (mobileNavController != null) {
    body = WorkspaceMobileNavScope(
      controller: mobileNavController,
      bottomClearance: 0,
      child: body,
    );
  }
  return buildWorkspaceShadApp(
    themeMode: ThemeMode.light,
    appBuilder: (_) => MaterialApp(
      theme: workspaceTheme(Brightness.light),
      builder: (_, inner) => ShadAppBuilder(child: inner),
      home: Scaffold(body: body),
    ),
  );
}

void _setViewport(WidgetTester tester, Size size) {
  tester.view.physicalSize = size;
  tester.view.devicePixelRatio = 1.0;
  addTearDown(tester.view.resetPhysicalSize);
  addTearDown(tester.view.resetDevicePixelRatio);
}

void main() {
  mockDeviceClock();

  setUp(() => KbMotion.disableContinuousAnimations = true);
  tearDown(() => KbMotion.disableContinuousAnimations = false);

  testWidgets(
    'touch document tree removes Draggable/DragTarget, scrolls smoothly without triggering moves, uses 48dp rows, caps depth indent, and opens action sheet via ··· and long-press',
    (tester) async {
      _setViewport(tester, const Size(424, 622));

      final deepPages = <Map<String, dynamic>>[
        {'id': 'd0', 'title': '根文件夹', 'parentId': null, 'position': 0},
        {'id': 'd1', 'title': '一层', 'parentId': 'd0', 'position': 0},
        {'id': 'd2', 'title': '二层', 'parentId': 'd1', 'position': 0},
        {'id': 'd3', 'title': '三层', 'parentId': 'd2', 'position': 0},
        {'id': 'd4', 'title': '四层', 'parentId': 'd3', 'position': 0},
        {'id': 'd5', 'title': '五层', 'parentId': 'd4', 'position': 0},
        {'id': 'd6', 'title': '六层', 'parentId': 'd5', 'position': 0},
        {'id': 'd7', 'title': '七层', 'parentId': 'd6', 'position': 0},
        for (var i = 1; i <= 16; i++)
          {'id': 'extra-$i', 'title': '额外文档 $i', 'parentId': null, 'position': i},
      ];
      final api = _DocsRedesignApi(initialPages: deepPages);
      final opened = <String>[];

      String? copiedUrl;
      tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
        SystemChannels.platform,
        (call) async {
          if (call.method == 'Clipboard.setData') {
            copiedUrl = (call.arguments as Map)['text'] as String?;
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

      await tester.pumpWidget(
        _wrapApp(
          DocumentsScreen(
            api: api,
            isMobile: true,
            onOpenDocument: opened.add,
            onOpenAgent: (_) {},
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Zero Draggable / DragTarget / AgentReferenceGrip in touch tree!
      expect(find.byType(Draggable<String>), findsNothing);
      expect(find.byType(DragTarget<String>), findsNothing);
      expect(find.byType(Draggable<AgentPageReference>), findsNothing);

      // Verify 48dp row height, 44x44 chevron, and always-visible 44x44 ···.
      final rootRow = find.byKey(const ValueKey('tree-touch-row-d0'));
      expect(rootRow, findsOneWidget);
      expect(tester.getSize(rootRow).height, greaterThanOrEqualTo(48.0));

      final chevron = find.byKey(const ValueKey('tree-touch-toggle-d0'));
      expect(chevron, findsOneWidget);
      expect(tester.getSize(chevron), const Size(44, 44));

      final moreBtn = find.byKey(const ValueKey('tree-touch-more-d0'));
      expect(moreBtn, findsOneWidget);
      expect(tester.getSize(moreBtn), const Size(44, 44));

      // Expand deep tree and verify depth indent is capped at min(depth, 5) * 14 + 4.
      for (final id in ['d0', 'd1', 'd2', 'd3', 'd4', 'd5', 'd6']) {
        await tester.tap(find.byKey(ValueKey('tree-touch-toggle-$id')));
        await tester.pumpAndSettle();
      }
      final d5TitleX = tester.getTopLeft(find.text('五层')).dx;
      final d6TitleX = tester.getTopLeft(find.text('六层')).dx;
      // Depth 5 & 6 both have children (chevron 44) and hit the depth-5 cap!
      expect((d6TitleX - d5TitleX).abs(), lessThan(0.5));

      // Vertical finger drag scrolls ListView cleanly without triggering any move API!
      final listFinder = find.byKey(const ValueKey('document-touch-tree-listview'));
      final scrollable = tester.state<ScrollableState>(
        find.descendant(of: listFinder, matching: find.byType(Scrollable)).first,
      );
      expect(scrollable.position.pixels, 0);
      await tester.drag(listFinder, const Offset(0, -260));
      await tester.pumpAndSettle();
      expect(scrollable.position.pixels, greaterThan(100));
      expect(api.movedPaths, isEmpty);

      // Scroll back to top and test ··· opening the native Bottom Sheet.
      await tester.drag(listFinder, const Offset(0, 300));
      await tester.pumpAndSettle();

      await tester.tap(find.byKey(const ValueKey('tree-touch-more-d0')));
      await tester.pumpAndSettle();
      expect(
        find.byKey(const ValueKey('document-tree-mobile-sheet')),
        findsOneWidget,
      );
      expect(find.text('新建子页面'), findsOneWidget);
      expect(find.text('移动到…'), findsOneWidget);
      expect(find.text('复制页面链接'), findsOneWidget);
      expect(find.text('分享链接'), findsOneWidget);
      expect(find.text('移到回收站'), findsOneWidget);

      await tester.tap(find.text('复制页面链接'));
      await tester.pumpAndSettle();
      expect(copiedUrl, 'https://web.example.test/documents/d0');
      // Let copy toast dismiss so it doesn't obscure bottom-sheet rows on 622dp cover screen.
      await tester.pump(const Duration(seconds: 4));
      await tester.pumpAndSettle();

      // Long-pressing the row opens the same native Bottom Sheet & creates child.
      await tester.longPress(find.byKey(const ValueKey('tree-touch-row-d0')));
      await tester.pumpAndSettle();
      expect(
        find.byKey(const ValueKey('document-tree-mobile-sheet')),
        findsOneWidget,
      );
      await tester.tap(find.text('新建子页面'));
      await tester.pumpAndSettle();
      expect(api.createdRequests.single['parentId'], 'd0');
      expect(opened, ['created-1']);

      // Long-press and trash a non-open document via Bottom Sheet.
      await tester.longPress(find.byKey(const ValueKey('tree-touch-row-d1')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('移到回收站'));
      await tester.pumpAndSettle();
      // Confirm dialog
      await tester.tap(find.widgetWithText(ShadButton, '移到回收站'));
      await tester.pumpAndSettle();
      expect(api.trashedIds, ['d1']);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'returning to recent keeps the tab and shows the confirmed visit and favorite',
    (tester) async {
      _setViewport(tester, const Size(390, 844));
      final api = _DocsRedesignApi(favorites: []);
      final selected = ValueNotifier<String?>(null);
      addTearDown(selected.dispose);
      await tester.pumpWidget(
        _wrapApp(
          ValueListenableBuilder<String?>(
            valueListenable: selected,
            builder: (_, id, _) => DocumentsScreen(
              api: api,
              documentId: id,
              isMobile: true,
              onBack: () => selected.value = null,
              onOpenDocument: (id) => selected.value = id,
              onOpenAgent: (_) {},
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('mobile-docs-tab-recent')));
      await tester.pumpAndSettle();
      final first = find.byKey(const ValueKey('recent-doc-row-doc-1'));
      final second = find.byKey(const ValueKey('recent-doc-row-doc-2'));
      expect(
        tester.getTopLeft(first).dy,
        lessThan(tester.getTopLeft(second).dy),
      );
      await tester.tap(second);
      await tester.pumpAndSettle();
      await tester.tap(
        find.byKey(const ValueKey('mobile-document-more-button')),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('收藏'));
      await tester.pumpAndSettle();
      await tester.tap(
        find.byKey(const ValueKey('mobile-document-back-button')),
      );
      await tester.pumpAndSettle();
      expect(second, findsOneWidget);
      expect(
        tester.getTopLeft(second).dy,
        lessThan(tester.getTopLeft(first).dy),
      );
      expect(find.text('刚刚'), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('mobile-docs-tab-tree')));
      await tester.pumpAndSettle();
      expect(
        find.descendant(
          of: find.byKey(const ValueKey('mobile-docs-favorites-strip')),
          matching: find.text('产品共识'),
        ),
        findsOneWidget,
      );
    },
  );

  testWidgets(
    '424x622 Xiaomi 18 Fold cover renders full-screen MobileDocumentsHub (目录/最近/全部 + favorites + 52dp glow FAB) replacing WorkspaceHome',
    (tester) async {
      _setViewport(tester, const Size(424, 622));

      final api = _DocsRedesignApi();
      final opened = <String>[];

      await tester.pumpWidget(
        _wrapApp(
          DocumentsScreen(
            api: api,
            isMobile: true,
            mobileTopBar: const SizedBox(
              key: ValueKey('injected-mobile-top-bar'),
              height: 48,
              child: Center(child: Text('自定义顶栏胶囊')),
            ),
            onOpenDocument: opened.add,
            onOpenAgent: (_) {},
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Replaces WorkspaceHome with MobileDocumentsHub & honors mobileTopBar.
      expect(find.byType(WorkspaceHome), findsNothing);
      expect(find.byType(MobileDocumentsHub), findsOneWidget);
      expect(find.byKey(const ValueKey('injected-mobile-top-bar')), findsOneWidget);
      expect(find.byType(RefreshIndicator), findsOneWidget);

      // Favorites strip visible when favorites exist.
      expect(
        find.byKey(const ValueKey('mobile-docs-favorites-strip')),
        findsOneWidget,
      );
      expect(find.text('Multi-Agent 体系'), findsOneWidget);

      // 52dp warm-glow '+' FAB creates a root document.
      final fabFinder = find.byKey(const ValueKey('mobile-docs-create-fab'));
      expect(fabFinder, findsOneWidget);
      final fab = tester.widget<KbGlassCircleButton>(fabFinder);
      expect(fab.size, 52.0);
      expect(fab.glow, isTrue);

      await tester.tap(fabFinder);
      await tester.pumpAndSettle();
      expect(api.createdRequests.length, 1);
      expect(opened, ['created-1']);

      // Trailing ··· opens overflow sheet (Import Markdown / Import HTML / Trash).
      await tester.tap(find.byKey(const ValueKey('mobile-docs-hub-more')));
      await tester.pumpAndSettle();
      expect(find.text('导入 Markdown'), findsOneWidget);
      expect(find.text('导入 HTML'), findsOneWidget);
      expect(find.text('回收站'), findsOneWidget);
      // Dismiss sheet
      await tester.tapAt(const Offset(10, 10));
      await tester.pumpAndSettle();

      // Switch to 最近 tab: 56dp rows with relative time & path.
      await tester.tap(find.byKey(const ValueKey('mobile-docs-tab-recent')));
      await tester.pumpAndSettle();
      final recentRow = find.byKey(const ValueKey('recent-doc-row-doc-1'));
      expect(recentRow, findsOneWidget);
      expect(tester.getSize(recentRow).height, greaterThanOrEqualTo(56.0));
      expect(find.textContaining('技术文档'), findsOneWidget);
      expect(find.textContaining('分钟前'), findsOneWidget);

      // Switch to 全部 tab: embedded AllDocumentsView without redundant header chrome.
      await tester.tap(find.byKey(const ValueKey('mobile-docs-tab-all')));
      await tester.pumpAndSettle();
      expect(find.byType(AllDocumentsView), findsOneWidget);
      expect(find.text('全部文档'), findsNothing);
      expect(find.text('新建页面'), findsNothing);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    '840x590 wide-foldable renders 268dp collapsible touch split-pane with zero drag and right empty/editor pane',
    (tester) async {
      _setViewport(tester, const Size(840, 590));

      final api = _DocsRedesignApi();
      final opened = <String>[];

      await tester.pumpWidget(
        _wrapApp(
          DocumentsScreen(
            api: api,
            isMobile: true,
            onOpenDocument: opened.add,
            onOpenAgent: (_) {},
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.byType(FoldableDocumentsSplitPane), findsOneWidget);
      expect(find.byType(WorkspaceHome), findsNothing);
      expect(find.byType(Draggable<String>), findsNothing);

      final leftPane = find.byKey(const ValueKey('foldable-docs-left-pane'));
      expect(leftPane, findsOneWidget);
      expect(tester.getSize(leftPane).width, 268.0);
      expect(find.byType(FoldableDocumentsEmptyPane), findsOneWidget);
      expect(find.byKey(const ValueKey('foldable-empty-create-button')), findsOneWidget);

      // Switch left pane to 最近 tab.
      await tester.tap(find.byKey(const ValueKey('foldable-docs-tab-recent')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('recent-doc-row-doc-1')), findsOneWidget);

      // Collapse & re-expand left pane for distraction-free reading.
      await tester.tap(find.byKey(const ValueKey('foldable-toggle-tree-pane')));
      await tester.pumpAndSettle();
      expect(leftPane, findsNothing);

      await tester.tap(find.byKey(const ValueKey('foldable-toggle-tree-pane')));
      await tester.pumpAndSettle();
      expect(leftPane, findsOneWidget);

      // Open a document in FoldableWide: right pane shows foldable top bar with tree toggle & Ask Agent.
      await tester.pumpWidget(
        _wrapApp(
          DocumentsScreen(
            api: api,
            documentId: 'doc-1',
            isMobile: true,
            onOpenDocument: opened.add,
            onOpenAgent: (_) {},
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.byKey(const ValueKey('foldable-document-top-bar')), findsOneWidget);
      expect(find.byKey(const ValueKey('foldable-toggle-tree-pane')), findsOneWidget);
      expect(find.byKey(const ValueKey('foldable-document-ask-agent')), findsOneWidget);

      // Toggle left pane while document is open.
      await tester.tap(find.byKey(const ValueKey('foldable-toggle-tree-pane')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('foldable-docs-left-pane')), findsNothing);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    '424x622 open document renders slim mobile DocumentTopBar (44x44 back/Agent/more, WebView-safe sheet, hides bottom nav)',
    (tester) async {
      _setViewport(tester, const Size(424, 622));

      final api = _DocsRedesignApi();
      final navSlot = WorkspaceMobileNavSlotController();
      addTearDown(navSlot.dispose);
      var backCalls = 0;
      String? agentDocId;

      await tester.pumpWidget(
        _wrapApp(
          DocumentsScreen(
            api: api,
            documentId: 'doc-1',
            isMobile: true,
            onBack: () => backCalls++,
            onOpenDocument: (_) {},
            onOpenAgent: (id) => agentDocId = id,
            onOpenBlog: (_) {},
          ),
          mobileNavController: navSlot,
        ),
      );
      await tester.pumpAndSettle();

      expect(find.byType(DocumentMobileTopBar), findsOneWidget);
      expect(find.byType(WorkspaceMobileDrawerButton), findsNothing);
      expect(navSlot.hidesBottomNavFor('/documents'), isTrue);

      final backBtn = find.byKey(const ValueKey('mobile-document-back-button'));
      final askBtn = find.byKey(const ValueKey('mobile-document-ask-agent'));
      final moreBtn = find.byKey(const ValueKey('mobile-document-more-button'));
      expect(tester.getSize(backBtn), const Size(44, 44));
      expect(tester.getSize(askBtn), const Size(44, 44));
      expect(tester.getSize(moreBtn), const Size(44, 44));

      await tester.tap(askBtn);
      await tester.pump();
      expect(agentDocId, 'doc-1');

      // Open actions Bottom Sheet — verify all key actions & zero BackdropFilter!
      await tester.tap(moreBtn);
      await tester.pumpAndSettle();
      final sheet = find.byKey(const ValueKey('document-mobile-actions-sheet'));
      expect(sheet, findsOneWidget);
      expect(
        find.descendant(of: sheet, matching: find.byType(BackdropFilter)),
        findsNothing,
      );
      expect(find.text('页面目录'), findsOneWidget);
      expect(find.text('分享链接'), findsOneWidget);
      expect(find.text('历史版本'), findsOneWidget);
      expect(find.text('查找与替换'), findsOneWidget);
      expect(find.text('专注模式'), findsOneWidget);
      expect(find.text('移动页面'), findsOneWidget);
      expect(find.text('导出此页'), findsOneWidget);
      expect(find.text('文档附件'), findsOneWidget);
      expect(find.text('反向链接'), findsOneWidget);
      expect(find.text('发布到博客'), findsOneWidget);
      expect(find.text('移到回收站'), findsOneWidget);

      // Dismiss sheet and tap back button.
      await tester.tapAt(const Offset(10, 10));
      await tester.pumpAndSettle();
      await tester.tap(backBtn);
      await tester.pumpAndSettle();
      expect(backCalls, 1);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    '1280x800 desktop preserves WorkspaceHome, DocumentTreeSidebar (32px + Draggable), and desktop DocumentTopBar',
    (tester) async {
      _setViewport(tester, const Size(1280, 800));

      final api = _DocsRedesignApi();
      await tester.pumpWidget(
        _wrapApp(
          DocumentsScreen(
            api: api,
            isMobile: false,
            onOpenDocument: (_) {},
            onOpenAgent: (_) {},
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.byType(WorkspaceHome), findsOneWidget);
      expect(find.byType(DocumentTreeSidebar), findsOneWidget);
      expect(find.byType(MobileDocumentsHub), findsNothing);
      expect(find.byType(FoldableDocumentsSplitPane), findsNothing);
      expect(find.byType(DocumentTreeDropRow), findsWidgets);
      expect(find.byType(Draggable<String>), findsWidgets);
      expect(
        tester
            .widgetList<DocumentTreeRow>(find.byType(DocumentTreeRow))
            .every((row) => !row.touchMode),
        isTrue,
      );

      await tester.pumpWidget(
        _wrapApp(
          DocumentsScreen(
            api: api,
            documentId: 'doc-1',
            isMobile: false,
            onOpenDocument: (_) {},
            onOpenAgent: (_) {},
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.byType(DocumentMobileTopBar), findsNothing);
      expect(find.byTooltip('专注模式'), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );
}
