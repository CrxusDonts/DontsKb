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
import 'package:dontskb_client/ui/core/kb_tokens.dart';

class BlogFixtureApi extends ApiClient {
  BlogFixtureApi() : super(origin: Uri.parse('https://example.test'));
  Map<String, dynamic>? saved;
  Map<String, dynamic>? savedSite;
  bool published = false;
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
    if (path == '/api/v1/publishing/posts') return {'items': [], 'total': 0};
    if (path == '/api/v1/publishing/sources/doc') {
      return {
        'sourceRevision': 4,
        'sourceTitle': '测试',
        'post': {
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
    if (path == '/api/v1/documents/doc') {
      return {
        'revision': 4,
        'content': {
          'editor': {
            'type': 'doc',
            'content': [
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
    if (path == '/api/v1/publishing/posts/drafts') {
      saved = Map<String, dynamic>.from(data as Map);
      return {'id': 'post', 'revision': 2, 'metadata': saved!['metadata']};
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
  testWidgets('saving site details keeps the unsaved article draft', (
    tester,
  ) async {
    final api = BlogFixtureApi();
    final screen = GlobalKey<BlogScreenState>();
    await tester.binding.setSurfaceSize(const Size(420, 844));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: BlogScreen(key: screen, api: api, documentId: 'doc'),
        ),
      ),
    );
    await tester.pumpAndSettle();

    final articleTitle = find.byKey(const ValueKey('blog-post-title'));
    await tester.ensureVisible(articleTitle);
    await tester.enterText(articleTitle, '文章草稿输入');
    await tester.tap(find.byKey(const ValueKey('blog-tab-site')));
    await tester.pumpAndSettle();

    final siteKey = find.byKey(const ValueKey('blog-site-key'));
    await tester.ensureVisible(siteKey);
    await tester.enterText(siteKey, 'my-notes');
    final siteName = find.byKey(const ValueKey('blog-site-name'));
    await tester.ensureVisible(siteName);
    await tester.enterText(siteName, '站点草稿输入');
    await tester.tap(find.text('保存资料'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('确认'));
    await tester.pumpAndSettle();
    expect(api.savedSite!['baseRevision'], 0);
    expect((api.savedSite!['draft'] as Map)['name'], '站点草稿输入');
    expect(find.text('未保存站点修改'), findsNothing);
    expect(find.text('有未保存修改'), findsOneWidget);

    await tester.tap(find.byKey(const ValueKey('blog-tab-posts')));
    await tester.pumpAndSettle();
    expect(tester.widget<ShadInput>(articleTitle).controller?.text, '文章草稿输入');
    final leave = screen.currentState!.canLeave();
    await tester.pumpAndSettle();
    await tester.tap(find.text('返回'));
    expect(await leave, isFalse);
    await tester.pumpAndSettle();
  });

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

    final heading = tester.widget<Text>(find.text('文章管理').last);
    expect(heading.style?.fontFamily, KbTokens.light.fontSerif);
  });
}
