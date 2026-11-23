import 'dart:convert';
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/blog/blog_api.dart';

class FakeApi extends ApiClient {
  FakeApi() : super(origin: Uri.parse('https://example.test'));
  String? path;
  Object? body;
  Map<String, dynamic>? params;
  String webOrigin = 'https://blog.example.test';
  @override
  Future<Object?> get(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    this.path = path;
    params = query;
    if (path == '/api/v1/application') return {'webOrigin': webOrigin};
    return {'items': [], 'total': 0, 'page': 2, 'pageSize': 20};
  }

  @override
  Future<Object?> post(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    this.path = path;
    body = data;
    return <String, dynamic>{};
  }

  @override
  Future<Object?> put(
    String path, {
    Object? data,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) async {
    this.path = path;
    body = data;
    return <String, dynamic>{};
  }
}

void main() {
  test('public blog links resolve only on the configured web origin', () async {
    final api = FakeApi();
    final blog = BlogApi(api);
    expect(
      await blog.publicUrl('/blog/site/post'),
      Uri.parse('https://blog.example.test/blog/site/post'),
    );
    expect(api.path, '/api/v1/application');
    for (final path in [
      '//another.test/blog/site',
      '/blog/../site',
      '/blog/site?token=x',
      '/api/v1/blog/site',
    ]) {
      await expectLater(blog.publicUrl(path), throwsFormatException);
    }
  });

  test('invalid web origin is rejected and a later corrected configuration is read', () async {
    final api = FakeApi()..webOrigin = 'https://another.test/redirect';
    final blog = BlogApi(api);
    await expectLater(blog.publicUrl('/blog/site'), throwsFormatException);
    api.webOrigin = 'https://correct.example.test';
    expect(
      await blog.publicUrl('/blog/site'),
      Uri.parse('https://correct.example.test/blog/site'),
    );
  });

  test('post listing passes search and pagination', () async {
    final api = FakeApi();
    await BlogApi(api).posts(query: '中文', page: 2);
    expect(api.path, '/api/v1/publishing/posts');
    expect(api.params, {'q': '中文', 'page': 2, 'pageSize': 20});
  });
  test(
    'preview context reads the Java homepage anonymously in public order',
    () async {
      final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
      addTearDown(() => server.close(force: true));
      final requests = <Uri>[];
      final authorization = <String?>[];
      server.listen((request) async {
        requests.add(request.uri);
        authorization.add(
          request.headers.value(HttpHeaders.authorizationHeader),
        );
        final response = request.response;
        response.headers.contentType = ContentType.json;
        final Object? data = switch (request.uri.path) {
          '/api/v1/public/blog/site/site' => {
            'siteKey': 'site',
            'name': '当前公开站点',
          },
          '/api/v1/public/blog/site/posts' => {
            'items': [
              {
                'title': '置顶文章',
                'publishedAt': '2026-01-02T03:15:00Z',
                'pinned': true,
              },
              {
                'title': '普通文章',
                'publishedAt': '2026-11-23T02:00:00Z',
                'pinned': false,
              },
            ],
          },
          '/api/v1/public/blog/empty/posts' => {'items': []},
          _ => null,
        };
        response.statusCode = data == null ? 404 : 200;
        response.write(
          jsonEncode({
            'code': data == null ? 'not_found' : 'success',
            'data': data,
          }),
        );
        await response.close();
      });
      final blog = BlogApi(
        ApiClient(
          origin: Uri.parse('http://127.0.0.1:${server.port}'),
          bearer: () => 'private-fixture-token',
        ),
      );
      expect(await blog.publishedSiteName('site'), '当前公开站点');
      expect(await blog.publishedHomepage('site'), [
        (
          title: '置顶文章',
          publishedAt: DateTime.utc(2026, 1, 2, 3, 15),
          pinned: true,
        ),
        (
          title: '普通文章',
          publishedAt: DateTime.utc(2026, 11, 23, 2),
          pinned: false,
        ),
      ]);
      expect(await blog.publishedHomepage('empty'), isEmpty);
      expect(await blog.publishedHomepage('withdrawn'), isNull);
      expect(await blog.publishedSiteName('bad/key'), isNull);
      expect(requests.map((uri) => uri.path), [
        '/api/v1/public/blog/site/site',
        '/api/v1/public/blog/site/posts',
        '/api/v1/public/blog/empty/posts',
        '/api/v1/public/blog/withdrawn/posts',
      ]);
      expect(requests[1].queryParameters, {'page': '1', 'pageSize': '6'});
      expect(authorization, everyElement(isNull));
    },
  );
  test('preview binds source and publication revisions', () async {
    final api = FakeApi();
    await BlogApi(api).previewPost('post', 7, 11);
    expect(api.path, '/api/v1/publishing/previews');
    expect(api.body, {
      'postId': 'post',
      'baseRevision': 7,
      'sourceRevision': 11,
    });
  });
  test('publish preserves caller operation id for safe retry', () async {
    final api = FakeApi();
    final blog = BlogApi(api);
    await blog.publish('preview', 'operation');
    final first = api.body;
    await blog.publish('preview', 'operation');
    expect(api.path, '/api/v1/publishing/publications');
    expect(api.body, first);
    expect(api.body, {'previewId': 'preview', 'operationId': 'operation'});
  });
  test('site and article drafts carry their base revisions', () async {
    final api = FakeApi();
    final blog = BlogApi(api);
    await blog.saveSite(0, {'siteKey': 'example'});
    expect(api.path, '/api/v1/publishing/site');
    expect(api.body, {
      'baseRevision': 0,
      'draft': {'siteKey': 'example'},
    });
    await blog.savePost('doc', 4, {'title': 'hello'});
    expect(api.path, '/api/v1/publishing/posts/drafts');
    expect(api.body, {
      'sourceDocumentId': 'doc',
      'baseRevision': 4,
      'metadata': {'title': 'hello'},
    });
  });
}
