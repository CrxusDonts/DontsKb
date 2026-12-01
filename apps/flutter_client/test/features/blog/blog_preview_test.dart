import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart' show CancelToken;
import 'package:flutter_test/flutter_test.dart';
import 'package:dontskb_client/data/api_client.dart';
import 'package:dontskb_client/features/blog/blog_api.dart';
import 'package:dontskb_client/features/blog/blog_preview.dart';
import 'package:dontskb_client/features/blog/blog_publication.dart';

const previewId = '00000000-0000-4000-8000-000000000001';
const imageId = '00000000-0000-4000-8000-000000000002';

class PreviewApi extends ApiClient {
  PreviewApi(this.bytes) : super(origin: Uri.parse('https://example.test'));
  final Uint8List bytes;
  int calls = 0;
  @override
  Future<Uint8List> getBytesBounded(
    String path,
    int maxBytes, {
    CancelToken? cancelToken,
  }) async {
    calls++;
    expect(path, '/api/v1/publishing/previews/$previewId/media/$imageId');
    expect(maxBytes, 8);
    return bytes;
  }
}

class PublishedBlogApi extends BlogApi {
  PublishedBlogApi()
    : super(ApiClient(origin: Uri.parse('https://example.test')));

  @override
  Future<String?> publishedSiteName(String siteKey) async =>
      siteKey == 'my-site' ? '公开站点' : null;
}

