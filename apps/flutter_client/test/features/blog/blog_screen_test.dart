import 'dart:async';

import 'package:dio/dio.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter/services.dart';
import 'package:shadcn_ui/shadcn_ui.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/blog/blog_api.dart';
import 'package:dontskb_client/features/blog/blog_screen.dart';
import 'package:dontskb_client/ui/core/ui_core.dart';

class BlogFixtureApi extends ApiClient {
  BlogFixtureApi() : super(origin: Uri.parse('https://example.test'));
  Map<String, dynamic>? saved;
  Map<String, dynamic>? savedSite;
  int get savedRevision => (saved!['baseRevision'] as int) + 1;
  bool published = false;
  bool newArticle = false;
  bool blank = false, loseSaveResponse = false;
  int catalogReads = 0;
  int tagReads = 0;
  final suggestionRequests = <Map>[];
  final suggestion = Completer<Map<String, dynamic>>();
  final previews = <Map>[];
  final preview = Completer<Map<String, dynamic>>();
  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path == '/api/v1/application') {
      return {'webOrigin': 'https://blog.example.test'};
    }
    if (path == '/api/v1/publishing/site') {
      return published
          ? {
              'draft': {'siteKey': 'kb', 'name': '博客'},
              'currentVersionId': 'site-version',
            }
          : null;
    }
    if (path == '/api/v1/publishing/posts') {
      catalogReads++;
      return {
        'items': [
          {
            'id': 'post',
            'sourceDocumentId': 'doc',
            'metadata': {'title': '列表中的文章'},
          },
        ],
        'total': 1,
      };
    }
    if (path == '/api/v1/publishing/sources/second') {
      final source = Map<String, dynamic>.from(
        await get('/api/v1/publishing/sources/doc') as Map,
      );
      return {
        ...source,
        'sourceTitle': '另一篇文档',
        'post': {
          'id': 'second-post',
          'revision': 1,
          'metadata': {
            'title': '另一篇公开标题',
            'summary': '第二篇摘要',
            'slug': 'second',
            'tags': [],
          },
        },
      };
    }
    if (path == '/api/v1/publishing/sources/doc') {
      return {
        'sourceRevision': 4,
        'sourceTitle': '测试',
        'post': saved != null
            ? {
                'id': 'post',
                'revision': savedRevision,
                'metadata': saved!['metadata'],
              }
            : newArticle
            ? null
            : {
                'id': 'post',
                'revision': 1,
                if (published) ...{
                  'fixedSlug': 'sample',
                  'currentVersionId': 'post-version',
                },
                'metadata': {
                  'title': '测试',
                  'slug': 'sample',
                  'summary': '',
                  'tags': [],
                  'pinned': false,
                  'coverAssetId': null,
                  'downloadAssetIds': [],
                },
              },
      };
    }
    if (path == '/api/v1/documents/doc' || path == '/api/v1/documents/second') {
      return {
        'revision': 4,
        'content': {
          'editor': {
            'type': 'doc',
            'content': blank
                ? [
                    {
                      'type': 'paragraph',
                      'content': [
                        {'type': 'text', 'text': '   '},
                      ],
                    },
                    {'type': 'paragraph'},
                  ]
                : [
                    {
                      'type': 'paragraph',
                      'content': [
                        {'type': 'text', 'text': '当前文档正文。'},
                      ],
                    },
                    {
                      'type': 'attachment',
                      'attrs': {'assetId': 'asset-1', 'filename': 'test.pdf'},
                    },
                  ],
          },
        },
      };
    }
    if (path == '/api/v1/publishing/tags') {
      tagReads++;
      if (query?['q'] == '写作') {
        final page = query!['page'];
        return {
          'items': page == 1
              ? [
                  for (var i = 0; i < 50; i++)
                    {
                      'name': '写作技巧$i',
                      'slug': 'a$i',
                      'names': ['写作技巧$i'],
                    },
                ]
              : [
                  {
                    'name': '写作实践',
                    'slug': 'writing',
                    'names': ['写作实践', '写作'],
                  },
                ],
          'total': 51,
          'page': page,
          'pageSize': 50,
        };
      }
      return {
        'items': [
          {'name': '写作', 'slug': 'writing'},
        ],
      };
    }
    throw StateError(path);
  }

  @override
  Future<Object?> put(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path == '/api/v1/publishing/site') {
      savedSite = Map<String, dynamic>.from(data as Map);
      return {'revision': 1, 'draft': savedSite!['draft']};
    }
    throw StateError(path);
  }

  @override
  Future<Object?> post(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path == '/api/v1/publishing/metadata-suggestions') {
      suggestionRequests.add(data as Map);
      return suggestion.future;
    }
    if (path == '/api/v1/publishing/previews') {
      previews.add(data as Map);
      return preview.future;
    }
    if (path == '/api/v1/publishing/posts/drafts') {
      saved = Map<String, dynamic>.from(data as Map);
      if (loseSaveResponse) throw const ApiException(message: '未收到回执');
      return {
        'id': 'post',
        'revision': savedRevision,
        'metadata': saved!['metadata'],
      };
    }
    throw StateError(path);
  }
}

