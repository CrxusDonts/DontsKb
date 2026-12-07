import 'package:dio/dio.dart';
import 'package:dontskb_client/app/workspace_shell.dart';
import 'package:dontskb_client/app/workspace_theme.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/captures/capture_detail_chrome.dart';
import 'package:dontskb_client/features/captures/capture_filter_toolbar.dart';
import 'package:dontskb_client/features/captures/capture_inbox_views.dart';
import 'package:dontskb_client/features/captures/capture_quick_bar.dart';
import 'package:dontskb_client/features/captures/capture_workbench_chrome.dart';
import 'package:dontskb_client/features/captures/captures_screen.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shadcn_ui/shadcn_ui.dart';

Widget _wrapScreen(Widget child) => buildWorkspaceShadApp(
  themeMode: ThemeMode.light,
  appBuilder: (_) => MaterialApp(
    theme: workspaceTheme(Brightness.light),
    builder: (_, inner) => ShadAppBuilder(child: inner),
    home: Scaffold(body: child),
  ),
);

class _MockCapturesApi extends ApiClient {
  _MockCapturesApi() : super(origin: Uri.parse('https://example.test'));

  final List<Map<String, dynamic>> queries = <Map<String, dynamic>>[];
  int randomBatch = 0;

  List<Map<String, dynamic>> get _cards => <Map<String, dynamic>>[
    {
      'id': 'cap-1',
      'revision': 1,
      'kind': 'link',
      'displayTitle': 'VLA 与世界模型端侧推理瓶颈',
      'sourceUrl': 'https://arxiv.org/abs/2601.00001',
      'sourceHostname': 'arxiv.org',
      'rawText': '端侧部署视觉-语言-动作模型的核心矛盾在于显存带宽受限与高频控制回路延迟要求。',
      'pinned': false,
      'archived': false,
      'trashedAt': null,
      'tags': <Map<String, dynamic>>[
        {'name': '具身智能', 'origin': 'user'},
      ],
      'assets': <Object>[],
      'entries': <Object>[],
      'createdAt': '2026-12-08T02:30:00Z',
      'updatedAt': '2026-12-08T02:30:00Z',
    },
    {
      'id': 'cap-2',
      'revision': 1,
      'kind': 'note',
      'displayTitle': '三篇论文核心对比卡片',
      'rawText': '已自动提取 RT-2、OpenVLA 与 Pi-0 在动作空间离散化与真机推理帧率上的差异。',
      'pinned': true,
      'archived': false,
      'trashedAt': null,
      'tags': <Map<String, dynamic>>[
        {'name': '文献综述', 'origin': 'ai'},
        {'name': '具身智能', 'origin': 'user'},
      ],
      'assets': <Object>[],
      'entries': <Object>[],
      'createdAt': '2026-12-08T01:40:00Z',
      'updatedAt': '2026-12-08T01:40:00Z',
    },
    {
      'id': 'cap-3',
      'revision': 1,
      'kind': 'quote',
      'displayTitle': '知识库不应只是静态档案馆',
      'rawText': '知识库应像工作台上的草稿纸——让碎片想法在后台被安静地整理与关联。',
      'pinned': false,
      'archived': false,
      'trashedAt': null,
      'tags': <Map<String, dynamic>>[
        {'name': '产品思考', 'origin': 'user'},
      ],
      'assets': <Object>[],
      'entries': <Object>[],
      'createdAt': '2026-12-07T23:00:00Z',
      'updatedAt': '2026-12-07T23:00:00Z',
    },
  ];

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path == '/api/v1/captures') {
      final copy = Map<String, dynamic>.of(query ?? const <String, dynamic>{});
      queries.add(copy);
      if (copy['view'] == 'random') {
        randomBatch++;
        return <String, dynamic>{
          'items': <Map<String, dynamic>>[
            {..._cards.first, 'displayTitle': '随机漫步卡片 #$randomBatch'},
          ],
          'nextCursor': null,
        };
      }
      var items = _cards;
      final q = '${copy['q'] ?? ''}'.trim().toLowerCase();
      final kind = '${copy['kind'] ?? ''}'.trim();
      final tag = '${copy['tag'] ?? ''}'.trim().toLowerCase();
      if (q.isNotEmpty) {
        items = items
            .where(
              (c) =>
                  '${c['displayTitle']}'.toLowerCase().contains(q) ||
                  '${c['rawText']}'.toLowerCase().contains(q),
            )
            .toList();
      }
      if (kind.isNotEmpty) {
        items = items.where((c) => c['kind'] == kind).toList();
      }
      if (tag.isNotEmpty) {
        items = items
            .where(
              (c) => (c['tags'] as List).any(
                (t) => '${(t as Map)['name']}'.toLowerCase() == tag,
              ),
            )
            .toList();
      }
      return <String, dynamic>{'items': items, 'nextCursor': null};
    }
    if (path == '/api/v1/captures/stats') {
      return <String, int>{
        'total': 3,
        'pinned': 1,
        'archived': 0,
        'trashed': 0,
      };
    }
    if (path == '/api/v1/captures/tags') {
      return <String, dynamic>{
        'items': <Map<String, dynamic>>[
          {'name': '具身智能', 'count': 2},
          {'name': '文献综述', 'count': 1},
          {'name': '产品思考', 'count': 1},
        ],
      };
    }
    for (final card in _cards) {
      if (path == '/api/v1/captures/${card['id']}') {
        return card;
      }
    }
    return _cards.first;
  }
}