Map<String, dynamic> preview({
  String? html,
  int size = 8,
  String mime = 'image/png',
  String role = 'image',
  String? key = imageId,
}) => {
  'html':
      html ??
      '<p>安全内容</p><img src="/api/v1/publishing/previews/$previewId/media/$imageId">',
  'preview': {
    'id': previewId,
    'kind': 'post',
    'metadata': {'title': '<title>', 'summary': '摘要'},
    'resources': [
      {'key': key, 'mimeType': mime, 'size': size, 'role': role},
    ],
  },
};
void main() {
  test(
    'republish preview carries the original date only for the saved revision',
    () async {
      final api = PublishedBlogApi();
      final response = {
        'html': '<p>当前草稿</p>',
        'preview': {
          'id': previewId,
          'kind': 'post',
          'postId': 'post-1',
          'baseRevision': 7,
          'resources': <Object>[],
          'metadata': {'title': '当前发布标题'},
          'projection': {
            'warnings': ['resource_not_public'],
          },
        },
      };
      final site = {
        'draft': {'siteKey': 'my-site'},
        'currentVersionId': 'site-v1',
      };
      final post = {
        'id': 'post-1',
        'revision': 7,
        'publishedAt': '2026-01-02T03:15:00+08:00',
      };
      final prepared = await prepareBlogPublicationPreview(
        api,
        response,
        isSite: false,
        site: site,
        post: post,
      );
      expect(prepared.id, previewId);
      expect(prepared.warnings, '部分私有资源不会公开');
      expect(prepared.rendered.content['siteName'], '公开站点');
      expect(
        prepared.rendered.content['firstPublishedAt'],
        '2026-01-01T19:15:00.000Z',
      );

      final stale = await prepareBlogPublicationPreview(
        api,
        response,
        isSite: false,
        site: site,
        post: {...post, 'revision': 8},
      );
      expect(stale.rendered.content.containsKey('firstPublishedAt'), isFalse);
    },
  );

  test('published context keeps the original UTC date and stays scoped by preview kind', () {
    const post = PreparedBlogPreview(
      html: '<p>当前文章草稿</p>',
      content: {'kind': 'post', 'title': '当前草稿标题'},
      media: [],
    );
    const site = PreparedBlogPreview(
      html: '<p>当前站点草稿</p>',
      content: {'kind': 'site', 'name': '当前草稿站名'},
      media: [],
    );
    final originalDate = DateTime.parse('2026-01-02T03:15:00+08:00');
    final articles = [
      (title: '当前公开标题', publishedAt: originalDate, pinned: false),
    ];
    expect(post.withPublicContext().content, post.content);
    expect(
      post
          .withPublicContext(
            siteName: '当前公开站点',
            firstPublishedAt: originalDate,
            homepage: articles,
          )
          .content,
      {
        ...post.content,
        'siteName': '当前公开站点',
        'firstPublishedAt': '2026-01-01T19:15:00.000Z',
      },
    );
    expect(
      site
          .withPublicContext(
            siteName: '当前公开站点',
            firstPublishedAt: originalDate,
            homepage: articles,
          )
          .content,
      {
        ...site.content,
        'homepage': [
          {
            'title': '当前公开标题',
            'publishedAt': '2026-01-01T19:15:00.000Z',
            'pinned': false,
          },
        ],
      },
    );
    expect(site.withPublicContext(homepage: []).content['homepage'], isEmpty);
  });
  test(
    'only authorized validated image bytes enter the isolated preview',
    () async {
      final api = PreviewApi(
        Uint8List.fromList([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      );
      final value = await prepareBlogPreview(api, preview());
      expect(api.calls, 1);
      expect(value.media.single.key, imageId);
      expect(value.html, contains('dontskb-blog-media://preview/$imageId'));
      expect(value.html, isNot(contains('<style>')));
      expect(value.content, {
        'kind': 'post',
        'title': '<title>',
        'summary': '摘要',
      });
      expect(value.html, isNot(contains('/api/v1/publishing/previews/')));
    },
  );
  test('missing, oversized or mismatched image prevents preview', () async {
    final api = PreviewApi(Uint8List.fromList([0, 0, 0, 0, 0, 0, 0, 0]));
    await expectLater(
      prepareBlogPreview(api, preview()),
      throwsFormatException,
    );
    await expectLater(
      prepareBlogPreview(api, preview(size: 21 * 1024 * 1024)),
      throwsFormatException,
    );
    await expectLater(
      prepareBlogPreview(api, preview(key: null)),
      throwsFormatException,
    );
  });
  test(
    'embedded works get private per-preview URLs and retain their source',
    () async {
      final api = PreviewApi(Uint8List(0));
      const source =
          '<!doctype html><style>svg{color:blue}</style>'
          '<svg><text>图</text></svg><script>const path = '
          '"/api/v1/publishing/previews/$previewId/media/$imageId";</script>';
      final response = {
        'html':
            '<figure><iframe sandbox="allow-scripts" height="375" width="100%" style="flex:1 1 0;min-height:0" '
            'title="图表" referrerpolicy="no-referrer" '
            'srcdoc="${htmlEscape.convert(source)}"></iframe></figure>',
        'preview': {
          'id': previewId,
          'kind': 'post',
          'metadata': {'title': '图表'},
          'resources': [],
        },
      };
      final preview = await prepareBlogPreview(api, response);
      final works = preview.toMessage()['artworks'] as Map;
      final url = works.keys.single as String;
      expect(url, startsWith('dontskb-blog-artwork://preview/'));
      expect(works[url], source);
      expect(preview.html, contains('src="$url"'));
      expect(preview.html, contains('height="375"'));
      expect(preview.html, contains('style="flex:1 1 0;min-height:0"'));
      expect(preview.html, contains('sandbox="allow-scripts"'));
      expect(preview.html, isNot(contains('srcdoc=')));
      expect(preview.withPublicContext().toMessage()['artworks'], works);
      final next = await prepareBlogPreview(api, response);
      expect((next.toMessage()['artworks'] as Map).containsKey(url), isFalse);
      expect(api.calls, 0);
    },
  );
  test(
    'frames outside the publishing contract cannot enter the native preview',
    () async {
      final api = PreviewApi(Uint8List(0));
      for (final frame in [
        '<iframe sandbox="allow-scripts" referrerpolicy="no-referrer" srcdoc="text" src="https://example.test"></iframe>',
        '<iframe sandbox="allow-scripts allow-same-origin" referrerpolicy="no-referrer" srcdoc="text"></iframe>',
      ]) {
        await expectLater(
          prepareBlogPreview(
            api,
            preview(html: '<figure>$frame</figure>', role: 'download'),
          ),
          throwsFormatException,
        );
      }
    },
  );
  test('HTML cannot refer to a preview asset not in the snapshot', () async {
    final api = PreviewApi(
      Uint8List.fromList([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    );
    await expectLater(
      prepareBlogPreview(
        api,
        preview(
          html:
              '<img src="/api/v1/publishing/previews/$previewId/media/00000000-0000-4000-8000-000000000003">',
        ),
      ),
      throwsFormatException,
    );
  });
  test('download links do not require fetching, external image fails closed', () async {
    final api = PreviewApi(
      Uint8List.fromList([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    );
    final item = preview(
      html:
          '<a href="/api/v1/publishing/previews/$previewId/media/$imageId">下载</a>',
      role: 'download',
    );
    final result = await prepareBlogPreview(api, item);
    expect(result.media, isEmpty);
    expect(api.calls, 0);
    await expectLater(
      prepareBlogPreview(
        api,
        preview(
          html: '<img src="https://example.org/tracker.png">',
          role: 'download',
        ),
      ),
      throwsFormatException,
    );
  });
  test(
    'post preview carries the projected directory and authorized downloads',
    () async {
      final api = PreviewApi(Uint8List(0));
      const shared = '00000000-0000-4000-8000-000000000041';
      const retained = '00000000-0000-4000-8000-000000000042';
      final result = await prepareBlogPreview(api, {
        'html': '<h2 id="b-draft">草稿</h2>',
        'preview': {
          'id': previewId,
          'kind': 'post',
          'metadata': {
            'title': '长文',
            'summary': '摘要',
            'tags': [
              {'name': '草稿', 'slug': 'draft'},
            ],
            'downloadAssetIds': [shared, retained],
          },
          'projection': {
            'text': '${List.filled(500, '字').join()}🙂',
            'headings': [
              {'anchor': 'b-draft', 'title': '草稿', 'level': 2},
            ],
          },
          'resources': [
            {
              'key': null,
              'assetId': retained,
              'role': 'retained',
              'filename': '私有.txt',
              'size': 21,
            },
            {
              'key': imageId,
              'assetId': shared,
              'role': 'download',
              'downloadAllowed': true,
              'filename': '公开.txt',
              'size': 20,
            },
          ],
        },
      });
      expect(result.content['tags'], ['草稿']);
      expect(result.content['headings'], [
        {'anchor': 'b-draft', 'title': '草稿', 'level': 2},
      ]);
      expect(result.content['readingMinutes'], 2);
      expect(result.content['downloads'], [
        {'filename': '公开.txt', 'size': 20},
      ]);
      expect(api.calls, 0);
    },
  );
  test(
    'site preview retains the public site fields and social links',
    () async {
      final api = PreviewApi(Uint8List(0));
      final result = await prepareBlogPreview(api, {
        'html': '<p>站点简介</p>',
        'preview': {
          'id': previewId,
          'kind': 'site',
          'resources': [],
          'site': {
            'name': '我的博客',
            'tagline': '随手记',
            'role': '作者',
            'introduction': '关于本站',
            'links': [
              {'label': 'GitHub', 'url': 'https://github.com/example'},
            ],
          },
        },
      });
      expect(result.html, '<p>站点简介</p>');
      expect(result.content['links'], [
        {'label': 'GitHub', 'url': 'https://github.com/example'},
      ]);
      expect(result.content['role'], '作者');
    },
  );
}