class BlogPostListFixture extends BlogFixtureApi {
  BlogPostListFixture() {
    published = true;
  }

  final filters = <Map<String, dynamic>>[];
  final withdrawals = <Map<String, dynamic>>[];
  final delayedSearch = Completer<Map<String, dynamic>>();
  bool withdrawn = false;

  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    if (path != '/api/v1/publishing/posts') {
      return super.get(path, query: query, cancelToken: cancelToken);
    }
    filters.add(query!);
    if (query['q'] == '过期请求') return delayedSearch.future;
    final status = query['status'];
    final rows = [
      if (status == null || status == (withdrawn ? 'withdrawn' : 'published'))
        {
          'id': 'published-post',
          'revision': withdrawn ? 6 : 5,
          'sourceDocumentId': 'unavailable-source',
          'fixedSlug': 'public-post',
          'currentVersionId': withdrawn ? null : 'public-version',
          'publishedAt': '2026-11-24T06:15:00Z',
          'metadata': {'title': '公开文章原文', 'tags': []},
        },
      if (status == null || status == 'unpublished')
        {
          'id': 'draft-post',
          'revision': 2,
          'sourceDocumentId': 'another-source',
          'metadata': {'title': '草稿文章', 'tags': []},
        },
    ];
    return {'items': rows, 'total': rows.length};
  }

  @override
  Future<Object?> post(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    expect(path, '/api/v1/publishing/posts/published-post/withdrawals');
    withdrawals.add(Map<String, dynamic>.from(data as Map));
    if (withdrawals.length == 1) throw const ApiException(message: '未收到回执');
    withdrawn = true;
    return {'revision': 6};
  }
}