void main() {
  setUp(() => KbMotion.disableContinuousAnimations = true);
  tearDown(() => KbMotion.disableContinuousAnimations = false);

  testWidgets(
    'cover phone (424x622) collapses header to 2 rows (~88dp), supports mobileTopBar & onOpenQuickCapture, hides FAB in multi-select and detail',
    (tester) async {
      tester.view.physicalSize = const Size(424, 622);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final api = _MockCapturesApi();
      var quickCaptureCalls = 0;
      final capturesKey = GlobalKey<CapturesScreenState>();

      await tester.pumpWidget(
        _wrapScreen(
          CapturesScreen(
            key: capturesKey,
            api: api,
            isMobile: true,
            mobileTopBar: const SizedBox(
              key: ValueKey('injected-mobile-top-bar'),
              height: 48,
              child: Center(child: Text('Agent | 收集 | 文档')),
            ),
            onOpenQuickCapture: () => quickCaptureCalls++,
            onOpenDocument: (_) {},
            onOpenAgent: (_) {},
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Row 1 uses injected mobileTopBar; no drawer button, no 34px title, no top search field.
      expect(
        find.byKey(const ValueKey('injected-mobile-top-bar')),
        findsOneWidget,
      );
      expect(find.byType(WorkspaceMobileDrawerButton), findsNothing);
      expect(find.byType(CaptureInboxSearchField), findsNothing);
      expect(find.byType(CaptureQuickBar), findsNothing);
      expect(find.text('全部收藏'), findsNothing);
      expect(find.text('瀑布流'), findsNothing);

      // Combined 2-row mobile header stays compact (~88dp).
      final topbarRect = tester.getRect(find.byType(CaptureTopbar));
      final filterRect = tester.getRect(find.byType(CaptureFilterToolbar));
      expect(topbarRect.height, closeTo(48.0, 1.0));
      expect(filterRect.height, closeTo(40.0, 1.0));
      expect(filterRect.bottom - topbarRect.top, closeTo(88.0, 2.0));

      // Row 2 has 4 view pills + fixed [筛选] button without active amber dot.
      expect(find.text('全部'), findsOneWidget);
      expect(find.text('星标'), findsOneWidget);
      expect(find.text('随便看看'), findsOneWidget);
      expect(find.text('归档'), findsOneWidget);
      expect(
        find.byKey(const ValueKey('capture-mobile-filter-button')),
        findsOneWidget,
      );
      expect(
        find.byKey(const ValueKey('capture-mobile-filter-active-dot')),
        findsNothing,
      );

      // Single 52dp warm-glow '+' FAB invokes onOpenQuickCapture.
      final fab = find.byKey(const ValueKey('mobile-quick-capture-fab'));
      expect(fab, findsOneWidget);
      final fabWidget = tester.widget<KbGlassCircleButton>(fab);
      expect(fabWidget.glow, isTrue);
      expect(fabWidget.size, 52.0);
      await tester.tap(fab);
      await tester.pumpAndSettle();
      expect(quickCaptureCalls, 1);

      // Switching to 随便看看 displays inline 换一批 without overflow.
      await tester.tap(find.text('随便看看'));
      await tester.pumpAndSettle();
      expect(find.text('换一批'), findsOneWidget);
      await tester.tap(find.text('换一批'));
      await tester.pumpAndSettle();
      expect(find.text('随机漫步卡片 #2'), findsOneWidget);
      await tester.tap(find.text('全部'));
      await tester.pumpAndSettle();

      // Long-pressing a card shows multi-select batch bar and hides the FAB.
      await tester.longPress(find.text('VLA 与世界模型端侧推理瓶颈'));
      await tester.pumpAndSettle();
      expect(fab, findsNothing);
      expect(await capturesKey.currentState!.handleBack(), isTrue);
      await tester.pumpAndSettle();
      expect(fab, findsOneWidget);

      // Opening card detail hides the FAB and keeps CaptureDetailHeader + CaptureDetailBottomBar.
      await tester.tap(find.text('VLA 与世界模型端侧推理瓶颈'));
      await tester.pumpAndSettle();
      expect(fab, findsNothing);
      expect(find.byType(CaptureDetailHeader), findsOneWidget);
      expect(find.text('返回收集箱'), findsOneWidget);
      expect(find.byType(CaptureDetailBottomBar), findsOneWidget);
      expect(find.text('用 Agent 整理'), findsOneWidget);

      await tester.tap(find.text('返回收集箱'));
      await tester.pumpAndSettle();
      expect(fab, findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'fallback mobile header without mobileTopBar shows clean single-row 收集箱 + count + search and no drawer button',
    (tester) async {
      tester.view.physicalSize = const Size(390, 844);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final api = _MockCapturesApi();
      var searchTapped = 0;

      await tester.pumpWidget(
        _wrapScreen(
          CapturesScreen(
            api: api,
            isMobile: true,
            onSearchWorkspace: () => searchTapped++,
            onOpenDocument: (_) {},
            onOpenAgent: (_) {},
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(
        find.byKey(const ValueKey('capture-mobile-fallback-topbar')),
        findsOneWidget,
      );
      expect(find.text('收集箱'), findsOneWidget);
      expect(
        find.byKey(const ValueKey('capture-mobile-header-count')),
        findsOneWidget,
      );
      expect(find.text('3'), findsOneWidget);
      expect(find.byType(WorkspaceMobileDrawerButton), findsNothing);
      expect(
        tester.getSize(find.byType(CaptureTopbar)).height,
        closeTo(48.0, 1.0),
      );

      await tester.tap(find.byKey(const ValueKey('mobile-nav-search')));
      await tester.pumpAndSettle();
      expect(searchTapped, 1);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'mobile filter bottom sheet applies keyword, kind, and tag filters, shows amber dot and removable chips, and resets cleanly',
    (tester) async {
      tester.view.physicalSize = const Size(424, 622);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final api = _MockCapturesApi();
      await tester.pumpWidget(
        _wrapScreen(
          CapturesScreen(
            api: api,
            isMobile: true,
            onOpenDocument: (_) {},
            onOpenAgent: (_) {},
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Open filter sheet.
      await tester.tap(
        find.byKey(const ValueKey('capture-mobile-filter-button')),
      );
      await tester.pumpAndSettle();
      final sheet = find.byKey(const ValueKey('capture-mobile-filter-sheet'));
      expect(sheet, findsOneWidget);
      for (final label in ['箱内搜索', '全部', '文字', '链接', '引用', '图片', '#具身智能']) {
        expect(find.descendant(of: sheet, matching: find.text(label)), findsOneWidget);
      }

      // Enter keyword, select kind '链接', select tag '#具身智能', tap 完成.
      await tester.enterText(
        find.byKey(const ValueKey('capture-mobile-filter-search-input')),
        'VLA',
      );
      await tester.tap(
        find.byKey(const ValueKey('capture-mobile-filter-kind-link')),
      );
      await tester.tap(
        find.byKey(const ValueKey('capture-mobile-filter-tag-具身智能')),
      );
      await tester.pumpAndSettle();
      await tester.tap(
        find.byKey(const ValueKey('capture-mobile-filter-done')),
      );
      await tester.pumpAndSettle();

      expect(
        find.byKey(const ValueKey('capture-mobile-filter-sheet')),
        findsNothing,
      );
      expect(api.queries.last, {
        'view': 'all',
        'limit': 24,
        'kind': 'link',
        'q': 'VLA',
        'tag': '具身智能',
      });

      // Amber active dot + removable chips appear in Row 2.
      expect(
        find.byKey(const ValueKey('capture-mobile-filter-active-dot')),
        findsOneWidget,
      );
      expect(
        find.byKey(const ValueKey('capture-mobile-active-query-chip')),
        findsOneWidget,
      );
      expect(
        find.byKey(const ValueKey('capture-mobile-active-kind-chip')),
        findsOneWidget,
      );
      expect(
        find.byKey(const ValueKey('capture-mobile-active-tag-chip')),
        findsOneWidget,
      );

      // Removing keyword chip clears q while keeping kind and tag.
      await tester.tap(find.byTooltip('清除关键词筛选'));
      await tester.pumpAndSettle();
      expect(
        find.byKey(const ValueKey('capture-mobile-active-query-chip')),
        findsNothing,
      );
      expect(api.queries.last['q'], isNull);
      expect(api.queries.last['kind'], 'link');
      expect(api.queries.last['tag'], '具身智能');

      // Re-open filter sheet and tap 重置 to clear remaining filters.
      await tester.tap(
        find.byKey(const ValueKey('capture-mobile-filter-button')),
      );
      await tester.pumpAndSettle();
      await tester.tap(
        find.byKey(const ValueKey('capture-mobile-filter-reset')),
      );
      await tester.pumpAndSettle();
      await tester.tap(
        find.byKey(const ValueKey('capture-mobile-filter-done')),
      );
      await tester.pumpAndSettle();

      expect(
        find.byKey(const ValueKey('capture-mobile-filter-active-dot')),
        findsNothing,
      );
      expect(api.queries.last, {'view': 'all', 'limit': 24});
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'FoldablePortrait (620x840, touch) renders 2-column card grid with collapsed header and single 52dp FAB',
    (tester) async {
      tester.view.physicalSize = const Size(620, 840);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final api = _MockCapturesApi();
      await tester.pumpWidget(
        _wrapScreen(
          CapturesScreen(
            api: api,
            isMobile: true,
            onOpenDocument: (_) {},
            onOpenAgent: (_) {},
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(
        find.byKey(const ValueKey('mobile-quick-capture-fab')),
        findsOneWidget,
      );
      expect(find.byType(CaptureQuickBar), findsNothing);
      expect(
        find.byKey(const ValueKey('capture-foldable-wide-split')),
        findsNothing,
      );

      final card1Rect = tester.getRect(
        find.byKey(const ValueKey('capture-card-cap-1')),
      );
      final card2Rect = tester.getRect(
        find.byKey(const ValueKey('capture-card-cap-2')),
      );
      // Two columns side-by-side.
      expect(card2Rect.left, greaterThan(card1Rect.right - 2));
      expect((card1Rect.top - card2Rect.top).abs(), lessThan(20));
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'FoldableWide (840x590, touch) renders 330dp left list + right full-height CaptureDetailPane split-pane without duplicate FAB',
    (tester) async {
      tester.view.physicalSize = const Size(840, 590);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final api = _MockCapturesApi();
      List<String>? agentCaptureIds;

      await tester.pumpWidget(
        _wrapScreen(
          CapturesScreen(
            api: api,
            isMobile: true,
            onOpenDocument: (_) {},
            onOpenAgent: (ids) => agentCaptureIds = ids,
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(
        find.byKey(const ValueKey('capture-foldable-wide-split')),
        findsOneWidget,
      );
      final listPane = find.byKey(
        const ValueKey('capture-foldable-wide-list-pane'),
      );
      final detailPane = find.byKey(
        const ValueKey('capture-foldable-wide-detail-pane'),
      );
      expect(listPane, findsOneWidget);
      expect(detailPane, findsOneWidget);
      expect(tester.getSize(listPane).width, closeTo(330.0, 1.0));
      expect(tester.getSize(detailPane).height, closeTo(590.0, 1.0));
      expect(find.text('选择一张卡片查看详情'), findsOneWidget);
      expect(
        find.byKey(const ValueKey('mobile-quick-capture-fab')),
        findsNothing,
      );
      expect(find.byType(CaptureQuickBar), findsNothing);

      // Tapping a card renders detail on the right while keeping the left list visible.
      await tester.tap(find.byKey(const ValueKey('capture-card-cap-1')));
      await tester.pumpAndSettle();

      expect(listPane, findsOneWidget);
      expect(find.byType(CaptureDetailHeader), findsOneWidget);
      expect(find.text('返回收集箱'), findsNothing);
      expect(find.byType(CaptureDetailBottomBar), findsOneWidget);
      expect(find.text('用 Agent 整理'), findsOneWidget);

      await tester.tap(find.text('用 Agent 整理'));
      await tester.pumpAndSettle();
      expect(agentCaptureIds, ['cap-1']);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'Desktop (1280x800, non-touch) preserves desktop topbar, CaptureQuickBar, masonry toggle, and inline search unchanged',
    (tester) async {
      tester.view.physicalSize = const Size(1280, 800);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final api = _MockCapturesApi();
      await tester.pumpWidget(
        _wrapScreen(
          CapturesScreen(
            api: api,
            isMobile: false,
            onOpenDocument: (_) {},
            onOpenAgent: (_) {},
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('全部收藏'), findsOneWidget);
      expect(find.text('瀑布流'), findsOneWidget);
      expect(find.text('时间流'), findsOneWidget);
      expect(find.byType(CaptureQuickBar), findsOneWidget);
      expect(find.byType(CaptureInboxSearchField), findsOneWidget);
      expect(
        find.byKey(const ValueKey('mobile-quick-capture-fab')),
        findsNothing,
      );
      expect(
        find.byKey(const ValueKey('capture-mobile-filter-button')),
        findsNothing,
      );
      expect(
        find.byKey(const ValueKey('capture-foldable-wide-split')),
        findsNothing,
      );
      expect(tester.takeException(), isNull);
    },
  );
}
