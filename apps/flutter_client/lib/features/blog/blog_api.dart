import '../../data/api_client.dart';
import 'blog_metadata.dart';

enum BlogPostStatus { all, unpublished, published, withdrawn }

typedef BlogPreviewPostRow = ({
  String title,
  DateTime publishedAt,
  bool pinned,
});

class BlogApi {
  BlogApi(this.api);

  final ApiClient api;
  late final _publicApi = ApiClient(origin: Uri.parse(api.origin));
  Future<Uri>? _webOrigin;

  Future<Uri> publicUrl(String path) async {
    final parts = path.split('/');
    if ((parts.length != 3 && parts.length != 4) ||
        parts.first.isNotEmpty ||
        parts[1] != 'blog' ||
        !parts.skip(2).every(validBlogSlug)) {
      throw const FormatException('公开博客路径无效。');
    }
    final request = _webOrigin ??= api.readWebOrigin();
    try {
      return (await request).resolve(path);
    } catch (_) {
      if (identical(_webOrigin, request)) _webOrigin = null;
      rethrow;
    }
  }

  Future<Map<String, dynamic>?> site() async {
    final data = await api.get('/api/v1/publishing/site');
    return data == null ? null : Map<String, dynamic>.from(data as Map);
  }

  Future<String?> publishedSiteName(String siteKey) async {
    final data = await _readPublicBlog(siteKey, 'site');
    final name = data?['name'];
    return data?['siteKey'] == siteKey && name is String && name.isNotEmpty
        ? name
        : null;
  }

  Future<List<BlogPreviewPostRow>?> publishedHomepage(String siteKey) async {
    final data = await _readPublicBlog(
      siteKey,
      'posts',
      query: {'page': 1, 'pageSize': 6},
    );
    final items = data?['items'];
    if (items is! List || items.length > 6) return null;
    final result = <BlogPreviewPostRow>[];
    for (final item in items) {
      if (item is! Map) return null;
      final title = item['title'];
      final rawDate = item['publishedAt'];
      final publishedAt = rawDate is String ? DateTime.tryParse(rawDate) : null;
      final pinned = item['pinned'];
      if (title is! String ||
          title.isEmpty ||
          publishedAt == null ||
          pinned is! bool) {
        return null;
      }
      result.add((title: title, publishedAt: publishedAt, pinned: pinned));
    }
    return result;
  }

  Future<Map?> _readPublicBlog(
    String siteKey,
    String view, {
    Map<String, dynamic>? query,
  }) async {
    if (!validBlogSlug(siteKey)) return null;
    try {
      final data = await _publicApi.get(
        '/api/v1/public/blog/$siteKey/$view',
        query: query,
      );
      return data is Map ? data : null;
    } on ApiException {
      // Published context is supplemental to the authorized preview snapshot.
      return null;
    }
  }

  Future<Map<String, dynamic>> posts({
    String query = '',
    BlogPostStatus status = BlogPostStatus.all,
    int page = 1,
    String? tag,
    int pageSize = 20,
  }) async => Map<String, dynamic>.from(
    await api.get(
      '/api/v1/publishing/posts',
      query: {
        'q': query,
        'page': page,
        'pageSize': pageSize,
        'tag': ?tag,
        if (status != BlogPostStatus.all) 'status': status.name,
      },
    ) as Map,
  );
  Future<List<dynamic>> tags(String query) async {
    final data = await api.get(
      '/api/v1/publishing/tags',
      query: {'q': query, 'page': 1, 'pageSize': 50},
    ) as Map;
    return data['items'] as List;
  }

  Future<Map<String, dynamic>> tagPage({
    String query = '',
    int page = 1,
  }) async => Map<String, dynamic>.from(
    await api.get(
      '/api/v1/publishing/tags',
      query: {'q': query, 'page': page, 'pageSize': 50},
    ) as Map,
  );
  Future<List<dynamic>> changeTags({
    required String slug,
    required Map<String, String>? replacement,
    required List<Map<String, dynamic>> posts,
  }) async => await api.post(
    '/api/v1/publishing/tags/changes',
    data: {'slug': slug, 'replacement': replacement, 'posts': posts},
  ) as List;

  Future<Map<String, dynamic>> document(String id) async =>
      Map<String, dynamic>.from(await api.get('/api/v1/documents/$id') as Map);

  Future<Map<String, dynamic>> source(String id) async =>
      Map<String, dynamic>.from(
        await api.get('/api/v1/publishing/sources/$id') as Map,
      );
  Future<Map<String, dynamic>> saveSite(
    int baseRevision,
    Map<String, dynamic> draft,
  ) async => Map<String, dynamic>.from(
    await api.put(
      '/api/v1/publishing/site',
      data: {'baseRevision': baseRevision, 'draft': draft},
    ) as Map,
  );
  Future<Map<String, dynamic>> savePost(
    String sourceId,
    int baseRevision,
    Map<String, dynamic> metadata,
  ) async => Map<String, dynamic>.from(
    await api.post(
      '/api/v1/publishing/posts/drafts',
      data: {
        'sourceDocumentId': sourceId,
        'baseRevision': baseRevision,
        'metadata': metadata,
      },
    ) as Map,
  );
  Future<Map<String, dynamic>> previewSite(int revision) async =>
      Map<String, dynamic>.from(
        await api.post(
          '/api/v1/publishing/site/previews',
          data: {'baseRevision': revision},
        ) as Map,
      );
  Future<Map<String, dynamic>> previewPost(
    String postId,
    int revision,
    int sourceRevision,
  ) async => Map<String, dynamic>.from(
    await api.post(
      '/api/v1/publishing/previews',
      data: {
        'postId': postId,
        'baseRevision': revision,
        'sourceRevision': sourceRevision,
      },
    ) as Map,
  );
  Future<Map<String, dynamic>> publish(
    String previewId,
    String operationId,
  ) async => Map<String, dynamic>.from(
    await api.post(
      '/api/v1/publishing/publications',
      data: {'previewId': previewId, 'operationId': operationId},
    ) as Map,
  );
  Future<Map<String, dynamic>> withdraw(
    String id,
    int revision,
    String operationId,
  ) async => Map<String, dynamic>.from(
    await api.post(
      '/api/v1/publishing/posts/${Uri.encodeComponent(id)}/withdrawals',
      data: {'baseRevision': revision, 'operationId': operationId},
    ) as Map,
  );
  Future<Object?> withdrawSite(int revision, String operationId) => api.post(
    '/api/v1/publishing/site/withdrawals',
    data: {'baseRevision': revision, 'operationId': operationId},
  );
}