void main() {
  testWidgets('document publish opens only its editor and guards return', (
    tester,
  ) async {
    final api = BlogFixtureApi();
    final opened = <String>[];
    await tester.binding.setSurfaceSize(const Size(420, 844));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: BlogScreen(
            api: api,
            documentId: 'doc',
            onOpenDocument: opened.add,
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(api.catalogReads, 0);
    expect(api.suggestionRequests, isEmpty);
    expect(find.byKey(const ValueKey('blog-tab-site')), findsNothing);
    expect(find.byKey(const ValueKey('blog-post-search')), findsNothing);
    expect(find.text('下一页'), findsNothing);
    final articleTitle = find.byKey(const ValueKey('blog-post-title'));
    expect(tester.widget<ShadInput>(articleTitle).controller?.text, '测试');
    await tester.enterText(articleTitle, '未保存标题');
    await tester.tap(find.text('返回文档'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('返回'));
    await tester.pumpAndSettle();
    expect(opened, isEmpty);
    expect(tester.widget<ShadInput>(articleTitle).controller?.text, '未保存标题');
    await tester.tap(find.text('返回文档'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('放弃修改'));
    await tester.pumpAndSettle();
    expect(opened, ['doc']);
  });

  testWidgets(
    'management list selects a standalone editor and returns to the filtered list',
    (tester) async {
      final api = BlogFixtureApi();
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(body: BlogScreen(api: api)),
        ),
      );
      await tester.pumpAndSettle();
      final siteName = find.byKey(const ValueKey('blog-site-name'));
      await tester.ensureVisible(siteName);
      await tester.enterText(siteName, '未保存的站点名');
      await tester.tap(find.byKey(const ValueKey('blog-tab-posts')));
      await tester.pumpAndSettle();
      final search = find.byKey(const ValueKey('blog-post-search'));
      await tester.enterText(search, '列表');
      await tester.pump(const Duration(milliseconds: 300));
      await tester.pumpAndSettle();
      await tester.tap(find.text('列表中的文章'));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('blog-post-title')), findsOneWidget);
      expect(find.text('列表中的文章'), findsNothing);
      expect(search, findsNothing);
      expect(find.byKey(const ValueKey('blog-tab-tags')), findsNothing);
      expect(api.suggestionRequests, isEmpty);
      await tester.tap(find.text('AI 整理'));
      await tester.pump();
      api.suggestion.completeError(const ApiException(message: '暂不可用'));
      await tester.pumpAndSettle();
      expect(find.text('AI 整理'), findsOneWidget);
      expect(find.byKey(const ValueKey('blog-post-title')), findsOneWidget);
      await tester.tap(find.text('返回文章列表'));
      await tester.pumpAndSettle();
      expect(tester.widget<ShadInput>(search).controller?.text, '列表');
      expect(find.text('列表中的文章'), findsOneWidget);
      expect(find.byKey(const ValueKey('blog-post-title')), findsNothing);
      await tester.tap(find.byKey(const ValueKey('blog-tab-site')));
      await tester.pumpAndSettle();
      expect(tester.widget<ShadInput>(siteName).controller!.text, '未保存的站点名');
      final siteKey = find.byKey(const ValueKey('blog-site-key'));
      await tester.ensureVisible(siteKey);
      await tester.enterText(siteKey, 'my-notes');
      await tester.tap(find.text('保存资料'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('确认'));
      await tester.pumpAndSettle();
      expect(api.savedSite!['baseRevision'], 0);
      expect((api.savedSite!['draft'] as Map)['name'], '未保存的站点名');
    },
  );

  testWidgets(
    'first publication suggests metadata while retaining manual edits and known tag slugs',
    (tester) async {
      final api = BlogFixtureApi()..newArticle = true;
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: BlogScreen(api: api, documentId: 'doc'),
          ),
        ),
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));
      expect(api.suggestionRequests.single, {
        'title': '测试',
        'text': '当前文档正文。\ntest.pdf',
      });
      final title = find.byKey(const ValueKey('blog-post-title'));
      final slug = find.byKey(const ValueKey('blog-post-slug'));
      expect(tester.widget<ShadInput>(slug).controller!.text, isNotEmpty);
      await tester.enterText(title, '保留人工标题');
      api.suggestion.complete({
        'title': '建议标题',
        'summary': '建议摘要',
        'slug': 'suggested-post',
        'tags': ['写作'],
      });
      await tester.pumpAndSettle();
      expect(tester.widget<ShadInput>(title).controller!.text, '保留人工标题');
      expect(
        tester.widget<ShadInput>(slug).controller!.text,
        startsWith('suggested-post-'),
      );
      expect(find.text('建议摘要'), findsOneWidget);
      await tester.tap(find.text('保存并预览'));
      await tester.pump();
      expect(api.saved!['metadata']['tags'], [
        {'name': '写作实践', 'slug': 'writing'},
      ]);
      expect(api.previews.single, {
        'postId': 'post',
        'baseRevision': 1,
        'sourceRevision': 4,
      });
      expect(find.text('文章发布预览'), findsOneWidget);
      await tester.tap(find.text('取消'));
      await tester.pumpAndSettle();
    },
  );

  testWidgets('a late suggestion cannot change the saved preview draft', (
    tester,
  ) async {
    final api = BlogFixtureApi()..newArticle = true;
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: BlogScreen(api: api, documentId: 'doc'),
        ),
      ),
    );
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));
    await tester.tap(find.text('保存并预览'));
    await tester.pump();
    expect(api.previews, hasLength(1));
    final saved = api.saved!['metadata'] as Map;
    expect(saved['summary'], '当前文档正文。 test.pdf');
    api.suggestion.complete({
      'title': '过期建议',
      'summary': '过期摘要',
      'slug': 'stale',
      'tags': [],
    });
    await tester.pump();
    await tester.tap(find.text('取消'));
    await tester.pumpAndSettle();
    expect(find.text('过期建议'), findsNothing);
    expect(find.text('未保存文章修改'), findsNothing);
    expect(
      tester
          .widget<ShadInput>(find.byKey(const ValueKey('blog-post-title')))
          .controller!
          .text,
      saved['title'],
    );
  });

  testWidgets(
    'blank documents remain manually publishable without requesting AI',
    (tester) async {
      final api = BlogFixtureApi()
        ..newArticle = true
        ..blank = true;
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: BlogScreen(api: api, documentId: 'doc'),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(api.suggestionRequests, isEmpty);
      await tester.tap(find.text('保存并预览'));
      await tester.pump();
      expect(api.previews, hasLength(1));
      expect(api.saved!['metadata']['title'], '测试');
      await tester.tap(find.text('取消'));
      await tester.pumpAndSettle();
    },
  );

  testWidgets(
    'switching source discards a late suggestion from the former editor',
    (tester) async {
      final api = BlogFixtureApi()..newArticle = true;
      Widget page(String id) => MaterialApp(
        home: Scaffold(
          body: BlogScreen(api: api, documentId: id),
        ),
      );
      await tester.pumpWidget(page('doc'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));
      expect(api.suggestionRequests, hasLength(1));
      await tester.pumpWidget(page('second'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));
      api.suggestion.complete({
        'title': '过期标题',
        'slug': 'stale',
        'summary': '过期摘要',
        'tags': [],
      });
      await tester.pumpAndSettle();
      final title = find.byKey(const ValueKey('blog-post-title'));
      expect(tester.widget<ShadInput>(title).controller!.text, '另一篇公开标题');
      expect(find.text('第二篇摘要'), findsOneWidget);
      expect(find.text('未保存文章修改'), findsNothing);
    },
  );

  testWidgets(
    'an uncertain save blocks preview until reconciliation confirms the draft',
    (tester) async {
      final api = BlogFixtureApi()
        ..newArticle = true
        ..loseSaveResponse = true;
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: BlogScreen(api: api, documentId: 'doc'),
          ),
        ),
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));
      await tester.tap(find.text('保存并预览'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));
      expect(api.previews, isEmpty);
      await tester.tap(find.text('核对并重试草稿'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));
      await tester.tap(find.text('预览并发布'));
      await tester.pump();
      expect(api.previews.single['baseRevision'], 1);
      await tester.tap(find.text('取消'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));
    },
  );

  testWidgets(
    '390px article editor keeps draft and preview actions reachable above the keyboard',
    (tester) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(390, 780);
      addTearDown(tester.view.reset);
      final api = BlogFixtureApi();
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: BlogScreen(
              api: api,
              documentId: 'doc',
              onOpenDocument: (_) {},
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      final title = find.byKey(const ValueKey('blog-post-title'));
      await tester.enterText(title, '手机编辑标题');
      tester.view.viewInsets = const FakeViewPadding(bottom: 300);
      await tester.pumpAndSettle();
      final save = find.text('保存资料').hitTestable();
      final preview = find.text('保存并预览').hitTestable();
      expect(save, findsOneWidget);
      expect(preview, findsOneWidget);
      expect(
        tester.getCenter(save).dy,
        closeTo(tester.getCenter(preview).dy, 1),
      );
      expect(tester.getBottomRight(preview).dy, lessThan(480));
      await tester.tap(preview);
      await tester.pump();
      expect(api.saved!['metadata']['title'], '手机编辑标题');
      expect(api.previews, hasLength(1));
      await tester.tap(find.text('取消'));
      await tester.pumpAndSettle();
    },
  );

  testWidgets(
    'filters blog posts and retries a list withdrawal for the same record',
    (tester) async {
      final api = BlogPostListFixture();
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(body: BlogScreen(api: api)),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('blog-tab-posts')));
      await tester.pumpAndSettle();

      Future<void> selectStatus(String next) async {
        await tester.tap(find.byKey(const ValueKey('blog-post-status')));
        await tester.pumpAndSettle();
        await tester.tap(find.widgetWithText(ShadOption<BlogPostStatus>, next));
        await tester.pumpAndSettle();
      }

      await selectStatus('已发布');
      expect(api.filters.last['status'], 'published');
      expect(api.filters.last['page'], 1);
      expect(find.text('公开文章原文'), findsOneWidget);
      expect(find.textContaining('发布于 '), findsOneWidget);
      expect(find.text('草稿文章'), findsNothing);
      await tester.enterText(
        find.byKey(const ValueKey('blog-post-search')),
        '过期请求',
      );
      await tester.pump(const Duration(milliseconds: 300));
      expect(api.filters.last['q'], '过期请求');
      await tester.enterText(
        find.byKey(const ValueKey('blog-post-search')),
        '公开文章',
      );
      await tester.pump(const Duration(milliseconds: 300));
      await tester.pumpAndSettle();
      expect(api.filters.last['q'], '公开文章');
      expect(api.filters.last['status'], 'published');
      api.delayedSearch.complete({'items': [], 'total': 0});
      await tester.pumpAndSettle();
      expect(find.text('公开文章原文'), findsOneWidget);

      await tester.tap(find.text('撤回').first);
      await tester.pumpAndSettle();
      await tester.tap(find.text('取消'));
      await tester.pumpAndSettle();
      expect(api.withdrawals, isEmpty);
      await tester.tap(find.text('撤回').first);
      await tester.pumpAndSettle();
      await tester.tap(find.text('确认'));
      await tester.pumpAndSettle();
      expect(api.withdrawals.single['baseRevision'], 5);
      await tester.tap(find.text('重试原操作'));
      await tester.pumpAndSettle();
      expect(api.withdrawals, hasLength(2));
      expect(api.withdrawals.last, api.withdrawals.first);
      expect(find.text('公开文章原文'), findsNothing);
      await selectStatus('已撤回');
      expect(api.filters.last['status'], 'withdrawn');
      expect(find.text('公开文章原文'), findsOneWidget);
    },
  );

  testWidgets(
    'published article copies a link resolved from the configured web origin',
    (tester) async {
      final api = BlogFixtureApi()..published = true;
      await tester.binding.setSurfaceSize(const Size(1000, 1000));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      String? copied;
      tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
        SystemChannels.platform,
        (call) async {
          if (call.method == 'Clipboard.setData') {
            copied = (call.arguments as Map)['text'] as String;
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
        MaterialApp(
          home: Scaffold(
            body: BlogScreen(api: api, documentId: 'doc'),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('复制文章链接'));
      await tester.pumpAndSettle();
      expect(copied, 'https://blog.example.test/blog/kb/sample');
    },
  );

  testWidgets('choosing existing tag and explicit attachment grant is saved', (
    tester,
  ) async {
    final api = BlogFixtureApi();
    await tester.binding.setSurfaceSize(const Size(1400, 1600));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: BlogScreen(api: api, documentId: 'doc'),
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('选择已有'));
    await tester.tap(find.text('选择已有'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('#写作').last);
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('test.pdf'));
    await tester.tap(find.byKey(const ValueKey('blog-attachment-asset-1')));
    await tester.pump();
    expect(find.text('未保存'), findsOneWidget);
    await tester.ensureVisible(find.text('保存资料').last);
    await tester.tap(find.text('保存资料').last);
    await tester.pumpAndSettle();
    await tester.tap(find.text('确认'));
    await tester.pumpAndSettle();
    final metadata = api.saved!['metadata'] as Map;
    expect(metadata['tags'], [
      {'name': '写作', 'slug': 'writing'},
    ]);
    expect(metadata['downloadAssetIds'], ['asset-1']);
    expect(api.saved!['baseRevision'], 1);

    final heading = tester.widget<Text>(find.text('发布资料').last);
    expect(heading.style?.fontFamily, KbTokens.light.fontUi);
  });

  testWidgets(
    'BlogScreen keeps management tabs mounted across post editor open/close and BlogPostPane keeps rows during refresh',
    (tester) async {
      final api = BlogPostListFixture();
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(body: BlogScreen(api: api)),
        ),
      );
      await tester.pumpAndSettle();
      final initialTagReads = api.tagReads;
      final initialCatalogReads = api.filters.length;

      // Switch to posts tab, verify loaded rows stay visible while a search refresh is pending (no KbSkeleton wipe).
      await tester.tap(find.byKey(const ValueKey('blog-tab-posts')));
      await tester.pumpAndSettle();
      expect(find.text('公开文章原文'), findsOneWidget);

      await tester.enterText(
        find.byKey(const ValueKey('blog-post-search')),
        '过期请求',
      );
      await tester.pump(const Duration(milliseconds: 300));
      expect(find.text('公开文章原文'), findsOneWidget);
      expect(find.text('正在更新…'), findsOneWidget);
      expect(find.byType(KbSkeleton), findsNothing);

      api.delayedSearch.complete({
        'items': [
          {
            'id': 'published-post',
            'revision': 5,
            'sourceDocumentId': 'doc',
            'metadata': {'title': '公开文章原文', 'tags': []},
          },
        ],
        'total': 1,
      });
      await tester.pumpAndSettle();
      final readsBeforeEditor = api.filters.length;
      expect(readsBeforeEditor, greaterThan(initialCatalogReads));

      // Open post editor and return without saving -> BlogTagManager never remounts and catalog is not reloaded.
      await tester.tap(find.text('公开文章原文'));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('blog-post-title')), findsOneWidget);

      await tester.tap(find.text('返回文章列表'));
      await tester.pumpAndSettle();
      expect(find.text('公开文章原文'), findsOneWidget);
      expect(api.tagReads, initialTagReads);
      expect(api.filters.length, readsBeforeEditor);
    },
  );
}
